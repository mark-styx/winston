#!/bin/bash
# Auto-rebuild watcher for Winston
# Watches source files and triggers rebuild + server restart on changes.
# Designed to run as a launchd KeepAlive service.

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR" || exit 1

LOG_DIR="$HOME/Library/Logs/winston"
mkdir -p "$LOG_DIR"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] [auto-rebuild] $1"
}

rebuild() {
    log "Source change detected, rebuilding..."
    if npm run build 2>&1; then
        log "Build succeeded, restarting server..."
        launchctl kickstart -k "gui/$(id -u)/com.winston.server" 2>/dev/null
        log "Server restarted"
    else
        log "Build FAILED — server not restarted"
    fi
}

log "Starting file watcher on packages/web/src/, packages/server/src/, packages/web/public/"

/opt/homebrew/bin/fswatch \
    --recursive \
    --latency 3 \
    --exclude '\.git' \
    --exclude 'node_modules' \
    --exclude 'dist' \
    --exclude '\.test\.' \
    --exclude '\.spec\.' \
    packages/web/src/ \
    packages/server/src/ \
    packages/web/public/ \
    | while true; do
        # Wait for the first change event
        read -r event || break
        # Drain any buffered events (debounce)
        while read -t 1 -r _; do :; done
        rebuild
    done

log "File watcher exited"
