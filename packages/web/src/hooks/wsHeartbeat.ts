const HEARTBEAT_INTERVAL_MS = 25000;
const HEARTBEAT_TIMEOUT_MS = 30000;

export interface HeartbeatRefs {
  interval: ReturnType<typeof setInterval> | undefined;
  timeout: ReturnType<typeof setTimeout> | undefined;
  lastMessageTime: number;
}

/**
 * Start a client-side WS heartbeat that detects silent connection deaths
 * (common on iOS when the app is backgrounded).
 *
 * Every 25s, if no message has arrived, sends {type:'ping'} through the WS.
 * If no message arrives within 30s of the ping, closes the WS to trigger reconnect.
 * (30s timeout is lenient for mobile — iOS backgrounds/suspends timers aggressively.)
 */
export function startHeartbeat(ws: WebSocket, refs: HeartbeatRefs): void {
  refs.lastMessageTime = Date.now();
  clearInterval(refs.interval);
  clearTimeout(refs.timeout);

  refs.interval = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) return;
    const idle = Date.now() - refs.lastMessageTime;
    if (idle >= HEARTBEAT_INTERVAL_MS) {
      ws.send(JSON.stringify({ type: 'ping' }));
      // Only set timeout if one isn't already pending — avoids resetting
      // the close deadline on every interval tick when timeout > interval
      if (!refs.timeout) {
        refs.timeout = setTimeout(() => {
          refs.timeout = undefined;
          if (Date.now() - refs.lastMessageTime >= HEARTBEAT_TIMEOUT_MS) {
            ws.close();
          }
        }, HEARTBEAT_TIMEOUT_MS);
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
}

/** Call on every incoming WS message to reset idle tracking and cancel pending timeout. */
export function heartbeatOnMessage(refs: HeartbeatRefs): void {
  refs.lastMessageTime = Date.now();
  clearTimeout(refs.timeout);
}

/** Clean up heartbeat timers. Call on WS close and component unmount. */
export function stopHeartbeat(refs: HeartbeatRefs): void {
  clearInterval(refs.interval);
  clearTimeout(refs.timeout);
}
