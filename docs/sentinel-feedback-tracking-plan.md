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
- Screenshot parsing still degrades on non-macOS hosts without a local OCR path.
- Request workspace still lacks a simpler reporter-only portal for non-technical users.
- Request-to-work linkage needs deeper execution context, not just milestone badges.
- Duplicate detection and impact aggregation are present, but merge/link ergonomics can still improve.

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

Delivered in Winston:

- Actor-scoped request notifications are now persisted for watcher-relevant updates:
  - status changes
  - comments
  - next-action flips
  - linked work
- The Requests workspace now includes an in-app notification feed with unread counts, unread/all filtering, and mark-read actions
- Notification copy is now plain-language enough for reporter use instead of raw Sentinel event names
- Digest summaries now roll watcher updates into a daily/weekly summary model with:
  - cadence preference (`off`, `daily`, `weekly`)
  - reviewed checkpoint tracking
  - changed-request counts and reporter/blocker rollups
  - request-level digest entries in both the Requests workspace and the Sentinel dashboard overview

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

## Next Priority Roadmap

This is the recommended order for the next set of improvements. The sequence is chosen to maximize usefulness for non-technical reporters first, then triage efficiency, then planning signal.

### R1. Reporter Visibility

Problem:

- Reporters can submit requests and technically watch them, but they still need to open the workspace to understand what changed.

Deliver:

- In-app notification feed for:
  - status changes
  - new comments
  - next-action flips
  - linked shipped work
- Lightweight digest model:
  - per-project daily summary
  - unread count in the requests workspace
- Plain-language activity copy:
  - "Needs your reply"
  - "Planned for work"
  - "Shipped in linked campaign"

Acceptance criteria:

- A watcher can identify all changed requests since last visit in one view.
- Terminal states and reporter-reply-needed states create a visible notification event.
- Notification copy avoids internal Sentinel jargon.

Dependencies:

- Existing watcher and latest-activity metadata
- Request event stream already in place

Delivered in Winston:

- Actor-scoped request notifications are now persisted for watcher-relevant updates:
  - status changes
  - comments
  - next-action flips
  - linked work
- The Requests workspace now includes an in-app notification feed with unread counts, unread/all filtering, and mark-read actions
- Notification copy is now plain-language enough for reporter use instead of raw Sentinel event names
- Sentinel dashboard overview now includes a request inbox so watcher notifications are visible outside the dedicated Requests workspace
- Requests tab navigation now surfaces unread notification count directly in the main Sentinel shell

### R2. Shareable Triage Views

Problem:

- Operators can filter and board-sort requests, but those views are ephemeral and cannot be linked to another person.

Deliver:

- URL-restorable request workspace state for:
  - project
  - saved view
  - layout (`list` or `board`)
  - search query
  - filters
  - selected request
- Stable load behavior when opening a shared link directly
- Copy-link action from the request workspace

Acceptance criteria:

- A copied URL restores the same workspace state after reload.
- Shared links open to the same selected project and request when data exists.
- Invalid URL state degrades safely to a default workspace instead of breaking the UI.

Dependencies:

- Current request view helper and saved view model

Delivered in Winston:

- Requests workspace state now restores from the URL for:
  - project
  - saved view
  - layout
  - search query
  - type/status/priority filters
  - selected request
- Browser history navigation now reapplies shared workspace state safely instead of leaving stale in-memory filters behind
- Requests workspace now includes a `Copy view link` action with clipboard fallback behavior

### R3. Request-to-Work Tracking

Problem:

- Requests can already link to Sentinel objects, but the system still reads like a raw backlog instead of a progress tracker.

Deliver:

- Plain-language progress rail in request detail:
  - received
  - triaged
  - planned
  - in execution
  - shipped
- Summary badges in list and board cards:
  - `Campaign running`
  - `PR open`
  - `Shipped`
- Request timeline entries for linked execution milestones
- Optional "Create campaign from request" shortcut where it makes sense

Acceptance criteria:

- A non-technical user can answer "did this turn into work?" without parsing internal IDs.
- Linked execution artifacts update visible request progress in near real time.

Dependencies:

- Existing request link model
- Existing Sentinel campaign/session/proposal event wiring

Delivered in Winston:

- Request list and board cards now promote linked work with plain-language execution badges instead of only raw status pills
- Request detail now includes a reporter-facing progress rail from `Received` through `Shipped`
- Linked work now renders as execution milestones ahead of the raw request timeline so non-technical users can answer whether the request turned into work
- Request payloads now carry lightweight link data directly so progress state does not require per-row browser fan-out

### R4. Duplicate + Impact Signals

Problem:

- As request volume grows, the board will degrade into repeated asks with weak prioritization signal.

Deliver:

- Similar-request suggestions during intake
- Merge or link-as-duplicate flow
- Impact fields:
  - affected users/customers
  - blocking vs non-blocking
  - account or team affected
- Aggregate duplicate count on canonical request

Acceptance criteria:

- Intake warns when a similar open request already exists.
- Operators can preserve duplicate demand without keeping duplicate execution records.
- Canonical requests expose aggregate impact clearly enough for prioritization.

Dependencies:

- Stable request search and request IDs
- Better request detail and board presentation from R2 and R3

Delivered in Winston:

- Request intake now captures concrete impact metadata: affected users, blocking flag, and affected team/account/workflow
- Intake warns on likely duplicate open requests in the same project before submission
- Requests can now be linked to a canonical request as duplicates without losing the incoming report
- Canonical requests now expose rolled-up duplicate count, aggregate affected users, and aggregate blocking reports in list/detail views

### R5. Public-Facing Updates

Problem:

- Internal comments and operator workflow are improving, but reporter communication is still too implicit.

Deliver:

- Distinguish internal notes from reporter-visible updates
- Add plain-language status updates from triagers
- Add a closure confirmation prompt:
  - solved
  - partially solved
  - not solved
- Reopen path that preserves prior closure context

Acceptance criteria:

- Reporters can follow progress without reading internal operator notes.
- A request can be reopened without losing the prior shipped/closed record.

Dependencies:

- R1 notification surface
- Existing comment and reopen model

Delivered in Winston:

- Request comments now distinguish `internal notes` from reporter-visible `updates`
- Request detail separates `Reporter updates` and `Internal notes` so progress communication is explicit
- Closed requests now support structured closure feedback:
  - solved
  - partially solved
  - not solved
- Partial or failed closure feedback reopens the request to triage without losing prior closure metadata
- Reopened requests preserve and display prior closure context:
  - last closed status
  - last closed by
  - last reopened by
  - reopen reason

### R6. Triage Intelligence

Problem:

- Better workflow alone will not keep operator cost low once request volume rises.

Deliver:

- AI-assisted severity and area suggestion
- Missing-information detection
- Theme clustering across requests
- Aging and SLA risk surfacing in list and board views

Acceptance criteria:

- Triage assistant suggestions are advisory, not automatic.
- Operators can identify stale or risky requests without manual sorting.

Dependencies:

- Better impact metadata from R4
- Stable workspace filters from R2

Delivered so far:

- Added deterministic triage analysis to request payloads so suggestions are testable and available in list/detail without extra fetches
- Added advisory suggested priority and impact-area recommendations with explicit confidence, rationale, and one-click apply actions in request detail
- Added missing-information detection for thin descriptions, missing repro context, weak impact signal, and missing screenshot evidence
- Added risk flags for stale new requests, aging triage, blocked items, waiting-on-reporter gaps, multi-blocking reports, and closure confirmation lag
- Added theme clustering across the current request workspace plus visible risk/detail badges in list and board cards
- Added risk-focused saved views (`Aging triage`, `Blocked too long`, `High risk`, `Awaiting reporter`) with URL-restorable filtering for faster triage sweeps
- Added queue-oriented bulk actions in the request workspace so operators can select visible requests and move them across triage/follow-up states without opening each item individually

Planned next slice: Optional LLM refinement

Problem:

- The current triage assistant is reliable and cheap, but it is still bounded by keyword and rule-based inference.
- Operators will eventually want better phrasing, richer missing-info prompts, and smarter duplicate/theme interpretation without giving the model authority to mutate request state on its own.

Design principles:

- Deterministic analysis remains the baseline and always runs first.
- LLM output is advisory only and never writes priority, impact area, status, or ownership automatically.
- If the model is unavailable, slow, or low-confidence, the UI falls back cleanly to deterministic triage with no degraded core workflow.
- Refinement should be explainable: operators need to see what the model suggested, why, and whether it conflicts with the deterministic result.

Phase 1. Data model and backend seam

Deliver:

- Extend triage payloads with an optional `llmRefinement` block:
  - `status`: `idle | pending | complete | failed`
  - `generatedAt`
  - `summary`
  - `suggestedPriority`
  - `suggestedImpactArea`
  - `missingInformation`
  - `themes`
  - `duplicateHints`
  - `rationale`
  - `confidence`
  - `warnings`
- Keep the current deterministic `triage` object untouched and authoritative for baseline rendering.
- Add a server helper such as `refineRequestTriageWithLlm(...)` that accepts:
  - canonical request fields
  - attachment analysis summaries/extracted text
  - deterministic triage output
  - a bounded list of nearby requests for duplicate/theme context

Acceptance criteria:

- Existing request list/detail UI works without any LLM config.
- The server can return a request with deterministic triage only, or deterministic triage plus refinement metadata, without changing consumers.

Phase 2. Prompting and safety contract

Deliver:

- Prompt the model to refine only these advisory outputs:
  - better natural-language summary
  - improved missing-info prompts
  - theme labels
  - duplicate candidates
  - confidence + rationale
- Explicitly forbid the model from inventing execution state, approvals, linked work, or user impact not present in the request context.
- Include deterministic triage output in the prompt as the baseline the model may refine or disagree with.
- Normalize model output through strict schema validation before returning it to the UI.

Acceptance criteria:

- Invalid or partial model output is discarded safely.
- The final response shape is schema-validated and bounded in size.

Phase 3. Execution model

Deliver:

- Run refinement asynchronously after request create/update, similar to screenshot analysis:
  - `pending` immediately after mutating the request
  - `complete` when the model returns valid output
  - `failed` with a small operator-visible reason when refinement cannot be produced
- Recompute refinement when these inputs change:
  - title
  - description
  - reproducibility
  - impact metadata
  - duplicate linkage
  - screenshot analysis completion
- Cache refinement per request fingerprint so repeated reads do not keep calling the model.

Acceptance criteria:

- Request creation and edits are never blocked on model latency.
- No repeated refinement call happens when the request fingerprint is unchanged.

Phase 4. UI presentation

Deliver:

- Add an `LLM refinement` panel under the existing triage assistant in request detail.
- Show side-by-side comparison:
  - deterministic suggestion
  - LLM refinement
  - `matches baseline` or `differs from baseline`
- Provide one-click apply actions only on the final normalized refinement fields, not raw model text.
- Surface duplicate hints and refined missing-info prompts in language suitable for operators and reporters.
- Add a small badge in list/detail when refinement is available, pending, or failed.

Acceptance criteria:

- Operators can tell in one glance whether the model agrees with the rules or is proposing a different interpretation.
- Applying a suggestion still uses the existing explicit mutation controls.

Phase 5. Rollout and controls

Deliver:

- Gate refinement behind config so Winston can run with:
  - deterministic only
  - deterministic + manual refinement refresh
  - deterministic + background refinement
- Add lightweight telemetry:
  - refinement success/failure count
  - latency bucket
  - apply-rate of refined suggestions
  - disagreement rate versus deterministic suggestions

Acceptance criteria:

- Operators can disable refinement without affecting baseline triage.
- We can measure whether refinement is improving triage quality instead of just adding cost.

Testing strategy for this slice:

- Unit:
  - schema validation and normalization of model output
  - merge logic between deterministic triage and refinement payload
  - fingerprint/cache invalidation rules
- Server:
  - request create/update returns `pending` refinement when enabled
  - background completion populates refinement
  - failed refinement preserves deterministic triage
  - disabled config path never calls the model
- Component:
  - detail panel renders deterministic-only, pending, complete, and failed refinement states
  - apply actions use the existing request mutation paths
  - differing suggestions are clearly labeled
- E2E:
  - create a request, observe pending refinement, then completed refinement
  - apply a refined suggestion and verify the request updates

Recommended implementation order:

1. Add the backend refinement types and config gate.
2. Add async refinement generation plus fingerprint caching.
3. Expose refinement state in request payloads and detail UI.
4. Add duplicate/theme refinement once the basic advisory loop is stable.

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
- [x] Add OCR fallback for models that do not support vision natively.
- [x] Add in-app notification feed and unread state for watchers.
- [x] Surface request notifications in the main Sentinel dashboard outside the Requests workspace.
- [x] Add digest summaries with cadence preferences and reviewed checkpoints for watchers.
- [x] Add URL-restorable request workspace views and copy-link support.
- [x] Promote request-to-work progress in list/detail views with plain-language execution states.
- [x] Add duplicate detection and impact aggregation during intake and triage.
- [x] Add bulk queue actions for stale triage and follow-up sweeps.
- [x] Add async LLM triage refinement with request fingerprint caching and safe fallback to deterministic triage.
- [x] Surface LLM refinement state and apply controls in the request detail workspace.
- [x] Add manual refinement refresh controls, compact list/board badges, and workspace telemetry for success, failure, disagreement, apply rate, and latency buckets.

## Non-Goals (v1)

- Full external ticket system sync (Jira/Linear/GitHub Issues)
- Cross-workspace multi-tenant governance
- Advanced analytics dashboards beyond core SLA/status reporting
