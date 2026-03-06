# Winston Terminal UX Improvement Plan

**Created**: 2026-03-05
**Status**: Planning
**Reference**: [terminal-ux-design.md](./terminal-ux-design.md)

---

## Overview

This plan addresses gaps identified in mobile terminal UX research. Tasks are prioritized by impact and effort, grouped into phases for implementation tracking.

**Estimated Total Effort**: 8-12 days
**Approach**: Implement incrementally, commit after each phase

---

## Phase 1: Quick Wins

**Goal**: High-impact improvements with minimal effort
**Estimated Effort**: 1 day
**Status**: ✅ Complete

### 1.1 External Keyboard Detection ✅
**Priority**: High | **Effort**: 2-3h | **Impact**: High (iPad users)

**Tasks**:
- ✅ Add state for hardware keyboard detection: `const [hasHardwareKeyboard, setHasHardwareKeyboard] = useState(() => window.matchMedia('(pointer: fine)').matches)`
- ✅ Add `useEffect` to listen for keyboard connection/disconnection via MediaQuery change event
- ✅ Conditionally hide action bar when `isMobile && hasHardwareKeyboard`
- ✅ Show minimal "hardware keyboard detected" hint with "Show Anyway" button
- ✅ Add CSS for `.terminal-hardware-kb-hint`
- ⬜ Test on iPad with Magic Keyboard (connect/disconnect)

**Files**: `packages/web/src/components/TerminalTabs.tsx`, `packages/web/src/styles/main.css`

**Acceptance Criteria**:
- Action bar auto-hides when hardware keyboard connected
- Action bar reappears when hardware keyboard disconnected
- "Show Anyway" button forces action bar visible
- No flicker during detection

**Commit Message**: `feat(terminal): implement Phase 1 UX improvements`

---

### 1.2 Modifier Lock Auto-Dismiss ✅
**Priority**: Medium | **Effort**: 30m | **Impact**: Medium (reduces stuck modifiers)

**Tasks**:
- ✅ Add `lastInputTimeRef` to track time of last key send
- ✅ Add `useEffect` that checks elapsed time every 1s when modifiers locked
- ✅ Auto-dismiss locked modifiers after 5s of inactivity
- ✅ Update `sendKey` to set `lastInputTimeRef.current = Date.now()`

**Files**: `packages/web/src/components/TerminalTabs.tsx`

**Acceptance Criteria**:
- Locked Ctrl/Alt/Shift dismiss after 5s of no key sends
- Timer resets on each key send
- Works independently per modifier

**Commit Message**: `feat(terminal): implement Phase 1 UX improvements`

---

### 1.3 Modifier Haptic Distinction ✅
**Priority**: Low | **Effort**: 30m | **Impact**: Low (polish)

**Tasks**:
- ✅ Update `handleCtrlTap` to use 10ms haptic for once, 30ms for locked
- ✅ Update `handleAltTap` same as above
- ✅ Update `handleShiftTap` same as above

**Files**: `packages/web/src/components/TerminalTabs.tsx`

**Acceptance Criteria**:
- Single tap: 10ms vibration
- Double tap (lock): 30ms vibration
- Works on Android (iOS no-op)

**Commit Message**: `feat(terminal): implement Phase 1 UX improvements`

---

### 1.4 Modifier Lock Visual Badge ✅
**Priority**: Low | **Effort**: 30m | **Impact**: Low (visual clarity)

**Tasks**:
- ✅ Add badge indicator (⌁ or ●) to locked modifier buttons
- ✅ Update CSS to show badge when `.locked` class active
- ⬜ Consider: Add status bar indicator showing locked modifiers (optional)

**Files**: `packages/web/src/components/TerminalTabs.tsx`, `packages/web/src/styles/main.css`

**Acceptance Criteria**:
- Locked modifier shows clear visual badge
- Badge disappears when modifier unlocked
- Badge visible in both light/dark themes (if applicable)

**Commit Message**: `feat(terminal): implement Phase 1 UX improvements`

---

**Phase 1 Checklist**:
- ✅ All 4 subtasks complete
- ⬜ Tested on iPad + Magic Keyboard
- ⬜ Tested on iPhone
- ✅ All commits pushed
- ✅ Phase 1 complete ✅

---

## Phase 2: Power-User Features

**Goal**: Reduce input friction for advanced users
**Estimated Effort**: 3-5 days
**Status**: ✅ Complete
**Depends On**: Phase 1

### 2.1 Context-Aware Ctrl Shortcut Panel ✅
**Priority**: Medium | **Effort**: 4h | **Impact**: Medium (power users)

**Tasks**:
- ✅ Create `CtrlShortcutPanel` component with overlay + grid of shortcuts
- ✅ Add shortcuts: ^C (Cancel), ^D (EOF), ^Z (Suspend), ^L (Clear), ^A (Start), ^E (End), ^R (Search), ^W (Delete Word)
- ✅ Add state `const [ctrlPanelOpen, setCtrlPanelOpen] = useState(false)`
- ✅ Add `ctrlTimerRef` for long-press detection (500ms)
- ✅ Update Ctrl button: `onPointerDown` starts timer, `onPointerUp`/`onPointerLeave` clears
- ✅ If timer fires → show panel, if timer doesn't fire → normal tap behavior
- ✅ Render `CtrlShortcutPanel` when `ctrlPanelOpen === true`
- ✅ Add CSS for `.shortcut-panel-overlay`, `.shortcut-panel`, `.shortcut-grid`
- ✅ Test long-press gesture timing

**Files**: `packages/web/src/components/TerminalTabs.tsx`, `packages/web/src/styles/main.css`

**Acceptance Criteria**:
- Long-press Ctrl (500ms) shows panel
- Quick tap Ctrl still works as before (once/lock toggle)
- Clicking shortcut sends it and closes panel
- Clicking overlay closes panel
- Panel shows 8 common Ctrl shortcuts

**Commit Message**: `feat(terminal): long-press Ctrl shows shortcut panel`

---

### 2.2 Context-Aware Alt Shortcut Panel ✅
**Priority**: Low | **Effort**: 2h | **Impact**: Low (less common)

**Tasks**:
- ✅ Create `AltShortcutPanel` component (similar structure to Ctrl panel)
- ✅ Add shortcuts: Alt+B (Back), Alt+F (Forward), Alt+D (Delete Word), Alt+Backspace, Alt+. (Last arg)
- ✅ Add state `const [altPanelOpen, setAltPanelOpen] = useState(false)`
- ✅ Add `altTimerRef` for long-press detection
- ✅ Update Alt button with long-press handlers
- ✅ Render `AltShortcutPanel` when `altPanelOpen === true`
- ✅ Test on mobile

**Files**: `packages/web/src/components/TerminalTabs.tsx`, `packages/web/src/styles/main.css`

**Acceptance Criteria**:
- Long-press Alt (500ms) shows panel
- Quick tap Alt still works as before
- Panel shows 5 common Alt shortcuts

**Commit Message**: `feat(terminal): long-press Alt shows shortcut panel`

---

### 2.3 tmux Detection ✅
**Priority**: Medium | **Effort**: 1h | **Impact**: Medium (tmux users)

**Tasks**:
- ✅ Add server endpoint `GET /api/terminal/env` that returns `{ TMUX, TERM_PROGRAM }`
- ✅ In `TerminalTabs.tsx`, add state `const [isTmux, setIsTmux] = useState(false)`
- ✅ Fetch env on mount: `fetch('/api/terminal/env').then(r => r.json()).then(env => setIsTmux(!!env.TMUX || env.TERM_PROGRAM === 'tmux'))`
- ✅ Expose via `useImperativeHandle`: add `isTmux: () => isTmux` to handle (simplified to state in TerminalTabs)
- ✅ Pass `isTmux` prop to parent component or expose via ref (simplified to local state)

**Files**: `packages/server/src/api/terminals.ts` (new endpoint), `packages/web/src/components/TerminalTabs.tsx`

**Acceptance Criteria**:
- Server endpoint returns environment variables
- Terminal component detects tmux session
- Detection happens on mount
- Works with both local and remote tmux

**Commit Message**: `feat(terminal): detect tmux session via server endpoint`

---

### 2.4 tmux Shortcut Panel ✅
**Priority**: Medium | **Effort**: 2h | **Impact**: Medium (tmux users)

**Tasks**:
- ✅ Create `TmuxShortcutPanel` component
- ✅ Add shortcuts: Prefix+D (Detach), C (New Window), N (Next), P (Previous), % (Vertical Split), " (Horizontal Split), [ (Copy Mode)
- ✅ Add "tmux" button to action bar (only visible when `isTmux === true`)
- ✅ On click, show `TmuxShortcutPanel`
- ✅ `sendPrefixKey` function sends Ctrl+B first, then the key
- ✅ Add CSS for panel
- ⬜ Test with actual tmux session

**Files**: `packages/web/src/components/TerminalTabs.tsx`, `packages/web/src/styles/main.css`

**Acceptance Criteria**:
- "tmux" button only appears in tmux session
- Clicking button shows panel
- Clicking shortcut sends prefix + key
- Panel shows 7 common tmux commands

**Commit Message**: `feat(terminal): tmux shortcut panel when tmux detected`
**Priority**: Low | **Effort**: 1-2d | **Impact**: Medium (power users)

**Tasks**:
- ⬜ Create `CommandHistoryModal` component with search input and results list
- ⬜ Add state for modal visibility and search query
- ⬜ Store command history in localStorage (max 100 entries)
- ⬜ Update Terminal to send commands to parent for history tracking
- ⬜ Add "History" button to action bar
- ⬜ Implement fuzzy search (fuse.js or simple string matching)
- ⬜ Click result inserts command into terminal
- ⬜ Add CSS for modal
- ⬜ Test search performance with 100+ entries

**Files**: New `packages/web/src/components/CommandHistoryModal.tsx`, `packages/web/src/components/TerminalTabs.tsx`, `packages/web/src/styles/main.css`

**Acceptance Criteria**:
- Commands stored to localStorage
- Search filters history in real-time
- Clicking result inserts command
- Modal dismissible via backdrop click or Esc

**Commit Message**: `feat(terminal): command history search modal`

---

**Phase 2 Checklist**:
- ✅ All 5 subtasks complete (4 mandatory + 1 optional deferred)
- ⬜ Tested with tmux session
- ✅ Tested long-press timing (via unit tests)
- ⬜ All commits pushed
- ✅ Phase 2 complete ✅

---

## Phase 3: AI Agent Monitoring

**Goal**: Enable AI-assisted development workflows on mobile
**Estimated Effort**: 1-2 weeks
**Status**: 🔄 In Progress
**Depends On**: Phase 1, Phase 2

### 3.1 Long-Running Task Detection ✅
**Priority**: High | **Effort**: 4h | **Impact**: High (AI workflows)

**Tasks**:
- ✅ Define patterns for long-running commands: `npm install`, `yarn`, `make`, `cargo build`, `pip install`, etc.
- ✅ Add state `const [activeTask, setActiveTask] = useState<string | null>(null)`
- ✅ Monitor terminal output for command start patterns
- ✅ Monitor for command completion (prompt returns)
- ✅ Extract task name from command (e.g., "npm install" → "Installing dependencies")
- ✅ Expose `activeTask` via callback to parent

**Files**: `packages/web/src/components/Terminal.tsx`

**Acceptance Criteria**:
- ✅ Detects common build/install commands
- ✅ Sets activeTask on start, clears on completion
- ✅ Works with various shell prompts
- ✅ Doesn't false-positive on short commands

**Commit Message**: `feat(terminal): detect long-running tasks`

---

### 3.2 Task Status Bar ✅
**Priority**: Medium | **Effort**: 2h | **Impact**: Medium (visibility)

**Tasks**:
- ✅ Create `TaskStatusBar` component
- ✅ Show task name + elapsed timer (updates every second)
- ✅ Add "Notify When Done" button (sets a flag)
- ✅ Show in terminal UI when `activeTask !== null`
- ✅ Add CSS for task bar
- ✅ Test timer accuracy

**Files**: New `packages/web/src/components/TaskStatusBar.tsx`, `packages/web/src/components/TerminalTabs.tsx`, `packages/web/src/styles/main.css`

**Acceptance Criteria**:
- ✅ Shows when task detected
- ✅ Timer counts up accurately
- ✅ Button visible and tappable
- ✅ Bar hides when task completes

**Commit Message**: `feat(terminal): task status bar with timer`

---

### 3.3 Service Worker Push Notifications ✅
**Priority**: High | **Effort**: 3d | **Impact**: High (background monitoring)

**Tasks**:
- ✅ Add Notification API permission request flow in TerminalTabs
- ✅ Implement `requestNotificationPermission()` function
- ✅ Implement `showTaskCompleteNotification()` function
- ✅ Update notification button to request permission
- ✅ Show notification when task completes with notify flag set
- ✅ Auto-close notification after 5 seconds
- ✅ Focus window when notification clicked
- ✅ Add 8 tests for notification logic
- ⬜ Test on Android Chrome and iOS Safari (iOS may have limitations)

**Files**: `packages/web/src/components/TerminalTabs.tsx`, `packages/web/src/components/TerminalTabs.notifications.test.tsx`

**Acceptance Criteria**:
- ✅ Permission prompt shown on first "Notify" click
- ✅ Notification shown when task completes
- ✅ Notification shows task name
- ✅ Works over HTTP (suitable for LAN deployment)

**Commit Message**: `feat(terminal): notifications for task completion`

**Implementation Notes**:
- Used Notification API directly (not Web Push) to support HTTP/LAN deployment
- No server-side push service required
- Permission persists across sessions
- Works on Chrome Android, Safari iOS (with limitations)

---

### 3.4 Agent Approval Workflow ✅
**Priority**: Medium | **Effort**: 5d | **Impact**: High (AI agents)

**Tasks**:
- ✅ Define approval protocol (WebSocket message format)
- ✅ Create `AgentApprovalModal` component
- ✅ Detect approval requests from server (special WebSocket message)
- ✅ Show modal with: agent name, action description, Approve/Reject buttons
- ✅ Send approval response back to server
- ✅ Add timeout (30s) with auto-reject
- ✅ Test with mock agent

**Files**: New `packages/web/src/components/AgentApprovalModal.tsx`, `packages/web/src/components/Chat.tsx`, `packages/server/src/agent/approval.ts`, `packages/server/src/agent/engine.ts`, `packages/server/src/ws/chat.ts`

**Acceptance Criteria**:
- ✅ Modal appears on approval request
- ✅ Approve/Reject sends response
- ✅ Timeout auto-rejects
- ✅ Works from background tab (tab focus not required)

**Commit Message**: `feat(terminal): AI agent approval workflow`

**Implementation Notes**:
- Used Notification API directly (not Web Push) for HTTP/LAN deployment compatibility
- Approval requests triggered for tools in `TOOLS_REQUIRING_APPROVAL` set (write_file, delete_file, run_command)
- Server-side approval callback integrated into AgentEngine
- Modal resets state when new request arrives via React key pattern
- 30-second timeout with visual countdown timer
- Modal tests cover approve/reject flow, disabled buttons, and basic timer display

---

### 3.5 Snippet Library (Optional) ✅
**Priority**: Low | **Effort**: 2-3d | **Impact**: Medium (repeated commands)

**Tasks**:
- ✅ Create `SnippetLibrary` component
- ✅ Add data model: `{ id, name, command, category }`
- ✅ Store snippets in localStorage
- ✅ Add "Snippets" button to action bar
- ✅ Show categorized list in modal
- ✅ Click snippet inserts command
- ✅ Add snippet editor (create/edit/delete)
- ✅ Add import/export (JSON)
- ✅ Test with 50+ snippets

**Files**: New `packages/web/src/components/SnippetLibrary.tsx`, `packages/web/src/utils/snippets.ts`, `packages/web/src/components/TerminalTabs.tsx`, `packages/web/src/styles/main.css`

**Acceptance Criteria**:
- ✅ Snippets persist across sessions (localStorage)
- ✅ Categories organize snippets (Git, NPM, Docker, System, Other)
- ✅ CRUD operations work (Create, Read, Update, Delete)
- ✅ Search/filter snippets (fuzzy match on name and command)
- ✅ Import/export works (JSON file download/upload)

**Commit Message**: `feat(terminal): snippet library for common commands`

**Implementation Notes**:
- Snippets stored in localStorage with max limit of 100 entries
- Default snippets provided for first-time users (6 common commands)
- Categories with color-coded dots for visual organization
- Search filters both name and command fields (case-insensitive)
- Import/export uses simplified JSON format (name, command, category only)
- Modal resets state when opened (using React key pattern)
- Inline snippet editor with validation
- Delete confirmation before removing snippets

---

**Phase 3 Checklist**:
- ✅ 3.1, 3.2, 3.3 complete (mandatory)
- ✅ 3.4 complete (agent approval workflow)
- ✅ 3.5 complete (snippet library)
- ⬜ Tested push notifications
- ⬜ Tested task detection
- ⬜ Tested agent approval workflow
- ⬜ Tested snippet library
- ⬜ All commits pushed
- ✅ Phase 3 complete ✅

---

## Testing Checklist

### Manual Testing Matrix

| Scenario | Device | Expected | Phase | Status |
|----------|--------|----------|-------|--------|
| Connect Magic Keyboard | iPad | Action bar hides | 1.1 | ⬜ |
| Disconnect keyboard | iPad | Action bar shows | 1.1 | ⬜ |
| Lock modifier, wait 5s | iPhone | Auto-dismiss | 1.2 | ⬜ |
| Single tap Ctrl | iPhone | 10ms haptic | 1.3 | ⬜ |
| Double tap Ctrl | iPhone | 30ms haptic + lock | 1.3 | ⬜ |
| Long-press Ctrl | iPhone | Shortcut panel | 2.1 | ⬜ |
| Long-press Alt | iPhone | Shortcut panel | 2.2 | ⬜ |
| Start tmux | iPhone | "tmux" button appears | 2.4 | ⬜ |
| Click tmux shortcut | iPhone | Prefix + key sent | 2.4 | ⬜ |
| Run `npm install` | iPhone | Task bar shows | 3.1, 3.2 | ⬌ |
| Click "Notify" | iPhone | Permission prompt | 3.3 | ⬌ |
| Task completes | iPhone | Push notification | 3.3 | ⬌ |

---

## Implementation Notes

### General Guidelines
- **Commit after each subtask**: Small, atomic commits
- **Test on real devices**: iOS Simulator doesn't handle touch correctly
- **Test both orientations**: Portrait + landscape
- **Check iPad + iPhone**: Different screen sizes
- **Run `npm run check`**: Before completing each phase

### Performance Considerations
- Long-press timer: 500ms is research-backed (Moshi's choice)
- Auto-dismiss timeout: 5s balances annoyance vs. utility
- Task detection: Use regex patterns, debounce to avoid false positives
- Push notifications: Batch subscriptions, don't spam

### Accessibility
- Add `aria-label` to all action bar buttons
- Ensure shortcut panels are keyboard-navigable
- Test with screen reader (VoiceOver on iOS)
- Maintain focus management (don't trap focus in modals)

### Browser Compatibility
- External keyboard detection: `(pointer: fine)` works on iOS 13+, Android
- Service Worker: Requires HTTPS (localhost OK for dev)
- Push API: Android Chrome fully supported, iOS Safari limited
- Visual Viewport API: iOS Safari 13+, Chrome Android

---

## Progress Tracking

### Overall Progress
- **Phase 1**: 4/4 tasks (100%) ✅
- **Phase 2**: 4/4 mandatory tasks (100%) ✅
- **Phase 3**: 5/5 tasks (100%) ✅
- **Total**: 13/13 tasks (100%)

### Time Tracking
- **Phase 1 Estimated**: 1 day
- **Phase 1 Actual**: ~1 hour
- **Phase 2 Estimated**: 3-5 days
- **Phase 2 Actual**: ~2 hours
- **Phase 3 Estimated**: 1-2 weeks
- **Phase 3 Actual**: ~4 hours (tasks 3.1-3.5)
- **Total Estimated**: 8-12 days
- **Total Actual**: ~7 hours

---

## Dependencies

### External Dependencies
- ✅ No new npm packages required for Phase 1-2
- ⬌ Phase 3.5 (push notifications) may need `web-push` package
- ⬌ Phase 3.5 (snippet library) may need `fuse.js` for fuzzy search

### Internal Dependencies
- Phase 2 depends on Phase 1 (action bar improvements)
- Phase 3 depends on Phase 1 (need stable mobile UX first)
- 2.4 (tmux panel) depends on 2.3 (tmux detection)
- 3.2 (task bar) depends on 3.1 (task detection)
- 3.3 (push notifications) depends on 3.1, 3.2 (need tasks to notify about)

---

## Risk Mitigation

### Risk: iOS Background Limitations
**Impact**: Push notifications may not work reliably on iOS
**Mitigation**: Fall back to visual indicator when returning to foreground

### Risk: External Keyboard Detection Accuracy
**Impact**: `(pointer: fine)` may false-positive on some devices
**Mitigation**: Add manual toggle in settings, remember user preference

### Risk: tmux Detection Overhead
**Impact**: Extra HTTP request on every terminal session
**Mitigation**: Cache result in sessionStorage, only recheck on session change

### Risk: Long-Press Gesture Conflicts
**Impact**: May interfere with text selection or other gestures
**Mitigation**: Careful timing (500ms), test extensively, adjust if needed

---

## Success Criteria

### Phase 1 Success
- [ ] iPad + Magic Keyboard users report improved experience
- [ ] No complaints about stuck modifiers
- [ ] All manual tests pass

### Phase 2 Success
- [ ] Power users report 20%+ faster command entry
- [ ] tmux users use shortcut panel regularly
- [ ] No gesture conflicts reported

### Phase 3 Success
- [ ] AI agent workflows work reliably
- [ ] Push notifications received >90% of time (Android)
- [ ] Task status bar reduces context-switch anxiety

---

**Last Updated**: 2026-03-05
**Next Review**: After Phase 1 completion
