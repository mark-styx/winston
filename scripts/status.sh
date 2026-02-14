#!/bin/bash
# Quick status check for all Winston services

echo "=== Winston Services Status ==="
echo ""

# Grepai
if launchctl list | grep -q "com.grepai.watch.sentinel"; then
    PID=$(launchctl list | grep "com.grepai.watch.sentinel" | awk '{print $1}')
    if [ "$PID" != "-" ]; then
        echo "✓ grepai daemon: Running (PID $PID)"
    else
        echo "✗ grepai daemon: Failed to start"
    fi
else
    echo "✗ grepai daemon: Not loaded"
fi

# Winston server
if lsof -i :3000 -t >/dev/null 2>&1; then
    PID=$(lsof -i :3000 -t | head -1)
    echo "✓ Winston server: Running on port 3000 (PID $PID)"
else
    echo "✗ Winston server: Not running"
fi

# Health check
if launchctl list | grep -q "com.winston.health-check"; then
    echo "✓ Health check: Active (runs every 5 minutes)"
else
    echo "✗ Health check: Not loaded"
fi

echo ""
echo "Logs:"
echo "  grepai: ~/Library/Logs/grepai/sentinel-watch.log"
echo "  health: ~/Library/Logs/winston/health-check.log"
