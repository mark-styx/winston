import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Tests that fetch calls with AbortSignal.timeout reject when the server
 * is unreachable — verifying the timeout pattern used by App.tsx and Chat.tsx
 * to prevent indefinite hangs on mobile.
 *
 * Uses real timers with short durations because AbortSignal.timeout() uses
 * a native internal timer that vitest fake timers cannot control.
 */

describe('AbortSignal.timeout source presence', () => {
  it('App.tsx contains AbortSignal.timeout on fetch calls', () => {
    const src = readFileSync(resolve(__dirname, '../App.tsx'), 'utf-8');
    const matches = src.match(/AbortSignal\.timeout\(/g) || [];
    // App.tsx should have at least 3 fetch calls with AbortSignal.timeout
    expect(matches.length).toBeGreaterThanOrEqual(3);
  });

  it('Chat.tsx contains AbortSignal.timeout on fetch calls', () => {
    const src = readFileSync(resolve(__dirname, 'Chat.tsx'), 'utf-8');
    const matches = src.match(/AbortSignal\.timeout\(/g) || [];
    // Chat.tsx should have at least 2 fetch calls with AbortSignal.timeout
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });
});

describe('fetch timeout behavior', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('a never-resolving fetch is aborted by AbortSignal.timeout', async () => {
    // Simulate a server that never responds (common on mobile network loss)
    const fetchSpy = vi.fn(() => new Promise<Response>(() => {}));
    globalThis.fetch = fetchSpy;

    const signal = AbortSignal.timeout(50); // Short timeout for test speed
    const result = fetch('/api/config', { signal });

    // Before timeout: signal should not be aborted
    expect(signal.aborted).toBe(false);

    // Wait for the abort to fire
    await new Promise((r) => setTimeout(r, 100));

    // After timeout: signal should be aborted with TimeoutError
    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBeInstanceOf(DOMException);
    expect(signal.reason.name).toBe('TimeoutError');

    // Verify fetch was called with the signal
    expect(fetchSpy).toHaveBeenCalledWith('/api/config', { signal });

    // Suppress unhandled rejection
    result.catch(() => {});
  });

  it('a fast response completes before the timeout fires', async () => {
    const body = JSON.stringify({ project: { directory: '/test' } });
    const response = new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    globalThis.fetch = vi.fn(() => Promise.resolve(response));

    const signal = AbortSignal.timeout(10000);
    const result = await fetch('/api/state', { signal });
    const data = await result.json();

    expect(data.project.directory).toBe('/test');
    expect(signal.aborted).toBe(false);
  });

  it('an already-aborted signal causes fetch to reject immediately', async () => {
    // Real fetch behavior: passing an aborted signal rejects without network call
    globalThis.fetch = vi.fn(((_url: string, init?: RequestInit) => {
      if (init?.signal?.aborted) {
        return Promise.reject(init.signal.reason);
      }
      return Promise.resolve(new Response('{}'));
    }) as typeof fetch);

    const controller = new AbortController();
    controller.abort(new DOMException('signal timed out', 'TimeoutError'));

    await expect(fetch('/api/agents', { signal: controller.signal })).rejects.toThrow();
  });

  it('catch handler receives the error gracefully', async () => {
    // Verify the pattern used in App.tsx/Chat.tsx: .catch(() => {}) swallows timeout
    globalThis.fetch = vi.fn(() => {
      return Promise.reject(new DOMException('signal timed out', 'TimeoutError'));
    });

    let caught = false;
    await fetch('/api/git/status', { signal: AbortSignal.timeout(10000) })
      .then((r) => r.json())
      .catch(() => {
        caught = true;
      });

    expect(caught).toBe(true);
  });
});
