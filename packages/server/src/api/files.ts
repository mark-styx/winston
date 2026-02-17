import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import type { FastifyInstance } from 'fastify';
import type { WinstonConfig } from '../config.js';

const execFileAsync = promisify(execFile);

const PRETTIER_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.scss',
  '.html',
  '.md',
  '.yaml',
  '.yml',
]);

/** Save a timestamped snapshot of a file's content. */
async function saveFileSnapshot(filePath: string, content: string, maxSnapshots: number): Promise<void> {
  const historyDir = path.join(os.homedir(), '.winston', 'file-history', filePath.replace(/\//g, '__'));
  await fs.mkdir(historyDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/:/g, '-');
  const snapshotFile = path.join(historyDir, `${timestamp}.txt`);
  await fs.writeFile(snapshotFile, content, 'utf-8');
  // Prune: keep only the last maxSnapshots
  const entries = await fs.readdir(historyDir);
  const snapshots = entries.filter((e) => e.endsWith('.txt')).sort();
  if (snapshots.length > maxSnapshots) {
    const toDelete = snapshots.slice(0, snapshots.length - maxSnapshots);
    await Promise.all(toDelete.map((f) => fs.unlink(path.join(historyDir, f))));
  }
}

/** Validate and normalize a file path. Rejects null bytes. */
function validatePath(inputPath: string): string {
  if (inputPath.includes('\0')) {
    throw new Error('Invalid path: contains null bytes');
  }
  return path.resolve(inputPath);
}

/** Sanitize an uploaded filename to prevent directory traversal. */
function sanitizeFilename(filename: string): string {
  if (!filename || filename.includes('\0')) {
    throw new Error('Invalid filename');
  }
  const sanitized = path.basename(filename);
  if (!sanitized || sanitized === '.' || sanitized === '..') {
    throw new Error('Invalid filename');
  }
  return sanitized;
}

interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
}

/** Directories to skip during recursive listing and directory browsing. */
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  'dist',
  'build',
  '__pycache__',
  '.cache',
  '.Trash',
  '.DS_Store',
  'target',
]);

const MAX_RECURSIVE_DEPTH = 10;
const MAX_RECURSIVE_FILES = 2000;
const SEARCH_MAX_RESULTS_DEFAULT = 50;
const SEARCH_TIMEOUT_MS = 10000;
const SEARCH_MAX_BUFFER = 1024 * 1024;
const SEARCH_LINE_MAX_BUFFER = 256 * 1024;
const SEARCH_LINE_TIMEOUT_MS = 5000;
const SEARCH_MAX_LINES_PER_FILE = 10;

export function registerFilesApi(app: FastifyInstance, config?: WinstonConfig) {
  // List directories only (for folder picker)
  app.get<{ Querystring: { path?: string; showHidden?: string } }>('/api/files/dirs', async (req) => {
    const homedir = process.env.HOME || process.env.USERPROFILE || '/';
    const dirPath = req.query.path || homedir;
    const resolved = validatePath(dirPath);
    const showHidden = req.query.showHidden === '1';

    const entries = await fs.readdir(resolved, { withFileTypes: true });
    const dirs: { name: string; path: string }[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      if (!showHidden && entry.name.startsWith('.')) continue;
      dirs.push({ name: entry.name, path: path.join(resolved, entry.name) });
    }

    dirs.sort((a, b) => a.name.localeCompare(b.name));
    return { path: resolved, dirs, home: homedir };
  });

  // List directory contents
  app.get<{ Querystring: { path?: string } }>('/api/files', async (req) => {
    const dirPath = req.query.path || process.cwd();
    const resolved = validatePath(dirPath);

    const entries = await fs.readdir(resolved, { withFileTypes: true });
    const files: FileEntry[] = [];

    for (const entry of entries) {
      // Skip hidden files and node_modules
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;

      const fullPath = path.join(resolved, entry.name);
      const isDir = entry.isDirectory();

      let size: number | undefined;
      if (!isDir) {
        try {
          const stat = await fs.stat(fullPath);
          size = stat.size;
        } catch {
          // skip files we can't stat
        }
      }

      files.push({
        name: entry.name,
        path: fullPath,
        type: isDir ? 'directory' : 'file',
        size,
      });
    }

    // Sort: directories first, then alphabetical
    files.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return { path: resolved, entries: files };
  });

  // Serve raw file (for images, etc.)
  app.get<{ Querystring: { path: string } }>('/api/files/raw', async (req, reply) => {
    const filePath = req.query.path;
    if (!filePath) {
      return reply.status(400).send({ error: 'path is required' });
    }
    const resolved = validatePath(filePath);
    const ext = path.extname(resolved).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml',
      '.webp': 'image/webp',
      '.ico': 'image/x-icon',
      '.bmp': 'image/bmp',
      '.avif': 'image/avif',
    };
    const mime = mimeMap[ext] || 'application/octet-stream';
    const data = await fs.readFile(resolved);
    return reply.type(mime).send(data);
  });

  // Read file content
  app.get<{ Querystring: { path: string } }>('/api/files/read', async (req, reply) => {
    const filePath = req.query.path;
    if (!filePath) {
      return reply.status(400).send({ error: 'path is required' });
    }

    const resolved = validatePath(filePath);
    const content = await fs.readFile(resolved, 'utf-8');
    return { path: resolved, content };
  });

  // Write file content
  app.put<{ Body: { path: string; content: string } }>('/api/files/write', async (req, reply) => {
    const { path: filePath, content } = req.body;
    if (!filePath || content === undefined) {
      return reply.status(400).send({ error: 'path and content are required' });
    }

    const resolved = validatePath(filePath);
    await fs.writeFile(resolved, content, 'utf-8');

    // Save file history snapshot if enabled
    if (config?.editor?.historyEnabled !== false) {
      const maxSnapshots = config?.editor?.historyMaxSnapshots ?? 20;
      saveFileSnapshot(resolved, content, maxSnapshots).catch(() => {});
    }

    return { path: resolved, success: true };
  });

  // Format file content via prettier
  app.post<{ Body: { path: string; content: string } }>('/api/files/format', async (req, reply) => {
    const { path: filePath, content } = req.body;
    if (!filePath || content === undefined) {
      return reply.status(400).send({ error: 'path and content are required' });
    }

    const resolved = validatePath(filePath);
    const ext = path.extname(resolved).toLowerCase();

    if (!PRETTIER_EXTS.has(ext)) {
      return { formatted: content, changed: false };
    }

    try {
      const bin = path.join(process.cwd(), 'node_modules', '.bin', 'prettier');
      const formatted = execFileSync(bin, ['--stdin-filepath', resolved], {
        input: content,
        encoding: 'utf8',
        cwd: process.cwd(),
        timeout: 10000,
      });
      return { formatted, changed: formatted !== content };
    } catch {
      return { formatted: content, changed: false };
    }
  });

  // Create directory
  app.post<{ Body: { path: string } }>('/api/files/mkdir', async (req, reply) => {
    const { path: dirPath } = req.body;
    if (!dirPath) {
      return reply.status(400).send({ error: 'path is required' });
    }

    const resolved = validatePath(dirPath);
    await fs.mkdir(resolved, { recursive: true });
    return { path: resolved, success: true };
  });

  // Delete file or directory
  app.delete<{ Querystring: { path: string } }>('/api/files', async (req, reply) => {
    const filePath = req.query.path;
    if (!filePath) {
      return reply.status(400).send({ error: 'path is required' });
    }

    const resolved = validatePath(filePath);
    await fs.rm(resolved, { recursive: true });
    return { path: resolved, success: true };
  });

  // Rename/move file or directory
  app.post<{ Body: { oldPath: string; newPath: string } }>('/api/files/rename', async (req, reply) => {
    const { oldPath, newPath } = req.body;
    if (!oldPath || !newPath) {
      return reply.status(400).send({ error: 'oldPath and newPath are required' });
    }

    const resolvedOld = validatePath(oldPath);
    const resolvedNew = validatePath(newPath);
    await fs.rename(resolvedOld, resolvedNew);
    return { oldPath: resolvedOld, newPath: resolvedNew, success: true };
  });

  // List all files recursively (for fuzzy finder)
  app.get<{ Querystring: { path?: string } }>('/api/files/list', async (req) => {
    const dir = validatePath(req.query.path || process.cwd());
    const files: string[] = [];

    async function walk(current: string, depth: number) {
      if (depth > MAX_RECURSIVE_DEPTH || files.length > MAX_RECURSIVE_FILES) return;
      try {
        const entries = await fs.readdir(current, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
          const full = path.join(current, entry.name);
          if (entry.isDirectory()) {
            await walk(full, depth + 1);
          } else {
            files.push(full);
          }
        }
      } catch {
        /* skip unreadable dirs */
      }
    }

    await walk(dir, 0);
    return { root: dir, files };
  });

  // Upload file (multipart)
  app.post('/api/files/upload', async (req, reply) => {
    const parts = req.parts();
    let destDir = process.cwd();
    const bufferedFiles: Array<{ filename: string; data: Buffer }> = [];

    for await (const part of parts) {
      if (part.type === 'field' && part.fieldname === 'path') {
        destDir = validatePath(String(part.value));
      }
      if (part.type === 'file' && part.filename) {
        const safeName = sanitizeFilename(part.filename);
        const chunks: Buffer[] = [];
        for await (const chunk of part.file) {
          chunks.push(chunk);
        }
        bufferedFiles.push({ filename: safeName, data: Buffer.concat(chunks) });
      }
    }

    if (bufferedFiles.length === 0) {
      return reply.status(400).send({ error: 'No file uploaded' });
    }

    let savedPath = '';
    for (const file of bufferedFiles) {
      const dest = validatePath(path.join(destDir, file.filename));
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, file.data);
      savedPath = dest;
    }

    return { success: true, path: savedPath };
  });

  // Search files with grep
  app.get<{ Querystring: { q: string; path?: string; maxResults?: string; regex?: string; ignoreCase?: string } }>(
    '/api/files/search',
    async (req, reply) => {
      const { q, path: searchPath, maxResults, regex, ignoreCase } = req.query;
      if (!q) {
        return reply.status(400).send({ error: 'q (query) is required' });
      }

      const dir = validatePath(searchPath || process.cwd());
      const limit = parseInt(maxResults || String(SEARCH_MAX_RESULTS_DEFAULT), 10);

      // Each --include must be a separate flag (brace expansion is a shell feature, not supported by execFile)
      const includeExts = [
        'ts',
        'tsx',
        'js',
        'jsx',
        'json',
        'md',
        'css',
        'html',
        'py',
        'rs',
        'go',
        'sh',
        'yaml',
        'yml',
        'toml',
        'sql',
        'txt',
      ];
      const grepFlags: string[] = ['-rn', ...includeExts.map((ext) => `--include=*.${ext}`)];
      if (ignoreCase === '1') grepFlags.push('-i');
      if (!regex || regex !== '1') grepFlags.push('-F'); // fixed string (non-regex) by default

      try {
        const { stdout } = await execFileAsync('grep', [...grepFlags, '-l', '--', q, dir], {
          maxBuffer: SEARCH_MAX_BUFFER,
          timeout: SEARCH_TIMEOUT_MS,
        });

        const files = stdout.trim().split('\n').filter(Boolean).slice(0, limit);

        // Get matching lines for each file
        const results: Array<{ file: string; matches: Array<{ line: number; content: string }> }> = [];

        const lineFlags = ['-n'];
        if (ignoreCase === '1') lineFlags.push('-i');
        if (!regex || regex !== '1') lineFlags.push('-F');

        for (const file of files) {
          try {
            const { stdout: lineOutput } = await execFileAsync('grep', [...lineFlags, q, file], {
              maxBuffer: SEARCH_LINE_MAX_BUFFER,
              timeout: SEARCH_LINE_TIMEOUT_MS,
            });

            const matches = lineOutput
              .trim()
              .split('\n')
              .filter(Boolean)
              .slice(0, SEARCH_MAX_LINES_PER_FILE)
              .map((line) => {
                const colonIdx = line.indexOf(':');
                return {
                  line: parseInt(line.substring(0, colonIdx), 10),
                  content: line.substring(colonIdx + 1).trim(),
                };
              });

            results.push({ file, matches });
          } catch {
            results.push({ file, matches: [] });
          }
        }

        return { query: q, results };
      } catch (err: unknown) {
        // grep returns exit code 1 when no matches found
        if (err && typeof err === 'object' && 'code' in err && err.code === 1) {
          return { query: q, results: [] };
        }
        return reply.status(500).send({ error: err instanceof Error ? err.message : 'Search failed' });
      }
    },
  );

  // Replace in files
  app.post<{ Body: { search: string; replace: string; files: string[]; regex?: boolean; ignoreCase?: boolean } }>(
    '/api/files/replace',
    async (req, reply) => {
      const { search, replace, files, regex, ignoreCase } = req.body;
      if (!search || replace === undefined || !files?.length) {
        return reply.status(400).send({ error: 'search, replace, and files are required' });
      }
      let replaced = 0;
      const errors: string[] = [];
      for (const filePath of files) {
        try {
          const resolved = validatePath(filePath);
          const content = await fs.readFile(resolved, 'utf-8');
          let updated: string;
          if (regex) {
            const flags = 'g' + (ignoreCase ? 'i' : '');
            const re = new RegExp(search, flags);
            updated = content.replace(re, replace);
          } else if (ignoreCase) {
            const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
            updated = content.replace(re, replace);
          } else {
            updated = content.split(search).join(replace);
          }
          if (updated !== content) {
            await fs.writeFile(resolved, updated, 'utf-8');
            replaced++;
          }
        } catch (err: unknown) {
          errors.push(`${filePath}: ${err instanceof Error ? err.message : 'unknown error'}`);
        }
      }
      return { replaced, errors };
    },
  );

  // List file history snapshots
  app.get<{ Querystring: { path: string } }>('/api/files/history', async (req, reply) => {
    const { path: filePath } = req.query;
    if (!filePath) {
      return reply.status(400).send({ error: 'path is required' });
    }
    const resolved = validatePath(filePath);
    const historyDir = path.join(os.homedir(), '.winston', 'file-history', resolved.replace(/\//g, '__'));
    try {
      const entries = await fs.readdir(historyDir);
      const snapshots = await Promise.all(
        entries
          .filter((e) => e.endsWith('.txt'))
          .sort()
          .reverse()
          .map(async (filename) => {
            const stat = await fs.stat(path.join(historyDir, filename)).catch(() => null);
            const timestamp = filename.replace('.txt', '').replace(/-(\d{2})-(\d{2})-(\d{3})Z$/, ':$1:$2.$3Z');
            return { timestamp, size: stat?.size ?? 0, filename };
          }),
      );
      return { snapshots };
    } catch {
      return { snapshots: [] };
    }
  });

  // Get file history snapshot content
  app.get<{ Querystring: { path: string; snapshot: string } }>('/api/files/history/content', async (req, reply) => {
    const { path: filePath, snapshot } = req.query;
    if (!filePath || !snapshot) {
      return reply.status(400).send({ error: 'path and snapshot are required' });
    }
    const resolved = validatePath(filePath);
    // Validate snapshot filename (no path traversal)
    if (snapshot.includes('/') || snapshot.includes('\\') || !snapshot.endsWith('.txt')) {
      return reply.status(400).send({ error: 'invalid snapshot name' });
    }
    const historyDir = path.join(os.homedir(), '.winston', 'file-history', resolved.replace(/\//g, '__'));
    const snapshotPath = path.join(historyDir, snapshot);
    const content = await fs.readFile(snapshotPath, 'utf-8');
    return { content };
  });

  // Restore file from history snapshot
  app.post<{ Body: { path: string; snapshot: string } }>('/api/files/history/restore', async (req, reply) => {
    const { path: filePath, snapshot } = req.body;
    if (!filePath || !snapshot) {
      return reply.status(400).send({ error: 'path and snapshot are required' });
    }
    const resolved = validatePath(filePath);
    if (snapshot.includes('/') || snapshot.includes('\\') || !snapshot.endsWith('.txt')) {
      return reply.status(400).send({ error: 'invalid snapshot name' });
    }
    const historyDir = path.join(os.homedir(), '.winston', 'file-history', resolved.replace(/\//g, '__'));
    const snapshotPath = path.join(historyDir, snapshot);
    const content = await fs.readFile(snapshotPath, 'utf-8');
    await fs.writeFile(resolved, content, 'utf-8');
    // Save a new snapshot for the restore action
    if (config?.editor?.historyEnabled !== false) {
      const maxSnapshots = config?.editor?.historyMaxSnapshots ?? 20;
      saveFileSnapshot(resolved, content, maxSnapshots).catch(() => {});
    }
    return { path: resolved, success: true };
  });
}
