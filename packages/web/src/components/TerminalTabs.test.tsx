// @vitest-environment jsdom
import { forwardRef, useImperativeHandle } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TerminalTabs from './TerminalTabs';

const terminalWrites = new Map<string, string[]>();

// xterm.js relies on browser canvas APIs not available in jsdom.
// Mock Terminal so tests focus on TerminalTabs tab-management logic.
// forwardRef is required because TerminalTabs passes a ref to Terminal.
vi.mock('./Terminal', () => ({
  default: forwardRef(
    (
      {
        sessionId,
        onCommandSubmitted,
        onActivity,
      }: {
        sessionId: string;
        onCommandSubmitted?: (command: string) => void;
        onActivity?: () => void;
      },
      ref,
    ) => {
      useImperativeHandle(ref, () => ({
        writeInput: (data: string) => {
          const writes = terminalWrites.get(sessionId) || [];
          writes.push(data);
          terminalWrites.set(sessionId, writes);
        },
        clear: vi.fn(),
        getSelection: vi.fn(),
        focus: vi.fn(),
        getBufferContent: vi.fn(),
      }));
      return (
        <div data-testid={`terminal-${sessionId}`} className="terminal-container">
          <button data-testid={`emit-history-${sessionId}`} onClick={() => onCommandSubmitted?.('npm test')}>
            emit-history
          </button>
          <button data-testid={`emit-activity-${sessionId}`} onClick={() => onActivity?.()}>
            emit-activity
          </button>
        </div>
      );
    },
  ),
}));

// jsdom doesn't fully implement Web Storage — stub both with a simple in-memory map.
function makeStorageMock() {
  const store: Record<string, string> = {};
  return {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      Object.keys(store).forEach((k) => delete store[k]);
    },
  };
}

type Tab = { id: string; name: string; alive: boolean };

/** Build a mock fetch that handles GET/POST/DELETE/PATCH for /api/terminals */
function mockFetch(initial: Tab[]) {
  const sessions = [...initial];
  let nextId = 100;

  return vi.fn().mockImplementation((url: string, opts?: RequestInit) => {
    const method = opts?.method ?? 'GET';

    if (method === 'GET' && url === '/api/terminals') {
      return Promise.resolve({ ok: true, json: () => Promise.resolve([...sessions]) });
    }

    if (method === 'POST' && url === '/api/terminals') {
      const tab: Tab = { id: `term-${nextId++}`, name: 'Terminal', alive: true };
      sessions.push(tab);
      return Promise.resolve({ ok: true, json: () => Promise.resolve(tab) });
    }

    if (method === 'DELETE') {
      const id = url.split('/').pop()!;
      const i = sessions.findIndex((s) => s.id === id);
      if (i !== -1) sessions.splice(i, 1);
      return Promise.resolve({ ok: true });
    }

    if (method === 'PATCH') {
      return Promise.resolve({ ok: true });
    }

    return Promise.resolve({ ok: false });
  });
}

describe('TerminalTabs', () => {
  beforeEach(() => {
    terminalWrites.clear();
    vi.stubGlobal('localStorage', makeStorageMock());
    vi.stubGlobal('sessionStorage', makeStorageMock());

    // Mock matchMedia for hardware keyboard detection (Phase 1.1)
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false, // Default: no hardware keyboard
        media: query,
        onchange: null,
        addListener: vi.fn(), // deprecated
        removeListener: vi.fn(), // deprecated
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('renders tabs returned by GET /api/terminals', async () => {
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    render(<TerminalTabs />);
    await waitFor(() => expect(screen.getByText('Terminal 1')).toBeInTheDocument());
  });

  it('renders multiple tabs', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    render(<TerminalTabs />);
    await waitFor(() => {
      expect(screen.getByText('Terminal 1')).toBeInTheDocument();
      expect(screen.getByText('Terminal 2')).toBeInTheDocument();
    });
  });

  it('creates a new terminal via POST when server has no sessions', async () => {
    const fetch = mockFetch([]);
    vi.stubGlobal('fetch', fetch);
    render(<TerminalTabs />);
    await waitFor(() => {
      const postCalls = fetch.mock.calls.filter(([, opts]) => opts?.method === 'POST');
      expect(postCalls.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('shows the + button to add tabs', async () => {
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 1'));
    expect(screen.getByTitle('New terminal')).toBeInTheDocument();
  });

  it('adds a new tab when + is clicked', async () => {
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 1'));

    await act(async () => {
      fireEvent.click(screen.getByTitle('New terminal'));
    });

    await waitFor(() => {
      expect(document.querySelectorAll('.terminal-tab').length).toBe(2);
    });
  });

  it('close button is hidden when only one tab exists', async () => {
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 1'));
    expect(document.querySelector('.terminal-tab-close')).toBeNull();
  });

  it('close button appears when multiple tabs exist', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));
    expect(document.querySelectorAll('.terminal-tab-close').length).toBeGreaterThanOrEqual(1);
  });

  it('first close click shows confirmation (?) and does not close the tab', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    const closeBtn = document.querySelector('.terminal-tab-close') as HTMLButtonElement;
    fireEvent.click(closeBtn);

    expect(document.querySelector('.terminal-tab-close.confirming')).toBeInTheDocument();
    expect(closeBtn.textContent).toBe('?');
    expect(document.querySelectorAll('.terminal-tab').length).toBe(2);
  });

  it('second close click removes the tab', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    const closeBtn = document.querySelector('.terminal-tab-close') as HTMLButtonElement;
    fireEvent.click(closeBtn); // confirmation
    await act(async () => {
      fireEvent.click(closeBtn); // close
    });

    await waitFor(() => {
      expect(document.querySelectorAll('.terminal-tab').length).toBe(1);
    });
  });

  it('confirmation auto-resets after 2 seconds without a second click', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'T1', alive: true },
        { id: 'term-2', name: 'T2', alive: true },
      ]),
    );

    render(<TerminalTabs />);

    // Flush fetch microtasks so the component renders tabs
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.runAllTimers(); // flush any pending timers from useEffect
    });

    const closeBtn = document.querySelector('.terminal-tab-close') as HTMLButtonElement;
    expect(closeBtn).toBeTruthy();

    fireEvent.click(closeBtn);
    expect(document.querySelector('.terminal-tab-close.confirming')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2100);
    });

    expect(document.querySelector('.terminal-tab-close.confirming')).toBeNull();
    // Tab was NOT removed
    expect(document.querySelectorAll('.terminal-tab').length).toBe(2);
  });

  it('clicking another tab cancels close confirmation', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    const tabs = document.querySelectorAll('.terminal-tab');
    const closeBtn = tabs[0]!.querySelector('.terminal-tab-close') as HTMLButtonElement;

    fireEvent.click(closeBtn); // start confirmation
    expect(document.querySelector('.terminal-tab-close.confirming')).toBeInTheDocument();

    fireEvent.click(tabs[1]!); // switch to tab 2 — cancels confirmation
    expect(document.querySelector('.terminal-tab-close.confirming')).toBeNull();
    expect(document.querySelectorAll('.terminal-tab').length).toBe(2);
  });

  it('double-clicking a tab name enters rename mode', async () => {
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 1'));

    fireEvent.dblClick(document.querySelector('.terminal-tab')!);
    await waitFor(() => {
      expect(screen.getByDisplayValue('Terminal 1')).toBeInTheDocument();
    });
  });

  it('Enter commits the rename', async () => {
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 1'));

    fireEvent.dblClick(document.querySelector('.terminal-tab')!);
    const input = await waitFor(() => screen.getByDisplayValue('Terminal 1'));

    await user.clear(input);
    await user.type(input, 'my-shell');
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByText('my-shell')).toBeInTheDocument();
      expect(screen.queryByDisplayValue('my-shell')).toBeNull();
    });
  });

  it('Escape cancels rename without saving', async () => {
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 1'));

    fireEvent.dblClick(document.querySelector('.terminal-tab')!);
    const input = await waitFor(() => screen.getByDisplayValue('Terminal 1'));
    fireEvent.change(input, { target: { value: 'should-not-save' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.getByText('Terminal 1')).toBeInTheDocument();
      expect(screen.queryByDisplayValue('should-not-save')).toBeNull();
    });
  });

  // Phase 2.1: Ctrl shortcut panel tests
  it('long-pressing Ctrl shows shortcut panel', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    render(<TerminalTabs isMobile />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.runAllTimers();
    });

    const ctrlBtn = document.querySelector('.action-bar-modifier') as HTMLButtonElement;
    expect(ctrlBtn).toBeTruthy();

    // Start long-press
    fireEvent.pointerDown(ctrlBtn);

    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    // Panel should appear
    expect(document.querySelector('.shortcut-panel-overlay')).toBeInTheDocument();
    expect(screen.getByText('Ctrl Shortcuts')).toBeInTheDocument();

    vi.useRealTimers();
  });

  it('quick tap Ctrl does not show panel', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    render(<TerminalTabs isMobile />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.runAllTimers();
    });

    const ctrlBtn = document.querySelector('.action-bar-modifier') as HTMLButtonElement;

    // Quick tap (less than 500ms)
    fireEvent.pointerDown(ctrlBtn);

    await act(async () => {
      vi.advanceTimersByTime(200);
    });

    fireEvent.pointerUp(ctrlBtn);

    // Panel should NOT appear
    expect(document.querySelector('.shortcut-panel-overlay')).toBeNull();

    vi.useRealTimers();
  });

  it('clicking shortcut sends it and closes panel', async () => {
    vi.useFakeTimers();
    const fetch = mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]);
    vi.stubGlobal('fetch', fetch);
    render(<TerminalTabs isMobile />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.runAllTimers();
    });

    const ctrlBtn = document.querySelector('.action-bar-modifier') as HTMLButtonElement;

    // Show panel
    fireEvent.pointerDown(ctrlBtn);
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(document.querySelector('.shortcut-panel-overlay')).toBeInTheDocument();

    // Switch to real timers for the click handler
    vi.useRealTimers();

    // Click a shortcut (^C)
    const cancelBtn = screen.getByText('Cancel').closest('button')!;
    fireEvent.click(cancelBtn);

    // Panel should close
    await waitFor(
      () => {
        expect(document.querySelector('.shortcut-panel-overlay')).toBeNull();
      },
      { timeout: 1000 },
    );
  });

  it('clicking overlay closes panel', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    render(<TerminalTabs isMobile />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.runAllTimers();
    });

    const ctrlBtn = document.querySelector('.action-bar-modifier') as HTMLButtonElement;

    // Show panel
    fireEvent.pointerDown(ctrlBtn);
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(document.querySelector('.shortcut-panel-overlay')).toBeInTheDocument();

    // Switch to real timers for the click handler
    vi.useRealTimers();

    // Click overlay
    const overlay = document.querySelector('.shortcut-panel-overlay')!;
    fireEvent.click(overlay);

    // Panel should close
    await waitFor(
      () => {
        expect(document.querySelector('.shortcut-panel-overlay')).toBeNull();
      },
      { timeout: 1000 },
    );
  });

  it('opens command history and filters stored commands', async () => {
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 1'));

    await user.click(screen.getByTestId('emit-history-term-1'));
    await user.click(screen.getByTestId('emit-history-term-1'));

    const historyButton = screen.getByTitle('Command history');
    await user.click(historyButton);

    expect(screen.getByText('Command History')).toBeInTheDocument();
    expect(screen.getByText('npm test')).toBeInTheDocument();
    expect(screen.getByText('2x')).toBeInTheDocument();

    const search = screen.getByPlaceholderText('Search commands...');
    await user.type(search, 'deploy');
    expect(screen.getByText('No matching commands')).toBeInTheDocument();
  });

  it('runs task recipes through preview and can replay last approved command', async () => {
    vi.stubGlobal('fetch', mockFetch([{ id: 'term-1', name: 'Terminal 1', alive: true }]));
    const user = userEvent.setup();
    render(<TerminalTabs projectDir="/repo/test" />);
    await waitFor(() => screen.getByText('Terminal 1'));

    await user.click(screen.getByRole('button', { name: 'Tasks' }));
    expect(screen.getByText('Task Recipes')).toBeInTheDocument();
    expect(screen.getByText('Build')).toBeInTheDocument();

    const buildRow = screen.getByText('Build').closest('.task-recipe-item') as HTMLElement;
    await user.click(buildRow.querySelector('button') as HTMLButtonElement);

    expect(screen.getByText('Command Preview')).toBeInTheDocument();
    expect(screen.getByText('Source: Recipe: Build')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run Command' }));

    await waitFor(() => {
      expect(terminalWrites.get('term-1')).toContain('npm run build\r');
    });

    const replayButton = await screen.findByRole('button', { name: 'Replay' });
    await user.click(replayButton);

    await waitFor(() => {
      expect(terminalWrites.get('term-1')?.filter((x) => x === 'npm run build\r')).toHaveLength(2);
    });
  });

  it('enables vertical split mode when Split V is clicked', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    await user.click(screen.getByRole('button', { name: 'Split V' }));

    const content = document.querySelector('.terminal-tab-content');
    expect(content).toHaveClass('split');
    expect(content).toHaveClass('split-vertical');
    expect(document.querySelectorAll('.terminal-tab-pane.active')).toHaveLength(2);
    expect(screen.getByText('Primary')).toBeInTheDocument();
    expect(screen.getByText('Secondary')).toBeInTheDocument();
  });

  it('opens session switcher and can set secondary pane', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    await user.click(screen.getByRole('button', { name: 'Split V' }));
    await user.click(screen.getByTitle('Session Switcher (Cmd/Ctrl+Shift+O)'));
    expect(screen.getByPlaceholderText('Jump to terminal session...')).toBeInTheDocument();

    const secondaryButtons = screen.getAllByRole('button', { name: 'Secondary' }) as HTMLButtonElement[];
    const target = secondaryButtons.find((btn) => !btn.disabled)!;
    await user.click(target);

    expect(screen.queryByPlaceholderText('Jump to terminal session...')).not.toBeInTheDocument();
    expect(document.querySelectorAll('.terminal-tab-pane.active')).toHaveLength(2);
  });

  it('closes session switcher with Escape', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    fireEvent.keyDown(window, { key: 'O', ctrlKey: true, shiftKey: true });
    const input = await screen.findByPlaceholderText('Jump to terminal session...');
    fireEvent.keyDown(input, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Jump to terminal session...')).not.toBeInTheDocument();
    });
  });

  it('favorites a session and moves it to the front of the tab list', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    const favoriteButtons = screen.getAllByTitle('Favorite session');
    await user.click(favoriteButtons[1]!);

    const names = Array.from(document.querySelectorAll('.terminal-tab-name')).map((el) => el.textContent?.trim());
    expect(names[0]).toBe('Terminal 2');
  });

  it('filters session tabs using Find session input', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    await user.click(screen.getByText('Terminal 2'));
    await user.type(screen.getByLabelText('Find session'), '2');

    const names = Array.from(document.querySelectorAll('.terminal-tab-name')).map((el) => el.textContent?.trim());
    expect(names).toEqual(['Terminal 2']);
  });

  it('supports keyboard activation for session tabs', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    const tabTwo = screen.getByRole('button', { name: 'Terminal session Terminal 2' });
    fireEvent.keyDown(tabTwo, { key: 'Enter' });

    await waitFor(() => {
      const active = document.querySelector('.terminal-tab.active .terminal-tab-name');
      expect(active?.textContent).toBe('Terminal 2');
    });
  });

  it('shows status summary and no-match feedback while filtering', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    expect(screen.getByText('2/2 alive')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Find session'), 'zzz');
    expect(screen.getByText('No sessions match filter')).toBeInTheDocument();
  });

  it('shows and clears unread activity cue for inactive tabs', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'dev@alpha.local', alive: true },
        { id: 'term-2', name: 'ops@beta.local', alive: true },
      ]),
    );
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('ops@beta.local'));

    expect(screen.getByText('alpha.local')).toBeInTheDocument();
    expect(screen.queryByTitle('Unread activity')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('emit-activity-term-2'));
    expect(screen.getByTitle('Unread activity')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Terminal session ops@beta.local' }));
    expect(screen.queryByTitle('Unread activity')).not.toBeInTheDocument();
  });

  it('requires explicit confirmation before enabling broadcast mode', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
      ]),
    );
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 2'));

    await user.click(screen.getByRole('button', { name: 'Broadcast' }));
    expect(screen.getByText('Broadcast Commands')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enable Broadcast' })).toBeDisabled();

    await user.click(screen.getByLabelText('I understand this can execute commands in multiple terminals at once.'));
    expect(screen.getByRole('button', { name: 'Enable Broadcast' })).toBeEnabled();
  });

  it('broadcasts submitted command from one selected session to other selected sessions', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch([
        { id: 'term-1', name: 'Terminal 1', alive: true },
        { id: 'term-2', name: 'Terminal 2', alive: true },
        { id: 'term-3', name: 'Terminal 3', alive: true },
      ]),
    );
    const user = userEvent.setup();
    render(<TerminalTabs />);
    await waitFor(() => screen.getByText('Terminal 3'));

    await user.click(screen.getByRole('button', { name: 'Broadcast' }));
    const allChecks = screen.getAllByRole('checkbox');
    await user.click(allChecks[2]!); // include term-3 in target set
    await user.click(screen.getByLabelText('I understand this can execute commands in multiple terminals at once.'));
    await user.click(screen.getByRole('button', { name: 'Enable Broadcast' }));

    await waitFor(() => {
      expect(screen.getByText('Broadcast ON: commands from selected sessions run in 3 sessions.')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('emit-history-term-1'));

    expect(terminalWrites.get('term-2')).toContain('npm test\r');
    expect(terminalWrites.get('term-3')).toContain('npm test\r');
    expect(terminalWrites.get('term-1') || []).toHaveLength(0);
  });
});
