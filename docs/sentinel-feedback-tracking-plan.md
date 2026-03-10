# Sentinel Project Feedback + Feature Tracking Plan

Date: 2026-03-09
Owner: Codex
Status: In Progress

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

- Intake still needs to feel safe and obvious for non-technical users.
- Screenshot evidence was not first-class in the request model.
- Screenshot parsing still degrades on non-macOS hosts without a local OCR path.
- Deeper lifecycle metadata such as milestones, due dates, and per-request notifications are still missing.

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

Delivered in Winston:

- Searchable project picker with inline project creation
- Plain-language request type cards for `feedback`, `bug`, and `feature`
- Intake-first modal copy aimed at non-technical users
- Screenshot/file upload with preview before submission
- Best-effort screenshot analysis endpoint that can suggest title/type/impact area and extract visible text
- OCR fallback on macOS when the configured LLM cannot accept image input, with text-only summarization when possible
- Request attachment persistence so uploaded evidence survives after submission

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

Delivered in Winston:

- Requests now track watcher lists so reporters automatically follow their own requests and triagers can opt in to updates
- Requests now expose lightweight `next action` metadata (`team`, `reporter`, or clear) for reply routing
- Request summaries now carry latest activity actor/summary so status changes and replies are visible from the list view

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

Delivered in Winston:

- Request detail now shows screenshot/file evidence separately from linked artifacts
- Screenshot analysis summaries and extracted text render inline in the detail view
- Request evidence now labels screenshot analysis strength (`Vision parsed`, `OCR summary`, `OCR only`)
- Cached analysis reuse is visible in the evidence UI so operators can tell when Winston reused prior screenshot parsing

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
- [x] Redesign intake for non-technical users with guided request type selection
- [x] Add request attachments for screenshots/files
- [x] Add best-effort screenshot parsing and evidence rendering in request detail
- [x] Add `Requests` tab with list view + core filters
- [x] Implement state transition UI + timeline + comments
- [x] Integrate request links with sessions/proposals/campaigns
- [x] Add notifications and reopen workflow
- [x] Implement role-based permissions and audit exports
- [x] Add full test matrix (unit/component/e2e/soak)

## Current Follow-Ups

- [x] Reuse intake screenshot analysis on attachment upload so already-analyzed screenshots are persisted without a second model call.
- [x] Add drag/drop and clipboard-paste screenshot capture directly in the intake form.
- [x] Add board view and reporter-friendly saved views (`Needs triage`, `Waiting on reply`, `Recently shipped`).
- [x] Move screenshot analysis to a background job with attachment-level status so large uploads do not block request creation.
- [x] Add attachment-level caching so identical screenshots do not trigger repeated analysis work.
- Add richer multimodal prompting or OCR fallback for models that do not support vision natively.

## Non-Goals (v1)

- Full external ticket system sync (Jira/Linear/GitHub Issues)
- Cross-workspace multi-tenant governance
- Advanced analytics dashboards beyond core SLA/status reporting
