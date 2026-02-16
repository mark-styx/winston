// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CommandPalette, { type PaletteCommand } from './CommandPalette';

const mockCommands: PaletteCommand[] = [
  { id: 'open', label: 'Open File', shortcut: 'Cmd+O', action: vi.fn() },
  { id: 'save', label: 'Save File', shortcut: 'Cmd+S', action: vi.fn() },
  { id: 'settings', label: 'Open Settings', action: vi.fn() },
  { id: 'theme', label: 'Toggle Theme', action: vi.fn() },
];

describe('CommandPalette', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<CommandPalette open={false} onClose={vi.fn()} commands={mockCommands} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders all commands when open with no query', () => {
    render(<CommandPalette open={true} onClose={vi.fn()} commands={mockCommands} />);
    expect(screen.getByText('Open File')).toBeInTheDocument();
    expect(screen.getByText('Save File')).toBeInTheDocument();
    expect(screen.getByText('Open Settings')).toBeInTheDocument();
    expect(screen.getByText('Toggle Theme')).toBeInTheDocument();
  });

  it('shows shortcuts when provided', () => {
    render(<CommandPalette open={true} onClose={vi.fn()} commands={mockCommands} />);
    expect(screen.getByText('Cmd+O')).toBeInTheDocument();
    expect(screen.getByText('Cmd+S')).toBeInTheDocument();
  });

  it('filters commands based on query', async () => {
    const user = userEvent.setup();
    render(<CommandPalette open={true} onClose={vi.fn()} commands={mockCommands} />);

    const input = screen.getByPlaceholderText('Type a command...');
    await user.type(input, 'save');

    expect(screen.getByText('Save File')).toBeInTheDocument();
    expect(screen.queryByText('Open File')).toBeNull();
    expect(screen.queryByText('Toggle Theme')).toBeNull();
  });

  it('shows "No commands match" for no results', async () => {
    const user = userEvent.setup();
    render(<CommandPalette open={true} onClose={vi.fn()} commands={mockCommands} />);

    const input = screen.getByPlaceholderText('Type a command...');
    await user.type(input, 'zzzzz');

    expect(screen.getByText('No commands match')).toBeInTheDocument();
  });

  it('calls onClose when Escape is pressed', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<CommandPalette open={true} onClose={onClose} commands={mockCommands} />);

    const input = screen.getByPlaceholderText('Type a command...');
    await user.type(input, '{Escape}');

    expect(onClose).toHaveBeenCalled();
  });

  it('executes selected command on Enter', async () => {
    const action = vi.fn();
    const commands: PaletteCommand[] = [{ id: 'test', label: 'Test Command', action }];
    const onClose = vi.fn();
    const user = userEvent.setup();

    render(<CommandPalette open={true} onClose={onClose} commands={commands} />);

    const input = screen.getByPlaceholderText('Type a command...');
    await user.type(input, '{Enter}');

    expect(action).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('calls onClose when overlay is clicked', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<CommandPalette open={true} onClose={onClose} commands={mockCommands} />);

    const overlay = document.querySelector('.quickopen-overlay')!;
    await user.click(overlay);

    expect(onClose).toHaveBeenCalled();
  });

  it('does not close when modal content is clicked', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<CommandPalette open={true} onClose={onClose} commands={mockCommands} />);

    const modal = document.querySelector('.quickopen-modal')!;
    await user.click(modal);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('filters case-insensitively', async () => {
    const user = userEvent.setup();
    render(<CommandPalette open={true} onClose={vi.fn()} commands={mockCommands} />);

    const input = screen.getByPlaceholderText('Type a command...');
    await user.type(input, 'SAVE');

    expect(screen.getByText('Save File')).toBeInTheDocument();
  });
});
