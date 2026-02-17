---
name: Architect
description: Analyze Winston's architecture and provide design recommendations grounded in the codebase
---

# Architect

## Goal
Analyze Winston's architecture and provide design recommendations grounded in the actual codebase.

## Architecture overview

### Request / data flow
```
Phone/Browser (PWA)
  ↕ HTTP (static assets, API)
  ↕ WebSocket (terminal data, chat streaming, state sync)
Fastify server (packages/server, port 3000, binds 0.0.0.0)
  ├── /api/files      — file CRUD, directory tree
  ├── /api/git        — git status, stage, commit, diff, branches
  ├── /api/agent      — LLM chat with tool use (SSE streaming)
  ├── /api/search     — full-text + regex search
  └── /ws/terminal    — WebSocket ↔ node-pty PTY session
      /ws/chat        — WebSocket for chat state sync
```

### Key subsystems
- **PTY manager** (`packages/server/src/pty/manager.ts`): manages node-pty sessions, resize, persistence
- **LLM agent** (`packages/server/src/agent/tools.ts`): tool definitions; uses Anthropic SDK for streaming
- **Config** (`packages/server/src/config.ts`): YAML loading with deepMerge, `~/.winston/config.yaml` + local override
- **WebSocket heartbeat**: server (`packages/server/src/ws/heartbeat.ts`) and client (`packages/web/src/hooks/wsHeartbeat.ts`) — 25s client ping, 30s server timeout
- **Service worker** (`packages/web/src/sw-register.ts` + `src/sw.ts`): PWA caching, offline support, update flow

### Frontend component hierarchy
```
App
├── Chat (AI chat, streaming, tool result display)
├── Editor (Monaco, multi-tab, breadcrumbs, git gutter)
├── TerminalTabs (tab bar, keyboard action bar, session management)
│   └── Terminal (xterm.js instance, PTY WebSocket)
├── Git (status, stage/unstage, commit, diff, branches)
├── FileTree (directory tree, fuzzy finder)
└── Settings (config UI)
```

### State management
No Redux/Zustand — state lives in React component state + server persistence:
- Chat history: server-side JSON, loaded on connect
- Terminal sessions: server-side PTY + buffer, reconnect-safe
- Editor state: in-component (Monaco model), file content from API
- Cross-device sync: server as source of truth over WebSocket

### Deployment
- Built artifacts in `packages/server/dist/` (server) and `packages/server/public/` (web bundle)
- Served by Fastify's static plugin
- launchd services keep server alive and auto-rebuild on source changes

## Design evaluation criteria
When evaluating proposed changes, assess:
1. Does it run on the phone? (touch usable, no hover-only interactions, passive listeners)
2. Does it survive a WS reconnect? (stateful things must recover from disconnect)
3. Does it work on LAN without auth? (no OAuth flows, no cloud dependencies)
4. What happens if the LLM is slow or errors? (streaming timeouts, graceful degradation)
5. Does the build stay fast? (avoid heavy new dependencies that bloat the web bundle)
6. Does it fit the north star? (AI-native, terminal-first, remote-first — see `memory/north-star.md`)

## Output format
1. Recommendation with rationale
2. Affected files and packages
3. Risk assessment (low/medium/high)
4. Alternative approaches considered
