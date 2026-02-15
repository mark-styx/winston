// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { useState, useEffect, useRef } from 'react';

/**
 * These tests verify the disconnect banner logic that lives in App.tsx:
 * - Banner appears when disconnected on mobile
 * - Elapsed time counter ticks up
 * - Retry Now button triggers forceReconnectRef
 * - Desktop uses toast instead of banner
 *
 * We test with a minimal harness that mirrors the exact logic from App.tsx
 * rather than rendering the full App (which has too many dependencies).
 */

// Minimal harness that mirrors the disconnect banner logic from App.tsx
function DisconnectBannerHarness({
  isMobile,
  chatConnected,
  disconnectedAt,
  forceReconnect,
  onToast,
}: {
  isMobile: boolean;
  chatConnected: boolean;
  disconnectedAt: number | null;
  forceReconnect: (() => void) | null;
  onToast?: (msg: string, type: string) => void;
}) {
  const [disconnectElapsed, setDisconnectElapsed] = useState(0);
  const forceReconnectRef = useRef<(() => void) | null>(forceReconnect);
  useEffect(() => {
    forceReconnectRef.current = forceReconnect;
  }, [forceReconnect]);

  // Track elapsed time since disconnect — mirrors App.tsx logic
  useEffect(() => {
    if (!disconnectedAt) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset counter when reconnected
      setDisconnectElapsed(0);
      return;
    }
    setDisconnectElapsed(Math.floor((Date.now() - disconnectedAt) / 1000));
    const interval = setInterval(() => {
      setDisconnectElapsed(Math.floor((Date.now() - disconnectedAt) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [disconnectedAt]);

  // Desktop toast on disconnect/reconnect — mirrors App.tsx logic
  const prevConnected = useRef(chatConnected);
  useEffect(() => {
    if (prevConnected.current === chatConnected) return;
    const wasConnected = prevConnected.current;
    prevConnected.current = chatConnected;
    if (isMobile) return;
    if (!chatConnected && wasConnected) {
      onToast?.('Connection lost — reconnecting...', 'error');
    } else if (chatConnected && !wasConnected) {
      onToast?.('Reconnected', 'success');
    }
  }, [chatConnected, isMobile, onToast]);

  if (isMobile) {
    return (
      <div>
        {!chatConnected && disconnectedAt && (
          <div className="disconnect-banner">
            <span className="disconnect-banner-text">
              Reconnecting...{disconnectElapsed > 0 && ` (${disconnectElapsed}s)`}
            </span>
            <button className="disconnect-banner-btn" onClick={() => forceReconnectRef.current?.()}>
              Retry Now
            </button>
          </div>
        )}
        <div>Mobile Content</div>
      </div>
    );
  }

  return <div>Desktop Content</div>;
}

describe('DisconnectBanner', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not show banner when connected on mobile', () => {
    render(
      <DisconnectBannerHarness isMobile={true} chatConnected={true} disconnectedAt={null} forceReconnect={null} />,
    );
    expect(screen.queryByText(/Reconnecting/)).toBeNull();
    expect(screen.getByText('Mobile Content')).toBeInTheDocument();
  });

  it('shows disconnect banner when disconnected on mobile', () => {
    const now = Date.now();
    render(
      <DisconnectBannerHarness isMobile={true} chatConnected={false} disconnectedAt={now} forceReconnect={null} />,
    );
    expect(screen.getByText(/Reconnecting/)).toBeInTheDocument();
    expect(screen.getByText('Retry Now')).toBeInTheDocument();
  });

  it('does not show banner when disconnected but disconnectedAt is null', () => {
    render(
      <DisconnectBannerHarness isMobile={true} chatConnected={false} disconnectedAt={null} forceReconnect={null} />,
    );
    expect(screen.queryByText(/Reconnecting/)).toBeNull();
  });

  it('shows elapsed time after disconnect', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    render(
      <DisconnectBannerHarness
        isMobile={true}
        chatConnected={false}
        disconnectedAt={now - 5000}
        forceReconnect={null}
      />,
    );
    expect(screen.getByText(/5s/)).toBeInTheDocument();
  });

  it('increments elapsed time every second', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    render(
      <DisconnectBannerHarness isMobile={true} chatConnected={false} disconnectedAt={now} forceReconnect={null} />,
    );

    // Initially 0s — text should just be "Reconnecting..." without the seconds
    expect(screen.getByText('Reconnecting...')).toBeInTheDocument();

    // Advance 3 seconds
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByText(/3s/)).toBeInTheDocument();
  });

  it('resets elapsed time when disconnectedAt becomes null', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    const { rerender } = render(
      <DisconnectBannerHarness
        isMobile={true}
        chatConnected={false}
        disconnectedAt={now - 5000}
        forceReconnect={null}
      />,
    );

    expect(screen.getByText(/5s/)).toBeInTheDocument();

    // Reconnect: set disconnectedAt to null and chatConnected to true
    rerender(
      <DisconnectBannerHarness isMobile={true} chatConnected={true} disconnectedAt={null} forceReconnect={null} />,
    );

    expect(screen.queryByText(/Reconnecting/)).toBeNull();
  });

  it('calls forceReconnect when Retry Now is clicked', () => {
    const forceReconnect = vi.fn();
    const now = Date.now();

    render(
      <DisconnectBannerHarness
        isMobile={true}
        chatConnected={false}
        disconnectedAt={now}
        forceReconnect={forceReconnect}
      />,
    );

    fireEvent.click(screen.getByText('Retry Now'));
    expect(forceReconnect).toHaveBeenCalledTimes(1);
  });

  it('does nothing when Retry Now clicked with no forceReconnect', () => {
    const now = Date.now();

    render(
      <DisconnectBannerHarness isMobile={true} chatConnected={false} disconnectedAt={now} forceReconnect={null} />,
    );

    // Should not throw
    fireEvent.click(screen.getByText('Retry Now'));
  });

  it('does not show banner on desktop', () => {
    const now = Date.now();

    render(
      <DisconnectBannerHarness isMobile={false} chatConnected={false} disconnectedAt={now} forceReconnect={null} />,
    );

    expect(screen.queryByText(/Reconnecting/)).toBeNull();
    expect(screen.getByText('Desktop Content')).toBeInTheDocument();
  });
});

describe('Desktop toast notifications', () => {
  it('fires error toast when connection is lost on desktop', () => {
    const onToast = vi.fn();

    const { rerender } = render(
      <DisconnectBannerHarness
        isMobile={false}
        chatConnected={true}
        disconnectedAt={null}
        forceReconnect={null}
        onToast={onToast}
      />,
    );

    // Disconnect
    rerender(
      <DisconnectBannerHarness
        isMobile={false}
        chatConnected={false}
        disconnectedAt={Date.now()}
        forceReconnect={null}
        onToast={onToast}
      />,
    );

    expect(onToast).toHaveBeenCalledWith('Connection lost — reconnecting...', 'error');
  });

  it('fires success toast when reconnected on desktop', () => {
    const onToast = vi.fn();

    const { rerender } = render(
      <DisconnectBannerHarness
        isMobile={false}
        chatConnected={false}
        disconnectedAt={Date.now()}
        forceReconnect={null}
        onToast={onToast}
      />,
    );

    // Reconnect
    rerender(
      <DisconnectBannerHarness
        isMobile={false}
        chatConnected={true}
        disconnectedAt={null}
        forceReconnect={null}
        onToast={onToast}
      />,
    );

    expect(onToast).toHaveBeenCalledWith('Reconnected', 'success');
  });

  it('does not fire toast on mobile disconnect', () => {
    const onToast = vi.fn();

    const { rerender } = render(
      <DisconnectBannerHarness
        isMobile={true}
        chatConnected={true}
        disconnectedAt={null}
        forceReconnect={null}
        onToast={onToast}
      />,
    );

    // Disconnect
    rerender(
      <DisconnectBannerHarness
        isMobile={true}
        chatConnected={false}
        disconnectedAt={Date.now()}
        forceReconnect={null}
        onToast={onToast}
      />,
    );

    expect(onToast).not.toHaveBeenCalled();
  });

  it('does not fire toast when initial state is disconnected', () => {
    const onToast = vi.fn();

    render(
      <DisconnectBannerHarness
        isMobile={false}
        chatConnected={false}
        disconnectedAt={Date.now()}
        forceReconnect={null}
        onToast={onToast}
      />,
    );

    // No toast should fire on initial render — only on transitions
    expect(onToast).not.toHaveBeenCalled();
  });
});
