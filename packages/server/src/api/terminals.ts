import type { FastifyInstance } from 'fastify';
import type { PtyManager } from '../pty/manager.js';
import type { WinstonConfig } from '../config.js';
import { saveState, loadState } from '../state.js';

export function registerTerminalsApi(app: FastifyInstance, ptyManager: PtyManager, config: WinstonConfig) {
  // Load persisted tab names on startup so discovered sessions get their names back
  const projectDir = config.project.directory;
  const initialState = loadState(projectDir);
  if (initialState.terminalTabs?.length) {
    ptyManager.loadTabNames(initialState.terminalTabs);
  }

  /** List terminal sessions — discovers surviving tmux sessions + merges tab names. */
  app.get('/api/terminals', async () => {
    const sessions = ptyManager.discoverSessions(projectDir);
    return sessions.map((s) => ({
      id: s.id,
      name: s.name,
      alive: ptyManager.isAlive(s.id),
    }));
  });

  /** Get environment variables for terminal context (Phase 2.3: tmux detection). */
  app.get('/api/terminal/env', async () => {
    return {
      TMUX: process.env.TMUX || null,
      TERM_PROGRAM: process.env.TERM_PROGRAM || null,
    };
  });

  /** Create a new terminal session (tmux). */
  app.post<{ Body: { name?: string; id?: string } }>('/api/terminals', async (req) => {
    const id = req.body?.id || ptyManager.generateId();
    const existing = ptyManager.discoverSessions(projectDir);
    const name = req.body?.name || `Terminal ${existing.length + 1}`;
    ptyManager.ensureSession(id, 80, 24, { name, projectDir });

    // Persist tab list
    const allTabs = ptyManager.discoverSessions(projectDir).map((s) => ({ id: s.id, name: s.name }));
    await saveState(projectDir, { terminalTabs: allTabs }, config);

    return { id, name, alive: true };
  });

  /** Rename a terminal session. */
  app.patch<{ Params: { id: string }; Body: { name: string } }>('/api/terminals/:id', async (req, reply) => {
    if (!ptyManager.isAlive(req.params.id)) {
      return reply.status(404).send({ error: 'not found' });
    }
    ptyManager.setTabName(req.params.id, req.body.name);
    const allTabs = ptyManager.discoverSessions(projectDir).map((s) => ({ id: s.id, name: s.name }));
    await saveState(projectDir, { terminalTabs: allTabs }, config);
    return { success: true };
  });

  /** Destroy a terminal session (kills tmux session). */
  app.delete<{ Params: { id: string } }>('/api/terminals/:id', async (req) => {
    ptyManager.destroySession(req.params.id, { projectDir });

    // Persist tab list
    const allTabs = ptyManager.discoverSessions(projectDir).map((s) => ({ id: s.id, name: s.name }));
    await saveState(projectDir, { terminalTabs: allTabs }, config);

    return { success: true };
  });

  /** Get scrollback for a terminal session (live from tmux). */
  app.get<{ Params: { id: string } }>('/api/terminals/:id/scrollback', async (req, reply) => {
    if (!ptyManager.isAlive(req.params.id)) {
      return reply.status(404).send({ error: 'No active session' });
    }

    const scrollback = ptyManager.captureScrollback(req.params.id, 1000, { projectDir });
    return {
      scrollback,
      cwd: projectDir,
      lastActivity: Date.now(),
    };
  });
}
