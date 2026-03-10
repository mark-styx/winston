# Active Campaign Dashboard Plan

Date: 2026-03-09
Owner: Codex
Status: In Progress

## Goal

Make the Sentinel dashboard meaningfully better for users running active campaigns:

- see what needs attention immediately
- understand progress without opening every campaign
- jump from campaign state to the exact blocking artifact
- act on campaigns quickly and safely

## Current Baseline

Existing campaign UI:

- `packages/web/src/components/sentinel/Dashboard.tsx`
- `packages/web/src/components/sentinel/CampaignList.tsx`
- `packages/web/src/components/sentinel/CampaignDetail.tsx`
- `packages/web/src/components/sentinel/CampaignWizard.tsx`

Existing backend surface:

- `GET /api/sentinel/campaigns`
- `GET /api/sentinel/campaigns/:id`
- `POST /api/sentinel/campaigns`
- `POST /api/sentinel/campaigns/:id/pause`
- `POST /api/sentinel/campaigns/:id/resume`
- `POST /api/sentinel/campaigns/:id/stop`
- realtime campaign list refresh over `/ws/sentinel`

## Current Problems

### P0. Active campaigns are not first-class

- The main dashboard only shows an `Active Campaigns` count.
- Users must switch tabs before they can see any campaign state.
- There is no "attention queue" for stuck, failed, paused, or over-budget campaigns.

### P1. Campaign list is too shallow for active operations

- No search, filter, or sort.
- No grouping by risk, owner, or execution mode.
- No quick read on budget burn, recent activity, or likely blockers.
- History and active work share the same visual weight.

### P2. Expanded detail is not operationally useful enough

- Detail loads once on expand and can go stale.
- No event timeline for campaign progress.
- No direct links to sessions, proposals, requests, or PRs.
- No "current step" summary for iterative or distributed work.

### P3. Status is visible, but intent is not

- Users can see `running` or `planning`, but not why progress is stalled.
- There is no explicit surfacing of failed features, blocked work, or dependency bottlenecks.
- There is no ETA or last activity indicator.

### P4. Controls are narrow

- Only per-card `pause`, `resume`, and `stop`.
- No bulk actions.
- No confirmation or guardrails for destructive actions beyond button placement.
- No quick path from dashboard to campaign creation tuned for active work.

### P5. Test coverage is thin in the campaign area

- There are tests for the provider and some Sentinel flows.
- There are no focused tests for `CampaignList`, `CampaignDetail`, or dashboard-level active campaign behavior.
- There is no browser test covering campaign monitoring and action flows.

## Product Direction

The dashboard should become an operations surface, not just a reporting tab.

North star:

- top of dashboard answers "what is running, what is blocked, what needs me now"
- active campaign rows expose enough signal to avoid drilling in for routine checks
- drill-in view behaves like a mission panel with timeline, artifacts, and recommended actions

## Delivery Plan

### Phase 1. Make active campaigns visible from the overview

Deliver:

- Replace the single `Active Campaigns` stat with an `Active Campaigns` strip on the overview.
- Add a compact `Needs Attention` panel above the fold.
- Show the top 3-5 active campaigns by urgency:
  - blocked or failed work first
  - paused next
  - over-budget risk next
  - otherwise most recently updated
- Add one-click navigation into the full campaigns view with preserved filter state.

Can ship with current API:

- status
- mode
- completed/failed counts
- total cost
- budget
- updatedAt

Acceptance criteria:

- A user can identify the most urgent active campaign from the overview in one screen.
- A blocked or failed campaign appears before healthy running campaigns.
- Opening the campaigns tab preserves the attention filter from overview.

### Phase 2. Turn the campaigns tab into an active operations view

Deliver:

- Split the tab into `Active` and `History` with `Active` as the default.
- Add search, status filters, mode filters, and sort controls.
- Add saved views:
  - `Needs attention`
  - `Running healthy`
  - `Paused`
  - `Completed recently`
- Add denser campaign cards with:
  - last updated
  - budget burn percentage
  - failed feature count
  - active mode badge
  - quick health label

UI rules:

- active work gets dominant placement and larger cards
- history collapses by default
- risky cards use stronger contrast than neutral cards

Acceptance criteria:

- A user can find a specific active campaign in two interactions or less.
- Healthy and unhealthy campaigns are visually distinct without reading every field.
- History does not push active work below the fold on common laptop sizes.

### Phase 3. Add operational drill-in for active campaigns

Deliver:

- [x] Upgrade expanded detail into a two-column mission panel.
- [x] Add a campaign summary rail:
  - current status
  - cost vs budget
  - current iteration or batch
  - last activity time
  - execution mode
- [x] Add a timeline/feed section:
  - started
  - feature started/completed/failed
  - live session phase activity when available
  - live SSE campaign events when the gateway emits campaign-linked payloads
- [ ] Add complete batch/node/pause-resume coverage once gateway payloads are consistently structured
- [x] Add linked artifacts:
  - sessions
  - PRs
- [ ] Add proposal/request links when backend relationships exist
- [x] Add a focused work list:
  - running now
  - failed recently
  - waiting on dependencies

Backend additions likely required:

- event/timeline endpoint or richer websocket event payloads
- campaign artifact link data
- current active feature/work item
- last activity timestamp computed server-side

Acceptance criteria:

- A user can explain why a campaign is stuck without leaving the campaign panel.
- A user can jump from campaign detail to the underlying session, proposal, or PR in one click.
- Timeline updates in near real-time while a campaign is active.

### Phase 4. Add action safety and fast-path controls

Deliver:

- [x] Add guarded controls for stop and bulk operations.
- [x] Add bulk actions for multi-select:
  - pause selected
  - resume selected
  - stop selected
- Add recommended next actions per campaign:
  - review failed feature
  - inspect session
  - resume paused work
  - create follow-up request
- [x] Add optimistic pause/resume UI with rollback on failed actions.
- [x] Extend the same guardrail pattern to stop and future bulk actions.

Backend additions likely required:

- optional batch campaign action endpoints to replace the current client fan-out
- optional campaign-level recommendation hints

Acceptance criteria:

- Users can operate on multiple campaigns without repetitive card-by-card clicks.
- Stop actions require explicit confirmation.
- Failed action attempts restore UI state and show a clear error.

### Phase 5. Improve campaign setup so active dashboards start cleaner

Deliver:

- Tighten the campaign wizard around project context and execution intent.
- Require clearer north-star inputs for campaign purpose and constraints.
- Show a preview summary before launch:
  - mode
  - budget
  - cluster usage
  - expected execution shape
- After creation, route directly into the new campaign detail view.

Why this matters:

- weak setup produces weak active-state telemetry
- the dashboard is only as good as the campaign metadata it receives

Acceptance criteria:

- New campaigns land in the dashboard with enough metadata to judge health quickly.
- Users can verify the launch configuration before execution begins.

### Phase 6. Harden with real tests

Deliver:

- Add component tests for:
  - overview active campaign strip
  - campaign filters and sorting
  - campaign card health states
  - detail panel loading, success, error, and refresh behavior
- Extend provider tests for:
  - realtime campaign updates
  - campaign attention ordering
  - event-to-detail synchronization
- Add Playwright coverage for:
  - [x] viewing active campaigns from dashboard
  - [x] filtering to needs-attention campaigns
  - [x] pausing and resuming a campaign
  - [x] guarded bulk stop actions
  - [x] drill-in from campaign to linked artifact
- [x] Harden real-server browser navigation against transient local restarts during suite startup/retry.

Acceptance criteria:

- Campaign dashboard regressions fail fast in CI.
- The main active campaign user journeys are covered in browser tests.

## Backend Work Needed

### Can ship immediately with current APIs

- overview active campaign strip
- active/history split
- search/filter/sort on the client
- budget burn and health labels from existing fields
- better empty states and layout

### Requires backend expansion

- campaign event timeline
- linked sessions/proposals/requests per campaign
- current active feature/work item summary
- derived health fields:
  - blocked reason
  - last activity
  - budget risk
  - eta/confidence
- true batch campaign action endpoints

## Recommended Order

1. Phase 1: overview visibility
2. Phase 2: active operations tab
3. Phase 6a: component tests for new UI
4. Phase 3: operational drill-in
5. Phase 4: safer controls and batch actions
6. Phase 5: wizard cleanup
7. Phase 6b: Playwright end-to-end coverage

## First Implementation Slice

Smallest high-value slice:

- [x] add overview active campaign strip
- [x] add needs-attention ordering
- [x] split campaigns tab into active/history
- [x] add search/filter/sort
- [x] add health labels and budget burn
- [x] add unit tests for ordering and filtering

This improves the day-to-day operator experience without waiting on new backend endpoints.
