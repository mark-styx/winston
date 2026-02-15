import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Tests for client-side WS heartbeat logic used in Chat.tsx and Terminal.tsx.
 *
 * The heartbeat pattern:
 * - Every 25s, check if any WS message was received in the last 25s
 * - If idle >= 25s, send {type:'ping'} through the WS
 * - Start a 10s timeout; if no message arrives, close the WS to trigger reconnect
 * - Any incoming message (including {type:'pong'}) resets the idle timer
 *
 * We test this logic with a minimal mock that mirrors the Chat.tsx implementation.
 */

class MockWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static CLOSING = 2;

  readyState = MockWebSocket.OPEN;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }

  // Simulate receiving a message
  receive(data: string) {
    this.onmessage?.({ data });
  }
}

interface HeartbeatState {
  heartbeatInterval: ReturnType<typeof setInterval> | undefined;
  heartbeatTimeout: ReturnType<typeof setTimeout> | undefined;
  lastMessageTime: number;
}

/** Sets up heartbeat logic identical to Chat.tsx */
function setupHeartbeat(ws: MockWebSocket, state: HeartbeatState) {
  state.lastMessageTime = Date.now();

  clearInterval(state.heartbeatInterval);
  clearTimeout(state.heartbeatTimeout);

  state.heartbeatInterval = setInterval(() => {
    if (ws.readyState !== MockWebSocket.OPEN) return;
    const idle = Date.now() - state.lastMessageTime;
    if (idle >= 25000) {
      ws.send(JSON.stringify({ type: 'ping' }));
      clearTimeout(state.heartbeatTimeout);
      state.heartbeatTimeout = setTimeout(() => {
        if (Date.now() - state.lastMessageTime >= 10000) {
          ws.close();
        }
      }, 10000);
    }
  }, 25000);
}

/** Simulates receiving a message — mirrors the onmessage handler in Chat.tsx */
function onMessage(state: HeartbeatState) {
  state.lastMessageTime = Date.now();
  clearTimeout(state.heartbeatTimeout);
}

function cleanupHeartbeat(state: HeartbeatState) {
  clearInterval(state.heartbeatInterval);
  clearTimeout(state.heartbeatTimeout);
}

describe('WS heartbeat ping/pong', () => {
  let ws: MockWebSocket;
  let state: HeartbeatState;

  beforeEach(() => {
    vi.useFakeTimers();
    ws = new MockWebSocket();
    state = {
      heartbeatInterval: undefined,
      heartbeatTimeout: undefined,
      lastMessageTime: 0,
    };
  });

  afterEach(() => {
    cleanupHeartbeat(state);
    vi.useRealTimers();
  });

  it('does not send ping before 25s idle', () => {
    setupHeartbeat(ws, state);

    vi.advanceTimersByTime(24000);
    expect(ws.sent).toHaveLength(0);
  });

  it('sends {type:"ping"} after 25s idle', () => {
    setupHeartbeat(ws, state);

    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(1);
    expect(JSON.parse(ws.sent[0]!)).toEqual({ type: 'ping' });
  });

  it('closes WS if no message arrives within 10s of ping', () => {
    setupHeartbeat(ws, state);

    // Advance to 25s — ping sent
    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(1);
    expect(ws.closed).toBe(false);

    // Advance another 10s — timeout fires, no message received
    vi.advanceTimersByTime(10000);
    expect(ws.closed).toBe(true);
  });

  it('does NOT close WS if a message arrives before 10s timeout', () => {
    setupHeartbeat(ws, state);

    // Advance to 25s — ping sent
    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(1);

    // Simulate pong arriving after 2s
    vi.advanceTimersByTime(2000);
    onMessage(state);

    // Advance past the 10s timeout deadline
    vi.advanceTimersByTime(10000);
    expect(ws.closed).toBe(false);
  });

  it('resets idle timer when a message is received mid-interval', () => {
    setupHeartbeat(ws, state);

    // After 20s, a message arrives
    vi.advanceTimersByTime(20000);
    onMessage(state);

    // At 25s mark (only 5s since last message), no ping should be sent
    vi.advanceTimersByTime(5000);
    expect(ws.sent).toHaveLength(0);

    // At 45s (20s since last message), still no ping (< 25s idle)
    vi.advanceTimersByTime(15000);
    expect(ws.sent).toHaveLength(0);

    // At 50s (25s since last message at t=20s + next interval tick at t=50s)
    vi.advanceTimersByTime(5000);
    expect(ws.sent).toHaveLength(1);
    expect(JSON.parse(ws.sent[0]!)).toEqual({ type: 'ping' });
  });

  it('does not send ping if WS is not open', () => {
    setupHeartbeat(ws, state);
    ws.readyState = MockWebSocket.CLOSED;

    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(0);
  });

  it('sends pings repeatedly at 25s intervals if connection stays idle', () => {
    setupHeartbeat(ws, state);

    // First ping at 25s
    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(1);

    // Simulate pong to keep connection alive
    onMessage(state);

    // Next ping at 50s (25s after pong). Since pong arrived at 25s,
    // at 50s idle will be 25s again
    vi.advanceTimersByTime(25000);
    expect(ws.sent).toHaveLength(2);
    expect(JSON.parse(ws.sent[1]!)).toEqual({ type: 'ping' });
  });
});
