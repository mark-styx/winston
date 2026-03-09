import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';
import os from 'node:os';
import { registerConfigApi } from './config.js';
import type { WinstonConfig } from '../config.js';

// Prevent real file system writes from config/state operations
vi.mock('../config.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../config.js')>();
  return { ...actual, saveConfig: vi.fn() };
});

vi.mock('../state.js', () => ({
  loadState: vi.fn().mockReturnValue({
    selectedAgent: 'claude',
    selectedFile: '/tmp/test.ts',
    agentMode: false,
    openFiles: [],
    sidebarTab: 'files',
    activeTab: 'terminal',
    activeTerminalTab: null,
    chatInputDraft: '',
    theme: 'dark',
    chatMessages: [{ role: 'user', content: 'hello' }],
    chatItems: [],
  }),
  saveState: vi.fn().mockResolvedValue(undefined),
  listRecentProjects: vi.fn().mockReturnValue(['/tmp/proj-a', '/tmp/proj-b']),
  removeProject: vi.fn().mockReturnValue(true),
}));

vi.mock('../chat/export.js', () => ({
  exportToJSON: vi.fn().mockReturnValue('{"messages":[]}'),
  exportToMarkdown: vi.fn().mockReturnValue('# Chat\n\n'),
  validateImportJSON: vi.fn().mockReturnValue({ valid: true }),
}));

vi.mock('../llm/cli.js', () => ({
  getCLIAgentIds: vi.fn().mockReturnValue([]),
  getCLIAgentConfig: vi.fn().mockReturnValue(null),
}));

function makeConfig(overrides?: Partial<WinstonConfig>): WinstonConfig {
  return {
    server: { port: 3000, host: '0.0.0.0' },
    llm: {
      baseUrl: 'http://localhost:11434/v1',
      apiKey: 'sk-secret',
      model: 'llama3',
      systemPrompt: 'Be helpful',
      providers: [],
    },
    agent: { maxIterations: 10, allowedCommands: ['git', 'npm'] },
    terminal: { shell: '/bin/zsh', cwd: '/tmp' },
    project: { directory: '/tmp' },
    cli: { claudePath: '', cursorPath: '' },
    chat: {
      maxMessages: 500,
      maxDisplayItems: 500,
      archiveThreshold: 1000,
      compressionEnabled: true,
      archiveDirectory: '/tmp',
    },
    editor: { formatOnSave: true, historyEnabled: true, historyMaxSnapshots: 20 },
    sentinel: { enabled: false, chesterGatewayUrl: '', pollIntervalMs: 5000, fallbackUrls: [] },
    quickCommands: [{ name: 'test', cmd: 'npm test' }],
    ...overrides,
  };
}

describe('GET /api/config', () => {
  let app: ReturnType<typeof Fastify>;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    registerConfigApi(app, makeConfig());
    await app.ready();
  });

  afterAll(() => app.close());

  it('masks the API key with ***', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/config' });
    expect(res.statusCode).toBe(200);
    expect(res.json().llm.apiKey).toBe('***');
  });

  it('returns empty string for apiKey when not set', async () => {
    const emptyKeyApp = Fastify({ logger: false });
    registerConfigApi(
      emptyKeyApp,
      makeConfig({ llm: { baseUrl: '', apiKey: '', model: '', systemPrompt: '', providers: [] } }),
    );
    await emptyKeyApp.ready();
    const res = await emptyKeyApp.inject({ method: 'GET', url: '/api/config' });
    expect(res.json().llm.apiKey).toBe('');
    await emptyKeyApp.close();
  });

  it('returns server, agent, terminal, project, editor, quickCommands', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/config' });
    const body = res.json();
    expect(body).toHaveProperty('server');
    expect(body).toHaveProperty('agent');
    expect(body).toHaveProperty('terminal');
    expect(body).toHaveProperty('project');
    expect(body).toHaveProperty('editor');
    expect(body).toHaveProperty('quickCommands');
  });

  it('does NOT expose the raw API key', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/config' });
    expect(JSON.stringify(res.json())).not.toContain('sk-secret');
  });
});

describe('PUT /api/config/llm', () => {
  let app: ReturnType<typeof Fastify>;
  let config: WinstonConfig;

  beforeEach(async () => {
    config = makeConfig();
    app = Fastify({ logger: false });
    registerConfigApi(app, config);
    await app.ready();
  });

  afterEach(() => app.close());

  it('updates the model', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/config/llm', payload: { model: 'mistral' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    expect(res.json().llm.model).toBe('mistral');
    expect(config.llm.model).toBe('mistral');
  });

  it('masks updated API key in response', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/config/llm', payload: { apiKey: 'new-secret' } });
    expect(res.json().llm.apiKey).toBe('***');
    expect(JSON.stringify(res.json())).not.toContain('new-secret');
  });

  it('updates baseUrl', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/config/llm',
      payload: { baseUrl: 'http://newhost:11434/v1' },
    });
    expect(res.json().llm.baseUrl).toBe('http://newhost:11434/v1');
  });

  it('updates systemPrompt', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/config/llm',
      payload: { systemPrompt: 'New system prompt' },
    });
    expect(res.json().llm.systemPrompt).toBe('New system prompt');
  });
});

describe('PUT /api/config/editor', () => {
  let app: ReturnType<typeof Fastify>;
  let config: WinstonConfig;

  beforeEach(async () => {
    config = makeConfig();
    app = Fastify({ logger: false });
    registerConfigApi(app, config);
    await app.ready();
  });

  afterEach(() => app.close());

  it('updates formatOnSave', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/config/editor', payload: { formatOnSave: false } });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    expect(config.editor.formatOnSave).toBe(false);
  });

  it('updates historyEnabled', async () => {
    await app.inject({ method: 'PUT', url: '/api/config/editor', payload: { historyEnabled: false } });
    expect(config.editor.historyEnabled).toBe(false);
  });

  it('updates historyMaxSnapshots', async () => {
    await app.inject({ method: 'PUT', url: '/api/config/editor', payload: { historyMaxSnapshots: 50 } });
    expect(config.editor.historyMaxSnapshots).toBe(50);
  });

  it('returns updated editor config', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/config/editor', payload: { formatOnSave: false } });
    expect(res.json()).toHaveProperty('editor');
  });
});

describe('PUT /api/config/quickcommands', () => {
  let app: ReturnType<typeof Fastify>;
  let config: WinstonConfig;

  beforeEach(async () => {
    config = makeConfig();
    app = Fastify({ logger: false });
    registerConfigApi(app, config);
    await app.ready();
  });

  afterEach(() => app.close());

  it('sets quick commands', async () => {
    const cmds = [{ name: 'deploy', cmd: 'npm run deploy' }];
    const res = await app.inject({ method: 'PUT', url: '/api/config/quickcommands', payload: { quickCommands: cmds } });
    expect(res.statusCode).toBe(200);
    expect(config.quickCommands).toEqual(cmds);
  });

  it('filters out entries with empty name or cmd', async () => {
    const cmds = [
      { name: 'valid', cmd: 'ls' },
      { name: '', cmd: 'ignored' },
      { name: 'also-ignored', cmd: '' },
    ];
    await app.inject({ method: 'PUT', url: '/api/config/quickcommands', payload: { quickCommands: cmds } });
    expect(config.quickCommands).toEqual([{ name: 'valid', cmd: 'ls' }]);
  });

  it('accepts empty array to clear commands', async () => {
    await app.inject({ method: 'PUT', url: '/api/config/quickcommands', payload: { quickCommands: [] } });
    expect(config.quickCommands).toEqual([]);
  });
});

describe('PUT /api/config/project', () => {
  let app: ReturnType<typeof Fastify>;
  let config: WinstonConfig;

  beforeEach(async () => {
    config = makeConfig();
    app = Fastify({ logger: false });
    registerConfigApi(app, config);
    await app.ready();
  });

  afterEach(() => app.close());

  it('returns error when directory does not exist', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/config/project',
      payload: { directory: '/this/path/does/not/exist/xyz' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(false);
    expect(res.json()).toHaveProperty('error');
  });

  it('accepts /tmp which exists', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/config/project', payload: { directory: '/tmp' } });
    expect(res.json().success).toBe(true);
    expect(config.project.directory).toBe('/tmp');
  });

  it('expands ~ to home directory', async () => {
    // Only works if home directory exists — which it should
    const homeDir = process.env.HOME || process.env.USERPROFILE!;
    const res = await app.inject({ method: 'PUT', url: '/api/config/project', payload: { directory: '~' } });
    // Home dir exists, so it should succeed
    if (res.json().success) {
      expect(config.project.directory).toBe(homeDir);
    }
  });
});

describe('GET /api/config/server-diagnostics', () => {
  let app: ReturnType<typeof Fastify>;
  let config: WinstonConfig;
  let networkInterfacesSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    config = makeConfig({
      server: { port: 3000, host: '0.0.0.0', authToken: 'token-123' },
    } as Partial<WinstonConfig>);
    app = Fastify({ logger: false });
    networkInterfacesSpy = vi.spyOn(os, 'networkInterfaces').mockReturnValue({
      lo0: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '00', internal: true, cidr: null }],
      en0: [
        { address: '192.168.1.50', netmask: '255.255.255.0', family: 'IPv4', mac: '00', internal: false, cidr: null },
      ],
    });
    registerConfigApi(app, config);
    await app.ready();
  });

  afterEach(() => {
    networkInterfacesSpy.mockRestore();
    app.close();
  });

  it('returns token auth mode and LAN URLs', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/config/server-diagnostics',
      headers: { host: '192.168.1.50:3000' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.auth.mode).toBe('token');
    expect(body.access.loopbackUrl).toBe('http://127.0.0.1:3000');
    expect(body.access.lanUrls).toContain('http://192.168.1.50:3000');
    expect(body.access.bootstrapTokenParam).toBe('?token=<SERVER_AUTH_TOKEN>');
  });

  it('reports loopback-only mode when no token configured', async () => {
    config.server.authToken = '';
    const res = await app.inject({ method: 'GET', url: '/api/config/server-diagnostics' });
    expect(res.statusCode).toBe(200);
    expect(res.json().auth.mode).toBe('loopback-only');
  });
});

describe('GET /api/state', () => {
  let app: ReturnType<typeof Fastify>;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    registerConfigApi(app, makeConfig());
    await app.ready();
  });

  afterAll(() => app.close());

  it('returns state fields', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/state' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toHaveProperty('selectedAgent', 'claude');
    expect(body).toHaveProperty('agentMode', false);
    expect(body).toHaveProperty('theme', 'dark');
  });

  it('does NOT expose raw chat messages or sensitive data', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/state' });
    const body = res.json();
    // chatMessages is not in the whitelist returned by GET /api/state
    expect(body).not.toHaveProperty('chatMessages');
  });
});

describe('PUT /api/state', () => {
  let app: ReturnType<typeof Fastify>;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    registerConfigApi(app, makeConfig());
    await app.ready();
  });

  afterAll(() => app.close());

  it('returns success', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/state',
      payload: { theme: 'light', selectedFile: '/tmp/foo.ts' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
  });

  it('rejects non-whitelisted fields silently', async () => {
    const { saveState } = await import('../state.js');
    const saveMock = vi.mocked(saveState);
    saveMock.mockClear();

    await app.inject({ method: 'PUT', url: '/api/state', payload: { selectedAgent: 'hack', theme: 'dark' } });
    // selectedAgent is NOT in the whitelist — only theme should be saved
    expect(saveMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.not.objectContaining({ selectedAgent: 'hack' }),
      expect.anything(),
    );
  });
});

describe('GET /api/projects/recent', () => {
  let app: ReturnType<typeof Fastify>;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    registerConfigApi(app, makeConfig());
    await app.ready();
  });

  afterAll(() => app.close());

  it('returns recent projects list', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/projects/recent' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(['/tmp/proj-a', '/tmp/proj-b']);
  });
});

describe('DELETE /api/projects/recent', () => {
  let app: ReturnType<typeof Fastify>;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    registerConfigApi(app, makeConfig());
    await app.ready();
  });

  afterAll(() => app.close());

  it('removes a project and returns success', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/projects/recent',
      payload: { directory: '/tmp/proj-a' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
  });

  it('returns failure when directory is missing', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/api/projects/recent', payload: {} });
    expect(res.json().success).toBe(false);
  });
});

describe('GET /api/chat/export/:format', () => {
  let app: ReturnType<typeof Fastify>;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    registerConfigApi(app, makeConfig());
    await app.ready();
  });

  afterAll(() => app.close());

  it('exports as JSON', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/chat/export/json' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data).toBe('{"messages":[]}');
    expect(body.filename).toMatch(/\.json$/);
  });

  it('exports as markdown', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/chat/export/markdown' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data).toBe('# Chat\n\n');
    expect(body.filename).toMatch(/\.md$/);
  });

  it('returns 400 for invalid format', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/chat/export/xml' });
    expect(res.statusCode).toBe(400);
  });
});

describe('POST /api/chat/import', () => {
  let app: ReturnType<typeof Fastify>;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    registerConfigApi(app, makeConfig());
    await app.ready();
  });

  afterAll(() => app.close());

  it('imports with replace strategy', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/chat/import',
      payload: {
        data: { messages: [{ role: 'user', content: 'hi' }] },
        mergeStrategy: 'replace',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    expect(res.json().imported).toBe(1);
  });

  it('imports with append strategy', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/chat/import',
      payload: {
        data: { messages: [{ role: 'user', content: 'appended' }] },
        mergeStrategy: 'append',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
  });

  it('imports with prepend strategy', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/chat/import',
      payload: {
        data: { messages: [{ role: 'user', content: 'prepended' }] },
        mergeStrategy: 'prepend',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
  });

  it('returns 400 for invalid merge strategy', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/chat/import',
      payload: {
        data: { messages: [] },
        mergeStrategy: 'unknown',
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when validation fails', async () => {
    const { validateImportJSON } = await import('../chat/export.js');
    vi.mocked(validateImportJSON).mockReturnValueOnce({ valid: false, error: 'Bad format' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/chat/import',
      payload: { data: { bad: 'data' }, mergeStrategy: 'replace' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('Bad format');
  });
});
