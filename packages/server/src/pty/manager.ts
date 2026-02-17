import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import pty from 'node-pty';
import type { IPty } from 'node-pty';
import type { WinstonConfig } from '../config.js';

/** Hash a project directory into an 8-char hex prefix for tmux session naming. */
function projectHash(projectDir: string): string {
  return crypto.createHash('sha256').update(projectDir).digest('hex').slice(0, 8);
}

/** Build the tmux session name: w_<hash>_<sessionId> */
function tmuxName(projectDir: string, sessionId: string): string {
  return `w_${projectHash(projectDir)}_${sessionId}`;
}

export interface BridgePty {
  pty: IPty;
  sessionId: string;
}

export class PtyManager {
  private config: WinstonConfig;
  /** Active bridge PTYs keyed by a unique bridge ID (one per WS connection). */
  private bridges = new Map<string, BridgePty>();
  /** Tab name overrides (UI-only). */
  private tabNames = new Map<string, string>();
  private nextBridgeId = 1;

  constructor(config: WinstonConfig) {
    this.config = config;

    // Verify tmux is available at construction time
    try {
      execFileSync('tmux', ['-V'], { encoding: 'utf-8', timeout: 5000 });
    } catch {
      throw new Error(
        'tmux is not installed or not in PATH. Install it with: brew install tmux (macOS) or apt install tmux (Linux)',
      );
    }
  }

  /**
   * Ensure a tmux session exists for the given sessionId. Idempotent —
   * if it already exists, this is a no-op.
   */
  ensureSession(sessionId: string, cols: number, rows: number, opts?: { name?: string; projectDir?: string }): void {
    const projectDir = opts?.projectDir || this.config.project.directory;
    const name = tmuxName(projectDir, sessionId);

    // Store tab name if provided
    if (opts?.name) {
      this.tabNames.set(sessionId, opts.name);
    }

    // Check if session already exists
    if (this.hasSession(projectDir, sessionId)) return;

    const shell = this.config.terminal.shell;
    const cwd = projectDir || this.config.terminal.cwd;

    // Create new tmux session (detached)
    execFileSync('tmux', ['new-session', '-d', '-s', name, '-x', String(cols), '-y', String(rows), shell], {
      cwd,
      env: {
        ...globalThis.process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
      },
      timeout: 10000,
    });

    // Configure the session
    const setOption = (option: string, value: string) => {
      try {
        execFileSync('tmux', ['set-option', '-t', name, option, value], {
          timeout: 5000,
        });
      } catch {
        // Non-fatal — session still works
      }
    };

    setOption('history-limit', '10000');
    setOption('status', 'off');
    setOption('mouse', 'on');
    // Allow passthrough of escape sequences (e.g., OSC for colors)
    setOption('allow-passthrough', 'on');
  }

  /**
   * Spawn a bridge PTY that attaches to the tmux session.
   * Returns the bridge ID, IPty, and captured scrollback.
   */
  attachBridge(
    sessionId: string,
    cols: number,
    rows: number,
    opts?: { projectDir?: string },
  ): { bridgeId: string; bridge: IPty; scrollback: string } {
    const projectDir = opts?.projectDir || this.config.project.directory;
    const name = tmuxName(projectDir, sessionId);

    // Detach any stale bridges for this session (e.g., old WS close not yet processed)
    for (const [id, entry] of this.bridges) {
      if (entry.sessionId === sessionId) {
        this.detachBridge(id);
      }
    }

    // Capture existing scrollback before attaching
    const scrollback = this.captureScrollback(sessionId, 1000, {
      projectDir,
    });

    // Resize the tmux window to match the client before attaching
    try {
      execFileSync('tmux', ['resize-window', '-t', name, '-x', String(cols), '-y', String(rows)], { timeout: 5000 });
    } catch {
      // May fail if no window — non-fatal
    }

    // Spawn bridge PTY attached to tmux session
    const bridge = pty.spawn('tmux', ['attach-session', '-t', name], {
      name: 'xterm-256color',
      cols,
      rows,
      env: {
        ...globalThis.process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
      },
    });

    const bridgeId = `bridge-${this.nextBridgeId++}`;
    this.bridges.set(bridgeId, { pty: bridge, sessionId });

    return { bridgeId, bridge, scrollback };
  }

  /** Kill a bridge PTY. The tmux session survives. */
  detachBridge(bridgeId: string): void {
    const entry = this.bridges.get(bridgeId);
    if (entry) {
      try {
        entry.pty.kill();
      } catch {
        // Already dead
      }
      this.bridges.delete(bridgeId);
    }
  }

  /** Kill a tmux session permanently. */
  destroySession(sessionId: string, opts?: { projectDir?: string }): void {
    const projectDir = opts?.projectDir || this.config.project.directory;
    const name = tmuxName(projectDir, sessionId);

    // Kill any bridges attached to this session
    for (const [bridgeId, entry] of this.bridges) {
      if (entry.sessionId === sessionId) {
        this.detachBridge(bridgeId);
      }
    }

    try {
      execFileSync('tmux', ['kill-session', '-t', name], { timeout: 5000 });
    } catch {
      // Session may already be dead
    }

    this.tabNames.delete(sessionId);
  }

  /** Check if a tmux session exists and is alive. */
  hasSession(projectDir: string, sessionId: string): boolean {
    const name = tmuxName(projectDir, sessionId);
    try {
      execFileSync('tmux', ['has-session', '-t', name], { timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  }

  /** Alias for hasSession using default project dir. */
  isAlive(sessionId: string): boolean {
    return this.hasSession(this.config.project.directory, sessionId);
  }

  /**
   * Discover all tmux sessions for this project.
   * Returns session IDs (without the prefix).
   */
  discoverSessions(projectDir?: string): { id: string; name: string }[] {
    const dir = projectDir || this.config.project.directory;
    const prefix = `w_${projectHash(dir)}_`;

    let output: string;
    try {
      output = execFileSync('tmux', ['list-sessions', '-F', '#{session_name}'], { encoding: 'utf-8', timeout: 5000 });
    } catch {
      // No tmux server running or no sessions
      return [];
    }

    const sessions: { id: string; name: string }[] = [];
    for (const line of output.trim().split('\n')) {
      if (line.startsWith(prefix)) {
        const sessionId = line.slice(prefix.length);
        if (sessionId) {
          sessions.push({
            id: sessionId,
            name: this.tabNames.get(sessionId) || sessionId,
          });
        }
      }
    }

    return sessions;
  }

  /** Resize a tmux session window. */
  resize(sessionId: string, cols: number, rows: number, opts?: { projectDir?: string }): void {
    const projectDir = opts?.projectDir || this.config.project.directory;
    const name = tmuxName(projectDir, sessionId);
    try {
      execFileSync('tmux', ['resize-window', '-t', name, '-x', String(cols), '-y', String(rows)], { timeout: 5000 });
    } catch {
      // Session may not exist
    }
  }

  /**
   * Capture scrollback from a tmux session using capture-pane.
   * Returns the text content.
   */
  captureScrollback(sessionId: string, lines = 1000, opts?: { projectDir?: string }): string {
    const projectDir = opts?.projectDir || this.config.project.directory;
    const name = tmuxName(projectDir, sessionId);
    try {
      return execFileSync('tmux', ['capture-pane', '-t', name, '-p', '-e', '-S', `-${lines}`], {
        encoding: 'utf-8',
        timeout: 5000,
      });
    } catch {
      return '';
    }
  }

  /** Generate a unique session ID. */
  generateId(): string {
    // Find the highest existing terminal number
    const sessions = this.discoverSessions();
    let maxNum = 0;
    for (const s of sessions) {
      const match = s.id.match(/^term-(\d+)$/);
      if (match) {
        maxNum = Math.max(maxNum, parseInt(match[1]!, 10));
      }
    }
    return `term-${maxNum + 1}`;
  }

  /** Set or update a tab name (UI-only, not stored in tmux). */
  setTabName(sessionId: string, name: string): void {
    this.tabNames.set(sessionId, name);
  }

  /** Get tab name for a session. */
  getTabName(sessionId: string): string {
    return this.tabNames.get(sessionId) || sessionId;
  }

  /** Load tab names from persisted state (called at startup). */
  loadTabNames(tabs: { id: string; name: string }[]): void {
    for (const tab of tabs) {
      this.tabNames.set(tab.id, tab.name);
    }
  }

  /** Kill all bridge PTYs (for graceful shutdown). tmux sessions survive. */
  detachAllBridges(): void {
    for (const bridgeId of [...this.bridges.keys()]) {
      this.detachBridge(bridgeId);
    }
  }

  /** Kill all tmux sessions for this project (for cleanup). */
  destroyAll(): void {
    const sessions = this.discoverSessions();
    for (const s of sessions) {
      this.destroySession(s.id);
    }
  }
}
