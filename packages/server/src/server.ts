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
import { SentinelRequestStore } from './sentinel/requests-store.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const UPLOAD_MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB
const LOCAL_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const AUTH_COOKIE_NAME = 'winston_auth';

function isLocalIp(ip: string): boolean {
  return LOCAL_IPS.has(ip);
}

function getQueryToken(req: { headers: Record<string, string | string[] | undefined>; url: string }): string {
  const hostHeader = req.headers.host;
  const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  try {
    const url = new URL(req.url, `http://${host || 'localhost'}`);
    return (url.searchParams.get('token') || '').trim();
  } catch {
    return '';
  }
}

function getRefererToken(req: { headers: Record<string, string | string[] | undefined> }): string {
  const refererHeader = req.headers.referer;
  const hostHeader = req.headers.host;
  const referer = Array.isArray(refererHeader) ? refererHeader[0] : refererHeader;
  const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader) || '';
  if (!referer || !host) return '';

  try {
    const refererUrl = new URL(referer);
    // Only trust same-origin referers to avoid token leakage from arbitrary origins.
    if (refererUrl.host !== host) return '';
    return (refererUrl.searchParams.get('token') || '').trim();
  } catch {
    return '';
  }
}

function getCookieToken(req: { headers: Record<string, string | string[] | undefined> }): string {
  const cookieHeader = req.headers.cookie;
  const raw = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader;
  if (!raw) return '';
  const pairs = raw.split(';');
  for (const pair of pairs) {
    const [k, ...rest] = pair.split('=');
    if ((k || '').trim() !== AUTH_COOKIE_NAME) continue;
    try {
      return decodeURIComponent(rest.join('=')).trim();
    } catch {
      return rest.join('=').trim();
    }
  }
  return '';
}

function getRequestToken(req: { headers: Record<string, string | string[] | undefined>; url: string }): string {
  const authHeader = req.headers.authorization;
  const auth = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (auth?.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }

  const queryToken = getQueryToken(req);
  if (queryToken) return queryToken;
  return getCookieToken(req);
}

export async function createServer(config: WinstonConfig) {
  const app = Fastify({ logger: true });

  // Register plugins
  await app.register(fastifyWebsocket);
  await app.register(fastifyMultipart, { limits: { fileSize: UPLOAD_MAX_FILE_SIZE } });

  // Access guard:
  // - By default (no auth token): only allow loopback clients.
  // - With auth token: require Bearer token for all requests.
  app.addHook('onRequest', async (req, reply) => {
    const token = config.server.authToken?.trim() || '';
    if (!token) {
      if (isLocalIp(req.ip)) return;
      return reply.code(403).send({ error: 'Remote access denied; set server.authToken to enable remote access' });
    }

    const queryToken = getQueryToken(req);
    const refererToken = getRefererToken(req);
    if (queryToken === token || refererToken === token) {
      // Bootstrap browser auth for static assets and subsequent API calls.
      reply.header('Set-Cookie', `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax`);
      return;
    }

    if (getRequestToken(req) === token) return;
    return reply.code(401).send({ error: 'Unauthorized' });
  });

  // Serve frontend static files
  const webDistPath = path.resolve(__dirname, '../../web/dist');
  await app.register(fastifyStatic, {
    root: webDistPath,
    prefix: '/',
    wildcard: false,
  });

  // Initialize managers
  const ptyManager = new PtyManager(config);
  const sentinelRequestStore = config.sentinel.enabled
    ? new SentinelRequestStore(config.project.directory, { config })
    : undefined;

  // Register WebSocket routes
  registerTerminalWs(app, ptyManager);
  registerChatWs(app, config);
  registerSentinelWs(app, config, sentinelRequestStore);

  // Register REST API routes
  registerFilesApi(app, config);
  registerConfigApi(app, config);
  registerGitApi(app, config);
  registerTerminalsApi(app, ptyManager, config);
  registerSentinelApi(app, config, sentinelRequestStore);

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
