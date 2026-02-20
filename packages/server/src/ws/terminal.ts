import type { FastifyInstance } from 'fastify';
import type { PtyManager } from '../pty/manager.js';
import { handlePing } from './heartbeat.js';

export function registerTerminalWs(app: FastifyInstance, ptyManager: PtyManager) {
  app.get('/ws/terminal', { websocket: true }, (socket, req) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const sessionId = url.searchParams.get('session') || 'default';
    const cols = parseInt(url.searchParams.get('cols') || '80', 10);
    const rows = parseInt(url.searchParams.get('rows') || '24', 10);

    try {
      // Step 1: Ensure tmux session exists (idempotent)
      ptyManager.ensureSession(sessionId, cols, rows);

      // Step 2: Connect WS to VTE (creates bridge + headless if needed,
      // serializes buffer and sends to client for instant restore)
      ptyManager.connectWs(sessionId, socket, cols, rows);

      // Step 3: Wire WebSocket input → bridge PTY
      socket.on('message', (message: Buffer | string) => {
        const data = message.toString();

        // Handle JSON control messages (resize, ping) — only attempt parse
        // if the message looks like JSON to avoid try/catch overhead on every keystroke
        if (data.charCodeAt(0) === 123 /* '{' */) {
          try {
            const parsed = JSON.parse(data);
            if (parsed.type === 'resize' && parsed.cols && parsed.rows) {
              ptyManager.resize(sessionId, parsed.cols, parsed.rows);
              return;
            }
            if (handlePing(parsed, socket)) return;
          } catch {
            // Malformed JSON — fall through to writeToSession
          }
        }

        ptyManager.writeToSession(sessionId, data);
      });
    } catch (err: unknown) {
      req.log.error(err, 'Failed to attach to tmux session');
      const msg = err instanceof Error ? err.message : 'unknown error';
      socket.send(`\r\n\x1b[31mFailed to spawn terminal: ${msg}\x1b[0m\r\n`);
      socket.close();
      return;
    }

    // Step 4: On WS close — disconnect WS, bridge + headless survive
    socket.on('close', () => {
      ptyManager.disconnectWs(sessionId, socket);
    });
  });
}
