import pty from 'node-pty';
import type { IPty } from 'node-pty';
import type { WinstonConfig } from '../config.js';

export interface PtySession {
  id: string;
  process: IPty;
}

export class PtyManager {
  private sessions = new Map<string, PtySession>();
  private config: WinstonConfig;

  constructor(config: WinstonConfig) {
    this.config = config;
  }

  create(sessionId: string, cols = 80, rows = 24): PtySession {
    if (this.sessions.has(sessionId)) {
      return this.sessions.get(sessionId)!;
    }

    const shell = this.config.terminal.shell;
    const cwd = this.config.project.directory || this.config.terminal.cwd;

    const process = pty.spawn(shell, [], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env: {
        ...globalThis.process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
      },
    });

    const session: PtySession = { id: sessionId, process };
    this.sessions.set(sessionId, session);
    return session;
  }

  get(sessionId: string): PtySession | undefined {
    return this.sessions.get(sessionId);
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.process.resize(cols, rows);
    }
  }

  destroy(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.process.kill();
      this.sessions.delete(sessionId);
    }
  }

  destroyAll(): void {
    for (const [id] of this.sessions) {
      this.destroy(id);
    }
  }
}
