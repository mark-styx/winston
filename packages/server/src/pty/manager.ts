import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import pty from 'node-pty';
import type { IPty } from 'node-pty';
import xtermHeadless from '@xterm/headless';
import xtermSerialize from '@xterm/addon-serialize';

const { Terminal } = xtermHeadless;
const { SerializeAddon } = xtermSerialize;
import type { WebSocket } from 'ws';
import type { WinstonConfig } from '../config.js';

/** Hash a project directory into an 8-char hex prefix for tmux session naming. */
function projectHash(projectDir: string): string {
  return crypto.createHash('sha256').update(projectDir).digest('hex').slice(0, 8);
}

/** Build the tmux session name: w_<hash>_<sessionId> */
function tmuxName(projectDir: string, sessionId: string): string {
  return `w_${projectHash(projectDir)}_${sessionId}`;
}

/**
 * Build tmux bridge args that are resilient to session races:
 * - attaches when session exists
 * - recreates the session when it was removed between API/list and WS attach
 */
export function buildBridgeTmuxArgs(name: string, cols: number, rows: number, shell: string): string[] {
  return ['new-session', '-A', '-D', '-s', name, '-x', String(cols), '-y', String(rows), shell];
}

/** Persistent virtual terminal emulator state for a session. */
interface VTEState {
  bridge: IPty;
  headless: InstanceType<typeof Terminal>;
  serializeAddon: InstanceType<typeof SerializeAddon>;
  ws: WebSocket | null;
  cols: number;
  rows: number;
}

export class PtyManager {
  private config: WinstonConfig;
  /** Persistent VTE state per session (bridge + headless xterm + WS ref). */
  private vtes = new Map<string, VTEState>();
  /** Tab name overrides (UI-only). */
  private tabNames = new Map<string, string>();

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
   * Connect a WebSocket to a session's VTE. If no VTE exists yet
   * (first connect, or server restarted), creates bridge + headless xterm.
   * Serializes the headless buffer and sends it to the client for instant restore.
   */
  connectWs(sessionId: string, ws: WebSocket, cols: number, rows: number, opts?: { projectDir?: string }): void {
    const projectDir = opts?.projectDir || this.config.project.directory;
    const vte = this.vtes.get(sessionId);

    if (vte) {
      // Existing VTE — resize if needed, serialize buffer for instant restore, then set WS
      if (vte.cols !== cols || vte.rows !== rows) {
        this.resize(sessionId, cols, rows, { projectDir });
      }
      try {
        const serialized = vte.serializeAddon.serialize();
        if (serialized) {
          ws.send(serialized);
        }
      } catch {
        // Serialization failed — client will see tmux redraw naturally
      }
      vte.ws = ws;
    } else {
      // No VTE (first connect or server restarted) — create bridge + headless
      // with WS already wired so the initial tmux redraw reaches the client
      this.initVTE(sessionId, ws, cols, rows, { projectDir });
    }
  }

  /**
   * Disconnect a WebSocket from a session. Bridge + headless keep running.
   * Only nulls the ref if `ws` is still the active connection (prevents a
   * stale close event from clobbering a newer connection on page refresh).
   */
  disconnectWs(sessionId: string, ws: WebSocket): void {
    const vte = this.vtes.get(sessionId);
    if (vte && vte.ws === ws) {
      vte.ws = null;
    }
  }

  /**
   * Write input data to a session's bridge PTY.
   */
  writeToSession(sessionId: string, data: string): void {
    const vte = this.vtes.get(sessionId);
    if (vte) {
      vte.bridge.write(data);
    }
  }

  /** Kill a tmux session permanently. */
  destroySession(sessionId: string, opts?: { projectDir?: string }): void {
    const projectDir = opts?.projectDir || this.config.project.directory;
    const name = tmuxName(projectDir, sessionId);

    // Clean up VTE state
    const vte = this.vtes.get(sessionId);
    if (vte) {
      vte.ws = null;
      try {
        vte.bridge.kill();
      } catch {
        // Already dead
      }
      vte.headless.dispose();
      this.vtes.delete(sessionId);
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

  /** Resize a session: tmux window + bridge PTY + headless xterm. No-op if dims match. */
  resize(sessionId: string, cols: number, rows: number, opts?: { projectDir?: string }): void {
    const vte = this.vtes.get(sessionId);

    // Skip if VTE already has these dimensions — avoids a tmux redraw
    if (vte && vte.cols === cols && vte.rows === rows) return;

    const projectDir = opts?.projectDir || this.config.project.directory;
    const name = tmuxName(projectDir, sessionId);
    try {
      execFileSync('tmux', ['resize-window', '-t', name, '-x', String(cols), '-y', String(rows)], { timeout: 5000 });
    } catch {
      // Session may not exist
    }

    if (vte) {
      try {
        vte.bridge.resize(cols, rows);
      } catch {
        // Bridge may be dead
      }
      vte.headless.resize(cols, rows);
      vte.cols = cols;
      vte.rows = rows;
    }
  }

  /**
   * Capture scrollback from a tmux session using capture-pane.
   * Uses headless xterm serialization when a VTE exists (more accurate),
   * falls back to tmux capture-pane for sessions without a VTE
   * (e.g., after server restart before first WS connect).
   */
  captureScrollback(sessionId: string, lines = 1000, opts?: { projectDir?: string }): string {
    const vte = this.vtes.get(sessionId);
    if (vte) {
      try {
        return vte.serializeAddon.serialize();
      } catch {
        // Fall through to tmux capture
      }
    }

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

  /** Kill all bridges, dispose all headless instances (for graceful shutdown). tmux sessions survive. */
  shutdownAll(): void {
    for (const [sessionId, vte] of this.vtes) {
      vte.ws = null;
      try {
        vte.bridge.kill();
      } catch {
        // Already dead
      }
      vte.headless.dispose();
      this.vtes.delete(sessionId);
    }
  }

  /** Kill all tmux sessions for this project (for cleanup). */
  destroyAll(): void {
    const sessions = this.discoverSessions();
    for (const s of sessions) {
      this.destroySession(s.id);
    }
  }

  /**
   * Create a persistent VTE: bridge PTY + headless xterm + serialize addon.
   * Wires bridge output to headless (always) and WS (when connected).
   * Seeds headless with tmux scrollback for server-restart recovery.
   */
  private initVTE(
    sessionId: string,
    ws: WebSocket,
    cols: number,
    rows: number,
    opts: { projectDir?: string },
  ): VTEState {
    const projectDir = opts.projectDir || this.config.project.directory;
    const name = tmuxName(projectDir, sessionId);

    // Capture existing scrollback before attaching (for server restart recovery)
    let scrollback = '';
    try {
      scrollback = execFileSync('tmux', ['capture-pane', '-t', name, '-p', '-e', '-S', '-1000'], {
        encoding: 'utf-8',
        timeout: 5000,
      });
    } catch {
      // No scrollback available
    }

    // Resize tmux window to match client dimensions
    try {
      execFileSync('tmux', ['resize-window', '-t', name, '-x', String(cols), '-y', String(rows)], { timeout: 5000 });
    } catch {
      // May fail if no window — non-fatal
    }

    // Create headless xterm + serialize addon
    const headless = new Terminal({ cols, rows, scrollback: 10000, allowProposedApi: true });
    const serializeAddon = new SerializeAddon();
    headless.loadAddon(serializeAddon);

    // Seed headless with captured scrollback (server restart recovery)
    if (scrollback) {
      headless.write(scrollback);
    }

    // Spawn bridge PTY attached to tmux session.
    // Use `new-session -A` so stale/missing session races auto-recover.
    const bridge = pty.spawn('tmux', buildBridgeTmuxArgs(name, cols, rows, this.config.terminal.shell), {
      name: 'xterm-256color',
      cols,
      rows,
      env: {
        ...globalThis.process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
      },
    });

    const vte: VTEState = {
      bridge,
      headless,
      serializeAddon,
      ws,
      cols,
      rows,
    };

    this.vtes.set(sessionId, vte);

    // Wire bridge output → headless (always) + WS (when connected)
    bridge.onData((data: string) => {
      headless.write(data);
      if (vte.ws?.readyState === 1) {
        vte.ws.send(data);
      }
    });

    // Handle bridge exit (tmux detached or session killed)
    bridge.onExit(({ exitCode }) => {
      if (vte.ws?.readyState === 1) {
        vte.ws.send(`\r\n\x1b[33m[Process exited with code ${exitCode}]\x1b[0m\r\n`);
        vte.ws.close();
      }
      // Clean up VTE state — next connectWs will create a fresh one
      vte.headless.dispose();
      this.vtes.delete(sessionId);
    });

    return vte;
  }
}
