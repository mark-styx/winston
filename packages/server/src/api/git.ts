import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { WinstonConfig } from '../config.js';

const execFileAsync = promisify(execFile);

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, timeout: 10000, maxBuffer: 1024 * 1024 });
  return stdout;
}

export function registerGitApi(app: FastifyInstance, config: WinstonConfig) {
  // Check if directory is a git repo
  app.get('/api/git/status', async (_req, reply) => {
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
      await git(['add', ...files], cwd);
      return { success: true };
    } catch (err: any) {
      return reply.status(500).send({ error: err.message || 'git add failed' });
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
      await git(['reset', 'HEAD', ...files], cwd);
      return { success: true };
    } catch (err: any) {
      return reply.status(500).send({ error: err.message || 'git reset failed' });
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
    } catch (err: any) {
      return reply.status(500).send({ error: err.message || 'git commit failed' });
    }
  });

  // Diff for a file
  app.get<{ Querystring: { path?: string; staged?: string } }>('/api/git/diff', async (req) => {
    const cwd = config.project.directory;
    const { path: filePath, staged } = req.query;
    try {
      const args = ['diff'];
      if (staged === 'true') args.push('--cached');
      if (filePath) args.push(filePath);
      const output = await git(args, cwd);
      return { diff: output };
    } catch {
      return { diff: '' };
    }
  });
}
