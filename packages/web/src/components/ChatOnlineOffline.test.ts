import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handleOffline, handleOnline, shouldReconnectOnClose } from '../hooks/wsOnlineOffline';
import type { OnlineOfflineRefs } from '../hooks/wsOnlineOffline';

/**
 * Tests for the shared online/offline network detection utility
 * used by Chat.tsx and Terminal.tsx.
 *
 * The pattern:
 * - handleOffline: clear reconnect timer (pointless without network)
 * - handleOnline: reset backoff to 1000ms, clear timer, connect immediately
 * - shouldReconnectOnClose: returns false when disposed or navigator.onLine is false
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

function createRefs(overrides?: Partial<OnlineOfflineRefs>): OnlineOfflineRefs & { connectCallCount: number } {
  const refs = {
    ws: null as WebSocket | null,
    reconnectTimer: undefined as ReturnType<typeof setTimeout> | undefined,
    reconnectDelay: 1000,
    disposed: false,
    connectCallCount: 0,
    connect() {
      refs.connectCallCount++;
    },
    ...overrides,
  };
  return refs;
}

describe('Online/offline network detection (wsOnlineOffline)', () => {
  let originalOnLine: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', MockWebSocket);
    originalOnLine = navigator.onLine;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Object.defineProperty(navigator, 'onLine', {
      value: originalOnLine,
      writable: true,
      configurable: true,
    });
  });

  describe('handleOffline', () => {
    it('clears any pending reconnect timer', () => {
      const refs = createRefs();
      let timerFired = false;
      refs.reconnectTimer = setTimeout(() => {
        timerFired = true;
      }, 2000);

      handleOffline(refs);

      vi.advanceTimersByTime(3000);
      expect(timerFired).toBe(false);
      expect(refs.reconnectTimer).toBeUndefined();
    });

    it('is safe to call with no pending timer', () => {
      const refs = createRefs();
      expect(() => handleOffline(refs)).not.toThrow();
      expect(refs.reconnectTimer).toBeUndefined();
    });
  });

  describe('handleOnline', () => {
    it('calls connect immediately when WS is closed', () => {
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.CLOSED;
      const refs = createRefs({ ws: ws as unknown as WebSocket });

      handleOnline(refs);
      expect(refs.connectCallCount).toBe(1);
    });

    it('calls connect immediately when WS is null (never connected)', () => {
      const refs = createRefs({ ws: null });

      handleOnline(refs);
      expect(refs.connectCallCount).toBe(1);
    });

    it('calls connect when WS is in CLOSING state', () => {
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.CLOSING;
      const refs = createRefs({ ws: ws as unknown as WebSocket });

      handleOnline(refs);
      expect(refs.connectCallCount).toBe(1);
    });

    it('does NOT call connect if WS is already open', () => {
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.OPEN;
      const refs = createRefs({ ws: ws as unknown as WebSocket });

      handleOnline(refs);
      expect(refs.connectCallCount).toBe(0);
    });

    it('resets backoff delay to 1000ms', () => {
      const refs = createRefs({ ws: null, reconnectDelay: 8000 });

      handleOnline(refs);
      expect(refs.reconnectDelay).toBe(1000);
    });

    it('clears any pending reconnect timer before connecting', () => {
      let timerFired = false;
      const refs = createRefs({ ws: null });
      refs.reconnectTimer = setTimeout(() => {
        timerFired = true;
      }, 5000);

      handleOnline(refs);

      vi.advanceTimersByTime(6000);
      expect(timerFired).toBe(false);
      expect(refs.connectCallCount).toBe(1);
    });

    it('does nothing if disposed', () => {
      const refs = createRefs({ ws: null, disposed: true });

      handleOnline(refs);
      expect(refs.connectCallCount).toBe(0);
    });
  });

  describe('shouldReconnectOnClose', () => {
    it('returns true when not disposed and navigator.onLine', () => {
      Object.defineProperty(navigator, 'onLine', {
        value: true,
        writable: true,
        configurable: true,
      });
      const refs = createRefs({ disposed: false });

      expect(shouldReconnectOnClose(refs)).toBe(true);
    });

    it('returns false when navigator.onLine is false', () => {
      Object.defineProperty(navigator, 'onLine', {
        value: false,
        writable: true,
        configurable: true,
      });
      const refs = createRefs({ disposed: false });

      expect(shouldReconnectOnClose(refs)).toBe(false);
    });

    it('returns false when disposed', () => {
      Object.defineProperty(navigator, 'onLine', {
        value: true,
        writable: true,
        configurable: true,
      });
      const refs = createRefs({ disposed: true });

      expect(shouldReconnectOnClose(refs)).toBe(false);
    });
  });

  describe('full offline -> online cycle', () => {
    it('stops reconnect on offline, reconnects immediately on online', () => {
      const refs = createRefs();
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.CLOSED;
      refs.ws = ws as unknown as WebSocket;

      // Simulate a pending reconnect timer
      refs.reconnectTimer = setTimeout(() => {
        refs.connectCallCount++;
      }, 2000);
      refs.reconnectDelay = 4000;

      // Device goes offline — timer should be cleared
      handleOffline(refs);
      vi.advanceTimersByTime(5000);
      expect(refs.connectCallCount).toBe(0);

      // Device comes back online — should connect immediately
      handleOnline(refs);
      expect(refs.connectCallCount).toBe(1);
      expect(refs.reconnectDelay).toBe(1000);
    });
  });
});
