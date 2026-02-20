import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * Tests that critical fetch calls use AbortSignal timeouts to prevent
 * indefinite hangs on mobile.
 *
 * Part 1: Source verification — ensures AbortSignal.timeout is present on
 * all critical fetch URLs in production code.
 *
 * Part 2: Behavioral tests — proves the timeout pattern works correctly.
 * Uses real timers with short durations because AbortSignal.timeout() uses
 * a native internal timer that vitest fake timers cannot control.
 */

describe('fetch timeout source verification', () => {
  // Read actual source files to ensure AbortSignal.timeout is used on critical fetches
  const srcDir = resolve(__dirname, '..');
  const appSrc = readFileSync(resolve(srcDir, 'App.tsx'), 'utf-8');
  const chatSrc = readFileSync(resolve(srcDir, 'components/Chat.tsx'), 'utf-8');

  // For each critical URL, verify AbortSignal.timeout appears nearby in the source.
  // Uses a region-based approach (±300 chars from URL occurrence) so the test survives
  // refactoring to variables, template literals, or multi-line reformatting.
  const criticalUrls = [
    { file: 'App.tsx', src: appSrc, url: '/api/config' },
    { file: 'App.tsx', src: appSrc, url: '/api/git/status' },
    { file: 'App.tsx', src: appSrc, url: '/api/state' },
    { file: 'Chat.tsx', src: chatSrc, url: '/api/state' },
    { file: 'Chat.tsx', src: chatSrc, url: '/api/agents' },
  ];

  for (const { file, src, url } of criticalUrls) {
    it(`${file}: fetch('${url}') uses AbortSignal.timeout`, () => {
      // Find the URL in source, then check for AbortSignal.timeout within ±300 chars
      const REGION = 300;
      const idx = src.indexOf(url);
      expect(idx).toBeGreaterThan(-1);
      const regionStart = Math.max(0, idx - REGION);
      const regionEnd = Math.min(src.length, idx + url.length + REGION);
      const region = src.slice(regionStart, regionEnd);
      expect(region).toContain('AbortSignal.timeout');
    });
  }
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

  it('never-resolving fetch chain completes via timeout without hanging', async () => {
    // Simulates the exact pattern used in App.tsx/Chat.tsx:
    // fetch(url, { signal: AbortSignal.timeout(ms) }).then(...).catch(() => {})
    // Without a timeout signal, this would hang forever.
    globalThis.fetch = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal!.reason);
        });
      });
    });

    const signal = AbortSignal.timeout(50);
    let chainCompleted = false;

    await fetch('/api/state', { signal })
      .then((r) => r.json())
      .catch(() => {})
      .finally(() => {
        chainCompleted = true;
      });

    expect(chainCompleted).toBe(true);
    expect(signal.aborted).toBe(true);
    expect(signal.reason.name).toBe('TimeoutError');
  });
});
