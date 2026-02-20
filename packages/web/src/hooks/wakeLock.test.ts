// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { acquireWakeLock, releaseWakeLock, setupWakeLockEffect } from './wakeLock';
import type { WakeLockRefs } from './wakeLock';

/**
 * Tests for the Screen Wake Lock utility used by Chat.tsx.
 *
 * The pattern:
 * - When streaming starts: acquire a screen wake lock to prevent dimming
 * - When streaming stops: release the wake lock
 * - On visibilitychange (visible) while streaming: re-acquire the lock
 *   (iOS releases wake lock when the page goes to background)
 */

function createMockSentinel(): WakeLockSentinel {
  return {
    released: false,
    type: 'screen',
    release: vi.fn().mockResolvedValue(undefined),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onrelease: null,
  };
}

function installMockWakeLock(requestFn: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'wakeLock', {
    value: { request: requestFn },
    writable: true,
    configurable: true,
  });
}

describe('Wake Lock utilities', () => {
  let refs: WakeLockRefs;
  let requestFn: ReturnType<typeof vi.fn>;
  let sentinel: WakeLockSentinel;
  let cleanup: (() => void) | null;
  let originalWakeLock: unknown;

  beforeEach(() => {
    originalWakeLock = (navigator as unknown as Record<string, unknown>).wakeLock;
    refs = { sentinel: null };
    sentinel = createMockSentinel();
    requestFn = vi.fn().mockResolvedValue(sentinel);
    installMockWakeLock(requestFn);
    cleanup = null;
  });

  afterEach(() => {
    cleanup?.();
    if (originalWakeLock !== undefined) {
      Object.defineProperty(navigator, 'wakeLock', {
        value: originalWakeLock,
        writable: true,
        configurable: true,
      });
    } else {
      delete (navigator as unknown as Record<string, unknown>).wakeLock;
    }
  });

  describe('acquireWakeLock', () => {
    it('calls navigator.wakeLock.request("screen") and stores sentinel', async () => {
      await acquireWakeLock(refs);

      expect(requestFn).toHaveBeenCalledWith('screen');
      expect(refs.sentinel).toBe(sentinel);
    });

    it('does not throw when request fails (e.g. low battery)', async () => {
      requestFn.mockRejectedValueOnce(new Error('Low battery'));

      await acquireWakeLock(refs);

      expect(refs.sentinel).toBeNull();
    });
  });

  describe('releaseWakeLock', () => {
    it('calls release() on the sentinel and clears the ref', async () => {
      await acquireWakeLock(refs);
      expect(refs.sentinel).toBe(sentinel);

      await releaseWakeLock(refs);

      expect(sentinel.release).toHaveBeenCalledTimes(1);
      expect(refs.sentinel).toBeNull();
    });

    it('is a no-op when sentinel is null', async () => {
      expect(refs.sentinel).toBeNull();
      await releaseWakeLock(refs); // should not throw
      expect(refs.sentinel).toBeNull();
    });

    it('clears sentinel ref even when release() rejects', async () => {
      await acquireWakeLock(refs);
      (sentinel.release as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Already released'));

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

      // Small delay to ensure no async acquisition happens
      await new Promise((r) => setTimeout(r, 50));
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
