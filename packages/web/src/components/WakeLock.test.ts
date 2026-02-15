// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Tests for Screen Wake Lock logic used in Chat.tsx.
 *
 * The pattern:
 * - When streaming starts, call navigator.wakeLock.request('screen')
 * - Store the WakeLockSentinel in a ref
 * - When streaming stops, release the wake lock
 * - On visibilitychange to 'visible' while still streaming, re-acquire the lock
 *   (iOS releases wake lock when page goes to background)
 * - Gracefully handle unsupported browsers (no-op)
 */

interface MockWakeLockSentinel {
  released: boolean;
  release: () => Promise<void>;
}

function createMockSentinel(): MockWakeLockSentinel {
  return {
    released: false,
    release: vi.fn().mockImplementation(function (this: MockWakeLockSentinel) {
      this.released = true;
      return Promise.resolve();
    }),
  };
}

interface WakeLockState {
  wakeLock: MockWakeLockSentinel | null;
  streaming: boolean;
  visibilityHandler: (() => void) | null;
}

/** Mirrors the wake lock acquire logic from Chat.tsx */
async function acquireWakeLock(state: WakeLockState, requestFn: (type: string) => Promise<MockWakeLockSentinel>) {
  try {
    state.wakeLock = await requestFn('screen');
  } catch {
    // Wake lock request can fail
  }
}

/** Mirrors the wake lock release logic from Chat.tsx */
function releaseWakeLock(state: WakeLockState) {
  state.wakeLock?.release();
  state.wakeLock = null;
}

/**
 * Simulates the useEffect that runs when `streaming` changes.
 * Returns a cleanup function (like the useEffect return).
 */
function setupWakeLockEffect(
  state: WakeLockState,
  requestFn: (type: string) => Promise<MockWakeLockSentinel>,
): () => void {
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible' && state.streaming) {
      acquireWakeLock(state, requestFn);
    }
  };
  state.visibilityHandler = onVisibilityChange;

  if (state.streaming) {
    acquireWakeLock(state, requestFn);
    document.addEventListener('visibilitychange', onVisibilityChange);
  } else {
    releaseWakeLock(state);
  }

  return () => {
    releaseWakeLock(state);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    state.visibilityHandler = null;
  };
}

describe('Screen Wake Lock', () => {
  let state: WakeLockState;
  let requestFn: ReturnType<typeof vi.fn>;
  let sentinel: MockWakeLockSentinel;
  let cleanup: (() => void) | null;

  beforeEach(() => {
    state = { wakeLock: null, streaming: false, visibilityHandler: null };
    sentinel = createMockSentinel();
    requestFn = vi.fn().mockResolvedValue(sentinel);
    cleanup = null;
  });

  afterEach(() => {
    cleanup?.();
  });

  it('requests wake lock when streaming starts', async () => {
    state.streaming = true;
    cleanup = setupWakeLockEffect(state, requestFn);

    // Let the async request resolve
    await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));
    expect(requestFn).toHaveBeenCalledWith('screen');
    expect(state.wakeLock).toBe(sentinel);
  });

  it('does NOT request wake lock when not streaming', () => {
    state.streaming = false;
    cleanup = setupWakeLockEffect(state, requestFn);

    expect(requestFn).not.toHaveBeenCalled();
    expect(state.wakeLock).toBeNull();
  });

  it('releases wake lock when streaming stops', async () => {
    // Start streaming
    state.streaming = true;
    cleanup = setupWakeLockEffect(state, requestFn);
    await vi.waitFor(() => expect(state.wakeLock).toBe(sentinel));

    // Stop streaming — run cleanup then re-setup with streaming=false
    cleanup();
    expect(sentinel.release).toHaveBeenCalledTimes(1);

    state.streaming = false;
    cleanup = setupWakeLockEffect(state, requestFn);
    expect(state.wakeLock).toBeNull();
  });

  it('releases wake lock on effect cleanup (unmount)', async () => {
    state.streaming = true;
    cleanup = setupWakeLockEffect(state, requestFn);
    await vi.waitFor(() => expect(state.wakeLock).toBe(sentinel));

    cleanup();
    cleanup = null;
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(state.wakeLock).toBeNull();
  });

  it('re-acquires wake lock on visibilitychange to visible while streaming', async () => {
    state.streaming = true;
    cleanup = setupWakeLockEffect(state, requestFn);
    await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));

    // Create a second sentinel for the re-acquire
    const sentinel2 = createMockSentinel();
    requestFn.mockResolvedValueOnce(sentinel2);

    // Simulate page becoming visible
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      writable: true,
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));

    await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(2));
    expect(state.wakeLock).toBe(sentinel2);
  });

  it('does NOT re-acquire on visibilitychange when not streaming', async () => {
    // Start streaming, then simulate the effect cleanup + re-setup as not streaming
    state.streaming = true;
    cleanup = setupWakeLockEffect(state, requestFn);
    await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));

    // Simulate stopping streaming
    cleanup();
    state.streaming = false;
    cleanup = setupWakeLockEffect(state, requestFn);

    // Simulate page becoming visible
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      writable: true,
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));

    // Still only 1 call from the initial streaming start
    expect(requestFn).toHaveBeenCalledTimes(1);
  });

  it('does NOT re-acquire on visibilitychange to hidden', async () => {
    state.streaming = true;
    cleanup = setupWakeLockEffect(state, requestFn);
    await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));

    // Simulate page going hidden
    Object.defineProperty(document, 'visibilityState', {
      value: 'hidden',
      writable: true,
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));

    // No additional calls
    expect(requestFn).toHaveBeenCalledTimes(1);
  });

  it('handles wake lock request failure gracefully', async () => {
    requestFn.mockRejectedValueOnce(new Error('Low battery'));

    state.streaming = true;
    cleanup = setupWakeLockEffect(state, requestFn);

    await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));
    // Should not throw, wakeLock remains null
    expect(state.wakeLock).toBeNull();
  });

  it('removes visibilitychange listener on cleanup', async () => {
    const removeSpy = vi.spyOn(document, 'removeEventListener');

    state.streaming = true;
    cleanup = setupWakeLockEffect(state, requestFn);
    await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));

    cleanup();
    cleanup = null;

    expect(removeSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    removeSpy.mockRestore();
  });
});
