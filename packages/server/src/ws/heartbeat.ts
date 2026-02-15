/**
 * Server-side heartbeat handler for WebSocket connections.
 *
 * Responds to client-sent {type:'ping'} with {type:'pong'} so the
 * client can detect silent connection deaths (common on iOS).
 *
 * Returns true if the message was a ping (caller should skip further processing).
 */
export function handlePing(
  msg: { type?: string },
  socket: { readyState: number; send: (data: string) => void },
): boolean {
  if (msg.type === 'ping') {
    if (socket.readyState === 1) {
      socket.send(JSON.stringify({ type: 'pong' }));
    }
    return true;
  }
  return false;
}
