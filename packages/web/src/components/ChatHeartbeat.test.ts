import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startHeartbeat, heartbeatOnMessage, stopHeartbeat } from '../hooks/wsHeartbeat';
import type { HeartbeatRefs } from '../hooks/wsHeartbeat';

/**
 * Tests for the shared WS heartbeat utility used by Chat.tsx and Terminal.tsx.
 *
 * The heartbeat pattern:
 * - Every 25s, check if any WS message was received in the last 25s
 * - If idle >= 25s, send {type:'ping'} through the WS
 * - Start a 30s timeout; if no message arrives, close the WS to trigger reconnect
 * - Any incoming message (including {type:'pong'}) resets the idle timer
 */

class MockWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static CLOSING = 2;

  readyState = MockWebSocket.OPEN;
  sent: string[] = [];
  closed = false;

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
    this.readyState = MockWebSocket.CLOSED;
  }
}

describe('WS heartbeat ping/pong', () => {
  let ws: MockWebSocket;
  let refs: HeartbeatRefs;

  beforeEach(() => {
    vi.useFakeTimers();
    // Stub global WebSocket constants so the utility can reference them
    vi.stubGlobal('WebSocket', MockWebSocket);
    ws = new MockWebSocket();
    refs = { interval: undefined, timeout: undefined, lastMessageTime: 0 };
  });

  afterEach(() => {
    stopHeartbeat(refs);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does not send ping before 25s idle', () => {
    startHeartbeat(ws as unknown as WebSocket, refs);

    vi.advanceTimersByTime(24000);
    expect(ws.sent).toHaveLength(0);
  });

  it('sends {type:"ping"} after 25s idle', () => {
    startHeartbeat(ws as unknown as WebSocket, refs);

    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(1);
    expect(JSON.parse(ws.sent[0]!)).toEqual({ type: 'ping' });
  });

  it('closes WS if no message arrives within 30s of ping', () => {
    startHeartbeat(ws as unknown as WebSocket, refs);

    // Advance to 25s — ping sent
    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(1);
    expect(ws.closed).toBe(false);

    // Advance another 30s — timeout fires, no message received
    vi.advanceTimersByTime(30000);
    expect(ws.closed).toBe(true);
  });

  it('does NOT close WS if a message arrives before 30s timeout', () => {
    startHeartbeat(ws as unknown as WebSocket, refs);

    // Advance to 25s — ping sent
    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(1);

    // Simulate pong arriving after 2s
    vi.advanceTimersByTime(2000);
    heartbeatOnMessage(refs);

    // Advance past the 30s timeout deadline
    vi.advanceTimersByTime(30000);
    expect(ws.closed).toBe(false);
  });

  it('resets idle timer when a message is received mid-interval', () => {
    startHeartbeat(ws as unknown as WebSocket, refs);

    // After 20s, a message arrives
    vi.advanceTimersByTime(20000);
    heartbeatOnMessage(refs);

    // At 25s mark (only 5s since last message), no ping should be sent
    vi.advanceTimersByTime(5000);
    expect(ws.sent).toHaveLength(0);

    // At 40s (20s since last message), still no ping (< 25s idle, next tick at 50s)
    vi.advanceTimersByTime(15000);
    expect(ws.sent).toHaveLength(0);

    // At 50s (next interval tick, 30s since last message at t=20s — idle >= 25s)
    vi.advanceTimersByTime(10000);
    expect(ws.sent).toHaveLength(1);
    expect(JSON.parse(ws.sent[0]!)).toEqual({ type: 'ping' });
  });

  it('does not send ping if WS is not open', () => {
    startHeartbeat(ws as unknown as WebSocket, refs);
    ws.readyState = MockWebSocket.CLOSED;

    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(0);
  });

  it('sends pings repeatedly at 25s intervals if connection stays idle', () => {
    startHeartbeat(ws as unknown as WebSocket, refs);

    // First ping at 25s
    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(1);

    // Simulate pong to keep connection alive
    heartbeatOnMessage(refs);

    // Next ping at 50s (25s after pong). Since pong arrived at 25s,
    // at 50s idle will be 25s again
    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(2);
    expect(JSON.parse(ws.sent[1]!)).toEqual({ type: 'ping' });
  });
});
