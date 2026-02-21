// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GitPanel from './GitPanel';

type FetchMockOptions = {
  status?: { isRepo?: boolean; branch?: string; files?: Array<{ path: string; status: string }> };
  branches?: Array<{ name: string; current: boolean; upstream: string | null; isRemote: boolean }>;
  commits?: Array<{ hash: string; short: string; message: string; author: string; date: string }>;
  commitSuccess?: boolean;
  stageSuccess?: boolean;
  checkoutSuccess?: boolean;
  diffContent?: string;
};

function buildFetchMock(opts: FetchMockOptions = {}) {
  const {
    status = { isRepo: true, branch: 'main', files: [] },
    branches = [{ name: 'feature-branch', current: true, upstream: null, isRemote: false }],
    commits = [{ hash: 'abc1234', short: 'abc1234', message: 'Initial commit', author: 'Alice', date: '2 days ago' }],
    commitSuccess = true,
    stageSuccess = true,
    checkoutSuccess = true,
    diffContent = '--- a/foo.ts\n+++ b/foo.ts\n@@ -1 +1 @@ changed',
  } = opts;

  return vi.fn().mockImplementation((url: string, fetchOpts?: RequestInit) => {
    const method = fetchOpts?.method?.toUpperCase() ?? 'GET';

    if (url === '/api/git/status') {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(status) });
    }
    if (url === '/api/git/branches') {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ branches }) });
    }
    if (url.startsWith('/api/git/log')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ commits }) });
    }
    if (url.startsWith('/api/git/diff')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ diff: diffContent }) });
    }
    if (url === '/api/git/stage' && method === 'POST') {
      return Promise.resolve({ ok: stageSuccess, json: () => Promise.resolve({ success: stageSuccess }) });
    }
    if (url === '/api/git/unstage' && method === 'POST') {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    }
    if (url === '/api/git/commit' && method === 'POST') {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            success: commitSuccess,
            output: 'committed',
            error: commitSuccess ? undefined : 'nothing to commit',
          }),
      });
    }
    if (url === '/api/git/checkout' && method === 'POST') {
      return Promise.resolve({ ok: checkoutSuccess, json: () => Promise.resolve({ success: checkoutSuccess }) });
    }
    if (url === '/api/git/branch/create' && method === 'POST') {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    }
    if (url === '/api/git/branch' && method === 'DELETE') {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    }

    return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GitPanel — initial render', () => {
  it('shows branch name when repo is found', async () => {
    vi.stubGlobal('fetch', buildFetchMock({ status: { isRepo: true, branch: 'my-branch', files: [] } }));
    render(<GitPanel />);
    await waitFor(() => expect(screen.getByText('my-branch')).toBeInTheDocument());
  });

  it('shows "not a git repository" message when isRepo=false', async () => {
    vi.stubGlobal('fetch', buildFetchMock({ status: { isRepo: false, branch: '', files: [] } }));
    render(<GitPanel />);
    await waitFor(() => expect(screen.getByText(/not a git repository/i)).toBeInTheDocument());
  });

  it('shows no-changes message when files array is empty', async () => {
    vi.stubGlobal('fetch', buildFetchMock({ status: { isRepo: true, branch: 'main', files: [] } }));
    render(<GitPanel />);
    await waitFor(() => expect(screen.getByText(/no changes/i)).toBeInTheDocument());
  });

  it('renders changed file paths', async () => {
    vi.stubGlobal(
      'fetch',
      buildFetchMock({
        status: {
          isRepo: true,
          branch: 'main',
          files: [
            { path: 'src/app.ts', status: 'M' },
            { path: 'README.md', status: '??' },
          ],
        },
      }),
    );
    render(<GitPanel />);
    await waitFor(() => {
      expect(screen.getByText('src/app.ts')).toBeInTheDocument();
      expect(screen.getByText('README.md')).toBeInTheDocument();
    });
  });

  it('shows status badge for each file', async () => {
    vi.stubGlobal(
      'fetch',
      buildFetchMock({
        status: { isRepo: true, branch: 'main', files: [{ path: 'src/app.ts', status: 'M' }] },
      }),
    );
    render(<GitPanel />);
    await waitFor(() => expect(screen.getByText('M')).toBeInTheDocument());
  });
});

describe('GitPanel — commit flow', () => {
  // Commit area only renders when files.length > 0
  const withFiles: FetchMockOptions = {
    status: { isRepo: true, branch: 'main', files: [{ path: 'src/app.ts', status: 'M' }] },
  };

  it('disables commit button with empty message', async () => {
    vi.stubGlobal('fetch', buildFetchMock(withFiles));
    render(<GitPanel />);
    await waitFor(() => screen.getByPlaceholderText(/commit message/i));
    expect(screen.getByText(/^commit$/i)).toBeDisabled();
  });

  it('enables commit button when message is typed', async () => {
    vi.stubGlobal('fetch', buildFetchMock(withFiles));
    render(<GitPanel />);
    await waitFor(() => screen.getByPlaceholderText(/commit message/i));
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(/commit message/i), 'fix: bug');
    expect(screen.getByText(/^commit$/i)).not.toBeDisabled();
  });

  it('shows "Committed" status after successful commit', async () => {
    vi.stubGlobal('fetch', buildFetchMock({ ...withFiles, commitSuccess: true }));
    render(<GitPanel />);
    await waitFor(() => screen.getByPlaceholderText(/commit message/i));
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(/commit message/i), 'fix: bug');
    await act(async () => {
      fireEvent.click(screen.getByText(/^commit$/i));
    });
    await waitFor(() => expect(screen.getByText('Committed')).toBeInTheDocument());
  });

  it('clears commit message after successful commit', async () => {
    vi.stubGlobal('fetch', buildFetchMock({ ...withFiles, commitSuccess: true }));
    render(<GitPanel />);
    await waitFor(() => screen.getByPlaceholderText(/commit message/i));
    const user = userEvent.setup();
    const input = screen.getByPlaceholderText(/commit message/i);
    await user.type(input, 'fix: bug');
    await act(async () => {
      fireEvent.click(screen.getByText(/^commit$/i));
    });
    await waitFor(() => expect((input as HTMLInputElement).value).toBe(''));
  });
});

describe('GitPanel — tab navigation', () => {
  it('shows branches tab content when Branches tab is clicked', async () => {
    // Use a branch name distinct from status branch to avoid duplicate text match
    vi.stubGlobal(
      'fetch',
      buildFetchMock({
        branches: [{ name: 'feature-xyz', current: true, upstream: null, isRemote: false }],
      }),
    );
    render(<GitPanel />);
    // Wait for initial render (tabs appear after status fetch)
    await waitFor(() => expect(screen.getByText('Branches')).toBeInTheDocument());
    await act(async () => {
      fireEvent.click(screen.getByText('Branches'));
    });
    await waitFor(() => expect(screen.getByText('feature-xyz')).toBeInTheDocument());
  });

  it('shows log tab content when Log tab is clicked', async () => {
    vi.stubGlobal('fetch', buildFetchMock());
    render(<GitPanel />);
    await waitFor(() => expect(screen.getByText('Log')).toBeInTheDocument());
    await act(async () => {
      fireEvent.click(screen.getByText('Log'));
    });
    await waitFor(() => expect(screen.getByText('Initial commit')).toBeInTheDocument());
  });
});

describe('GitPanel — diff view', () => {
  it('shows diff content when a file is clicked', async () => {
    vi.stubGlobal(
      'fetch',
      buildFetchMock({
        status: { isRepo: true, branch: 'main', files: [{ path: 'src/app.ts', status: 'M' }] },
        diffContent: '--- a/src/app.ts\n+++ b/src/app.ts\n@@ change @@',
      }),
    );
    render(<GitPanel />);
    await waitFor(() => screen.getByText('src/app.ts'));
    await act(async () => {
      fireEvent.click(screen.getByText('src/app.ts'));
    });
    await waitFor(() => expect(screen.getByText(/@@ change @@/)).toBeInTheDocument());
  });

  it('hides diff when the same file is clicked again (toggle)', async () => {
    vi.stubGlobal(
      'fetch',
      buildFetchMock({
        status: { isRepo: true, branch: 'main', files: [{ path: 'src/app.ts', status: 'M' }] },
        diffContent: 'unique-diff-marker-xyz',
      }),
    );
    render(<GitPanel />);
    await waitFor(() => screen.getByText('src/app.ts'));
    // First click — shows diff
    await act(async () => {
      fireEvent.click(screen.getByText('src/app.ts'));
    });
    await waitFor(() => expect(screen.getByText('unique-diff-marker-xyz')).toBeInTheDocument());
    // Second click — hides diff
    await act(async () => {
      fireEvent.click(screen.getByText('src/app.ts'));
    });
    await waitFor(() => expect(screen.queryByText('unique-diff-marker-xyz')).toBeNull());
  });
});

describe('GitPanel — new branch creation', () => {
  it('shows new branch input when + New button is clicked', async () => {
    vi.stubGlobal('fetch', buildFetchMock());
    render(<GitPanel />);
    await waitFor(() => expect(screen.getByText('Branches')).toBeInTheDocument());
    await act(async () => {
      fireEvent.click(screen.getByText('Branches'));
    });
    await waitFor(() => expect(screen.getByText('+ New')).toBeInTheDocument());
    fireEvent.click(screen.getByText('+ New'));
    expect(screen.getByPlaceholderText('branch-name')).toBeInTheDocument();
  });

  it('calls branch create API on Enter', async () => {
    const fetchMock = buildFetchMock();
    vi.stubGlobal('fetch', fetchMock);
    render(<GitPanel />);
    await waitFor(() => expect(screen.getByText('Branches')).toBeInTheDocument());
    await act(async () => {
      fireEvent.click(screen.getByText('Branches'));
    });
    await waitFor(() => expect(screen.getByText('+ New')).toBeInTheDocument());
    fireEvent.click(screen.getByText('+ New'));
    const input = screen.getByPlaceholderText('branch-name');
    fireEvent.change(input, { target: { value: 'feature/new' } });
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    await waitFor(() => {
      const branchCreateCall = fetchMock.mock.calls.find(
        ([url, opts]) => url === '/api/git/branch/create' && (opts as RequestInit)?.method === 'POST',
      );
      expect(branchCreateCall).toBeDefined();
    });
  });
});
