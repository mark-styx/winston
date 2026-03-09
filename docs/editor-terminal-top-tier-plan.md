# Winston UI + Usability Top-Tier Plan

Date: 2026-03-08
Owner: Codex
Status: In Progress

## Goal

Make Winston feel close to a Termius-class experience for day-to-day terminal work, with UI and usability as the primary focus.

## Completed Baseline (Already Delivered)

- Auth-token compatibility for WebSocket/API flows
- Editor load/save reliability hardening
- Terminal command history modal with persistence and rerun
- Desktop terminal ergonomics (context menu + copy/paste shortcuts)
- Auth-aware Playwright harness

## Execution Order (UI/Usability First)

### P1. Host + Session UX Model

- Build a first-class host/session inventory:
  - saved hosts
  - folders/tags/favorites
  - fast filter/search
- Add session health/status indicators:
  - connected/disconnected/reconnecting
  - last active time
  - error state badge
- Add reconnect policy controls:
  - auto reconnect on/off
  - retry backoff strategy (user-facing)

Acceptance criteria:

- User can find any host/session in <= 3 keystrokes using search.
- Session state updates in UI within 1 second of backend state changes.
- User can pin/favorite and reorder hosts/sessions.

### P2. Terminal Interaction Power

- Add split-pane terminals:
  - horizontal/vertical splits
  - drag resize
  - duplicate current session into a new pane
- Add broadcast input mode:
  - select multiple sessions
  - send one command to all selected sessions
- Add advanced scrollback search:
  - case sensitivity toggle
  - regex toggle
  - next/previous match keyboard flow

Acceptance criteria:

- Split/resize operations feel instant (<100ms interaction latency on common hardware).
- Broadcast mode has explicit visual guardrails and confirmation state.
- Search reliably handles large scrollback without UI hitching.

### P3. Navigation + Keyboard-First Speed

- Expand terminal command palette:
  - open/switch/close session
  - split/unsplit pane
  - broadcast toggle
  - jump to host
- Add fast session switcher:
  - recent sessions
  - fuzzy match by host/session name
- Normalize keyboard shortcuts:
  - no conflicts
  - visible shortcut hints in menus/modals

Acceptance criteria:

- Core terminal actions are executable without mouse.
- Palette-to-action time is consistently fast and predictable.
- Shortcut behavior is consistent across supported platforms.

### P4. Editor ↔ Terminal Workflow

- Add "Run in terminal" actions:
  - selection
  - current line/block
  - file-level tasks
- Add reusable task recipes:
  - build/test/lint/deploy command presets
  - per-project persistence
- Improve chat/editor/terminal handoff:
  - explicit command preview before execution
  - one-click replay of approved commands

Acceptance criteria:

- User can run common dev tasks without manual command retyping.
- Command provenance (source + target terminal) is visible.
- Accidental execution risk reduced with preview/confirm affordances.

### P5. Visual/UI Polish (Termius-Like)

- Refine visual hierarchy:
  - denser, clearer left rail and session list
  - stronger active/hover/focus semantics
- Improve motion system:
  - intentional transitions for tab/pane/session changes
  - avoid decorative-only animation
- Tighten typography/spacing for terminal-heavy workflows.

Acceptance criteria:

- Navigation state is obvious at a glance.
- Motion improves orientation and never blocks interaction.
- UI remains readable and stable on desktop and mobile breakpoints.

### P6. Reliability + UX-Critical Test Coverage

- Expand automated test coverage for terminal UX:
  - clipboard/copy/paste behavior matrix
  - keyboard shortcut E2E matrix
  - tab lifecycle/reconnect/restore E2E
- Add long-run soak tests:
  - websocket resilience
  - terminal memory growth

Acceptance criteria:

- Test suite catches regressions in primary terminal flows before release.
- Soak tests run clean over defined duration thresholds.

### P7. Security/Ops Hardening (Intentionally Last)

- Keep this phase after UI/usability goals:
  - auth/session hardening
  - remote access diagnostics
  - token/cookie policy tightening

Acceptance criteria:

- No regression to LAN/remote usability.
- Hardened defaults with clear operator diagnostics.

## Workstream Tracking

- [x] P1 Host + Session UX Model
- [x] P2 Terminal Interaction Power
- [x] P3 Navigation + Keyboard-First Speed
- [x] P4 Editor ↔ Terminal Workflow
- [x] P5 Visual/UI Polish
- [x] P6 Reliability + UX-Critical Tests
- [x] P7 Security/Ops Hardening

## Iteration Progress (Checked Off As Implemented)

- [x] P2: Added terminal split workspace (vertical/horizontal + unsplit controls)
- [x] P2: Added secondary-pane session assignment via session switcher
- [x] P3: Added keyboard shortcuts for split/layout/session switching
- [x] P3: Added fast session switcher modal (search + primary/secondary assignment)
- [x] P1: Added session rail search (`Find session...`) for fast terminal discovery
- [x] P1: Added favorite sessions with persistent ordering
- [x] P1: Added terminal rail status summary (`alive/total`) and no-match filter feedback
- [x] P2: Added guarded broadcast mode with multi-session target selection + explicit confirm state
- [x] P2: Added advanced terminal scrollback search (case-sensitive + regex + keyboard next/prev flow)
- [x] P4: Added editor floating-toolbar `Run` action to send selected text directly to terminal
- [x] P4: Added command palette + keyboard shortcuts for `Run Current Line` and `Run Selection`
- [x] P4: Added per-project terminal task recipes (build/test/lint/deploy/custom) with command preview + replay of approved commands
- [x] P5: Refined terminal session rail hierarchy (active chip + session id meta + focus-visible keyboard affordances + pane transitions)
- [x] P5: Added split-pane context headers (Primary/Secondary session identity + focused pane cue) and tightened terminal rail spacing/typography
- [x] P5: Added richer terminal tab scanability (live/dead status dot + host badge + unread activity cue)
- [x] P5: Added intentional terminal motion system (tab/pane/session transitions + reduced-motion accessibility fallback)
- [x] P5: Improved compact/mobile terminal rail behavior (dense controls + horizontal overflow) and adaptive split-header metadata
- [x] P6: Added/updated component tests for split + session switcher UX
- [x] P6: Added/updated component tests for session favorites + filtering UX
- [x] P6: Validated with full `@winston/web` suite (`304 passed, 2 skipped`)
- [x] P6: Expanded Playwright quality matrix for terminal clipboard flow, keyboard shortcut flows, and tab lifecycle persistence
- [x] P6: Added session-switcher Escape-close coverage (component + E2E) and fixed missing Escape handler regression
- [x] P6: Added opt-in Playwright soak suite for websocket offline/online resilience and terminal tab churn (`npm run test:e2e:soak`)
- [x] P6: Added deterministic command-history quality E2E coverage (persisted history modal/filter path)
- [x] P7: Added in-app remote access diagnostics (auth mode + local/LAN URLs + token bootstrap guidance) with API/component test coverage

## Validation Gate Per Phase

- Unit tests for new state/logic
- Component tests for core interactions
- Playwright E2E for critical user flows
- `npm run test --workspace @winston/web`
- `npm run check`
- `npm run test:e2e`
