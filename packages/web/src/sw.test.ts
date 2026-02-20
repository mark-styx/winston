import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// We test the service worker logic by evaluating it in a mock environment.
// The sw.js file expects `self` to be a ServiceWorkerGlobalScope, so we mock it.

interface MockCache {
  name: string;
  addAll: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
  match: ReturnType<typeof vi.fn>;
}

interface MockCacheStorage {
  open: ReturnType<typeof vi.fn>;
  keys: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  match: ReturnType<typeof vi.fn>;
}

function createMockCaches(): MockCacheStorage & { _stores: Map<string, MockCache> } {
  const stores = new Map<string, MockCache>();
  const mockCaches = {
    _stores: stores,
    open: vi.fn(async (name: string) => {
      if (!stores.has(name)) {
        stores.set(name, {
          name,
          addAll: vi.fn(async () => {}),
          put: vi.fn(async () => {}),
          match: vi.fn(async () => undefined),
        });
      }
      return stores.get(name)!;
    }),
    keys: vi.fn(async () => Array.from(stores.keys())),
    delete: vi.fn(async (name: string) => {
      stores.delete(name);
      return true;
    }),
    match: vi.fn(async () => undefined),
  };
  return mockCaches;
}

type EventListener = (event: { waitUntil: (p: Promise<unknown>) => void }) => void;
type FetchListener = (event: {
  request: Request;
  respondWith: (r: Response | Promise<Response>) => void;
  waitUntil: (p: Promise<unknown>) => void;
}) => void;
type MessageListener = (event: { data: unknown }) => void;

function loadServiceWorker(precacheManifest?: string[], cacheVersion?: string) {
  const listeners: Record<string, EventListener | FetchListener | MessageListener> = {};
  const mockCaches = createMockCaches();

  const swScope: Record<string, unknown> = {
    addEventListener: vi.fn((event: string, handler: EventListener | FetchListener | MessageListener) => {
      listeners[event] = handler;
    }),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
    caches: mockCaches,
    Request: globalThis.Request,
    Response: globalThis.Response,
    URL: globalThis.URL,
    fetch: vi.fn(),
  };

  // Build the script with optional injected globals
  let script = '';
  if (precacheManifest) {
    script += `const __SW_PRECACHE_MANIFEST__ = ${JSON.stringify(precacheManifest)};\n`;
  }
  if (cacheVersion) {
    script += `const __SW_CACHE_VERSION__ = ${JSON.stringify(cacheVersion)};\n`;
  }

  const swSource = readFileSync(resolve(__dirname, '../public/sw.js'), 'utf-8');
  script += swSource;

  // Evaluate in a function scope with `self` bound to our mock
  const fn = new Function('self', 'caches', 'fetch', 'Response', 'URL', script);
  fn(swScope, mockCaches, swScope.fetch, Response, URL);

  return { listeners, mockCaches, swScope };
}

describe('sw.js service worker', () => {
  describe('dev mode (no injected globals)', () => {
    it('registers install, activate, and fetch listeners', () => {
      const { swScope } = loadServiceWorker();
      expect(swScope.addEventListener).toHaveBeenCalledWith('install', expect.any(Function));
      expect(swScope.addEventListener).toHaveBeenCalledWith('activate', expect.any(Function));
      expect(swScope.addEventListener).toHaveBeenCalledWith('fetch', expect.any(Function));
    });

    it('uses fallback precache URLs in dev mode', async () => {
      const { listeners, mockCaches } = loadServiceWorker();
      const waitPromises: Promise<unknown>[] = [];
      const installHandler = listeners['install'] as EventListener;
      installHandler({ waitUntil: (p) => waitPromises.push(p) });
      await Promise.all(waitPromises);

      const cache = await mockCaches.open('winston-dev');
      expect(cache.addAll).toHaveBeenCalledWith(['/', '/index.html']);
    });

    it('uses winston-dev as cache name in dev mode', async () => {
      const { listeners, mockCaches } = loadServiceWorker();
      const waitPromises: Promise<unknown>[] = [];
      const installHandler = listeners['install'] as EventListener;
      installHandler({ waitUntil: (p) => waitPromises.push(p) });
      await Promise.all(waitPromises);

      expect(mockCaches.open).toHaveBeenCalledWith('winston-dev');
    });
  });

  describe('production mode (injected globals)', () => {
    const manifest = ['/', '/index.html', '/assets/index-abc123.js', '/assets/style-def456.css'];
    const version = 'winston-abcd1234';

    it('precaches all manifest URLs on install', async () => {
      const { listeners, mockCaches } = loadServiceWorker(manifest, version);
      const waitPromises: Promise<unknown>[] = [];
      const installHandler = listeners['install'] as EventListener;
      installHandler({ waitUntil: (p) => waitPromises.push(p) });
      await Promise.all(waitPromises);

      const cache = await mockCaches.open(version);
      expect(cache.addAll).toHaveBeenCalledWith(manifest);
    });

    it('does NOT call skipWaiting on install', () => {
      const { listeners, swScope } = loadServiceWorker(manifest, version);
      const installHandler = listeners['install'] as EventListener;
      installHandler({ waitUntil: () => {} });
      expect(swScope.skipWaiting).not.toHaveBeenCalled();
    });
  });

  describe('activate event', () => {
    it('deletes old caches but keeps current and share caches', async () => {
      const version = 'winston-v2';
      const { listeners, mockCaches } = loadServiceWorker(['/', '/index.html'], version);

      // Simulate pre-existing caches
      await mockCaches.open('winston-v1'); // old cache
      await mockCaches.open(version); // current cache
      await mockCaches.open('winston-share'); // share cache

      const waitPromises: Promise<unknown>[] = [];
      const activateHandler = listeners['activate'] as EventListener;
      activateHandler({ waitUntil: (p) => waitPromises.push(p) });
      await Promise.all(waitPromises);

      expect(mockCaches.delete).toHaveBeenCalledWith('winston-v1');
      expect(mockCaches.delete).not.toHaveBeenCalledWith(version);
      expect(mockCaches.delete).not.toHaveBeenCalledWith('winston-share');
    });

    it('calls clients.claim', () => {
      const { listeners, swScope } = loadServiceWorker(['/', '/index.html'], 'winston-v1');
      const activateHandler = listeners['activate'] as EventListener;
      activateHandler({ waitUntil: () => {} });
      expect((swScope.clients as { claim: ReturnType<typeof vi.fn> }).claim).toHaveBeenCalled();
    });
  });

  describe('fetch event', () => {
    it('passes through API requests without intercepting', () => {
      const { listeners } = loadServiceWorker(['/', '/index.html'], 'winston-v1');
      const fetchHandler = listeners['fetch'] as FetchListener;
      const respondWith = vi.fn();
      fetchHandler({
        request: new Request('http://localhost:3000/api/health'),
        respondWith,
        waitUntil: () => {},
      });
      expect(respondWith).not.toHaveBeenCalled();
    });

    it('passes through WebSocket requests without intercepting', () => {
      const { listeners } = loadServiceWorker(['/', '/index.html'], 'winston-v1');
      const fetchHandler = listeners['fetch'] as FetchListener;
      const respondWith = vi.fn();
      fetchHandler({
        request: new Request('http://localhost:3000/ws/pty'),
        respondWith,
        waitUntil: () => {},
      });
      expect(respondWith).not.toHaveBeenCalled();
    });

    it('intercepts non-API requests with respondWith', () => {
      const { listeners, swScope } = loadServiceWorker(['/', '/index.html'], 'winston-v1');
      // Mock fetch to return a valid response so the .then() chain works
      (swScope.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(new Response('ok', { status: 200 }));
      const fetchHandler = listeners['fetch'] as FetchListener;
      const respondWith = vi.fn();
      fetchHandler({
        request: new Request('http://localhost:3000/'),
        respondWith,
        waitUntil: () => {},
      });
      expect(respondWith).toHaveBeenCalled();
    });

    it('falls back to cache on network failure', async () => {
      const version = 'winston-v1';
      const { listeners, swScope, mockCaches } = loadServiceWorker(['/', '/index.html'], version);
      // Mock fetch to reject (network down)
      (swScope.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('NetworkError'));
      // Mock cache to return a cached response
      const cachedResponse = new Response('cached page');
      const cache = await mockCaches.open(version);
      cache.match.mockResolvedValue(cachedResponse);
      mockCaches.match.mockResolvedValue(cachedResponse);

      const fetchHandler = listeners['fetch'] as FetchListener;
      let respondedWith: Promise<Response> | undefined;
      fetchHandler({
        request: new Request('http://localhost:3000/'),
        respondWith: (r) => {
          respondedWith = r as Promise<Response>;
        },
        waitUntil: () => {},
      });

      expect(respondedWith).toBeDefined();
      // The response should resolve (from cache fallback)
      const response = await respondedWith!;
      // Should not throw — the catch handler provides a fallback
      expect(response).toBeDefined();
    });

    it('caches successful GET responses', async () => {
      const version = 'winston-v1';
      const { listeners, swScope, mockCaches } = loadServiceWorker(['/', '/index.html'], version);
      const networkResponse = new Response('fresh content', { status: 200 });
      (swScope.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(networkResponse);

      const fetchHandler = listeners['fetch'] as FetchListener;
      let respondedWith: Promise<Response> | undefined;
      fetchHandler({
        request: new Request('http://localhost:3000/'),
        respondWith: (r) => {
          respondedWith = r as Promise<Response>;
        },
        waitUntil: () => {},
      });

      const response = await respondedWith!;
      expect(response.status).toBe(200);

      // Give the async cache.put a tick to execute
      await new Promise((r) => setTimeout(r, 10));
      const cache = await mockCaches.open(version);
      expect(cache.put).toHaveBeenCalled();
    });
  });

  describe('message event (SKIP_WAITING)', () => {
    it('registers a message listener', () => {
      const { swScope } = loadServiceWorker();
      expect(swScope.addEventListener).toHaveBeenCalledWith('message', expect.any(Function));
    });

    it('calls skipWaiting when receiving SKIP_WAITING message', () => {
      const { listeners, swScope } = loadServiceWorker();
      const messageHandler = listeners['message'] as MessageListener;
      messageHandler({ data: { type: 'SKIP_WAITING' } });
      expect(swScope.skipWaiting).toHaveBeenCalled();
    });

    it('does NOT call skipWaiting for other message types', () => {
      const { listeners, swScope } = loadServiceWorker();
      const messageHandler = listeners['message'] as MessageListener;
      messageHandler({ data: { type: 'OTHER' } });
      expect(swScope.skipWaiting).not.toHaveBeenCalled();
    });

    it('does NOT call skipWaiting for messages without data', () => {
      const { listeners, swScope } = loadServiceWorker();
      const messageHandler = listeners['message'] as MessageListener;
      messageHandler({ data: null });
      expect(swScope.skipWaiting).not.toHaveBeenCalled();
    });
  });
});
