import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import fastifyMultipart from '@fastify/multipart';
import { registerFilesApi } from './files.js';
import type { WinstonConfig } from '../config.js';

let testDir: string;
let app: ReturnType<typeof Fastify>;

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

beforeAll(async () => {
  testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'winston-files-test-'));

  // Seed the test directory with some files and subdirectories
  await fs.writeFile(path.join(testDir, 'hello.txt'), 'Hello, world!', 'utf-8');
  await fs.writeFile(path.join(testDir, 'app.ts'), 'const x = 1;\n', 'utf-8');
  await fs.mkdir(path.join(testDir, 'subdir'), { recursive: true });
  await fs.writeFile(path.join(testDir, 'subdir', 'nested.txt'), 'nested content', 'utf-8');

  app = Fastify({ logger: false });
  await app.register(fastifyMultipart, { limits: { fileSize: 50 * 1024 * 1024 } });
  registerFilesApi(app, testConfig);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await fs.rm(testDir, { recursive: true, force: true });
});

describe('GET /api/files', () => {
  it('lists files in a directory', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/files?path=${encodeURIComponent(testDir)}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.path).toBe(testDir);
    expect(Array.isArray(body.entries)).toBe(true);
    const names = body.entries.map((e: { name: string }) => e.name);
    expect(names).toContain('hello.txt');
    expect(names).toContain('app.ts');
    expect(names).toContain('subdir');
  });

  it('sorts directories before files', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/files?path=${encodeURIComponent(testDir)}` });
    const entries: { name: string; type: string }[] = res.json().entries;
    const dirIdx = entries.findIndex((e) => e.type === 'directory');
    const fileIdx = entries.findIndex((e) => e.type === 'file');
    expect(dirIdx).toBeLessThan(fileIdx);
  });

  it('includes file size for files', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/files?path=${encodeURIComponent(testDir)}` });
    const file = res.json().entries.find((e: { name: string; type: string }) => e.type === 'file');
    expect(typeof file.size).toBe('number');
  });
});

describe('GET /api/files/read', () => {
  it('returns file content', async () => {
    const filePath = path.join(testDir, 'hello.txt');
    const res = await app.inject({ method: 'GET', url: `/api/files/read?path=${encodeURIComponent(filePath)}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.content).toBe('Hello, world!');
    expect(body.path).toBe(filePath);
  });

  it('returns 400 when path is missing', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/files/read' });
    expect(res.statusCode).toBe(400);
  });

  it('throws for a non-existent file', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/files/read?path=${encodeURIComponent('/tmp/does-not-exist-xyz.txt')}`,
    });
    expect(res.statusCode).not.toBe(200);
  });
});

describe('PUT /api/files/write', () => {
  it('writes content to a file', async () => {
    const filePath = path.join(testDir, 'written.txt');
    const res = await app.inject({
      method: 'PUT',
      url: '/api/files/write',
      payload: { path: filePath, content: 'written content' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    const content = await fs.readFile(filePath, 'utf-8');
    expect(content).toBe('written content');
  });

  it('returns 400 when path is missing', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/files/write', payload: { content: 'x' } });
    expect(res.statusCode).toBe(400);
  });

  it('overwrites existing content', async () => {
    const filePath = path.join(testDir, 'hello.txt');
    await app.inject({ method: 'PUT', url: '/api/files/write', payload: { path: filePath, content: 'overwritten' } });
    const content = await fs.readFile(filePath, 'utf-8');
    expect(content).toBe('overwritten');
  });
});

describe('POST /api/files/mkdir', () => {
  it('creates a new directory', async () => {
    const dirPath = path.join(testDir, 'new-dir');
    const res = await app.inject({ method: 'POST', url: '/api/files/mkdir', payload: { path: dirPath } });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    const stat = await fs.stat(dirPath);
    expect(stat.isDirectory()).toBe(true);
  });

  it('creates nested directories (recursive)', async () => {
    const dirPath = path.join(testDir, 'a', 'b', 'c');
    const res = await app.inject({ method: 'POST', url: '/api/files/mkdir', payload: { path: dirPath } });
    expect(res.statusCode).toBe(200);
    const stat = await fs.stat(dirPath);
    expect(stat.isDirectory()).toBe(true);
  });

  it('returns 400 when path is missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/files/mkdir', payload: {} });
    expect(res.statusCode).toBe(400);
  });
});

describe('DELETE /api/files', () => {
  it('deletes a file', async () => {
    const filePath = path.join(testDir, 'to-delete.txt');
    await fs.writeFile(filePath, 'bye', 'utf-8');
    const res = await app.inject({ method: 'DELETE', url: `/api/files?path=${encodeURIComponent(filePath)}` });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    await expect(fs.access(filePath)).rejects.toThrow();
  });

  it('deletes a directory recursively', async () => {
    const dirPath = path.join(testDir, 'dir-to-delete');
    await fs.mkdir(dirPath, { recursive: true });
    await fs.writeFile(path.join(dirPath, 'file.txt'), 'x', 'utf-8');
    const res = await app.inject({ method: 'DELETE', url: `/api/files?path=${encodeURIComponent(dirPath)}` });
    expect(res.statusCode).toBe(200);
    await expect(fs.access(dirPath)).rejects.toThrow();
  });

  it('returns 400 when path is missing', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/api/files' });
    expect(res.statusCode).toBe(400);
  });
});

describe('POST /api/files/rename', () => {
  it('renames a file', async () => {
    const oldPath = path.join(testDir, 'rename-me.txt');
    const newPath = path.join(testDir, 'renamed.txt');
    await fs.writeFile(oldPath, 'content', 'utf-8');
    const res = await app.inject({
      method: 'POST',
      url: '/api/files/rename',
      payload: { oldPath, newPath },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    await expect(fs.access(oldPath)).rejects.toThrow();
    await expect(fs.access(newPath)).resolves.toBeUndefined();
  });

  it('returns 400 when oldPath is missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/files/rename', payload: { newPath: '/tmp/x' } });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when newPath is missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/files/rename', payload: { oldPath: '/tmp/x' } });
    expect(res.statusCode).toBe(400);
  });
});

describe('GET /api/files/list', () => {
  it('returns a flat list of all files recursively', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/files/list?path=${encodeURIComponent(testDir)}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.root).toBe(testDir);
    expect(Array.isArray(body.files)).toBe(true);
    // Should include nested file
    const nestedFile = path.join(testDir, 'subdir', 'nested.txt');
    expect(body.files).toContain(nestedFile);
  });

  it('excludes hidden files and node_modules', async () => {
    await fs.writeFile(path.join(testDir, '.hidden'), 'secret', 'utf-8');
    await fs.mkdir(path.join(testDir, 'node_modules'), { recursive: true });
    await fs.writeFile(path.join(testDir, 'node_modules', 'pkg.js'), '', 'utf-8');

    const res = await app.inject({ method: 'GET', url: `/api/files/list?path=${encodeURIComponent(testDir)}` });
    const { files } = res.json();
    expect(files.every((f: string) => !f.includes('.hidden'))).toBe(true);
    expect(files.every((f: string) => !f.includes('node_modules'))).toBe(true);
  });
});

describe('GET /api/files/search', () => {
  it('returns 400 when q is missing', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/files/search?path=${encodeURIComponent(testDir)}` });
    expect(res.statusCode).toBe(400);
  });

  it('finds files containing the search term', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/files/search?q=nested+content&path=${encodeURIComponent(testDir)}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.query).toBe('nested content');
    expect(Array.isArray(body.results)).toBe(true);
    // nested.txt contains "nested content"
    expect(body.results.some((r: { file: string }) => r.file.includes('nested.txt'))).toBe(true);
  });

  it('returns empty results when nothing matches', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/files/search?q=zzz_no_match_xyz&path=${encodeURIComponent(testDir)}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().results).toEqual([]);
  });
});

describe('POST /api/files/replace', () => {
  it('returns 400 when required fields are missing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/files/replace', payload: { search: 'x' } });
    expect(res.statusCode).toBe(400);
  });

  it('replaces text in a file', async () => {
    const filePath = path.join(testDir, 'replace-test.txt');
    await fs.writeFile(filePath, 'foo bar foo', 'utf-8');

    const res = await app.inject({
      method: 'POST',
      url: '/api/files/replace',
      payload: { search: 'foo', replace: 'baz', files: [filePath] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.replaced).toBe(1);
    const content = await fs.readFile(filePath, 'utf-8');
    expect(content).toBe('baz bar baz');
  });

  it('replaces with regex when regex=true', async () => {
    const filePath = path.join(testDir, 'regex-replace.txt');
    await fs.writeFile(filePath, 'hello world 123', 'utf-8');

    const res = await app.inject({
      method: 'POST',
      url: '/api/files/replace',
      payload: { search: '\\d+', replace: 'NUM', files: [filePath], regex: true },
    });
    expect(res.statusCode).toBe(200);
    const content = await fs.readFile(filePath, 'utf-8');
    expect(content).toBe('hello world NUM');
  });
});

describe('Path validation', () => {
  it('rejects paths with null bytes (read)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/files/read?path=/tmp/foo%00bar' });
    expect(res.statusCode).not.toBe(200);
  });

  it('rejects paths with null bytes (write)', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/files/write',
      payload: { path: '/tmp/foo\0bar', content: 'x' },
    });
    expect(res.statusCode).not.toBe(200);
  });
});

describe('GET /api/files/dirs', () => {
  it('returns only directories', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/files/dirs?path=${encodeURIComponent(testDir)}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Array.isArray(body.dirs)).toBe(true);
    // Every entry should be a directory object (name + path)
    body.dirs.forEach((d: { name: string; path: string }) => {
      expect(d).toHaveProperty('name');
      expect(d).toHaveProperty('path');
    });
    // Should NOT include files
    const dirNames = body.dirs.map((d: { name: string }) => d.name);
    expect(dirNames).not.toContain('hello.txt');
    expect(dirNames).toContain('subdir');
  });
});
