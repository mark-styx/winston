import type { FastifyInstance } from 'fastify';
import type { PtyManager } from '../pty/manager.js';
import type { WinstonConfig } from '../config.js';
import { saveState, loadState } from '../state.js';

export function registerTerminalsApi(app: FastifyInstance, ptyManager: PtyManager, config: WinstonConfig) {
  /** List active terminal sessions for the current project, with alive status. */
  app.get('/api/terminals', async () => {
    const projectDir = config.project.directory;
    const sessions = ptyManager.listSessions(projectDir);
    return sessions.map((s) => ({
      id: s.id,
      name: s.name,
      alive: ptyManager.isAlive(s.id),
    }));
  });

  /** Create a new terminal session for the current project. */
  app.post<{ Body: { name?: string; id?: string } }>('/api/terminals', async (req) => {
    const projectDir = config.project.directory;
    const id = req.body?.id || ptyManager.generateId();
    const existing = ptyManager.listSessions(projectDir);
    const name = req.body?.name || `Terminal ${existing.length + 1}`;
    const session = ptyManager.create(id, 80, 24, { name, projectDir });

    // Persist tab list
    const allTabs = ptyManager.listSessions(projectDir).map((s) => ({ id: s.id, name: s.name }));
    await saveState(projectDir, { terminalTabs: allTabs }, config);

    return { id: session.id, name: session.name, alive: true };
  });

  /** Rename a terminal session. */
  app.patch<{ Params: { id: string }; Body: { name: string } }>('/api/terminals/:id', async (req, reply) => {
    const projectDir = config.project.directory;
    const session = ptyManager.get(req.params.id);
    if (!session) return reply.status(404).send({ error: 'not found' });
    session.name = req.body.name;
    const allTabs = ptyManager.listSessions(projectDir).map((s) => ({ id: s.id, name: s.name }));
    await saveState(projectDir, { terminalTabs: allTabs }, config);
    return { success: true };
  });

  /** Destroy a terminal session. */
  app.delete<{ Params: { id: string } }>('/api/terminals/:id', async (req) => {
    const projectDir = config.project.directory;
    ptyManager.destroy(req.params.id);

    // Persist tab list
    const allTabs = ptyManager.listSessions(projectDir).map((s) => ({ id: s.id, name: s.name }));
    await saveState(projectDir, { terminalTabs: allTabs }, config);

    return { success: true };
  });

  /** Get saved scrollback for a terminal session (for restoration after server restart). */
  app.get<{ Params: { id: string } }>('/api/terminals/:id/scrollback', async (req, reply) => {
    const projectDir = config.project.directory;
    const state = loadState(projectDir);
    const sessionData = state.terminalSessions?.[req.params.id];

    if (!sessionData) {
      return reply.status(404).send({ error: 'No saved scrollback for this session' });
    }

    return {
      scrollback: sessionData.scrollback,
      cwd: sessionData.cwd,
      lastActivity: sessionData.lastActivity,
    };
  });
}
