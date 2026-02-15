/**
 * Shared online/offline network detection utilities for WS reconnection.
 *
 * Used by Chat.tsx and Terminal.tsx to:
 * - Stop pointless reconnect attempts when offline
 * - Immediately reconnect when network returns
 */

export interface OnlineOfflineRefs {
  ws: WebSocket | null;
  reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  reconnectDelay: number;
  disposed: boolean;
  connect: () => void;
}

/**
 * Handle the browser 'offline' event.
 * Clears any pending reconnect timer (pointless without network).
 * Returns true if connected state should be set to false (caller decides).
 */
export function handleOffline(refs: OnlineOfflineRefs): void {
  clearTimeout(refs.reconnectTimer);
  refs.reconnectTimer = undefined;
}

/**
 * Handle the browser 'online' event.
 * Resets backoff delay, clears pending timers, and connects immediately
 * if the WS is closed or absent.
 */
export function handleOnline(refs: OnlineOfflineRefs): void {
  if (refs.disposed) return;
  refs.reconnectDelay = 1000;
  clearTimeout(refs.reconnectTimer);
  refs.reconnectTimer = undefined;
  const ws = refs.ws;
  if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
    refs.connect();
  }
}

/**
 * Determine whether a reconnect should be scheduled from ws.onclose.
 * Returns true only if not disposed and navigator.onLine is true.
 */
export function shouldReconnectOnClose(refs: OnlineOfflineRefs): boolean {
  return !refs.disposed && navigator.onLine;
}
