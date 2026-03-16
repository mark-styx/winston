# Winston

A browser-based IDE built for mobile-first, remote-first development. Monaco editor, integrated terminal, AI chat agent, and git panel - served over LAN so you can code from your phone, tablet, or any machine on your network.

![Winston IDE](docs/screenshots/editor.png)

## Why Winston

Most remote development tools treat mobile as an afterthought. Winston treats it as a first-class target. The entire interface is designed to work on a phone screen without compromise, while scaling up to a full desktop IDE experience with resizable split panes, keyboard shortcuts, and all the panels you expect.

- Access your dev environment from any device on the network
- AI chat agent with tool use (file editing, terminal commands, code search)
- Real terminal sessions via node-pty, not a web shell simulation
- PWA with offline support, share target, and install-to-homescreen
- Cross-device state sync (open files, active tab, theme) in real-time via WebSocket

## Features

| Feature | Details |
|---------|---------|
| **Monaco Editor** | Syntax highlighting, go-to-line, symbol outline, format-on-save, file history snapshots, diff view |
| **Terminal** | Multiple tabs, split panes, rename, drag-to-reorder, task detection, command history modal |
| **AI Chat** | OpenAI-compatible (Ollama, OpenRouter, etc.), streaming responses, tool use, code diffs, markdown rendering |
| **File Explorer** | Tree view, create/rename/delete, drag-and-drop, quick open (Cmd+P), workspace management |
| **Git Panel** | Branch display, status, stage/unstage, commit, diff viewer |
| **Search** | Project-wide file content search with result navigation |
| **Command Palette** | Cmd+Shift+P for quick access to all actions |
| **Settings** | Theme picker (Tokyo Night, GitHub Light, system), font size, editor preferences, LLM provider config |
| **Sentinel** | Built-in project management dashboard with request tracking, campaign monitoring, and digest summaries |

### Mobile

![Mobile View](docs/screenshots/mobile.png)

Responsive layout with bottom tab navigation (Files, Editor, Terminal, Chat, Sentinel). Touch-optimized with passive event listeners throughout. Supports iOS PWA installation and Android share target for sending text/URLs directly to the chat agent.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Server** | Node.js, Fastify, node-pty, WebSocket |
| **Frontend** | React 18, Vite, Monaco Editor, xterm.js, Allotment (split panes), Recharts |
| **AI** | OpenAI-compatible API (works with Ollama, OpenRouter, any provider) |
| **Auth** | Token-based (cookie + Bearer + query param bootstrap) |
| **PWA** | Service worker with precaching, offline support, share target |

## Getting Started

### Prerequisites

- Node.js 20+
- (Optional) [Ollama](https://ollama.com) for local LLM inference

### Install and Run

```bash
git clone https://github.com/your-org/winston.git
cd winston
npm install
npm run build
npm run start
```

Winston starts on `http://0.0.0.0:3000` by default. Access it from any device on your LAN.

### Development

```bash
npm run dev       # Start server with hot reload (tsx --watch)
npm run dev:web   # Start Vite dev server for frontend only
npm run check     # format:check + lint + typecheck + test
npm run test      # Run all tests (vitest)
npm run test:e2e  # Run Playwright end-to-end tests
```

### Configuration

Winston reads config from `~/.winston/config.yaml`. Defaults are applied for any missing values.

```yaml
server:
  port: 3000
  host: 0.0.0.0
  authToken: ""          # Set to enable remote access with token auth

llm:
  baseUrl: http://localhost:11434/v1
  model: llama3.2
  systemPrompt: "You are a helpful coding assistant."

agent:
  maxIterations: 10
  allowedCommands: ["*"]

terminal:
  shell: /bin/zsh
  cwd: "~"

editor:
  formatOnSave: false
  historyEnabled: true
  historyMaxSnapshots: 20
```

All settings can also be changed from the in-app Settings panel.

## Project Structure

```
winston/
  packages/
    server/src/
      api/            Route handlers (files, git, config, terminals, sentinel)
      agent/          LLM agent tools and streaming logic
      sentinel/       Project management (request tracking, triage, screenshots)
      pty/            PTY session management
      ws/             WebSocket handlers (terminal, chat, sentinel)
      config.ts       YAML config loading and defaults
      server.ts       Fastify app setup and auth guard
      state.ts        Per-project UI state persistence
    web/src/
      App.tsx         Main application shell and layout
      components/     React components (Editor, Terminal, Chat, Git, Settings, etc.)
      hooks/          Custom hooks (WebSocket heartbeat, wake lock, SW updates)
      styles/         Single stylesheet (main.css)
      sw-register.ts  Service worker registration and update detection
  e2e/                Playwright end-to-end tests
  scripts/            Auto-rebuild watcher, health check, status
  docs/               Design documents and plans
```

## API

The server exposes a REST + WebSocket API:

| Category | Endpoints |
|----------|-----------|
| **Files** | `GET /api/files/tree`, `GET /api/files/read`, `POST /api/files/write`, `POST /api/files/mkdir`, `DELETE /api/files` |
| **Git** | `GET /api/git/status`, `POST /api/git/stage`, `POST /api/git/commit`, `GET /api/git/diff` |
| **Config** | `GET /api/config`, `PUT /api/config/llm`, `PUT /api/config/editor` |
| **Terminals** | `GET /api/terminals`, `POST /api/terminals`, `DELETE /api/terminals/:id` |
| **Sentinel** | `GET /api/sentinel/projects`, `GET /api/sentinel/requests`, `POST /api/sentinel/requests` |
| **WebSocket** | `/ws/terminal/:id` (PTY I/O), `/ws/chat` (AI agent + UI sync), `/ws/sentinel` (real-time updates) |

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Cmd+P` | Quick open file |
| `Cmd+Shift+P` | Command palette |
| `Cmd+G` | Go to line |
| `Cmd+S` | Save file |
| `Cmd+\`` | Focus terminal |
| `Cmd+B` | Toggle sidebar |
| `Cmd+Shift+E` | File explorer |
| `Cmd+Shift+F` | Search |
| `Cmd+Shift+G` | Git panel |
| `?` | Keyboard help (when not in input) |

## License

MIT
