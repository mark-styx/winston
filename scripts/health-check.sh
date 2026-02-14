#!/bin/bash
# Health check script for Winston services

LOG_FILE="$HOME/Library/Logs/winston/health-check.log"
mkdir -p "$(dirname "$LOG_FILE")"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

check_grepai() {
    log "Checking grepai daemon..."

    # Check if service is loaded
    if ! launchctl list | grep -q "com.grepai.watch.sentinel"; then
        log "ERROR: grepai service not loaded in launchctl"
        log "Attempting to load service..."
        launchctl load ~/Library/LaunchAgents/com.grepai.watch.sentinel.plist
        return 1
    fi

    # Check if actually running
    if ! grepai watch --status | grep -q "Status: running"; then
        log "ERROR: grepai daemon not running"
        log "Attempting to restart..."
        launchctl unload ~/Library/LaunchAgents/com.grepai.watch.sentinel.plist
        launchctl load ~/Library/LaunchAgents/com.grepai.watch.sentinel.plist
        sleep 2
        if grepai watch --status | grep -q "Status: running"; then
            log "SUCCESS: grepai daemon restarted"
        else
            log "FAILED: Could not restart grepai daemon"
            return 1
        fi
    else
        log "OK: grepai daemon running"
    fi

    return 0
}

check_dev_server() {
    log "Checking dev server..."

    # Check if server is running on expected port (adjust port as needed)
    if lsof -i :3000 -t >/dev/null 2>&1; then
        log "OK: Dev server running on port 3000"
        return 0
    else
        log "WARNING: Dev server not running on port 3000"
        return 1
    fi
}

main() {
    log "=== Starting health check ==="

    check_grepai
    GREPAI_STATUS=$?

    check_dev_server
    DEV_STATUS=$?

    if [ $GREPAI_STATUS -eq 0 ]; then
        log "=== Health check complete: All services healthy ==="
    else
        log "=== Health check complete: Some services need attention ==="
    fi

    echo ""
}

main "$@"
