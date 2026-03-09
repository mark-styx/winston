const AUTH_TOKEN_KEY = 'winston-auth-token';
const FETCH_PATCHED_FLAG = '__winstonFetchPatched';

function readTokenFromUrl(): string {
  try {
    const url = new URL(window.location.href);
    return (url.searchParams.get('token') || '').trim();
  } catch {
    return '';
  }
}

export function getAuthToken(): string {
  const fromStorage = sessionStorage.getItem(AUTH_TOKEN_KEY);
  return (fromStorage || '').trim();
}

export function initAuthTokenFromUrl(): void {
  const token = readTokenFromUrl();
  if (!token) return;
  sessionStorage.setItem(AUTH_TOKEN_KEY, token);

  // Remove token from the visible URL/history to reduce leakage via screenshots/copy.
  const url = new URL(window.location.href);
  url.searchParams.delete('token');
  window.history.replaceState({}, '', url.toString());
}

export function buildWsUrl(path: string, params: Record<string, string | number>): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = new URL(`${protocol}//${window.location.host}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }
  const token = getAuthToken();
  if (token) {
    url.searchParams.set('token', token);
  }
  return url.toString();
}

export function installAuthFetchInterceptor(): void {
  const globalRecord = window as unknown as Record<string, unknown>;
  if (globalRecord[FETCH_PATCHED_FLAG]) return;

  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const token = getAuthToken();
    if (!token) {
      return nativeFetch(input, init);
    }

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const nextInit: RequestInit = { ...init, headers };
    return nativeFetch(input, nextInit);
  };

  globalRecord[FETCH_PATCHED_FLAG] = true;
}
