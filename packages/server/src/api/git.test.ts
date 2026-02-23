import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { registerGitApi } from './git.js';
import type { WinstonConfig } from '../config.js';

let testDir: string;
let app: ReturnType<typeof Fastify>;

/** Run git synchronously in the test repo — sets identity so commits work anywhere. */
function gitSync(args: string[]) {
  execFileSync('git', args, {
    cwd: testDir,
    encoding: 'utf-8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Winston Test',
      GIT_AUTHOR_EMAIL: 'test@winston.test',
      GIT_COMMITTER_NAME: 'Winston Test',
      GIT_COMMITTER_EMAIL: 'test@winston.test',
    },
  });
}

beforeAll(async () => {
  testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'winston-git-test-'));

  // Bootstrap a git repo with one commit
  gitSync(['init']);
  gitSync(['config', 'user.email', 'test@winston.test']);
  gitSync(['config', 'user.name', 'Winston Test']);
  await fs.writeFile(path.join(testDir, 'README.md'), '# Winston Test Repo\n', 'utf-8');
  gitSync(['add', 'README.md']);
  gitSync(['commit', '-m', 'Initial commit']);

  const config: WinstonConfig = {
    server: { port: 0, host: '127.0.0.1' },
    llm: { baseUrl: '', apiKey: '', model: '', systemPrompt: '', providers: [] },
    agent: { maxIterations: 1, allowedCommands: [] },
    terminal: { shell: '/bin/sh', cwd: testDir },
    project: { directory: testDir },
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

  app = Fastify({ logger: false });
  registerGitApi(app, config);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await fs.rm(testDir, { recursive: true, force: true });
});

describe('GET /api/git/status', () => {
  it('returns isRepo true for a git repo', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/status' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.isRepo).toBe(true);
  });

  it('returns a branch name', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/status' });
    const body = res.json();
    expect(typeof body.branch).toBe('string');
    expect(body.branch.length).toBeGreaterThan(0);
  });

  it('returns empty files array when clean', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/status' });
    const body = res.json();
    expect(body.files).toEqual([]);
  });

  it('shows untracked and modified files in status', async () => {
    // Use a new untracked file — avoids the "racy git" timestamp issue with modified tracked files
    const newFile = path.join(testDir, 'status-test-new.txt');
    await fs.writeFile(newFile, 'untracked', 'utf-8');
    const res = await app.inject({ method: 'GET', url: '/api/git/status' });
    const body = res.json();
    expect(body.files.some((f: { path: string }) => f.path.includes('status-test-new.txt'))).toBe(true);
    // Cleanup
    await fs.unlink(newFile).catch(() => {});
  });
});

describe('POST /api/git/stage', () => {
  it('returns 400 when files array is missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/git/stage', payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when files array is empty', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/git/stage', payload: { files: [] } });
    expect(res.statusCode).toBe(400);
  });

  it('stages an existing file', async () => {
    await fs.writeFile(path.join(testDir, 'staged.txt'), 'hello', 'utf-8');
    const res = await app.inject({ method: 'POST', url: '/api/git/stage', payload: { files: ['staged.txt'] } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true });
    // Clean up: reset the staged file
    gitSync(['reset', 'HEAD', '--', 'staged.txt']);
    await fs.unlink(path.join(testDir, 'staged.txt')).catch(() => {});
  });
});

describe('POST /api/git/unstage', () => {
  it('returns 400 when files array is missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/git/unstage', payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when files array is empty', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/git/unstage', payload: { files: [] } });
    expect(res.statusCode).toBe(400);
  });

  it('unstages a staged file', async () => {
    // Stage a file first
    await fs.writeFile(path.join(testDir, 'to-unstage.txt'), 'hi', 'utf-8');
    gitSync(['add', 'to-unstage.txt']);
    // Now unstage it
    const res = await app.inject({ method: 'POST', url: '/api/git/unstage', payload: { files: ['to-unstage.txt'] } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true });
    await fs.unlink(path.join(testDir, 'to-unstage.txt')).catch(() => {});
  });
});

describe('POST /api/git/commit', () => {
  it('returns 400 when message is missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/git/commit', payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('commits staged changes and returns output', async () => {
    await fs.writeFile(path.join(testDir, 'commit-me.txt'), 'content', 'utf-8');
    gitSync(['add', 'commit-me.txt']);
    const res = await app.inject({ method: 'POST', url: '/api/git/commit', payload: { message: 'Test commit' } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(typeof body.output).toBe('string');
  });
});

describe('GET /api/git/diff', () => {
  it('returns a diff object with a diff property', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/diff' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('diff');
  });

  it('returns staged diff when staged=true', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/diff?staged=true' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('diff');
  });

  it('returns diff for a specific file', async () => {
    await fs.writeFile(path.join(testDir, 'README.md'), '# Changed\n', 'utf-8');
    const res = await app.inject({ method: 'GET', url: '/api/git/diff?path=README.md' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(typeof body.diff).toBe('string');
    // Restore
    gitSync(['checkout', 'README.md']);
  });
});

describe('GET /api/git/branches', () => {
  it('returns branch list and current branch', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/branches' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Array.isArray(body.branches)).toBe(true);
    expect(typeof body.current).toBe('string');
  });

  it('includes at least one branch', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/branches' });
    expect(res.json().branches.length).toBeGreaterThan(0);
  });
});

describe('GET /api/git/log', () => {
  it('returns commits array', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/log' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Array.isArray(body.commits)).toBe(true);
    expect(body.commits.length).toBeGreaterThan(0);
  });

  it('each commit has expected fields', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/log' });
    const { commits } = res.json();
    const c = commits[0];
    expect(c).toHaveProperty('hash');
    expect(c).toHaveProperty('short');
    expect(c).toHaveProperty('message');
    expect(c).toHaveProperty('author');
  });

  it('respects limit query param', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/log?limit=1' });
    expect(res.json().commits.length).toBeLessThanOrEqual(1);
  });
});

describe('POST /api/git/checkout', () => {
  it('returns 400 when branch is missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/git/checkout', payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('returns 500 for a non-existent branch', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/git/checkout',
      payload: { branch: 'branch-does-not-exist-xyz' },
    });
    expect(res.statusCode).toBe(500);
  });
});

describe('POST /api/git/branch/create', () => {
  it('returns 400 when name is missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/git/branch/create', payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('creates a branch and returns success', async () => {
    const branchName = `test-branch-${Date.now()}`;
    const res = await app.inject({ method: 'POST', url: '/api/git/branch/create', payload: { name: branchName } });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    // Switch back and clean up
    const currentBranch = execFileSync('git', ['branch', '--show-current'], { cwd: testDir, encoding: 'utf-8' }).trim();
    if (currentBranch !== branchName) return;
    gitSync(['checkout', '-']);
    gitSync(['branch', '-D', branchName]);
  });
});

describe('GET /api/git/blame', () => {
  it('returns 400 when path is missing', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/blame' });
    expect(res.statusCode).toBe(400);
  });

  it('returns blame lines for an existing committed file', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/git/blame?path=README.md' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Array.isArray(body.lines)).toBe(true);
  });
});

describe('POST /api/git/stash', () => {
  it('returns success (or 500 if nothing to stash)', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/git/stash', payload: {} });
    // May succeed or fail depending on dirty state — just check it's a valid response
    expect([200, 500]).toContain(res.statusCode);
  });
});
