import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

/**
 * Tests that critical fetch calls in App.tsx and Chat.tsx include
 * AbortSignal.timeout(10000) to prevent indefinite hangs on mobile.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const appSource = readFileSync(resolve(__dirname, '../App.tsx'), 'utf-8');
const chatSource = readFileSync(resolve(__dirname, './Chat.tsx'), 'utf-8');

describe('fetch timeout signals', () => {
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

  it('AbortSignal.timeout returns an AbortSignal', () => {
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
});

/**
 * Source-level verification: read the actual source files and confirm
 * AbortSignal.timeout(10000) is present on each critical fetch call.
 *
 * This is a static analysis guard — if someone removes the timeout,
 * these tests will catch it.
 */
describe('fetch timeout source verification', () => {
  it('App.tsx: /api/config fetch includes signal timeout', () => {
    const match = appSource.match(/fetch\(['"]\/api\/config['"],\s*\{\s*signal:\s*AbortSignal\.timeout\(10000\)\s*\}/);
    expect(match).not.toBeNull();
  });

  it('App.tsx: /api/state fetch includes signal timeout', () => {
    const match = appSource.match(/fetch\(['"]\/api\/state['"],\s*\{\s*signal:\s*AbortSignal\.timeout\(10000\)\s*\}/);
    expect(match).not.toBeNull();
  });

  it('App.tsx: /api/git/status fetch includes signal timeout', () => {
    const match = appSource.match(
      /fetch\(['"]\/api\/git\/status['"],\s*\{\s*signal:\s*AbortSignal\.timeout\(10000\)\s*\}/,
    );
    expect(match).not.toBeNull();
  });

  it('Chat.tsx: /api/state fetch includes signal timeout', () => {
    const match = chatSource.match(/fetch\(['"]\/api\/state['"],\s*\{\s*signal:\s*AbortSignal\.timeout\(10000\)\s*\}/);
    expect(match).not.toBeNull();
  });

  it('Chat.tsx: /api/agents fetch includes signal timeout', () => {
    const match = chatSource.match(/fetch\(['"]\/api\/agents['"],\s*\{\s*signal:\s*AbortSignal\.timeout\(10000\)\s*\}/);
    expect(match).not.toBeNull();
  });
});
