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
    } catch (err: any) {
      req.log.error(err, 'Failed to spawn PTY');
      socket.send(`\r\n\x1b[31mFailed to spawn terminal: ${err.message}\x1b[0m\r\n`);
      socket.close();
      return;
    }

    // PTY stdout → WebSocket
    const onData = session.process.onData((data: string) => {
      if (socket.readyState === 1) {
        socket.send(data);
      }
    });

    // Handle PTY exit
    const onExit = session.process.onExit(({ exitCode }) => {
      if (socket.readyState === 1) {
        socket.send(`\r\n\x1b[33m[Process exited with code ${exitCode}]\x1b[0m\r\n`);
        socket.close();
      }
    });

    // WebSocket → PTY stdin
    socket.on('message', (message: Buffer | string) => {
      const data = message.toString();

      // Handle resize messages
      try {
        const parsed = JSON.parse(data);
        if (parsed.type === 'resize' && parsed.cols && parsed.rows) {
          ptyManager.resize(sessionId, parsed.cols, parsed.rows);
          return;
        }
      } catch {
        // Not JSON, treat as regular input
      }

      session.process.write(data);
    });

    // Cleanup on disconnect
    socket.on('close', () => {
      onData.dispose();
      onExit.dispose();
      ptyManager.destroy(sessionId);
    });
  });
}
