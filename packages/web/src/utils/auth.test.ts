// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildWsUrl, getAuthToken, initAuthTokenFromUrl, installAuthFetchInterceptor } from './auth';

describe('auth utils', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    delete (window as unknown as Record<string, unknown>).__winstonFetchPatched;
  });

  it('reads auth token from URL and strips it from address bar', () => {
    window.history.replaceState({}, '', '/?token=abc123&x=1');
    initAuthTokenFromUrl();

    expect(getAuthToken()).toBe('abc123');
    expect(window.location.search).toBe('?x=1');
  });

  it('adds auth token to websocket urls', () => {
    sessionStorage.setItem('winston-auth-token', 'secret');
    const wsUrl = buildWsUrl('/ws/chat', { foo: 'bar' });
    expect(wsUrl).toContain('/ws/chat');
    expect(wsUrl).toContain('foo=bar');
    expect(wsUrl).toContain('token=secret');
  });

  it('injects bearer header via fetch interceptor when token exists', async () => {
    sessionStorage.setItem('winston-auth-token', 'secret');
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true, writable: true });

    installAuthFetchInterceptor();
    await window.fetch('/api/health');

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer secret');
  });
});
