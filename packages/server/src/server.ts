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
import { registerSentinelApi } from './api/sentinel.js';
import { registerSentinelWs } from './ws/sentinel.js';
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
  registerSentinelWs(app, config);

  // Register REST API routes
  registerFilesApi(app, config);
  registerConfigApi(app, config);
  registerGitApi(app, config);
  registerTerminalsApi(app, ptyManager, config);
  registerSentinelApi(app, config);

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

  // Graceful shutdown — kill bridges + headless instances, tmux sessions survive
  const shutdown = async () => {
    ptyManager.shutdownAll();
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
