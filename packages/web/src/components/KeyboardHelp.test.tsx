// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import KeyboardHelp from './KeyboardHelp';

describe('KeyboardHelp', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<KeyboardHelp open={false} onClose={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders shortcut list when open', () => {
    render(<KeyboardHelp open={true} onClose={vi.fn()} />);
    expect(screen.getByText('Keyboard Shortcuts')).toBeInTheDocument();
    expect(screen.getByText('Cmd+P')).toBeInTheDocument();
    expect(screen.getByText('Quick Open file')).toBeInTheDocument();
  });

  it('shows all defined shortcuts', () => {
    render(<KeyboardHelp open={true} onClose={vi.fn()} />);
    expect(screen.getByText('Cmd+Shift+P')).toBeInTheDocument();
    expect(screen.getByText('Cmd+K')).toBeInTheDocument();
    expect(screen.getByText('Cmd+B')).toBeInTheDocument();
    expect(screen.getByText('Cmd+,')).toBeInTheDocument();
    expect(screen.getByText('Cmd+/')).toBeInTheDocument();
    expect(screen.getByText('Cmd+S')).toBeInTheDocument();
  });

  it('calls onClose when Escape is pressed', () => {
    const onClose = vi.fn();
    render(<KeyboardHelp open={true} onClose={onClose} />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('calls onClose when overlay is clicked', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<KeyboardHelp open={true} onClose={onClose} />);

    const overlay = document.querySelector('.keyboard-help-overlay')!;
    await user.click(overlay);

    expect(onClose).toHaveBeenCalled();
  });

  it('does not close when modal is clicked', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<KeyboardHelp open={true} onClose={onClose} />);

    const modal = document.querySelector('.keyboard-help-modal')!;
    await user.click(modal);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows footer hint', () => {
    render(<KeyboardHelp open={true} onClose={vi.fn()} />);
    expect(screen.getByText('Press Esc to close')).toBeInTheDocument();
  });
});
