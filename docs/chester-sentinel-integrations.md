# Chester/Sentinel Integration Ideas for Winston

## Current State

Winston's Sentinel dashboard tab currently covers:
- Cluster overview (nodes, VRAM, strategy tier)
- Job queue (view, cancel)
- Session list (cost breakdown by role)
- Proposal review (approve/reject with notes)
- Feature submission (title, description, priority)
- Metrics charts (job counts, node counts over time)
- Real-time updates (SSE → WebSocket relay)

---

## Proposed Integrations

### 1. Campaign Management UI

Chester's most powerful feature — autonomous multi-feature campaigns — has **zero UI in Winston**. You can submit individual features, but there's no way to:

- Write or edit a **North Star** document (YAML/MD editor with schema awareness)
- **Start/pause/resume/cancel** a campaign
- See **feature-by-feature progress** (which feature is running, which passed review, which failed, dependency graph visualization)
- View **iterative planner** decisions (what work items it chose and why)
- See **distributed batch** execution across nodes (which node got which feature, worktree status)

This is the biggest gap — campaigns are Chester's differentiator and they're invisible in Winston.

**Chester APIs available:** Campaign state is persisted as JSON in `~/.chester/campaigns/`. Campaign events (`EventCampaignStart`, `EventFeatureStart`, `EventFeatureComplete`, `EventBatchStart`, `EventNodeAssigned`, etc.) are already published via the EventBus. Would need new gateway endpoints for campaign CRUD and north star management.

---

### 2. Live Session Streaming

Winston shows session *status* but can't **watch a session execute in real-time**. Chester already has `StreamSessionEvents` gRPC and SSE events. Winston could show:

- Agent phase transitions (Researcher → Planner → Architect → Executor → Reviewer → Documenter)
- Tool calls as they happen (file reads, writes, edits with diffs)
- Streaming LLM output (thinking, planning text)
- Review scores and feedback in real-time
- Cost accumulation live

This would turn Winston into a **mission control** for Chester sessions.

**Chester APIs available:** `StreamSessionEvents` gRPC, `SESSION_STARTED`/`SESSION_PHASE`/`SESSION_COMPLETED`/`SESSION_FAILED` event types on SSE `/api/events`.

---

### 3. Node Management Actions

Winston displays node cards but they're **read-only**. Chester's gateway already supports:

- `DrainNode` / `KickNode` via gRPC (`ListNodes`, `DrainNode`, `KickNode` RPCs)
- Model load/unload/pull via sentinel-daemon (`LoadModel`, `UnloadModel`, `ListModels` RPCs)
- Load policy configuration (full/gentle/background)

Winston could add action buttons: drain a node before maintenance, kick an unhealthy node, load a specific model onto a node, adjust load policy.

**Chester APIs available:** gRPC `DrainNode`, `KickNode`, `ListNodes`. Sentinel-daemon gRPC `LoadModel`, `UnloadModel`, `ListModels`. Would need HTTP wrappers in Chester's gateway for the model management RPCs.

---

### 4. Chester as Winston's AI Backend

Winston has its own chat agent, but it's a single-agent loop. Chester's multi-agent pipeline (planner → architect → executor → reviewer) produces higher-quality code. Integration options:

- "Send to Chester" button in Winston's chat to route complex tasks through the full pipeline
- Mode selector: quick (Winston's built-in agent) vs thorough (Chester pipeline)
- Results stream back into Winston's editor as diffs

**Chester APIs available:** `POST /api/features` for feature submission, `POST /api/jobs` for raw job submission. MCP server tools: `submit_task`, `get_status`. Would need to bridge Winston's chat UI with Chester's session streaming.

---

### 5. Memory/Knowledge Browser

Chester has a persistent memory system (SQLite + embeddings via `nomic-embed-text`) that accumulates patterns and learnings across sessions. Winston could provide:

- Searchable memory browser (query embeddings via natural language)
- Edit/delete memories
- See what Chester "learned" from a specific session
- Memory stats (count, categories, freshness)

**Chester APIs available:** `store_memory` and `recall_memory` tools exist internally. Would need new gateway endpoints to expose memory CRUD.

---

### 6. Session History & Replay

Chester persists full session journals in `~/.chester/sessions/`. Winston could:

- Browse past sessions with filtering (by project, date, cost, score)
- View the full event journal (tool calls, LLM responses, decisions)
- "Replay" a session step-by-step
- Resume an interrupted session from Winston (`chester resume <id>`)
- View file diffs from a completed session

**Chester APIs available:** `GET /api/sessions` returns session list. Session journal files are JSON on disk. Would need new endpoints for journal retrieval and session resume.

---

### 7. Inbox / Work Queue UI

Chester has an inbox system (`~/.chester/inbox/`, configured via `InboxConfig`). Winston could be the **inbox management interface**:

- View pending work items
- Prioritize, edit, or delete items
- Drag-and-drop reordering
- Batch approve or schedule items

**Chester APIs available:** Inbox CLI commands exist (`chester inbox`). Would need HTTP endpoints to expose inbox CRUD.

---

### 8. Code Review Overlay

Chester's reviewer scores code and provides feedback. Winston could:

- Show **inline review annotations** in the Monaco editor (like GitHub PR comments)
- Highlight files that failed review
- Show the score breakdown by criteria (correctness, style, security, etc.)
- One-click "fix issues" that feeds reviewer feedback back to the executor

**Chester APIs available:** Review scores are part of `WinstonSessionInfo` (`reviewScore`, `reviewPassed`). Detailed review feedback is in the session journal. Would need structured review data exposed via API.

---

### 9. Alerts & Notifications

Chester publishes `ALERT` events via the EventBus. Winston could:

- Toast notifications for critical events (budget exceeded, node down, session failed)
- Sound alerts for attention-needed events (proposal pending review)
- Notification badge on the Sentinel tab
- Push notifications via service worker (Winston already has SW registration)

**Chester APIs available:** `EVENT_TYPE_ALERT` on SSE `/api/events`. Already forwarded via WebSocket in `ws/sentinel.ts`. Just needs UI treatment.

---

### 10. Project Init Wizard

Chester's `chester init` detects project type and generates a north star. Winston could offer a guided UI:

- Auto-detect project type (show detected language/framework/confidence)
- Template gallery for greenfield projects (Go CLI, React SPA, Python API, etc.)
- North Star editor with live preview
- Deep plan analysis results (architecture recommendations, enriched goals)

**Chester APIs available:** `DetectProjectType()` and `AvailableTemplates()` exist in Go. `DeepPlanResult` struct has architecture/enriched goals/recommended features. Would need HTTP endpoints or could run `chester init --json` as subprocess.

---

### 11. Cost & Budget Dashboard

Expand beyond the current basic cost display:

- Daily/weekly/monthly spend trends
- Budget alerts and forecasting
- Per-project cost breakdown
- Cost comparison: local vs cloud execution
- ROI metrics (features delivered per dollar)

**Chester APIs available:** `GET /api/metrics` returns `MetricsSummary` with `lastHour`/`last24h` windows. Per-session costs in `WinstonSessionInfo.roleCosts`. Budget config in `CampaignConfig` and `ClusterConfig.Budget`. Would need historical cost aggregation.

---

### 12. MCP Bridge

Chester already has an MCP server (JSON-RPC over stdin/stdout). Winston could act as an **MCP client**, giving Winston's chat agent access to Chester's tools:

- `submit_task` — Submit coding task with project path and specialization
- `get_status` — Check session status
- `cluster_status` — Get cluster metrics
- `list_sessions` — List active sessions
- `list_proposals` — Filter proposals by status
- `approve_proposal` — Approve proposal with notes

This would let users interact with the entire cluster through natural language in Winston's chat.

**Chester APIs available:** MCP server in `pkg/mcp/server.go` and `pkg/mcp/tools.go`. Winston would spawn `chester mcp` as a subprocess and communicate via JSON-RPC stdin/stdout.

---

## Priority Assessment

| Integration | Impact | Effort | Dependencies |
|---|---|---|---|
| 1. Campaign Management | High | High | New gateway endpoints |
| 2. Live Session Streaming | High | Medium | SSE events already exist |
| 3. Node Management Actions | Medium | Low | gRPC RPCs already exist |
| 4. Chester as AI Backend | High | Medium | Feature submit + streaming |
| 5. Memory Browser | Medium | Medium | New gateway endpoints |
| 6. Session History | Medium | Medium | New gateway endpoints |
| 7. Inbox UI | Low | Medium | New gateway endpoints |
| 8. Code Review Overlay | High | High | Structured review API |
| 9. Alerts & Notifications | Medium | Low | Events already forwarded |
| 10. Project Init Wizard | Medium | Medium | New endpoints or subprocess |
| 11. Cost Dashboard | Medium | Medium | Historical aggregation |
| 12. MCP Bridge | Medium | Low | MCP server exists |

**Suggested order:** 9 (alerts) → 3 (node actions) → 2 (live streaming) → 1 (campaigns) → 4 (Chester AI backend) → 12 (MCP bridge) → rest
