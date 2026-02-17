import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyWebsocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import fastifyMultipart from '@fastify/multipart';
import type { WinstonConfig } from './config.js';
import { PtyManager } from './pty/manager.js';
import { registerTerminalWs } from './ws/terminal.js';
import { registerFilesApi } from './api/files.js';
import { registerChatWs } from './ws/chat.js';
import { registerConfigApi } from './api/config.js';
import { registerGitApi } from './api/git.js';
import { registerTerminalsApi } from './api/terminals.js';
import { saveState } from './state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const UPLOAD_MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB

export async function createServer(config: WinstonConfig) {
  const app = Fastify({ logger: true });

  // Register plugins
  await app.register(fastifyWebsocket);
  await app.register(fastifyMultipart, { limits: { fileSize: UPLOAD_MAX_FILE_SIZE } });

  // Serve frontend static files
  const webDistPath = path.resolve(__dirname, '../../web/dist');
  await app.register(fastifyStatic, {
    root: webDistPath,
    prefix: '/',
    wildcard: false,
  });

  // Initialize managers
  const ptyManager = new PtyManager(config);

  // Register WebSocket routes
  registerTerminalWs(app, ptyManager);
  registerChatWs(app, config);

  // Register REST API routes
  registerFilesApi(app, config);
  registerConfigApi(app, config);
  registerGitApi(app, config);
  registerTerminalsApi(app, ptyManager, config);

  // Global error handler — catch unhandled route errors and return 500
  // instead of letting them crash the process.
  app.setErrorHandler((error, _request, reply) => {
    app.log.error(error, 'Unhandled route error');
    return reply.code(500).send({ error: 'Internal server error' });
  });

  // Health check
  app.get('/api/health', async () => ({ status: 'ok' }));

  // SPA fallback — serve index.html for non-API, non-WS routes
  app.setNotFoundHandler(async (req, reply) => {
    if (req.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'Not found' });
    }
    return reply.sendFile('index.html');
  });

  // Graceful shutdown - capture terminal state before destroying PTYs
  const shutdown = async () => {
    const projectDir = config.project.directory;
    const sessions = ptyManager.listSessions(projectDir);
    const terminalSessions: Record<string, { scrollback: string; cwd: string; lastActivity: number }> = {};

    // Capture scrollback and CWD for each session
    for (const session of sessions) {
      const scrollback = ptyManager.getBuffer(session.id);
      const cwd = ptyManager.getCwd(session.id) || projectDir;

      terminalSessions[session.id] = {
        scrollback,
        cwd,
        lastActivity: Date.now(),
      };
    }

    // Save terminal state to disk before destroying
    if (Object.keys(terminalSessions).length > 0) {
      await saveState(projectDir, { terminalSessions }, config);
    }

    ptyManager.destroyAll();
    await app.close();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  return { app, ptyManager, shutdown };
}

export async function startServer(config: WinstonConfig) {
  const { app } = await createServer(config);

  await app.listen({
    port: config.server.port,
    host: config.server.host,
  });

  console.log(`Winston server running at http://${config.server.host}:${config.server.port}`);
  return app;
}
