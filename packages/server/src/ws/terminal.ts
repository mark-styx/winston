import type { FastifyInstance } from 'fastify';
import type { PtyManager } from '../pty/manager.js';
import { handlePing } from './heartbeat.js';

export function registerTerminalWs(app: FastifyInstance, ptyManager: PtyManager) {
  app.get('/ws/terminal', { websocket: true }, (socket, req) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const sessionId = url.searchParams.get('session') || 'default';
    const cols = parseInt(url.searchParams.get('cols') || '80', 10);
    const rows = parseInt(url.searchParams.get('rows') || '24', 10);

    let bridgeId: string | null = null;

    try {
      // Step 1: Ensure tmux session exists (idempotent)
      ptyManager.ensureSession(sessionId, cols, rows);

      // Step 2: Attach a bridge PTY and capture scrollback
      const result = ptyManager.attachBridge(sessionId, cols, rows);
      bridgeId = result.bridgeId;

      // Step 3: Send captured scrollback to client (history from before this connection)
      if (result.scrollback) {
        socket.send(result.scrollback);
      }

      // Step 4: Wire bridge PTY output → WebSocket
      result.bridge.onData((data: string) => {
        if (socket.readyState === 1) socket.send(data);
      });

      // Step 5: Handle bridge PTY exit (shell exited inside tmux)
      result.bridge.onExit(({ exitCode }) => {
        if (socket.readyState === 1) {
          socket.send(`\r\n\x1b[33m[Process exited with code ${exitCode}]\x1b[0m\r\n`);
          socket.close();
        }
      });

      // Step 6: Wire WebSocket input → bridge PTY
      socket.on('message', (message: Buffer | string) => {
        const data = message.toString();

        // Handle JSON control messages (resize, ping)
        try {
          const parsed = JSON.parse(data);
          if (parsed.type === 'resize' && parsed.cols && parsed.rows) {
            ptyManager.resize(sessionId, parsed.cols, parsed.rows);
            // Also resize the bridge PTY so tmux sees the new size
            if (bridgeId) {
              try {
                result.bridge.resize(parsed.cols, parsed.rows);
              } catch {
                // Bridge may be dead
              }
            }
            return;
          }
          if (handlePing(parsed, socket)) return;
        } catch {
          // Not JSON, treat as regular input
        }

        result.bridge.write(data);
      });
    } catch (err: unknown) {
      req.log.error(err, 'Failed to attach to tmux session');
      const msg = err instanceof Error ? err.message : 'unknown error';
      socket.send(`\r\n\x1b[31mFailed to spawn terminal: ${msg}\x1b[0m\r\n`);
      socket.close();
      return;
    }

    // Step 7: On WS close — kill bridge PTY, tmux session survives
    socket.on('close', () => {
      if (bridgeId) {
        ptyManager.detachBridge(bridgeId);
      }
    });
  });
}
