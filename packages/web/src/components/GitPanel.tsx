import { useState, useEffect, useCallback } from 'react';

interface GitFile {
  path: string;
  status: string;
}

interface GitPanelProps {
  projectDir?: string;
}

const STATUS_LABELS: Record<string, string> = {
  'M': 'Modified',
  'A': 'Added',
  'D': 'Deleted',
  'R': 'Renamed',
  '??': 'Untracked',
  'MM': 'Modified',
  'AM': 'Added+Modified',
};

export default function GitPanel({ projectDir }: GitPanelProps) {
  const [branch, setBranch] = useState('');
  const [files, setFiles] = useState<GitFile[]>([]);
  const [isRepo, setIsRepo] = useState(false);
  const [commitMsg, setCommitMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');

  const refresh = useCallback(() => {
    fetch('/api/git/status')
      .then((r) => r.ok ? r.json() : { isRepo: false })
      .then((data) => {
        setIsRepo(data.isRepo);
        setBranch(data.branch || '');
        setFiles(data.files || []);
      })
      .catch(() => setIsRepo(false));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh, projectDir]);

  const stageFile = useCallback(async (path: string) => {
    await fetch('/api/git/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: [path] }),
    });
    refresh();
  }, [refresh]);

  const stageAll = useCallback(async () => {
    const paths = files.map((f) => f.path);
    await fetch('/api/git/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: paths }),
    });
    refresh();
  }, [files, refresh]);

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
        setStatus(data.error || 'Commit failed');
      }
    } finally {
      setLoading(false);
    }
  }, [commitMsg, refresh]);

  if (!isRepo) {
    return (
      <div className="git-panel">
        <div className="git-empty">Not a git repository</div>
      </div>
    );
  }

  return (
    <div className="git-panel">
      <div className="git-header">
        <span className="git-branch">{branch}</span>
        <button className="git-refresh-btn" onClick={refresh} title="Refresh">R</button>
      </div>
      <div className="git-files">
        {files.length === 0 && (
          <div className="git-empty">No changes</div>
        )}
        {files.map((f) => (
          <div key={f.path} className="git-file" onClick={() => stageFile(f.path)}>
            <span className={`git-file-status git-status-${f.status.replace(/\?/g, 'q')}`}>
              {f.status}
            </span>
            <span className="git-file-path">{f.path}</span>
          </div>
        ))}
      </div>
      {files.length > 0 && (
        <div className="git-actions">
          <button className="git-stage-all" onClick={stageAll}>Stage All</button>
          <input
            className="git-commit-input"
            value={commitMsg}
            onChange={(e) => setCommitMsg(e.target.value)}
            placeholder="Commit message..."
            onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
          />
          <button className="git-commit-btn" onClick={commit} disabled={loading || !commitMsg.trim()}>
            {loading ? '...' : 'Commit'}
          </button>
          {status && <span className="git-status-msg">{status}</span>}
        </div>
      )}
    </div>
  );
}
