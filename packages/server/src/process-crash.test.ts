import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// These tests spawn child processes that register the same handlers as index.ts,
// then trigger uncaughtException / unhandledRejection and verify the process
// logs the expected message and exits with code 1.

describe('Process-level crash protection', () => {
  it('exits with code 1 on uncaughtException and logs the error', async () => {
    // Inline script: register handler, then throw asynchronously
    const script = `
      process.on('uncaughtException', (err) => {
        console.error('[FATAL] Uncaught exception — shutting down:', err.message);
        process.exit(1);
      });
      setTimeout(() => { throw new Error('test-uncaught'); }, 10);
    `;

    try {
      await execFileAsync('node', ['-e', script]);
      expect.fail('Process should have exited with non-zero code');
    } catch (err: unknown) {
      const execErr = err as { code: number; stderr: string };
      expect(execErr.code).toBe(1);
      expect(execErr.stderr).toContain('[FATAL] Uncaught exception');
      expect(execErr.stderr).toContain('test-uncaught');
    }
  });

  it('exits with code 1 on unhandledRejection and logs the reason', async () => {
    const script = `
      process.on('unhandledRejection', (reason) => {
        const msg = reason instanceof Error ? reason.message : String(reason);
        console.error('[FATAL] Unhandled rejection — shutting down:', msg);
        process.exit(1);
      });
      Promise.reject(new Error('test-rejection'));
    `;

    try {
      await execFileAsync('node', ['-e', script]);
      expect.fail('Process should have exited with non-zero code');
    } catch (err: unknown) {
      const execErr = err as { code: number; stderr: string };
      expect(execErr.code).toBe(1);
      expect(execErr.stderr).toContain('[FATAL] Unhandled rejection');
      expect(execErr.stderr).toContain('test-rejection');
    }
  });
});
