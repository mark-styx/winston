// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { ToastProvider, useToast } from './Toast';

function ToastTrigger({ text = 'Test toast', type }: { text?: string; type?: 'info' | 'success' | 'error' }) {
  const { toast } = useToast();
  return <button onClick={() => toast(text, type)}>Show Toast</button>;
}

describe('ToastProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renders children', () => {
    render(
      <ToastProvider>
        <div>child content</div>
      </ToastProvider>,
    );
    expect(screen.getByText('child content')).toBeInTheDocument();
  });

  it('shows a toast message when triggered', () => {
    render(
      <ToastProvider>
        <ToastTrigger text="Hello world" />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByText('Show Toast'));
    expect(screen.getByText('Hello world')).toBeInTheDocument();
  });

  it('auto-dismisses after 3 seconds', () => {
    render(
      <ToastProvider>
        <ToastTrigger text="Temporary" />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByText('Show Toast'));
    expect(screen.getByText('Temporary')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.queryByText('Temporary')).toBeNull();
  });

  it('dismisses on click before timeout', () => {
    render(
      <ToastProvider>
        <ToastTrigger text="Clickable" />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByText('Show Toast'));
    expect(screen.getByText('Clickable')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Clickable'));
    expect(screen.queryByText('Clickable')).toBeNull();
  });

  it('can show multiple toasts simultaneously', () => {
    render(
      <ToastProvider>
        <ToastTrigger text="Toast 1" />
      </ToastProvider>,
    );

    const btn = screen.getByText('Show Toast');
    fireEvent.click(btn);
    fireEvent.click(btn);

    const toasts = screen.getAllByText('Toast 1');
    expect(toasts.length).toBe(2);
  });

  it('applies correct CSS class for toast type', () => {
    render(
      <ToastProvider>
        <ToastTrigger text="Error!" type="error" />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByText('Show Toast'));
    const toast = screen.getByText('Error!');
    expect(toast.className).toContain('toast-error');
  });
});
