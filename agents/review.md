---
name: Review Code
description: Review Winston changes for correctness, type safety, mobile compatibility, and pattern adherence
---

# Review Code

## Goal
Evaluate changes against Winston's quality standards and provide actionable feedback.

## Checklist

### Correctness
- [ ] Does the change do what it claims?
- [ ] Are async error paths handled? (try/catch on awaits, unhandled promise rejections)
- [ ] Are edge cases covered? (null/undefined, empty arrays, network failures)
- [ ] Do WebSocket handlers clean up on close/error?

### Mobile / touch safety
- [ ] No React synthetic touch handlers (`onTouchStart/Move/End`) on terminal or scroll containers
- [ ] Any new touch listeners use `{ passive: true }` native `addEventListener`
- [ ] Scroll behavior: `scroll-behavior: auto` (not smooth) on terminal viewport
- [ ] New UI elements usable with fat fingers (≥44px tap targets where possible)

### TypeScript / type safety
- [ ] No untyped `any` without justification
- [ ] Props interfaces defined for new React components
- [ ] WebSocket message types defined on both server and client sides
- [ ] Config changes typed end-to-end

### Architecture patterns
- [ ] Follows existing patterns in adjacent files
- [ ] New Fastify routes registered in `server.ts`
- [ ] New React hooks follow cleanup pattern (`return () => cleanup()` in useEffect)
- [ ] New LLM tools have name, description, and input_schema
- [ ] CSS changes in `main.css`, not inline styles

### Security
- [ ] No secrets or API keys in code or config files
- [ ] File system access validates paths (no path traversal)
- [ ] Shell commands use `execFileSync` (not `exec` with string interpolation)
- [ ] User input not concatenated into shell commands

### Performance
- [ ] No synchronous blocking in Fastify request handlers (use async/await)
- [ ] Large file operations streamed, not buffered entirely in memory
- [ ] React renders don't trigger unnecessary re-renders (check useCallback/useMemo deps)

### LAN / networking
- [ ] Server still binds to `0.0.0.0` (not `localhost`)
- [ ] Port still `3000` (or config-driven, never hardcoded to a different value)
- [ ] WebSocket reconnect logic still intact

### Build
- [ ] `npm run build` succeeds after change
- [ ] `npm run typecheck` clean
- [ ] No new ESLint warnings

## Output format
Categorize each finding:
1. **Blocking** — must fix before merge
2. **Suggestion** — improvement, not required
3. **Question** — need clarification from author
