import pty from 'node-pty';
import type { IPty } from 'node-pty';
import type { WinstonConfig } from '../config.js';

export interface PtySession {
  id: string;
  name: string;
  projectDir: string;
  process: IPty;
}

export class PtyManager {
  private sessions = new Map<string, PtySession>();
  private buffers = new Map<string, string>();
  // Multiple sockets can be attached to the same PTY (multiple tabs/windows)
  private dataHandlers = new Map<string, Set<(data: string) => void>>();
  private exitHandlers = new Map<string, Set<(exitCode: number) => void>>();
  private config: WinstonConfig;
  private nextId = 1;

  private static MAX_BUFFER = 100_000; // ~100KB scrollback per session

  constructor(config: WinstonConfig) {
    this.config = config;
  }

  /** List active sessions for a given project directory. */
  listSessions(projectDir: string): { id: string; name: string }[] {
    const result: { id: string; name: string }[] = [];
    for (const session of this.sessions.values()) {
      if (session.projectDir === projectDir) {
        result.push({ id: session.id, name: session.name });
      }
    }
    return result;
  }

  /** Generate a unique session ID. */
  generateId(): string {
    return `term-${this.nextId++}`;
  }

  create(sessionId: string, cols = 80, rows = 24, opts?: { name?: string; projectDir?: string }): PtySession {
    if (this.sessions.has(sessionId)) {
      return this.sessions.get(sessionId)!;
    }

    const shell = this.config.terminal.shell;
    const cwd = opts?.projectDir || this.config.project.directory || this.config.terminal.cwd;

    const proc = pty.spawn(shell, [], {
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

    const sessionName = opts?.name || sessionId;
    const projectDir = opts?.projectDir || this.config.project.directory || this.config.terminal.cwd;
    const session: PtySession = { id: sessionId, name: sessionName, projectDir, process: proc };
    this.sessions.set(sessionId, session);
    this.buffers.set(sessionId, '');
    this.dataHandlers.set(sessionId, new Set());
    this.exitHandlers.set(sessionId, new Set());

    // Always buffer output; broadcast to all attached handlers
    proc.onData((data: string) => {
      let buf = (this.buffers.get(sessionId) || '') + data;
      if (buf.length > PtyManager.MAX_BUFFER) {
        buf = buf.slice(-PtyManager.MAX_BUFFER);
      }
      this.buffers.set(sessionId, buf);

      const handlers = this.dataHandlers.get(sessionId);
      if (handlers) {
        for (const handler of handlers) handler(data);
      }
    });

    // Clean up when the process exits
    proc.onExit(({ exitCode }) => {
      const handlers = this.exitHandlers.get(sessionId);
      if (handlers) {
        for (const handler of handlers) handler(exitCode);
      }
      this.cleanup(sessionId);
    });

    return session;
  }

  get(sessionId: string): PtySession | undefined {
    return this.sessions.get(sessionId);
  }

  /** Check if a session exists and its PTY process is alive. */
  isAlive(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  /** Attach a WS to this PTY. Returns buffered output to replay into the client. */
  attach(sessionId: string, onData: (data: string) => void, onExit: (exitCode: number) => void): string {
    this.dataHandlers.get(sessionId)?.add(onData);
    this.exitHandlers.get(sessionId)?.add(onExit);
    return this.buffers.get(sessionId) || '';
  }

  /** Detach a specific WS handler — PTY stays alive, output keeps buffering. */
  detach(sessionId: string, onData: (data: string) => void, onExit: (exitCode: number) => void): void {
    this.dataHandlers.get(sessionId)?.delete(onData);
    this.exitHandlers.get(sessionId)?.delete(onExit);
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
    }
    this.cleanup(sessionId);
  }

  private cleanup(sessionId: string): void {
    this.sessions.delete(sessionId);
    this.buffers.delete(sessionId);
    this.dataHandlers.delete(sessionId);
    this.exitHandlers.delete(sessionId);
  }

  destroyAll(): void {
    for (const id of [...this.sessions.keys()]) {
      this.destroy(id);
    }
  }

  /** Get buffered scrollback for a session. Returns last 1000 lines. */
  getBuffer(sessionId: string): string {
    const buf = this.buffers.get(sessionId) || '';
    if (!buf) return '';

    // Return last 1000 lines
    const lines = buf.split('\n');
    return lines.slice(-1000).join('\n');
  }

  /** Get working directory for a session. Currently returns the initial projectDir.
   * Future: Parse OSC 7 escape sequences for real-time CWD tracking.
   */
  getCwd(sessionId: string): string | null {
    const session = this.sessions.get(sessionId);
    return session?.projectDir || null;
  }
}
