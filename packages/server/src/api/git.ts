import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { WinstonConfig } from '../config.js';

const execFileAsync = promisify(execFile);

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) return err.message;
  return fallback;
}

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, timeout: 10000, maxBuffer: 1024 * 1024 });
  return stdout;
}

export function registerGitApi(app: FastifyInstance, config: WinstonConfig) {
  // Check if directory is a git repo
  app.get('/api/git/status', async () => {
    const cwd = config.project.directory;
    try {
      const statusOutput = await git(['status', '--porcelain'], cwd);
      const branchOutput = await git(['branch', '--show-current'], cwd);

      const files: Array<{ path: string; status: string }> = [];
      for (const line of statusOutput.trim().split('\n')) {
        if (!line.trim()) continue;
        const status = line.substring(0, 2).trim();
        const filePath = line.substring(3);
        files.push({ path: filePath, status });
      }

      return {
        isRepo: true,
        branch: branchOutput.trim(),
        files,
      };
    } catch {
      return { isRepo: false, branch: '', files: [] };
    }
  });

  // Stage files
  app.post<{ Body: { files: string[] } }>('/api/git/stage', async (req, reply) => {
    const cwd = config.project.directory;
    const { files } = req.body;
    if (!files || files.length === 0) {
      return reply.status(400).send({ error: 'files array is required' });
    }
    try {
      await git(['add', '--', ...files], cwd);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'git add failed') });
    }
  });

  // Unstage files
  app.post<{ Body: { files: string[] } }>('/api/git/unstage', async (req, reply) => {
    const cwd = config.project.directory;
    const { files } = req.body;
    if (!files || files.length === 0) {
      return reply.status(400).send({ error: 'files array is required' });
    }
    try {
      await git(['reset', 'HEAD', '--', ...files], cwd);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'git reset failed') });
    }
  });

  // Commit
  app.post<{ Body: { message: string } }>('/api/git/commit', async (req, reply) => {
    const cwd = config.project.directory;
    const { message } = req.body;
    if (!message) {
      return reply.status(400).send({ error: 'message is required' });
    }
    try {
      const output = await git(['commit', '-m', message], cwd);
      return { success: true, output: output.trim() };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'git commit failed') });
    }
  });

  // Diff for a file
  app.get<{ Querystring: { path?: string; staged?: string } }>('/api/git/diff', async (req) => {
    const cwd = config.project.directory;
    const { path: filePath, staged } = req.query;
    try {
      const args = ['diff'];
      if (staged === 'true') args.push('--cached');
      if (filePath) args.push('--', filePath);
      const output = await git(args, cwd);
      return { diff: output };
    } catch {
      return { diff: '' };
    }
  });

  // List branches
  app.get('/api/git/branches', async () => {
    const cwd = config.project.directory;
    try {
      const output = await git(['branch', '-a', '--format=%(refname:short)\t%(HEAD)\t%(upstream:short)'], cwd);
      const current = (await git(['branch', '--show-current'], cwd)).trim();
      const branches = output
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const parts = line.split('\t');
          const name = parts[0] ?? '';
          const head = parts[1] ?? '';
          const upstream = parts[2];
          return {
            name: name.trim(),
            current: head.trim() === '*',
            upstream: upstream?.trim() || null,
            isRemote: name.startsWith('origin/'),
          };
        });
      return { branches, current };
    } catch {
      return { branches: [], current: '' };
    }
  });

  // Switch branch
  app.post<{ Body: { branch: string } }>('/api/git/checkout', async (req, reply) => {
    const cwd = config.project.directory;
    const { branch } = req.body;
    if (!branch) return reply.status(400).send({ error: 'branch is required' });
    try {
      await git(['checkout', branch], cwd);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'checkout failed') });
    }
  });

  // Create branch
  app.post<{ Body: { name: string; startPoint?: string } }>('/api/git/branch/create', async (req, reply) => {
    const cwd = config.project.directory;
    const { name, startPoint } = req.body;
    if (!name) return reply.status(400).send({ error: 'name is required' });
    try {
      const args = ['checkout', '-b', name];
      if (startPoint) args.push(startPoint);
      await git(args, cwd);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'create branch failed') });
    }
  });

  // Delete branch
  app.delete<{ Body: { branch: string; force?: boolean } }>('/api/git/branch', async (req, reply) => {
    const cwd = config.project.directory;
    const { branch, force } = req.body;
    if (!branch) return reply.status(400).send({ error: 'branch is required' });
    try {
      await git(['branch', force ? '-D' : '-d', branch], cwd);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'delete branch failed') });
    }
  });

  // Git log
  app.get<{ Querystring: { limit?: string } }>('/api/git/log', async (req) => {
    const cwd = config.project.directory;
    const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);
    try {
      const output = await git(['log', `--max-count=${limit}`, '--format=%H\t%h\t%s\t%an\t%ar'], cwd);
      const commits = output
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [hash, short, message, author, date] = line.split('\t');
          return { hash, short, message, author, date };
        });
      return { commits };
    } catch {
      return { commits: [] };
    }
  });

  // Stash
  app.post<{ Body: { message?: string } }>('/api/git/stash', async (req, reply) => {
    const cwd = config.project.directory;
    try {
      const args = ['stash', 'push'];
      if (req.body?.message) args.push('-m', req.body.message);
      await git(args, cwd);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'stash failed') });
    }
  });

  // Stash pop
  app.post('/api/git/stash/pop', async (_req, reply) => {
    const cwd = config.project.directory;
    try {
      await git(['stash', 'pop'], cwd);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'stash pop failed') });
    }
  });

  // Blame
  app.get<{ Querystring: { path: string } }>('/api/git/blame', async (req, reply) => {
    const cwd = config.project.directory;
    const { path: filePath } = req.query;
    if (!filePath) return reply.status(400).send({ error: 'path is required' });
    try {
      const output = await git(['blame', '--porcelain', '--', filePath], cwd);
      const lines: Array<{ hash: string; author: string; date: string; line: number }> = [];
      const blameLines = output.split('\n');
      let i = 0;
      while (i < blameLines.length) {
        const headerMatch = blameLines[i]?.match(/^([0-9a-f]{40})\s+(\d+)\s+(\d+)/);
        if (headerMatch) {
          const hash = headerMatch[1] ?? '';
          const lineNum = parseInt(headerMatch[3] ?? '0', 10);
          let author = '';
          let date = '';
          i++;
          while (i < blameLines.length && !blameLines[i]?.startsWith('\t')) {
            const blameLine = blameLines[i] ?? '';
            if (blameLine.startsWith('author ')) author = blameLine.substring(7);
            if (blameLine.startsWith('author-time ')) {
              const ts = parseInt(blameLine.substring(12), 10);
              const d = new Date(ts * 1000);
              const now = Date.now();
              const diffDays = Math.floor((now - d.getTime()) / (86400 * 1000));
              if (diffDays < 1) date = 'today';
              else if (diffDays < 7) date = `${diffDays}d ago`;
              else if (diffDays < 30) date = `${Math.floor(diffDays / 7)}w ago`;
              else if (diffDays < 365) date = `${Math.floor(diffDays / 30)}mo ago`;
              else date = `${Math.floor(diffDays / 365)}y ago`;
            }
            i++;
          }
          lines.push({ hash: hash.substring(0, 8), author, date, line: lineNum });
        }
        i++;
      }
      return { lines };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'git blame failed') });
    }
  });

  // Fetch
  app.post('/api/git/fetch', async (_req, reply) => {
    const cwd = config.project.directory;
    try {
      const output = await git(['fetch', '--all', '--prune'], cwd);
      return { success: true, output: output.trim() };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'git fetch failed') });
    }
  });

  // Pull
  app.post('/api/git/pull', async (_req, reply) => {
    const cwd = config.project.directory;
    try {
      const output = await git(['pull'], cwd);
      return { success: true, output: output.trim() };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'git pull failed') });
    }
  });

  // Push
  app.post<{ Body: { force?: boolean } }>('/api/git/push', async (req, reply) => {
    const cwd = config.project.directory;
    try {
      const args = ['push'];
      if (req.body?.force) args.push('--force-with-lease');
      // Set upstream if needed
      const branch = (await git(['branch', '--show-current'], cwd)).trim();
      try {
        await git(['rev-parse', '--abbrev-ref', `${branch}@{upstream}`], cwd);
      } catch {
        args.push('-u', 'origin', branch);
      }
      const output = await git(args, cwd);
      return { success: true, output: output.trim() };
    } catch (err: unknown) {
      return reply.status(500).send({ error: errorMessage(err, 'git push failed') });
    }
  });
}
