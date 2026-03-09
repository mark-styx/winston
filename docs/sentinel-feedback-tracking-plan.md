# Sentinel Project Feedback + Feature Tracking Plan

Date: 2026-03-08
Owner: Codex
Status: Planned

## Goal

Enable users to:

1. pick a project
2. submit feedback or feature requests
3. track progress from intake to shipped

This should live inside Sentinel and feel native to Winston.

## Current Baseline

What already exists:

- `Sentinel` dashboard with tabs for overview/jobs/sessions/proposals/campaigns/metrics
- `New Feature` modal (`FeatureForm`) with optional AI refinement
- API endpoints:
  - `POST /api/sentinel/features`
  - `POST /api/sentinel/features/refine`

Current gaps:

- No explicit project picker in intake flow
- No unified request object for both `feedback` and `feature`
- No status pipeline visible to users (triage/in progress/done)
- No assignee, priority SLA, or due date ownership model
- No user-facing timeline/comments/history
- No list/board view to track requests per project

## Product Scope (v1)

### P1. Project Context + Intake Model

Deliver:

- Project picker in request form:
  - recent projects
  - searchable project list
  - optional manual path/repo URL
- Request type selector:
  - `feedback`
  - `feature`
  - `bug`
- Structured intake fields:
  - title
  - description
  - projectId/projectPath
  - priority
  - impact area (UX, Terminal, Editor, Agent, Infra)
  - reproducibility (for bug/feedback)
  - attachments/links (logs, screenshots, traces)

Acceptance criteria:

- New request cannot be submitted without project selection.
- Form supports keyboard-only completion.
- AI refinement still works and pre-fills structured fields.

### P2. Request Lifecycle + Ownership

Deliver:

- Canonical request states:
  - `new`
  - `triaged`
  - `planned`
  - `in_progress`
  - `blocked`
  - `done`
  - `rejected`
- Ownership model:
  - assignee
  - reporter
  - watchers
- Operational metadata:
  - createdAt/updatedAt
  - target version/milestone
  - due date
  - severity vs priority split
- Status transition rules with audit events

Acceptance criteria:

- Every status update writes an immutable timeline event.
- Invalid transitions are rejected with clear UI error.
- Users can see current owner and next expected action.

### P3. Tracking UX (List + Detail)

Deliver:

- Project-scoped request list view:
  - filters (type/status/priority/assignee)
  - search
  - sort by last update/SLA risk
- Optional board view by status for rapid triage
- Request detail page:
  - full description
  - timeline
  - threaded comments
  - linked sessions/proposals/PRs
- Saved views:
  - "My open items"
  - "Needs triage"
  - "Blocked > 3 days"

Acceptance criteria:

- Users can find a request in <= 3 interactions.
- Request detail loads with timeline in < 1 second on normal local dataset.
- Filters are URL-addressable so views can be shared.

### P4. Sentinel Integration Hooks

Deliver:

- Link request -> Sentinel execution objects:
  - proposals
  - sessions
  - campaigns
- "Create execution plan" action from request detail
- Auto-update request timeline on key events:
  - proposal approved/rejected
  - session started/completed/failed
  - campaign paused/resumed/stopped

Acceptance criteria:

- User sees end-to-end trace from idea to execution artifacts.
- Timeline includes source of each event (user/system/agent).

### P5. Notifications + Feedback Loop

Deliver:

- In-app notifications for status and assignment changes
- Optional digest (daily/weekly) per project
- "Was this solved?" closure prompt for reporter
- Reopen flow when feedback says not resolved

Acceptance criteria:

- Reporters are notified on every terminal state transition (`done`/`rejected`/`blocked`).
- Reopened items preserve prior closure history.

### P6. Permissions + Audit

Deliver:

- Role matrix:
  - viewer
  - contributor
  - triager
  - admin
- Policy controls:
  - who can transition states
  - who can assign ownership
  - who can reject/close
- Exportable audit log for request changes

Acceptance criteria:

- Unauthorized actions are blocked server-side.
- All mutating operations include actor identity in audit trail.

## Data Model (Proposed)

Core entities:

- `Project`
  - `id`, `name`, `path`, `repoUrl`, `createdAt`
- `Request`
  - `id`, `projectId`, `type`, `title`, `description`, `status`, `priority`, `severity`, `impactArea`, `reporterId`, `assigneeId`, `milestone`, `dueDate`, `createdAt`, `updatedAt`, `closedAt`
- `RequestEvent`
  - `id`, `requestId`, `actorId`, `eventType`, `fromStatus`, `toStatus`, `payload`, `createdAt`
- `RequestComment`
  - `id`, `requestId`, `authorId`, `body`, `createdAt`, `editedAt`
- `RequestLink`
  - `id`, `requestId`, `linkType` (`session|proposal|campaign|pr|commit|doc`), `externalId`, `url`

## API Surface (Proposed)

Projects:

- `GET /api/sentinel/projects`
- `POST /api/sentinel/projects`

Requests:

- `GET /api/sentinel/requests?projectId=...&status=...&type=...&assignee=...&q=...`
- `POST /api/sentinel/requests`
- `GET /api/sentinel/requests/:id`
- `PATCH /api/sentinel/requests/:id`
- `POST /api/sentinel/requests/:id/transition`
- `POST /api/sentinel/requests/:id/comments`
- `POST /api/sentinel/requests/:id/links`

Realtime:

- Extend `/ws/sentinel` with request events:
  - `request.created`
  - `request.updated`
  - `request.transitioned`
  - `request.comment_added`
  - `request.linked`

## UI Plan

### Intake

- Replace current `New Feature` with `New Request` modal.
- Keep AI refine step; output maps to structured request fields.
- First field is project picker (required).

### Tracking Views

- Add new Sentinel tab: `Requests`.
- Subviews:
  - List (default)
  - Board
  - Detail side panel or full page

### UX quality bar

- Fast keyboard navigation
- Dense scanable rows
- Persistent filters/saved views
- Clear SLA risk coloring without noisy animation

## Delivery Phases

1. Phase A (Foundation)

- schema + API for projects/requests/events
- project picker + new request modal
- list view with core filters

2. Phase B (Lifecycle)

- transition engine + audit timeline
- comments + ownership + assignee filters
- websocket live updates

3. Phase C (Sentinel deep integration)

- links to sessions/proposals/campaigns/PRs
- auto timeline updates from Sentinel events
- closure/reopen feedback loop

4. Phase D (Hardening)

- permissions model
- performance pass for large request sets
- export/reporting and reliability tests

## Testing Strategy

Unit tests:

- transition rules and invalid state rejection
- request query filtering/sorting
- permission checks

Component tests:

- project picker behavior (search, recent, required field)
- request list filters and saved views
- request detail timeline rendering

E2E (Playwright):

- create request with project selection and AI refine
- triage -> in progress -> done workflow
- reopen flow and comment thread
- websocket live update reflected in list/detail

Soak:

- high event throughput on request timeline stream
- long-running list view with frequent updates (memory/stability)

## Execution Checklist

- [x] Define request/project schema (in-memory v1) and migration placeholder
- [x] Add server endpoints for projects/requests/events
- [x] Extend sentinel websocket payloads for request events
- [x] Build `New Request` modal with required project picker
- [x] Add `Requests` tab with list view + core filters
- [x] Implement state transition UI + timeline + comments
- [x] Integrate request links with sessions/proposals/campaigns
- [ ] Add notifications and reopen workflow
- [ ] Implement role-based permissions and audit exports
- [ ] Add full test matrix (unit/component/e2e/soak)

## Non-Goals (v1)

- Full external ticket system sync (Jira/Linear/GitHub Issues)
- Cross-workspace multi-tenant governance
- Advanced analytics dashboards beyond core SLA/status reporting
