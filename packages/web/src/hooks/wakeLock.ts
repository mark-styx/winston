/**
 * Screen Wake Lock utilities for keeping the screen on during active streaming.
 *
 * Used by Chat.tsx to prevent screen dimming during long LLM responses.
 * iOS releases wake lock when the page goes to background, so a
 * visibilitychange listener re-acquires it when the page becomes visible.
 */

export interface WakeLockRefs {
  sentinel: WakeLockSentinel | null;
}

/** Acquire a screen wake lock. Fails silently for unsupported browsers / low battery. */
export async function acquireWakeLock(refs: WakeLockRefs): Promise<void> {
  try {
    refs.sentinel = await navigator.wakeLock.request('screen');
  } catch {
    // Wake lock request can fail (e.g. low battery, unsupported context)
  }
}

/** Release the current wake lock, if any. */
export async function releaseWakeLock(refs: WakeLockRefs): Promise<void> {
  if (refs.sentinel) {
    const s = refs.sentinel;
    refs.sentinel = null;
    try {
      await s.release();
    } catch {
      // Release can fail if the lock was already released (e.g. by the browser
      // when the page went to background on iOS). Safe to ignore.
    }
  }
}

/**
 * Set up wake lock behavior for a streaming session.
 * Call when the `streaming` dependency changes in useEffect.
 *
 * - When streaming: acquires lock and listens for visibilitychange to re-acquire
 * - When not streaming: releases lock
 * - Returns a cleanup function (for useEffect return)
 */
export function setupWakeLockEffect(refs: WakeLockRefs, streaming: boolean): () => void {
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible' && streaming) {
      acquireWakeLock(refs);
    }
  };

  if (streaming) {
    // Fire-and-forget: acquire is best-effort; failures are silently caught inside
    acquireWakeLock(refs);
    document.addEventListener('visibilitychange', onVisibilityChange);
  } else {
    // Fire-and-forget: release is best-effort; the sentinel ref is cleared synchronously inside
    releaseWakeLock(refs);
  }

  return () => {
    // Fire-and-forget: cleanup release — ref is cleared synchronously, async release is best-effort
    releaseWakeLock(refs);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
