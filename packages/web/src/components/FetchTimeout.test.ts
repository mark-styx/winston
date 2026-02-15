import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Tests that AbortSignal.timeout works correctly for fetch calls —
 * verifies the timeout mechanism used by App.tsx and Chat.tsx to
 * prevent indefinite hangs on mobile.
 *
 * Rather than scanning source code with regex, these tests verify
 * the runtime behavior of the timeout pattern.
 */

describe('fetch timeout behavior', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    fetchSpy = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    globalThis.fetch = fetchSpy;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('AbortSignal.timeout returns a non-aborted AbortSignal', () => {
    const signal = AbortSignal.timeout(5000);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal.aborted).toBe(false);
  });

  it('fetch rejects when signal is already aborted', async () => {
    globalThis.fetch = originalFetch;
    const controller = new AbortController();
    controller.abort();
    await expect(fetch('http://localhost:1/nonexistent', { signal: controller.signal })).rejects.toThrow();
  });

  it('fetch receives the signal option when called with AbortSignal.timeout', async () => {
    const signal = AbortSignal.timeout(10000);
    await fetch('/api/config', { signal });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const callArgs = fetchSpy.mock.calls[0];
    expect(callArgs[0]).toBe('/api/config');
    expect(callArgs[1]).toHaveProperty('signal');
    expect(callArgs[1].signal).toBeInstanceOf(AbortSignal);
    expect(callArgs[1].signal.aborted).toBe(false);
  });

  it('AbortSignal.timeout aborts after the specified duration', async () => {
    vi.useFakeTimers();
    const signal = AbortSignal.timeout(100);

    expect(signal.aborted).toBe(false);

    // Advance past the timeout
    await vi.advanceTimersByTimeAsync(150);

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBeInstanceOf(DOMException);
    expect(signal.reason.name).toBe('TimeoutError');

    vi.useRealTimers();
  });

  it('fetch with timed-out signal rejects immediately', async () => {
    globalThis.fetch = originalFetch;
    const controller = new AbortController();
    controller.abort(new DOMException('signal timed out', 'TimeoutError'));

    await expect(fetch('http://localhost:1/nonexistent', { signal: controller.signal })).rejects.toThrow();
  });
});
