import { useState, useEffect, useCallback } from 'react';

interface GitFile {
  path: string;
  status: string;
}

interface GitBranch {
  name: string;
  current: boolean;
  upstream: string | null;
  isRemote: boolean;
}

interface GitCommit {
  hash: string;
  short: string;
  message: string;
  author: string;
  date: string;
}

interface GitPanelProps {
  projectDir?: string;
}

type GitTab = 'changes' | 'branches' | 'log';

export default function GitPanel({ projectDir }: GitPanelProps) {
  const [branch, setBranch] = useState('');
  const [files, setFiles] = useState<GitFile[]>([]);
  const [isRepo, setIsRepo] = useState(false);
  const [commitMsg, setCommitMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [tab, setTab] = useState<GitTab>('changes');
  const [branches, setBranches] = useState<GitBranch[]>([]);
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [newBranchName, setNewBranchName] = useState('');
  const [showNewBranch, setShowNewBranch] = useState(false);
  const [error, setError] = useState('');
  const [diffFile, setDiffFile] = useState<string | null>(null);
  const [diffContent, setDiffContent] = useState('');

  const showError = useCallback((msg: string) => {
    setError(msg);
    setTimeout(() => setError(''), 4000);
  }, []);

  const refresh = useCallback(() => {
    fetch('/api/git/status')
      .then((r) => (r.ok ? r.json() : { isRepo: false }))
      .then((data) => {
        setIsRepo(data.isRepo);
        setBranch(data.branch || '');
        setFiles(data.files || []);
      })
      .catch(() => setIsRepo(false));
  }, []);

  const refreshBranches = useCallback(() => {
    fetch('/api/git/branches')
      .then((r) => (r.ok ? r.json() : { branches: [] }))
      .then((data) => setBranches(data.branches || []))
      .catch(() => {});
  }, []);

  const refreshLog = useCallback(() => {
    fetch('/api/git/log?limit=30')
      .then((r) => (r.ok ? r.json() : { commits: [] }))
      .then((data) => setCommits(data.commits || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh, projectDir]);

  useEffect(() => {
    if (tab === 'branches') refreshBranches();
    if (tab === 'log') refreshLog();
  }, [tab, refreshBranches, refreshLog]);

  const viewDiff = useCallback(
    async (path: string) => {
      if (diffFile === path) {
        setDiffFile(null);
        setDiffContent('');
        return;
      }
      try {
        const resp = await fetch(`/api/git/diff?path=${encodeURIComponent(path)}`);
        const data = await resp.json();
        setDiffFile(path);
        setDiffContent(data.diff || '(no diff available — file may be untracked)');
      } catch {
        setDiffFile(path);
        setDiffContent('Failed to load diff');
      }
    },
    [diffFile],
  );

  const stageFile = useCallback(
    async (path: string) => {
      const resp = await fetch('/api/git/stage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: [path] }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        showError(d.error || 'Stage failed');
      }
      refresh();
    },
    [refresh, showError],
  );

  const stageAll = useCallback(async () => {
    const paths = files.map((f) => f.path);
    const resp = await fetch('/api/git/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: paths }),
    });
    if (!resp.ok) {
      const d = await resp.json().catch(() => ({}));
      showError(d.error || 'Stage failed');
    }
    refresh();
  }, [files, refresh, showError]);

  const commit = useCallback(async () => {
    if (!commitMsg.trim()) return;
    setLoading(true);
    setStatus('');
    try {
      const resp = await fetch('/api/git/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: commitMsg }),
      });
      const data = await resp.json();
      if (data.success) {
        setCommitMsg('');
        setStatus('Committed');
        setTimeout(() => setStatus(''), 3000);
        refresh();
      } else {
        showError(data.error || 'Commit failed');
      }
    } finally {
      setLoading(false);
    }
  }, [commitMsg, refresh, showError]);

  const checkoutBranch = useCallback(
    async (branchName: string) => {
      try {
        const resp = await fetch('/api/git/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ branch: branchName }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          showError(data.error || 'Checkout failed');
          return;
        }
        refresh();
        refreshBranches();
      } catch {
        showError('Checkout failed');
      }
    },
    [refresh, refreshBranches, showError],
  );

  const createBranch = useCallback(async () => {
    const name = newBranchName.trim();
    if (!name) return;
    try {
      const resp = await fetch('/api/git/branch/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        showError(data.error || 'Create branch failed');
        return;
      }
      setNewBranchName('');
      setShowNewBranch(false);
      refresh();
      refreshBranches();
    } catch {
      showError('Create branch failed');
    }
  }, [newBranchName, refresh, refreshBranches, showError]);

  const deleteBranch = useCallback(
    async (branchName: string) => {
      if (!window.confirm(`Delete branch "${branchName}"?`)) return;
      try {
        const resp = await fetch('/api/git/branch', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ branch: branchName }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          showError(data.error || 'Delete branch failed');
          return;
        }
        refreshBranches();
      } catch {
        showError('Delete branch failed');
      }
    },
    [refreshBranches, showError],
  );

  const stash = useCallback(async () => {
    try {
      const resp = await fetch('/api/git/stash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        showError(d.error || 'Stash failed');
        return;
      }
      refresh();
    } catch {
      showError('Stash failed');
    }
  }, [refresh, showError]);

  const stashPop = useCallback(async () => {
    try {
      const resp = await fetch('/api/git/stash/pop', { method: 'POST' });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        showError(d.error || 'Stash pop failed');
        return;
      }
      refresh();
    } catch {
      showError('Stash pop failed');
    }
  }, [refresh, showError]);

  const [syncing, setSyncing] = useState('');

  const gitFetch = useCallback(async () => {
    setSyncing('fetch');
    try {
      const resp = await fetch('/api/git/fetch', { method: 'POST' });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        showError(d.error || 'Fetch failed');
        return;
      }
      refresh();
      if (tab === 'branches') refreshBranches();
      if (tab === 'log') refreshLog();
    } catch {
      showError('Fetch failed');
    } finally {
      setSyncing('');
    }
  }, [refresh, refreshBranches, refreshLog, tab, showError]);

  const gitPull = useCallback(async () => {
    setSyncing('pull');
    try {
      const resp = await fetch('/api/git/pull', { method: 'POST' });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        showError(d.error || 'Pull failed');
        return;
      }
      refresh();
      if (tab === 'log') refreshLog();
    } catch {
      showError('Pull failed');
    } finally {
      setSyncing('');
    }
  }, [refresh, refreshLog, tab, showError]);

  const gitPush = useCallback(async () => {
    setSyncing('push');
    try {
      const resp = await fetch('/api/git/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        showError(d.error || 'Push failed');
        return;
      }
      refresh();
    } catch {
      showError('Push failed');
    } finally {
      setSyncing('');
    }
  }, [refresh, showError]);

  if (!isRepo) {
    return (
      <div className="git-panel">
        <div className="git-empty">Not a git repository</div>
      </div>
    );
  }

  const localBranches = branches.filter((b) => !b.isRemote);
  const remoteBranches = branches.filter((b) => b.isRemote);

  return (
    <div className="git-panel">
      <div className="git-header">
        <span className="git-branch">{branch}</span>
        <div className="git-header-actions">
          <button className="git-sync-btn" onClick={gitFetch} disabled={!!syncing} title="Fetch">
            {syncing === 'fetch' ? '...' : 'Fetch'}
          </button>
          <button className="git-sync-btn" onClick={gitPull} disabled={!!syncing} title="Pull">
            {syncing === 'pull' ? '...' : 'Pull'}
          </button>
          <button className="git-sync-btn" onClick={gitPush} disabled={!!syncing} title="Push">
            {syncing === 'push' ? '...' : 'Push'}
          </button>
          <button
            className="git-refresh-btn"
            onClick={() => {
              refresh();
              if (tab === 'branches') refreshBranches();
              if (tab === 'log') refreshLog();
            }}
            title="Refresh"
          >
            Refresh
          </button>
        </div>
      </div>

      {error && <div className="git-error">{error}</div>}

      <div className="git-tabs">
        <button className={`git-tab ${tab === 'changes' ? 'active' : ''}`} onClick={() => setTab('changes')}>
          Changes{files.length > 0 ? ` (${files.length})` : ''}
        </button>
        <button className={`git-tab ${tab === 'branches' ? 'active' : ''}`} onClick={() => setTab('branches')}>
          Branches
        </button>
        <button className={`git-tab ${tab === 'log' ? 'active' : ''}`} onClick={() => setTab('log')}>
          Log
        </button>
      </div>

      {tab === 'changes' && (
        <>
          <div className="git-files">
            {files.length === 0 && <div className="git-empty">No changes</div>}
            {files.map((f) => (
              <div key={f.path}>
                <div className={`git-file ${diffFile === f.path ? 'expanded' : ''}`}>
                  <span className={`git-file-status git-status-${f.status.replace(/\?/g, 'q')}`}>{f.status}</span>
                  <span className="git-file-path" onClick={() => viewDiff(f.path)}>
                    {f.path}
                  </span>
                  <button className="git-file-stage-btn" onClick={() => stageFile(f.path)} title="Stage">
                    +
                  </button>
                </div>
                {diffFile === f.path && (
                  <div className="git-diff-inline">
                    {diffContent.split('\n').map((line, i) => (
                      <div
                        key={i}
                        className={`git-diff-line ${line.startsWith('+') && !line.startsWith('+++') ? 'add' : line.startsWith('-') && !line.startsWith('---') ? 'remove' : line.startsWith('@@') ? 'hunk' : ''}`}
                      >
                        {line}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="git-actions">
            {files.length > 0 && (
              <>
                <button className="git-stage-all" onClick={stageAll}>
                  Stage All
                </button>
                <button className="git-stash-btn" onClick={stash} title="Stash changes">
                  Stash
                </button>
              </>
            )}
            <button className="git-stash-btn" onClick={stashPop} title="Pop stash">
              Pop
            </button>
          </div>
          {files.length > 0 && (
            <div className="git-commit-area">
              <input
                className="git-commit-input"
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                placeholder="Commit message..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commit();
                }}
              />
              <button className="git-commit-btn" onClick={commit} disabled={loading || !commitMsg.trim()}>
                {loading ? '...' : 'Commit'}
              </button>
              {status && <span className="git-status-msg">{status}</span>}
            </div>
          )}
        </>
      )}

      {tab === 'branches' && (
        <div className="git-branch-list">
          <div className="git-branch-section">
            <div className="git-branch-section-header">
              <span>Local</span>
              <button className="git-new-branch-btn" onClick={() => setShowNewBranch((v) => !v)}>
                + New
              </button>
            </div>
            {showNewBranch && (
              <div className="git-new-branch-row">
                <input
                  className="git-new-branch-input"
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder="branch-name"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') createBranch();
                    if (e.key === 'Escape') setShowNewBranch(false);
                  }}
                  autoFocus
                />
                <button className="git-new-branch-ok" onClick={createBranch}>
                  Create
                </button>
              </div>
            )}
            {localBranches.map((b) => (
              <div key={b.name} className={`git-branch-item ${b.name === branch ? 'current' : ''}`}>
                <span
                  className="git-branch-name"
                  onClick={() => (b.name !== branch ? checkoutBranch(b.name) : undefined)}
                >
                  {b.name === branch && <span className="git-branch-indicator">*</span>}
                  {b.name}
                </span>
                {b.name !== branch && (
                  <button className="git-branch-delete" onClick={() => deleteBranch(b.name)} title="Delete">
                    x
                  </button>
                )}
              </div>
            ))}
          </div>
          {remoteBranches.length > 0 && (
            <div className="git-branch-section">
              <div className="git-branch-section-header">
                <span>Remote</span>
              </div>
              {remoteBranches.map((b) => (
                <div key={b.name} className="git-branch-item remote">
                  <span className="git-branch-name" onClick={() => checkoutBranch(b.name.replace(/^origin\//, ''))}>
                    {b.name}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'log' && (
        <div className="git-log">
          {commits.length === 0 && <div className="git-empty">No commits</div>}
          {commits.map((c) => (
            <div key={c.hash} className="git-log-entry">
              <div className="git-log-header">
                <span className="git-log-hash">{c.short}</span>
                <span className="git-log-date">{c.date}</span>
              </div>
              <div className="git-log-message">{c.message}</div>
              <div className="git-log-author">{c.author}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
