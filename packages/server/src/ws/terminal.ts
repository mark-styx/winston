import type { FastifyInstance } from 'fastify';
import type { PtyManager } from '../pty/manager.js';

export function registerTerminalWs(app: FastifyInstance, ptyManager: PtyManager) {
  app.get('/ws/terminal', { websocket: true }, (socket, req) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const sessionId = url.searchParams.get('session') || 'default';
    const cols = parseInt(url.searchParams.get('cols') || '80', 10);
    const rows = parseInt(url.searchParams.get('rows') || '24', 10);

    let session;
    try {
      session = ptyManager.create(sessionId, cols, rows);
    } catch (err: unknown) {
      req.log.error(err, 'Failed to spawn PTY');
      const msg = err instanceof Error ? err.message : 'unknown error';
      socket.send(`\r\n\x1b[31mFailed to spawn terminal: ${msg}\x1b[0m\r\n`);
      socket.close();
      return;
    }

    // Per-socket handlers so we can detach cleanly
    const onData = (data: string) => {
      if (socket.readyState === 1) socket.send(data);
    };
    const onExit = (exitCode: number) => {
      if (socket.readyState === 1) {
        socket.send(`\r\n\x1b[33m[Process exited with code ${exitCode}]\x1b[0m\r\n`);
        socket.close();
      }
    };

    // Attach and replay buffered output
    const buffered = ptyManager.attach(sessionId, onData, onExit);
    if (buffered) socket.send(buffered);

    // WebSocket → PTY stdin
    socket.on('message', (message: Buffer | string) => {
      const data = message.toString();

      // Handle JSON control messages (resize, ping)
      try {
        const parsed = JSON.parse(data);
        if (parsed.type === 'resize' && parsed.cols && parsed.rows) {
          ptyManager.resize(sessionId, parsed.cols, parsed.rows);
          return;
        }
        // Application-level heartbeat — reply immediately so the client
        // can detect silent connection deaths (common on iOS).
        if (parsed.type === 'ping') {
          if (socket.readyState === 1) {
            socket.send(JSON.stringify({ type: 'pong' }));
          }
          return;
        }
      } catch {
        // Not JSON, treat as regular input
      }

      session.process.write(data);
    });

    // Detach this specific socket — PTY stays alive for other tabs/reconnects
    socket.on('close', () => {
      ptyManager.detach(sessionId, onData, onExit);
    });
  });
}
