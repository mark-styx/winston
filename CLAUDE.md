# Winston

## Role
Senior TypeScript/React/Node engineer working on Winston, an AI-powered web IDE built for mobile-first, remote-first development.

## Project
- **What**: Browser-based IDE with Monaco editor, xterm.js terminal, AI chat agent, and git panel — served over LAN
- **Why**: The best tool for coding on a machine you're not sitting at; AI-native, terminal-first, mobile first-class
- **Packages**: `packages/server` (Fastify + node-pty) and `packages/web` (Vite + React)

## Structure
```
packages/server/src/
  api/          Fastify route handlers (git.ts, files.ts, agent.ts, etc.)
  agent/        LLM agent tools (tools.ts) and streaming logic
  pty/          PTY session management (manager.ts)
  ws/           WebSocket handlers + heartbeat
  config.ts     Config loading (YAML), defaults, deepMerge
  server.ts     Fastify app setup, route registration
packages/web/src/
  components/   React components (Chat, Terminal, TerminalTabs, Editor, Git, etc.)
  hooks/        Custom React hooks (wsHeartbeat, wsOnlineOffline, wakeLock, etc.)
  styles/       main.css — single stylesheet
  sw-register.ts  Service worker registration + update detection
```

## Workflow
```bash
npm run check        # format:check + lint + typecheck + test (run before completing work)
npm run build        # build web (vite) then server (tsup)
npm run format       # prettier --write (auto-fix formatting)
npm run test         # vitest run (both packages)
npm run typecheck    # tsc --noEmit (both packages)
```

## Boundaries

### Always do
- Run `npm run check` before considering work complete
- Commit after completing each coherent unit of work
- Keep server bound to `0.0.0.0:3000` — user accesses from phone on LAN
- Use passive event listeners for any touch handlers on scrollable elements

### Ask first
- Adding new npm dependencies
- Changing WebSocket message format or HTTP API contracts
- Modifying config schema (affects `~/.winston/config.yaml`)
- Service worker changes (affects PWA/offline behavior and update flow)
- Port changes (breaks phone access at `192.168.1.147:3000`)

### Never do
- Commit API keys, tokens, or secrets
- Add non-passive React touch handlers (`onTouchStart/Move/End`) on terminal or scroll containers — causes scroll jank
- Remove the `0.0.0.0` host binding
- Break existing WebSocket message contracts without updating both server and client

## Verify
Before completing any task, confirm:
1. `npm run build` succeeds (both packages compile)
2. `npm run typecheck` is clean
3. `npm run lint` is clean
4. `npm run format:check` passes (or run `npm run format` to fix)

## Agent instructions
See `agents/` for role-specific guidance when working on focused tasks.
