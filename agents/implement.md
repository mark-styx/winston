---
name: Implement Feature
description: Add new functionality to Winston following established TypeScript/React patterns
---

# Implement Feature

## Goal
Implement the requested feature with tests where feasible, following Winston's established patterns.

## Process
1. Read related files to understand existing patterns
2. Identify which package(s) the change belongs in (server, web, or both)
3. Implement the change
4. Run `npm run check` to verify
5. Commit with a descriptive message

## Key Patterns

### Adding a Fastify API route
Create a file in `packages/server/src/api/` following the pattern of existing route files.
Register it in `packages/server/src/server.ts` using `app.register()` or direct route call.
Use `FastifyRequest` / `FastifyReply` types, return typed JSON.

### Adding a WebSocket message type
Define the message shape in both:
- Server handler in `packages/server/src/ws/` (or the relevant API file)
- Client handler in the relevant React component or hook
Messages are JSON; add a `type` discriminant field for routing.

### Adding a React component
Create in `packages/web/src/components/`. Follow existing component patterns:
- Functional components with TypeScript props interface
- CSS classes in `packages/web/src/styles/main.css` (single stylesheet)
- Mobile touch interactions: use `useRef` + native `addEventListener` with `{ passive: true }`
  — never use React `onTouchStart/Move/End` on scrollable or terminal containers

### Adding a React hook
Create in `packages/web/src/hooks/`. Hooks that manage WebSocket state follow the pattern
in `wsHeartbeat.ts` (setup in useEffect, cleanup on return, reconnect on dependency change).

### Adding an LLM agent tool
Add to `packages/server/src/agent/tools.ts`. Each tool has:
- `name`, `description`, `input_schema` (JSON Schema for parameters)
- Handler that uses `execFileSync` or `fs` calls, returns string result
- Keep tools deterministic and side-effect-aware

### Config changes
If adding new config fields:
1. Add the field and TypeScript type to the config struct in `packages/server/src/config.ts`
2. Add a default in the `defaults` object
3. If user-facing, add to `saveConfig()` logic
4. Document in `~/.winston/config.yaml` example

### Monaco editor extensions
Monaco config lives in `packages/web/src/components/Editor.tsx`.
Use Monaco's built-in APIs — avoid pulling in large external Monaco plugins.

### Service worker changes
Handle with care — changes affect PWA caching, offline support, and the update flow.
`packages/web/src/sw-register.ts` controls registration + update event dispatch.
Test with Chrome DevTools > Application > Service Workers after a production build.

## Output conventions
- TypeScript: prefer explicit types over `any`
- React: functional components, hooks for logic, no class components
- Error handling: use `try/catch` on async boundaries, log errors with context
- Commits: imperative subject line, reference what changed and why
