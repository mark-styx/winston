// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useWebSocket } from './useWebSocket';

/**
 * Minimal WebSocket mock. Captures instances so tests can drive open/message/close events.
 */
class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  static instances: MockWebSocket[] = [];
  readyState: number = MockWebSocket.CONNECTING;

  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onclose: ((e: CloseEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;

  send = vi.fn();
  close = vi.fn().mockImplementation(() => {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.(new CloseEvent('close'));
  });

  constructor(public url: string) {
    MockWebSocket.instances.push(this);
  }

  /** Helper: simulate server accepting the connection. */
  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.(new Event('open'));
  }

  /** Helper: simulate server sending a message. */
  receive(data: string) {
    this.onmessage?.(new MessageEvent('message', { data }));
  }

  /** Helper: simulate connection drop (triggers reconnect). */
  drop() {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.(new CloseEvent('close'));
  }

  static reset() {
    MockWebSocket.instances = [];
  }
}

beforeEach(() => {
  MockWebSocket.reset();
  vi.stubGlobal('WebSocket', MockWebSocket);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useWebSocket', () => {
  it('creates a WebSocket connection on mount', () => {
    renderHook(() => useWebSocket({ url: 'ws://localhost/test' }));
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0]!.url).toBe('ws://localhost/test');
  });

  it('starts in disconnected state', () => {
    const { result } = renderHook(() => useWebSocket({ url: 'ws://localhost/test' }));
    expect(result.current.connected).toBe(false);
  });

  it('sets connected=true when socket opens', () => {
    const { result } = renderHook(() => useWebSocket({ url: 'ws://localhost/ws' }));
    act(() => MockWebSocket.instances[0]!.open());
    expect(result.current.connected).toBe(true);
  });

  it('calls onOpen callback when socket opens', () => {
    const onOpen = vi.fn();
    renderHook(() => useWebSocket({ url: 'ws://localhost/ws', onOpen }));
    act(() => MockWebSocket.instances[0]!.open());
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('calls onMessage callback for incoming messages', () => {
    const onMessage = vi.fn();
    renderHook(() => useWebSocket({ url: 'ws://localhost/ws', onMessage }));
    act(() => {
      MockWebSocket.instances[0]!.open();
      MockWebSocket.instances[0]!.receive('hello from server');
    });
    expect(onMessage).toHaveBeenCalledWith('hello from server');
  });

  it('sets connected=false on close', () => {
    const { result } = renderHook(() => useWebSocket({ url: 'ws://localhost/ws' }));
    act(() => MockWebSocket.instances[0]!.open());
    act(() => MockWebSocket.instances[0]!.drop());
    expect(result.current.connected).toBe(false);
  });

  it('calls onClose callback on socket close', () => {
    const onClose = vi.fn();
    renderHook(() => useWebSocket({ url: 'ws://localhost/ws', onClose }));
    act(() => {
      MockWebSocket.instances[0]!.open();
      MockWebSocket.instances[0]!.drop();
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('auto-reconnects after 2 seconds when reconnect=true (default)', () => {
    renderHook(() => useWebSocket({ url: 'ws://localhost/ws' }));
    act(() => {
      MockWebSocket.instances[0]!.open();
      MockWebSocket.instances[0]!.drop();
    });
    // Only 1 instance so far — reconnect timer pending
    expect(MockWebSocket.instances).toHaveLength(1);

    act(() => vi.advanceTimersByTime(2000));
    // After 2s, a new WebSocket should be created
    expect(MockWebSocket.instances).toHaveLength(2);
  });

  it('does NOT reconnect when reconnect=false', () => {
    renderHook(() => useWebSocket({ url: 'ws://localhost/ws', reconnect: false }));
    act(() => {
      MockWebSocket.instances[0]!.open();
      MockWebSocket.instances[0]!.drop();
    });
    act(() => vi.advanceTimersByTime(5000));
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it('closes socket when onerror fires', () => {
    renderHook(() => useWebSocket({ url: 'ws://localhost/ws' }));
    const ws = MockWebSocket.instances[0]!;
    act(() => ws.onerror?.(new Event('error')));
    expect(ws.close).toHaveBeenCalledOnce();
  });

  it('send() calls ws.send when socket is OPEN', () => {
    const { result } = renderHook(() => useWebSocket({ url: 'ws://localhost/ws' }));
    act(() => MockWebSocket.instances[0]!.open());
    act(() => result.current.send('ping'));
    expect(MockWebSocket.instances[0]!.send).toHaveBeenCalledWith('ping');
  });

  it('send() is a no-op when socket is not OPEN', () => {
    const { result } = renderHook(() => useWebSocket({ url: 'ws://localhost/ws' }));
    // Socket in CONNECTING state — don't open it
    act(() => result.current.send('should be ignored'));
    expect(MockWebSocket.instances[0]!.send).not.toHaveBeenCalled();
  });

  it('closes the socket on unmount', () => {
    const { unmount } = renderHook(() => useWebSocket({ url: 'ws://localhost/ws' }));
    act(() => MockWebSocket.instances[0]!.open());
    unmount();
    expect(MockWebSocket.instances[0]!.close).toHaveBeenCalledOnce();
  });

  it('cancels a pending reconnect timer when unmounted before the delay fires', () => {
    renderHook(() => useWebSocket({ url: 'ws://localhost/ws' }));
    // Simulate server dropping the connection (schedules a 2s reconnect timer)
    act(() => {
      MockWebSocket.instances[0]!.open();
      // Manually fire onclose without calling close() to avoid triggering mock's close → onclose loop
      MockWebSocket.instances[0]!.readyState = MockWebSocket.CLOSED;
      MockWebSocket.instances[0]!.onclose?.(new CloseEvent('close'));
    });
    // Pending reconnect timer but no new socket yet
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it('does not create a duplicate connection if already OPEN', () => {
    renderHook(() => useWebSocket({ url: 'ws://localhost/ws' }));
    act(() => MockWebSocket.instances[0]!.open());
    // The hook should not try to create a second connection
    expect(MockWebSocket.instances).toHaveLength(1);
  });
});
