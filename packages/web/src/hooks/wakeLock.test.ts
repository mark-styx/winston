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

function mockWakeLockAPI(requestFn: () => Promise<WakeLockSentinel>) {
  Object.defineProperty(navigator, 'wakeLock', {
    value: { request: vi.fn(requestFn) },
    writable: true,
    configurable: true,
  });
}

describe('Wake Lock utilities', () => {
  let originalWakeLock: unknown;

  beforeEach(() => {
    originalWakeLock = (navigator as Record<string, unknown>).wakeLock;
  });

  afterEach(() => {
    if (originalWakeLock !== undefined) {
      Object.defineProperty(navigator, 'wakeLock', {
        value: originalWakeLock,
        writable: true,
        configurable: true,
      });
    } else {
      // Remove the property if it didn't exist originally
      delete (navigator as Record<string, unknown>).wakeLock;
    }
  });

  describe('acquireWakeLock', () => {
    it('calls navigator.wakeLock.request("screen")', async () => {
      const sentinel = createMockSentinel();
      mockWakeLockAPI(async () => sentinel);

      const refs: WakeLockRefs = { sentinel: null };
      await acquireWakeLock(refs);

      expect(navigator.wakeLock.request).toHaveBeenCalledWith('screen');
      expect(refs.sentinel).toBe(sentinel);
    });

    it('does not throw if request fails (e.g. low battery)', async () => {
      mockWakeLockAPI(async () => {
        throw new Error('Low battery');
      });

      const refs: WakeLockRefs = { sentinel: null };
      await expect(acquireWakeLock(refs)).resolves.toBeUndefined();
      expect(refs.sentinel).toBeNull();
    });
  });

  describe('releaseWakeLock', () => {
    it('calls release() on the sentinel and clears the ref', async () => {
      const sentinel = createMockSentinel();
      const refs: WakeLockRefs = { sentinel };

      await releaseWakeLock(refs);

      expect(sentinel.release).toHaveBeenCalled();
      expect(refs.sentinel).toBeNull();
    });

    it('is a no-op when sentinel is null', async () => {
      const refs: WakeLockRefs = { sentinel: null };
      await expect(releaseWakeLock(refs)).resolves.toBeUndefined();
    });

    it('does not throw if release() fails (already released)', async () => {
      const sentinel = createMockSentinel();
      (sentinel.release as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Already released'));
      const refs: WakeLockRefs = { sentinel };

      await expect(releaseWakeLock(refs)).resolves.toBeUndefined();
      expect(refs.sentinel).toBeNull();
    });
  });

  describe('setupWakeLockEffect', () => {
    it('acquires wake lock when streaming is true', async () => {
      const sentinel = createMockSentinel();
      mockWakeLockAPI(async () => sentinel);

      const refs: WakeLockRefs = { sentinel: null };
      const cleanup = setupWakeLockEffect(refs, true);

      // acquireWakeLock is async (fire-and-forget), flush microtasks
      await vi.waitFor(() => expect(refs.sentinel).toBe(sentinel));

      cleanup();
    });

    it('releases wake lock when streaming is false', async () => {
      const sentinel = createMockSentinel();
      const refs: WakeLockRefs = { sentinel };

      // No need for wakeLock API mock since we're releasing, not acquiring
      const cleanup = setupWakeLockEffect(refs, false);

      await vi.waitFor(() => expect(refs.sentinel).toBeNull());
      expect(sentinel.release).toHaveBeenCalled();

      cleanup();
    });

    it('re-acquires wake lock on visibilitychange when streaming', async () => {
      const sentinel1 = createMockSentinel();
      const sentinel2 = createMockSentinel();
      let callCount = 0;
      mockWakeLockAPI(async () => {
        callCount++;
        return callCount === 1 ? sentinel1 : sentinel2;
      });

      const refs: WakeLockRefs = { sentinel: null };
      const cleanup = setupWakeLockEffect(refs, true);

      // Wait for initial acquisition
      await vi.waitFor(() => expect(refs.sentinel).toBe(sentinel1));
      expect(callCount).toBe(1);

      // Simulate iOS releasing the lock when page goes to background,
      // then user returns to the app
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        writable: true,
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));

      // Should re-acquire
      await vi.waitFor(() => expect(callCount).toBe(2));
      expect(refs.sentinel).toBe(sentinel2);

      cleanup();
    });

    it('does NOT re-acquire on visibilitychange when hidden', async () => {
      const sentinel = createMockSentinel();
      let callCount = 0;
      mockWakeLockAPI(async () => {
        callCount++;
        return sentinel;
      });

      const refs: WakeLockRefs = { sentinel: null };
      const cleanup = setupWakeLockEffect(refs, true);

      await vi.waitFor(() => expect(callCount).toBe(1));

      // Page goes hidden — should NOT try to acquire
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        writable: true,
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));

      // Small delay to ensure no async acquisition happens
      await new Promise((r) => setTimeout(r, 50));
      expect(callCount).toBe(1);

      cleanup();
    });

    it('removes visibilitychange listener on cleanup', async () => {
      const sentinel = createMockSentinel();
      mockWakeLockAPI(async () => sentinel);

      const refs: WakeLockRefs = { sentinel: null };
      const removeListenerSpy = vi.spyOn(document, 'removeEventListener');
      const cleanup = setupWakeLockEffect(refs, true);

      await vi.waitFor(() => expect(refs.sentinel).toBe(sentinel));

      cleanup();

      expect(removeListenerSpy.mock.calls.some(([event]) => event === 'visibilitychange')).toBe(true);
      removeListenerSpy.mockRestore();
    });

    it('releases wake lock on cleanup even when streaming', async () => {
      const sentinel = createMockSentinel();
      mockWakeLockAPI(async () => sentinel);

      const refs: WakeLockRefs = { sentinel: null };
      const cleanup = setupWakeLockEffect(refs, true);

      await vi.waitFor(() => expect(refs.sentinel).toBe(sentinel));

      cleanup();

      await vi.waitFor(() => expect(refs.sentinel).toBeNull());
      expect(sentinel.release).toHaveBeenCalled();
    });
  });
});
