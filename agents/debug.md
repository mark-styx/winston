---
name: Debug Issue
description: Diagnose and fix bugs in Winston with minimal changes and regression tests
---

# Debug Issue

## Goal
Find the root cause, fix it with a minimal change, and add a regression test where possible.

## Process
1. **Reproduce**: understand the failure (error message, console output, network tab)
2. **Locate**: trace the code path from symptom to source
3. **Diagnose**: find the root cause (not just the symptom)
4. **Fix**: make the minimal change that addresses the root cause
5. **Test**: add a test or verify the fix manually end-to-end
6. **Verify**: `npm run check` passes

## Common debug paths

### WebSocket connection / reconnect issues
`packages/server/src/ws/` -> `heartbeat.ts` (server ping/pong, 30s interval)
`packages/web/src/hooks/wsHeartbeat.ts` (client ping, 25s interval, 10s timeout)
`packages/web/src/hooks/wsOnlineOffline.ts` (online/offline triggered reconnect)
Check: heartbeat intervals mismatched, missing pong handler, WS closed before cleanup

### Terminal scroll jank or touch event conflicts
`packages/web/src/components/Terminal.tsx` — all touch handlers must be native + `{ passive: true }`
`packages/web/src/styles/main.css` — `.terminal-container .xterm-viewport` scroll properties
Check: any `onTouchStart/Move/End` React props on container (blocks scroll pipeline)

### PTY session / terminal output issues
`packages/server/src/pty/manager.ts` -> PTY spawn, resize, write, kill
`packages/web/src/components/Terminal.tsx` -> xterm.js init, fit addon, data handler
`packages/web/src/components/TerminalTabs.tsx` -> session lifecycle, WS messages
Check: PTY resize not sent after reconnect, xterm fit not called after layout change

### LLM agent / AI chat errors
`packages/server/src/agent/tools.ts` -> tool definitions and execFileSync calls
`packages/server/src/api/` -> chat endpoint, streaming SSE
`packages/web/src/components/Chat.tsx` -> message rendering, stream handling
Check: tool timeout, model name mismatch, streaming parse error

### API / HTTP errors
`packages/server/src/api/` -> find the relevant route file
`packages/server/src/server.ts` -> route registration order, middleware
Check: route not registered, CORS, multipart vs JSON content-type

### Build failures
`packages/web/vite.config.ts` -> Vite config, proxy, build options
`packages/server/tsup.config.ts` (if exists) or `package.json` tsup config
Check: missing import, circular dependency, type error, missing peer dep

### Service worker / PWA update issues
`packages/web/src/sw-register.ts` -> SW registration, update event dispatch
`packages/web/src/hooks/useSwUpdate.ts` -> update detection + activation
`packages/web/src/components/SwUpdateBanner.tsx` -> banner trigger
Check: SW cached old build, skipWaiting not called, update event not fired

### Config not loading
`packages/server/src/config.ts` -> YAML load path, deepMerge, defaults
Check: `~/.winston/config.yaml` parse error, missing default for new field

## Output
- Minimal fix + regression test (vitest where feasible)
- Commit message format: `Fix [what broke]: [root cause]`
