// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QuickOpen from './QuickOpen';

// Mock fetch to return a file list
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ files: ['/src/foo.ts', '/src/bar.ts', '/src/baz.tsx'] }),
      }),
    ),
  );
});

describe('QuickOpen', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<QuickOpen open={false} onClose={vi.fn()} onSelect={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders input and results when open', async () => {
    render(<QuickOpen open={true} onClose={vi.fn()} onSelect={vi.fn()} />);

    expect(screen.getByPlaceholderText('Type to search files...')).toBeInTheDocument();

    // Wait for fetch to resolve and files to render
    expect(await screen.findByText('foo.ts')).toBeInTheDocument();
    expect(screen.getByText('bar.ts')).toBeInTheDocument();
  });

  it('resets query and selectedIndex when re-opening', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<QuickOpen open={true} onClose={vi.fn()} onSelect={vi.fn()} />);

    // Wait for files to load
    await screen.findByText('foo.ts');

    // Type a query
    const input = screen.getByPlaceholderText('Type to search files...');
    await user.type(input, 'foo');
    expect(input).toHaveValue('foo');

    // Close the dialog
    rerender(<QuickOpen open={false} onClose={vi.fn()} onSelect={vi.fn()} />);

    // Re-open — query and selection should be reset
    rerender(<QuickOpen open={true} onClose={vi.fn()} onSelect={vi.fn()} />);

    // Wait for the fetch triggered by re-opening to resolve (avoids act() warning)
    await screen.findByText('foo.ts');

    const newInput = screen.getByPlaceholderText('Type to search files...');
    expect(newInput).toHaveValue('');
  });

  it('resets selectedIndex when query changes', async () => {
    const user = userEvent.setup();
    render(<QuickOpen open={true} onClose={vi.fn()} onSelect={vi.fn()} />);

    await screen.findByText('foo.ts');

    const input = screen.getByPlaceholderText('Type to search files...');

    // Navigate down to change selectedIndex
    await user.type(input, '{ArrowDown}');

    // The second item should be selected
    const items = document.querySelectorAll('.quickopen-item');
    expect(items[1]?.classList.contains('selected')).toBe(true);

    // Type a query — selectedIndex should reset to 0
    await user.type(input, 'b');

    const updatedItems = document.querySelectorAll('.quickopen-item');
    if (updatedItems.length > 0) {
      expect(updatedItems[0]?.classList.contains('selected')).toBe(true);
    }
  });

  it('calls onClose when Escape is pressed', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<QuickOpen open={true} onClose={onClose} onSelect={vi.fn()} />);

    const input = screen.getByPlaceholderText('Type to search files...');
    await user.type(input, '{Escape}');

    expect(onClose).toHaveBeenCalled();
  });

  it('calls onSelect and onClose when Enter is pressed with results', async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<QuickOpen open={true} onClose={onClose} onSelect={onSelect} />);

    // Wait for files to load
    await screen.findByText('foo.ts');

    const input = screen.getByPlaceholderText('Type to search files...');
    await user.type(input, '{Enter}');

    expect(onSelect).toHaveBeenCalledWith('/src/foo.ts');
    expect(onClose).toHaveBeenCalled();
  });

  it('calls onClose when overlay is clicked', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<QuickOpen open={true} onClose={onClose} onSelect={vi.fn()} />);

    const overlay = document.querySelector('.quickopen-overlay')!;
    await user.click(overlay);

    expect(onClose).toHaveBeenCalled();
  });

  it('shows "No files match" when query has no results', async () => {
    const user = userEvent.setup();
    render(<QuickOpen open={true} onClose={vi.fn()} onSelect={vi.fn()} />);

    await screen.findByText('foo.ts');

    const input = screen.getByPlaceholderText('Type to search files...');
    await user.type(input, 'zzzznonexistent');

    expect(screen.getByText('No files match')).toBeInTheDocument();
  });
});
