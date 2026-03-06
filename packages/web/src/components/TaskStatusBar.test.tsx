import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import TaskStatusBar from './TaskStatusBar';

describe('TaskStatusBar - Phase 3.2', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('displays task name', () => {
    render(<TaskStatusBar taskName="Installing dependencies" />);

    expect(screen.getByText('Installing dependencies')).toBeInTheDocument();
  });

  it('starts timer at 0:00', () => {
    render(<TaskStatusBar taskName="Building project" />);

    expect(screen.getByText('0:00')).toBeInTheDocument();
  });

  it('increments timer every second', () => {
    render(<TaskStatusBar taskName="Running tests" />);

    expect(screen.getByText('0:00')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('0:01')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('0:02')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(58000);
    });
    expect(screen.getByText('1:00')).toBeInTheDocument();
  });

  it('shows Notify button when onRequestNotification provided', () => {
    const onRequest = vi.fn();
    render(<TaskStatusBar taskName="Installing dependencies" onRequestNotification={onRequest} />);

    const btn = screen.getByText('Notify');
    expect(btn).toBeInTheDocument();

    fireEvent.click(btn);
    expect(onRequest).toHaveBeenCalledOnce();
  });

  it('disables Notify button when notification requested', () => {
    render(
      <TaskStatusBar taskName="Installing dependencies" onRequestNotification={() => {}} notifyRequested={true} />,
    );

    const btn = screen.getByText('🔔 Notifying');
    expect(btn).toBeDisabled();
  });

  it('does not show Notify button when onRequestNotification not provided', () => {
    render(<TaskStatusBar taskName="Installing dependencies" />);

    expect(screen.queryByText('Notify')).not.toBeInTheDocument();
  });
});
