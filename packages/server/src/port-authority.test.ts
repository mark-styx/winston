import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { WinstonConfig } from './config.js';
import { assignPortFromAuthority } from './port-authority.js';

function makeConfig(): WinstonConfig {
  return {
    server: { port: 3000, host: '0.0.0.0', authToken: '' },
    llm: { baseUrl: '', apiKey: '', model: '', systemPrompt: '', providers: [] },
    agent: { maxIterations: 10, allowedCommands: ['*'] },
    terminal: { shell: '/bin/zsh', cwd: '/tmp' },
    project: { directory: '/Users/mark/sentinel/winston' },
    cli: { claudePath: '', cursorPath: '' },
    chat: {
      maxMessages: 500,
      maxDisplayItems: 500,
      archiveThreshold: 1000,
      compressionEnabled: true,
      archiveDirectory: '/tmp',
    },
    editor: { formatOnSave: false, historyEnabled: true, historyMaxSnapshots: 20 },
    sentinel: { enabled: false, chesterGatewayUrl: '', pollIntervalMs: 5000, fallbackUrls: [] },
    quickCommands: [],
  };
}

describe('assignPortFromAuthority', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.WINSTON_PORT_AUTHORITY;
    delete process.env.WINSTON_PORT_PROJECT;
  });

  afterEach(() => {
    delete process.env.WINSTON_PORT_AUTHORITY;
    delete process.env.WINSTON_PORT_PROJECT;
  });

  it('assigns returned port to config', async () => {
    const config = makeConfig();
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ port: 8006 }),
    } as Response);

    const port = await assignPortFromAuthority(config);
    expect(port).toBe(8006);
    expect(config.server.port).toBe(8006);
  });

  it('returns null on bad response without changing config', async () => {
    const config = makeConfig();
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ port: -1 }),
    } as Response);

    const port = await assignPortFromAuthority(config);
    expect(port).toBeNull();
    expect(config.server.port).toBe(3000);
  });

  it('can be disabled via env', async () => {
    const config = makeConfig();
    process.env.WINSTON_PORT_AUTHORITY = '0';
    const fetchSpy = vi.spyOn(global, 'fetch');

    const port = await assignPortFromAuthority(config);
    expect(port).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('uses WINSTON_PORT_PROJECT override when provided', async () => {
    const config = makeConfig();
    process.env.WINSTON_PORT_PROJECT = 'winston';
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ port: 8006 }),
    } as Response);

    await assignPortFromAuthority(config);
    const options = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(options?.body).toContain('"project":"winston"');
  });
});
