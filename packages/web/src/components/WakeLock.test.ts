import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { acquireWakeLock, releaseWakeLock, setupWakeLockEffect } from '../hooks/wakeLock';
import type { WakeLockRefs } from '../hooks/wakeLock';

/**
 * Tests for the extracted Screen Wake Lock utility (hooks/wakeLock.ts).
 *
 * These tests exercise the actual exported functions used by Chat.tsx,
 * so any change to the real implementation is caught by the test suite.
 */

interface MockWakeLockSentinel {
  released: boolean;
  release: ReturnType<typeof vi.fn>;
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

function installMockWakeLock(requestFn: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'wakeLock', {
    value: { request: requestFn },
    writable: true,
    configurable: true,
  });
}

function removeMockWakeLock() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (navigator as any).wakeLock;
}

describe('Screen Wake Lock', () => {
  let refs: WakeLockRefs;
  let requestFn: ReturnType<typeof vi.fn>;
  let sentinel: MockWakeLockSentinel;
  let cleanup: (() => void) | null;

  beforeEach(() => {
    refs = { sentinel: null };
    sentinel = createMockSentinel();
    requestFn = vi.fn().mockResolvedValue(sentinel);
    installMockWakeLock(requestFn);
    cleanup = null;
  });

  afterEach(() => {
    cleanup?.();
    removeMockWakeLock();
  });

  describe('acquireWakeLock', () => {
    it('calls navigator.wakeLock.request("screen") and stores sentinel', async () => {
      await acquireWakeLock(refs);

      expect(requestFn).toHaveBeenCalledWith('screen');
      expect(refs.sentinel).toBe(sentinel);
    });

    it('does not throw when request fails', async () => {
      requestFn.mockRejectedValueOnce(new Error('Low battery'));

      await acquireWakeLock(refs);

      expect(refs.sentinel).toBeNull();
    });
  });

  describe('releaseWakeLock', () => {
    it('awaits release() on sentinel and clears it', async () => {
      await acquireWakeLock(refs);
      expect(refs.sentinel).toBe(sentinel);

      await releaseWakeLock(refs);

      expect(sentinel.release).toHaveBeenCalledTimes(1);
      expect(refs.sentinel).toBeNull();
    });

    it('is a no-op when no sentinel exists', async () => {
      expect(refs.sentinel).toBeNull();
      await releaseWakeLock(refs); // should not throw
      expect(refs.sentinel).toBeNull();
    });

    it('clears sentinel ref even when release() rejects', async () => {
      await acquireWakeLock(refs);
      sentinel.release.mockRejectedValueOnce(new Error('Already released'));

      await releaseWakeLock(refs);

      expect(refs.sentinel).toBeNull();
      expect(sentinel.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('setupWakeLockEffect', () => {
    it('acquires wake lock when streaming is true', async () => {
      cleanup = setupWakeLockEffect(refs, true);

      await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));
      expect(requestFn).toHaveBeenCalledWith('screen');
      expect(refs.sentinel).toBe(sentinel);
    });

    it('does NOT acquire wake lock when streaming is false', () => {
      cleanup = setupWakeLockEffect(refs, false);

      expect(requestFn).not.toHaveBeenCalled();
      expect(refs.sentinel).toBeNull();
    });

    it('releases wake lock when transitioning from streaming to not streaming', async () => {
      // Start streaming
      cleanup = setupWakeLockEffect(refs, true);
      await vi.waitFor(() => expect(refs.sentinel).toBe(sentinel));

      // Simulate useEffect cleanup + re-run with streaming=false
      cleanup();
      expect(sentinel.release).toHaveBeenCalledTimes(1);

      cleanup = setupWakeLockEffect(refs, false);
      expect(refs.sentinel).toBeNull();
    });

    it('releases wake lock on effect cleanup (component unmount)', async () => {
      cleanup = setupWakeLockEffect(refs, true);
      await vi.waitFor(() => expect(refs.sentinel).toBe(sentinel));

      cleanup();
      cleanup = null;

      expect(sentinel.release).toHaveBeenCalledTimes(1);
      expect(refs.sentinel).toBeNull();
    });

    it('re-acquires wake lock on visibilitychange to visible while streaming', async () => {
      cleanup = setupWakeLockEffect(refs, true);
      await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));

      const sentinel2 = createMockSentinel();
      requestFn.mockResolvedValueOnce(sentinel2);

      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        writable: true,
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));

      await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(2));
      expect(refs.sentinel).toBe(sentinel2);
    });

    it('does NOT re-acquire on visibilitychange when not streaming', async () => {
      cleanup = setupWakeLockEffect(refs, true);
      await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));

      // Stop streaming
      cleanup();
      cleanup = setupWakeLockEffect(refs, false);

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
      cleanup = setupWakeLockEffect(refs, true);
      await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));

      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        writable: true,
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));

      expect(requestFn).toHaveBeenCalledTimes(1);
    });

    it('removes visibilitychange listener on cleanup', async () => {
      const removeSpy = vi.spyOn(document, 'removeEventListener');

      cleanup = setupWakeLockEffect(refs, true);
      await vi.waitFor(() => expect(requestFn).toHaveBeenCalledTimes(1));

      cleanup();
      cleanup = null;

      expect(removeSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
      removeSpy.mockRestore();
    });
  });
});
