// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, renderHook, cleanup } from '@testing-library/react';
import { SwUpdateBanner } from './SwUpdateBanner';
import { useSwUpdate } from '../hooks/useSwUpdate';

/**
 * Tests for SwUpdateBanner (pure component) and useSwUpdate (hook that
 * was extracted from AppInner). The hook tests exercise the actual
 * production code path — no duplicated logic in test harnesses.
 */

describe('SwUpdateBanner', () => {
  afterEach(cleanup);

  it('renders banner text and reload button', () => {
    const onUpdate = vi.fn();
    render(<SwUpdateBanner onUpdate={onUpdate} />);

    expect(screen.getByText('A new version is available.')).toBeInTheDocument();
    expect(screen.getByText('Reload')).toBeInTheDocument();
  });

  it('calls onUpdate when Reload button is clicked', () => {
    const onUpdate = vi.fn();
    render(<SwUpdateBanner onUpdate={onUpdate} />);

    fireEvent.click(screen.getByText('Reload'));
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('useSwUpdate hook', () => {
  let originalServiceWorker: ServiceWorkerContainer;

  beforeEach(() => {
    originalServiceWorker = navigator.serviceWorker;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: originalServiceWorker,
      configurable: true,
    });
  });

  it('starts with swUpdateWaiting=false', () => {
    const { result } = renderHook(() => useSwUpdate());
    expect(result.current.swUpdateWaiting).toBe(false);
  });

  it('sets swUpdateWaiting=true when sw-update-waiting event fires', () => {
    const { result } = renderHook(() => useSwUpdate());

    act(() => {
      window.dispatchEvent(new CustomEvent('sw-update-waiting'));
    });

    expect(result.current.swUpdateWaiting).toBe(true);
  });

  it('sets swUpdateWaiting=false after handleSwUpdate is called', () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: vi.fn().mockResolvedValue({ waiting: null }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });

    const { result } = renderHook(() => useSwUpdate());

    act(() => {
      window.dispatchEvent(new CustomEvent('sw-update-waiting'));
    });
    expect(result.current.swUpdateWaiting).toBe(true);

    act(() => {
      result.current.handleSwUpdate();
    });
    expect(result.current.swUpdateWaiting).toBe(false);
  });

  it('posts SKIP_WAITING to waiting SW when handleSwUpdate is called', async () => {
    const postMessageFn = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: vi.fn().mockResolvedValue({
          waiting: { postMessage: postMessageFn },
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });

    const { result } = renderHook(() => useSwUpdate());

    act(() => {
      result.current.handleSwUpdate();
    });

    await vi.waitFor(() => {
      expect(postMessageFn).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    });
  });

  it('registers controllerchange listener when handleSwUpdate is called', () => {
    const addEventSpy = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: vi.fn().mockResolvedValue({ waiting: null }),
        addEventListener: addEventSpy,
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });

    const { result } = renderHook(() => useSwUpdate());

    act(() => {
      result.current.handleSwUpdate();
    });

    expect(addEventSpy).toHaveBeenCalledWith('controllerchange', expect.any(Function));
  });

  it('cleans up controllerchange listener on unmount', () => {
    const removeEventSpy = vi.fn();
    const addEventSpy = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: vi.fn().mockResolvedValue({ waiting: null }),
        addEventListener: addEventSpy,
        removeEventListener: removeEventSpy,
      },
      configurable: true,
    });

    const { result, unmount } = renderHook(() => useSwUpdate());

    act(() => {
      result.current.handleSwUpdate();
    });

    const controllerChangeHandler = addEventSpy.mock.calls.find((call) => call[0] === 'controllerchange')?.[1];
    expect(controllerChangeHandler).toBeDefined();

    unmount();

    expect(removeEventSpy).toHaveBeenCalledWith('controllerchange', controllerChangeHandler);
  });

  it('removes previous controllerchange listener when handleSwUpdate is called again', () => {
    const removeEventSpy = vi.fn();
    const addEventSpy = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: vi.fn().mockResolvedValue({ waiting: null }),
        addEventListener: addEventSpy,
        removeEventListener: removeEventSpy,
      },
      configurable: true,
    });

    const { result } = renderHook(() => useSwUpdate());

    // First call — registers listener
    act(() => {
      result.current.handleSwUpdate();
    });

    const firstHandler = addEventSpy.mock.calls.find((call) => call[0] === 'controllerchange')?.[1];
    expect(firstHandler).toBeDefined();

    // Second call — should remove the first listener before adding a new one
    act(() => {
      window.dispatchEvent(new CustomEvent('sw-update-waiting'));
    });
    act(() => {
      result.current.handleSwUpdate();
    });

    expect(removeEventSpy).toHaveBeenCalledWith('controllerchange', firstHandler);

    // Should have registered two controllerchange listeners total
    const controllerChangeCalls = addEventSpy.mock.calls.filter((call) => call[0] === 'controllerchange');
    expect(controllerChangeCalls).toHaveLength(2);
  });

  it('does nothing when serviceWorker is not supported', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (navigator as any).serviceWorker;

    const { result } = renderHook(() => useSwUpdate());

    // Should not throw
    act(() => {
      result.current.handleSwUpdate();
    });
  });
});

describe('SwUpdateBanner + useSwUpdate integration', () => {
  let originalServiceWorker: ServiceWorkerContainer;

  beforeEach(() => {
    originalServiceWorker = navigator.serviceWorker;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: originalServiceWorker,
      configurable: true,
    });
  });

  /**
   * Uses the actual hook (no duplicated logic) in a minimal harness
   * to test the component + hook wiring together.
   */
  function SwUpdateHarness() {
    const { swUpdateWaiting, handleSwUpdate } = useSwUpdate();
    return (
      <div>
        {swUpdateWaiting && <SwUpdateBanner onUpdate={handleSwUpdate} />}
        <div>App Content</div>
      </div>
    );
  }

  it('does not show banner initially', () => {
    render(<SwUpdateHarness />);
    expect(screen.queryByText('A new version is available.')).toBeNull();
    expect(screen.getByText('App Content')).toBeInTheDocument();
  });

  it('shows banner when sw-update-waiting event is dispatched', () => {
    render(<SwUpdateHarness />);

    act(() => {
      window.dispatchEvent(new CustomEvent('sw-update-waiting'));
    });

    expect(screen.getByText('A new version is available.')).toBeInTheDocument();
    expect(screen.getByText('Reload')).toBeInTheDocument();
  });

  it('hides banner after Reload is clicked', () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: vi.fn().mockResolvedValue({
          waiting: { postMessage: vi.fn() },
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });

    render(<SwUpdateHarness />);

    act(() => {
      window.dispatchEvent(new CustomEvent('sw-update-waiting'));
    });
    expect(screen.getByText('A new version is available.')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Reload'));
    expect(screen.queryByText('A new version is available.')).toBeNull();
  });
});
