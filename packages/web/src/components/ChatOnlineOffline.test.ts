import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Tests for online/offline network detection logic used in Chat.tsx and Terminal.tsx.
 *
 * The pattern:
 * - On 'offline' event: clear reconnect timer, don't schedule new reconnect
 * - On 'online' event: reset backoff to 1000ms, clear reconnect timer, connect immediately
 * - ws.onclose: skip scheduling reconnect when navigator.onLine is false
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
}

interface ConnectionState {
  ws: MockWebSocket | null;
  reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  reconnectDelay: number;
  connected: boolean;
  disposed: boolean;
  connectCallCount: number;
}

/**
 * Simulates the ws.onclose handler from Chat.tsx — schedules reconnect only if
 * not disposed AND navigator.onLine
 */
function handleClose(state: ConnectionState) {
  state.connected = false;
  if (!state.disposed && navigator.onLine) {
    const delay = state.reconnectDelay;
    state.reconnectTimer = setTimeout(() => {
      state.connectCallCount++;
    }, delay);
    state.reconnectDelay = Math.min(delay * 2, 10000);
  }
}

/** Simulates the offline event handler from Chat.tsx */
function handleOffline(state: ConnectionState) {
  state.connected = false;
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = undefined;
}

/** Simulates the online event handler from Chat.tsx */
function handleOnline(state: ConnectionState) {
  if (state.disposed) return;
  state.reconnectDelay = 1000;
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = undefined;
  const ws = state.ws;
  if (!ws || ws.readyState === MockWebSocket.CLOSED || ws.readyState === MockWebSocket.CLOSING) {
    state.connectCallCount++;
    // In real code this calls connect() which creates a new WS
  }
}

function createState(): ConnectionState {
  return {
    ws: null,
    reconnectTimer: undefined,
    reconnectDelay: 1000,
    connected: false,
    disposed: false,
    connectCallCount: 0,
  };
}

describe('Online/offline network detection', () => {
  let state: ConnectionState;
  let originalOnLine: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    state = createState();
    originalOnLine = navigator.onLine;
  });

  afterEach(() => {
    clearTimeout(state.reconnectTimer);
    vi.useRealTimers();
    Object.defineProperty(navigator, 'onLine', {
      value: originalOnLine,
      writable: true,
      configurable: true,
    });
  });

  describe('offline event', () => {
    it('sets connected to false immediately', () => {
      state.connected = true;
      handleOffline(state);
      expect(state.connected).toBe(false);
    });

    it('clears any pending reconnect timer', () => {
      // Simulate a pending reconnect
      state.reconnectTimer = setTimeout(() => {
        state.connectCallCount++;
      }, 2000);

      handleOffline(state);

      // Advance past the timer — it should NOT fire
      vi.advanceTimersByTime(3000);
      expect(state.connectCallCount).toBe(0);
      expect(state.reconnectTimer).toBeUndefined();
    });
  });

  describe('online event', () => {
    it('calls connect immediately when WS is closed', () => {
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.CLOSED;
      state.ws = ws;

      handleOnline(state);
      expect(state.connectCallCount).toBe(1);
    });

    it('calls connect immediately when WS is null (never connected)', () => {
      state.ws = null;
      handleOnline(state);
      expect(state.connectCallCount).toBe(1);
    });

    it('does NOT call connect if WS is already open', () => {
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.OPEN;
      state.ws = ws;

      handleOnline(state);
      expect(state.connectCallCount).toBe(0);
    });

    it('resets backoff delay to 1000ms', () => {
      state.reconnectDelay = 8000;
      state.ws = null;

      handleOnline(state);
      expect(state.reconnectDelay).toBe(1000);
    });

    it('clears any pending reconnect timer before connecting', () => {
      let timerFired = false;
      state.reconnectTimer = setTimeout(() => {
        timerFired = true;
      }, 5000);
      state.ws = null;

      handleOnline(state);

      vi.advanceTimersByTime(6000);
      expect(timerFired).toBe(false);
      // connect was called once directly by handleOnline
      expect(state.connectCallCount).toBe(1);
    });

    it('does nothing if disposed', () => {
      state.disposed = true;
      state.ws = null;

      handleOnline(state);
      expect(state.connectCallCount).toBe(0);
    });
  });

  describe('ws.onclose with navigator.onLine', () => {
    it('schedules reconnect when navigator.onLine is true', () => {
      Object.defineProperty(navigator, 'onLine', {
        value: true,
        writable: true,
        configurable: true,
      });

      handleClose(state);

      expect(state.connected).toBe(false);
      // Advance past reconnect delay
      vi.advanceTimersByTime(1500);
      expect(state.connectCallCount).toBe(1);
    });

    it('does NOT schedule reconnect when navigator.onLine is false', () => {
      Object.defineProperty(navigator, 'onLine', {
        value: false,
        writable: true,
        configurable: true,
      });

      handleClose(state);

      expect(state.connected).toBe(false);
      vi.advanceTimersByTime(15000);
      expect(state.connectCallCount).toBe(0);
    });
  });

  describe('full offline -> online cycle', () => {
    it('stops reconnect on offline, reconnects immediately on online', () => {
      Object.defineProperty(navigator, 'onLine', {
        value: true,
        writable: true,
        configurable: true,
      });

      // Simulate connected state
      state.connected = true;
      const ws = new MockWebSocket();
      state.ws = ws;

      // WS closes (e.g. iOS background)
      Object.defineProperty(navigator, 'onLine', {
        value: true,
        writable: true,
        configurable: true,
      });
      ws.readyState = MockWebSocket.CLOSED;
      handleClose(state);
      expect(state.connected).toBe(false);

      // Device goes offline before reconnect timer fires
      Object.defineProperty(navigator, 'onLine', {
        value: false,
        writable: true,
        configurable: true,
      });
      handleOffline(state);

      // Timer should NOT fire
      vi.advanceTimersByTime(5000);
      expect(state.connectCallCount).toBe(0);

      // Device comes back online
      Object.defineProperty(navigator, 'onLine', {
        value: true,
        writable: true,
        configurable: true,
      });
      handleOnline(state);

      // Should have connected immediately
      expect(state.connectCallCount).toBe(1);
      // Backoff should be reset
      expect(state.reconnectDelay).toBe(1000);
    });
  });
});
