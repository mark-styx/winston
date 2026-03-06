import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import Fastify from 'fastify';
import { registerTerminalsApi } from './terminals.js';
import type { PtyManager } from '../pty/manager.js';
import type { WinstonConfig } from '../config.js';

// Mock state persistence so tests don't touch the real file system
vi.mock('../state.js', () => ({
  saveState: vi.fn().mockResolvedValue(undefined),
  loadState: vi.fn().mockReturnValue({ terminalTabs: [] }),
}));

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
  editor: { formatOnSave: false, historyEnabled: false, historyMaxSnapshots: 20 },
  sentinel: { enabled: false, chesterGatewayUrl: '', pollIntervalMs: 5000, fallbackUrls: [] },
  quickCommands: [],
};

function makeMockPtyManager(overrides?: Partial<Record<string, unknown>>) {
  return {
    discoverSessions: vi.fn(() => [{ id: 'term-1', name: 'Terminal 1' }]),
    isAlive: vi.fn(() => true),
    generateId: vi.fn(() => 'new-id'),
    ensureSession: vi.fn(),
    destroySession: vi.fn(),
    setTabName: vi.fn(),
    captureScrollback: vi.fn(() => 'line1\nline2'),
    loadTabNames: vi.fn(),
    ...overrides,
  } as unknown as PtyManager;
}

function buildApp(ptyManager: PtyManager) {
  const app = Fastify({ logger: false });
  registerTerminalsApi(app, ptyManager, testConfig);
  return app;
}

describe('GET /api/terminals', () => {
  let app: ReturnType<typeof Fastify>;
  let ptyManager: PtyManager;

  beforeAll(async () => {
    ptyManager = makeMockPtyManager();
    app = buildApp(ptyManager);
    await app.ready();
  });

  afterAll(() => app.close());

  it('returns list with alive status', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/terminals' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([{ id: 'term-1', name: 'Terminal 1', alive: true }]);
  });

  it('returns empty array when no sessions', async () => {
    const emptyMgr = makeMockPtyManager({ discoverSessions: vi.fn(() => []) });
    const emptyApp = buildApp(emptyMgr);
    await emptyApp.ready();
    const res = await emptyApp.inject({ method: 'GET', url: '/api/terminals' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
    await emptyApp.close();
  });

  it('marks dead sessions as not alive', async () => {
    const deadMgr = makeMockPtyManager({
      discoverSessions: vi.fn(() => [{ id: 'dead-1', name: 'Dead Terminal' }]),
      isAlive: vi.fn(() => false),
    });
    const deadApp = buildApp(deadMgr);
    await deadApp.ready();
    const res = await deadApp.inject({ method: 'GET', url: '/api/terminals' });
    expect(res.json()).toEqual([{ id: 'dead-1', name: 'Dead Terminal', alive: false }]);
    await deadApp.close();
  });
});

describe('POST /api/terminals', () => {
  let app: ReturnType<typeof Fastify>;
  let ptyManager: PtyManager;

  beforeAll(async () => {
    ptyManager = makeMockPtyManager();
    app = buildApp(ptyManager);
    await app.ready();
  });

  afterAll(() => app.close());
  beforeEach(() => vi.clearAllMocks());

  it('creates a session and returns its id and name', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/terminals',
      payload: { name: 'My Shell' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.name).toBe('My Shell');
    expect(body.alive).toBe(true);
    expect(typeof body.id).toBe('string');
  });

  it('uses provided id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/terminals',
      payload: { id: 'custom-id', name: 'Custom' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().id).toBe('custom-id');
  });

  it('generates a name when none is provided', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/terminals',
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    expect(typeof res.json().name).toBe('string');
    expect(res.json().name.length).toBeGreaterThan(0);
  });

  it('calls ensureSession with the session id', async () => {
    await app.inject({ method: 'POST', url: '/api/terminals', payload: { id: 'sess-42' } });
    expect(ptyManager.ensureSession).toHaveBeenCalledWith(
      'sess-42',
      expect.any(Number),
      expect.any(Number),
      expect.objectContaining({ projectDir: '/tmp' }),
    );
  });
});

describe('PATCH /api/terminals/:id', () => {
  let app: ReturnType<typeof Fastify>;
  let ptyManager: PtyManager;

  beforeAll(async () => {
    ptyManager = makeMockPtyManager();
    app = buildApp(ptyManager);
    await app.ready();
  });

  afterAll(() => app.close());

  it('renames an alive session', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/terminals/term-1',
      payload: { name: 'Renamed' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true });
    expect(ptyManager.setTabName).toHaveBeenCalledWith('term-1', 'Renamed');
  });

  it('returns 404 for a dead session', async () => {
    const deadMgr = makeMockPtyManager({ isAlive: vi.fn(() => false) });
    const deadApp = buildApp(deadMgr);
    await deadApp.ready();
    const res = await deadApp.inject({
      method: 'PATCH',
      url: '/api/terminals/missing',
      payload: { name: 'X' },
    });
    expect(res.statusCode).toBe(404);
    await deadApp.close();
  });
});

describe('DELETE /api/terminals/:id', () => {
  let app: ReturnType<typeof Fastify>;
  let ptyManager: PtyManager;

  beforeAll(async () => {
    ptyManager = makeMockPtyManager();
    app = buildApp(ptyManager);
    await app.ready();
  });

  afterAll(() => app.close());

  it('destroys the session and returns success', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/api/terminals/term-1' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true });
    expect(ptyManager.destroySession).toHaveBeenCalledWith('term-1', expect.objectContaining({ projectDir: '/tmp' }));
  });
});

describe('GET /api/terminals/:id/scrollback', () => {
  let app: ReturnType<typeof Fastify>;
  let ptyManager: PtyManager;

  beforeAll(async () => {
    ptyManager = makeMockPtyManager();
    app = buildApp(ptyManager);
    await app.ready();
  });

  afterAll(() => app.close());

  it('returns scrollback for an alive session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/terminals/term-1/scrollback' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.scrollback).toBe('line1\nline2');
    expect(body.cwd).toBe('/tmp');
    expect(typeof body.lastActivity).toBe('number');
  });

  it('returns 404 for a dead session', async () => {
    const deadMgr = makeMockPtyManager({ isAlive: vi.fn(() => false) });
    const deadApp = buildApp(deadMgr);
    await deadApp.ready();
    const res = await deadApp.inject({ method: 'GET', url: '/api/terminals/missing/scrollback' });
    expect(res.statusCode).toBe(404);
    await deadApp.close();
  });
});

// Phase 2.3: tmux detection tests
describe('GET /api/terminal/env', () => {
  let app: ReturnType<typeof Fastify>;
  let ptyManager: PtyManager;

  beforeAll(async () => {
    ptyManager = makeMockPtyManager();
    app = buildApp(ptyManager);
    await app.ready();
  });

  afterAll(() => app.close());

  it('returns environment variables', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/terminal/env' });
    expect(res.statusCode).toBe(200);
    const data = res.json();
    expect(data).toHaveProperty('TMUX');
    expect(data).toHaveProperty('TERM_PROGRAM');
  });

  it('returns null when TMUX not set', async () => {
    delete process.env.TMUX;
    delete process.env.TERM_PROGRAM;

    const res = await app.inject({ method: 'GET', url: '/api/terminal/env' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      TMUX: null,
      TERM_PROGRAM: null,
    });
  });

  it('returns TMUX value when set', async () => {
    process.env.TMUX = '/tmp/tmux-1000/default,1234,0';
    process.env.TERM_PROGRAM = 'tmux';

    const res = await app.inject({ method: 'GET', url: '/api/terminal/env' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      TMUX: '/tmp/tmux-1000/default,1234,0',
      TERM_PROGRAM: 'tmux',
    });

    // Cleanup
    delete process.env.TMUX;
    delete process.env.TERM_PROGRAM;
  });
});
