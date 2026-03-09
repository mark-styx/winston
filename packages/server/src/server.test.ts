import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from './server.js';
import type { WinstonConfig } from './config.js';

const testConfig: WinstonConfig = {
  server: { port: 0, host: '127.0.0.1' },
  llm: { baseUrl: '', apiKey: '', model: '', systemPrompt: '', providers: [] },
  agent: { maxIterations: 1, allowedCommands: [] },
  terminal: { shell: '/bin/sh', cwd: '/tmp' },
  project: { directory: '/tmp' },
  cli: { claudePath: '', cursorPath: '' },
  chat: {
    maxMessages: 500,
    maxDisplayItems: 500,
    archiveThreshold: 1000,
    compressionEnabled: true,
    archiveDirectory: '/tmp',
  },
  editor: { formatOnSave: false, historyEnabled: true, historyMaxSnapshots: 20 },
  sentinel: { enabled: false, chesterGatewayUrl: 'http://localhost:50053', pollIntervalMs: 5000, fallbackUrls: [] },
  quickCommands: [],
};

describe('Fastify global error handler', () => {
  let app: Awaited<ReturnType<typeof createServer>>['app'];

  beforeAll(async () => {
    const server = await createServer(testConfig);
    app = server.app;

    // Register test routes that trigger errors
    app.get('/api/test-throw', async () => {
      throw new Error('Intentional test error');
    });

    app.get('/api/test-reject', async () => {
      return Promise.reject(new Error('Intentional rejection'));
    });

    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns 500 for a route that throws', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/test-throw',
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'Internal server error' });
  });

  it('returns 500 for a route that rejects', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/test-reject',
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'Internal server error' });
  });

  it('does not affect normal routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });
});

describe('Auth bootstrap fallback', () => {
  it('authorizes same-origin asset requests when referer carries token', async () => {
    const configWithToken = {
      ...testConfig,
      server: {
        ...testConfig.server,
        authToken: 'test-token',
      },
    } as WinstonConfig & { server: WinstonConfig['server'] & { authToken: string } };

    const server = await createServer(configWithToken as unknown as WinstonConfig);
    const app = server.app;
    await app.ready();

    const res = await app.inject({
      method: 'GET',
      url: '/assets/index.js',
      headers: {
        host: '192.168.1.147:3000',
        referer: 'http://192.168.1.147:3000/?token=test-token',
      },
    });

    expect(res.statusCode).not.toBe(401);
    const setCookie = res.headers['set-cookie'];
    expect(setCookie).toBeDefined();
    const values = Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie);
    expect(values).toContain('winston_auth=');

    await app.close();
  });
});
