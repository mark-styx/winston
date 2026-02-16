import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useState, useEffect, useCallback, useRef } from 'react';
import { SwUpdateBanner } from '../App';

/**
 * Tests for the SwUpdateBanner component (imported from App.tsx) and the
 * handleSwUpdate logic that drives it.
 */

function SwUpdateHarness() {
  const [swUpdateWaiting, setSwUpdateWaiting] = useState(false);
  const controllerChangeHandler = useRef<(() => void) | null>(null);

  useEffect(() => {
    const handler = () => setSwUpdateWaiting(true);
    window.addEventListener('sw-update-waiting', handler);
    return () => {
      window.removeEventListener('sw-update-waiting', handler);
      if (controllerChangeHandler.current && navigator.serviceWorker) {
        navigator.serviceWorker.removeEventListener('controllerchange', controllerChangeHandler.current);
        controllerChangeHandler.current = null;
      }
    };
  }, []);

  const handleSwUpdate = useCallback(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    });
    const onControllerChange = () => window.location.reload();
    controllerChangeHandler.current = onControllerChange;
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    setSwUpdateWaiting(false);
  }, []);

  return (
    <div>
      {swUpdateWaiting && <SwUpdateBanner onUpdate={handleSwUpdate} />}
      <div>App Content</div>
    </div>
  );
}

describe('SwUpdateBanner', () => {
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

describe('SwUpdateBanner integration with App logic', () => {
  let originalServiceWorker: ServiceWorkerContainer;

  beforeEach(() => {
    originalServiceWorker = navigator.serviceWorker;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // Always restore serviceWorker — some tests delete it
    Object.defineProperty(navigator, 'serviceWorker', {
      value: originalServiceWorker,
      configurable: true,
    });
  });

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

  it('hides banner after Reload is clicked', async () => {
    const postMessageFn = vi.fn();
    const addEventSpy = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: vi.fn().mockResolvedValue({
          waiting: { postMessage: postMessageFn },
        }),
        addEventListener: addEventSpy,
        removeEventListener: vi.fn(),
        controller: {},
      },
      configurable: true,
    });

    render(<SwUpdateHarness />);

    act(() => {
      window.dispatchEvent(new CustomEvent('sw-update-waiting'));
    });
    expect(screen.getByText('A new version is available.')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Reload'));

    // Banner should be hidden after clicking Reload
    expect(screen.queryByText('A new version is available.')).toBeNull();
  });

  it('posts SKIP_WAITING to waiting SW when Reload is clicked', async () => {
    const postMessageFn = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: vi.fn().mockResolvedValue({
          waiting: { postMessage: postMessageFn },
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        controller: {},
      },
      configurable: true,
    });

    render(<SwUpdateHarness />);

    act(() => {
      window.dispatchEvent(new CustomEvent('sw-update-waiting'));
    });
    fireEvent.click(screen.getByText('Reload'));

    // Wait for the async getRegistration().then() to resolve
    await vi.waitFor(() => {
      expect(postMessageFn).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    });
  });

  it('registers controllerchange listener when Reload is clicked', () => {
    const addEventSpy = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: vi.fn().mockResolvedValue({ waiting: null }),
        addEventListener: addEventSpy,
        removeEventListener: vi.fn(),
        controller: {},
      },
      configurable: true,
    });

    render(<SwUpdateHarness />);

    act(() => {
      window.dispatchEvent(new CustomEvent('sw-update-waiting'));
    });
    fireEvent.click(screen.getByText('Reload'));

    expect(addEventSpy).toHaveBeenCalledWith('controllerchange', expect.any(Function));
  });

  it('does nothing on Reload when serviceWorker is not supported', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (navigator as any).serviceWorker;

    render(
      <SwUpdateBanner
        onUpdate={() => {
          // Mirrors handleSwUpdate guard
          if (!('serviceWorker' in navigator)) return;
        }}
      />,
    );

    // Should not throw
    fireEvent.click(screen.getByText('Reload'));
  });
});
