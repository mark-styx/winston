import { useState, useEffect, useRef, useCallback } from 'react';

interface FolderPickerProps {
  onSelect: (path: string) => void;
  onCancel: () => void;
}

interface DirEntry {
  name: string;
  path: string;
}

const SHORTCUTS = [
  { label: '~', suffix: '' },
  { label: 'Desktop', suffix: '/Desktop' },
  { label: 'Documents', suffix: '/Documents' },
  { label: 'Code', suffix: '/code' },
];

export default function FolderPicker({ onSelect, onCancel }: FolderPickerProps) {
  const [currentPath, setCurrentPath] = useState('');
  const [homedir, setHomedir] = useState('');
  const [dirs, setDirs] = useState<DirEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [inputValue, setInputValue] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const newFolderRef = useRef<HTMLInputElement>(null);

  const fetchDirs = useCallback(
    async (dirPath?: string, hidden?: boolean) => {
      setLoading(true);
      setError('');
      setHighlightIdx(-1);
      const showH = hidden !== undefined ? hidden : showHidden;
      try {
        const params = new URLSearchParams();
        if (dirPath) params.set('path', dirPath);
        if (showH) params.set('showHidden', '1');
        const qs = params.toString();
        const r = await fetch(`/api/files/dirs${qs ? '?' + qs : ''}`);
        if (!r.ok) {
          const data = await r.json().catch(() => ({ error: 'Failed to read directory' }));
          setError(data.error || 'Failed to read directory');
          setLoading(false);
          return;
        }
        const data = await r.json();
        setCurrentPath(data.path);
        setDirs(data.dirs);
        setInputValue(data.path);
        if (data.home) setHomedir(data.home);
      } catch {
        setError('Request failed');
      }
      setLoading(false);
    },
    [showHidden],
  );

  useEffect(() => {
    fetchDirs(); // eslint-disable-line react-hooks/set-state-in-effect -- data fetching on mount
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Focus container for keyboard nav
  useEffect(() => {
    containerRef.current?.focus();
  }, [loading]);

  const navigateTo = useCallback(
    (dirPath: string) => {
      fetchDirs(dirPath);
    },
    [fetchDirs],
  );

  const goUp = useCallback(() => {
    if (currentPath === '/') return;
    const parent = currentPath.replace(/\/[^/]+\/?$/, '') || '/';
    navigateTo(parent);
  }, [currentPath, navigateTo]);

  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const val = inputValue.trim();
        if (val) fetchDirs(val);
      } else if (e.key === 'Escape') {
        onCancel();
      }
    },
    [inputValue, fetchDirs, onCancel],
  );

  const toggleHidden = useCallback(() => {
    const next = !showHidden;
    setShowHidden(next);
    fetchDirs(currentPath, next);
  }, [showHidden, fetchDirs, currentPath]);

  const handleContainerKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Don't intercept if typing in an input
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT') return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((prev) => Math.min(prev + 1, dirs.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((prev) => Math.max(prev - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (highlightIdx >= 0 && highlightIdx < dirs.length) {
          navigateTo(dirs[highlightIdx]!.path);
        }
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        goUp();
      } else if (e.key === 'Escape') {
        onCancel();
      }
    },
    [dirs, highlightIdx, navigateTo, goUp, onCancel],
  );

  // Scroll highlighted item into view
  useEffect(() => {
    if (highlightIdx < 0 || !listRef.current) return;
    const items = listRef.current.querySelectorAll('.folder-picker-item');
    // +1 to skip the ".." entry
    const target = items[highlightIdx + 1] as HTMLElement | undefined;
    target?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx]);

  const handleNewFolder = useCallback(async () => {
    const name = newFolderName.trim();
    if (!name) return;
    try {
      const fullPath = currentPath === '/' ? '/' + name : currentPath + '/' + name;
      const r = await fetch('/api/files/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: fullPath }),
      });
      if (r.ok) {
        setCreatingFolder(false);
        setNewFolderName('');
        navigateTo(fullPath);
      }
    } catch {
      /* ignore */
    }
  }, [newFolderName, currentPath, navigateTo]);

  useEffect(() => {
    if (creatingFolder) {
      setTimeout(() => newFolderRef.current?.focus(), 50);
    }
  }, [creatingFolder]);

  const segments = currentPath.split('/').filter(Boolean);

  return (
    <div className="folder-picker" ref={containerRef} tabIndex={-1} onKeyDown={handleContainerKeyDown}>
      {/* Shortcut buttons */}
      <div className="folder-picker-shortcuts">
        {SHORTCUTS.map((s) => (
          <button
            key={s.label}
            className="folder-picker-shortcut"
            onClick={() => navigateTo((homedir || '') + s.suffix)}
          >
            {s.label}
          </button>
        ))}
        <button
          className={`folder-picker-shortcut folder-picker-hidden-toggle ${showHidden ? 'active' : ''}`}
          onClick={toggleHidden}
          title="Show hidden directories"
        >
          .*
        </button>
      </div>

      {/* Breadcrumb */}
      <div className="folder-picker-breadcrumb">
        <span className="folder-picker-crumb" onClick={() => navigateTo('/')}>
          /
        </span>
        {segments.map((seg, i) => {
          const segPath = '/' + segments.slice(0, i + 1).join('/');
          return (
            <span key={segPath}>
              <span className="folder-picker-crumb-sep">/</span>
              <span className="folder-picker-crumb" onClick={() => navigateTo(segPath)}>
                {seg}
              </span>
            </span>
          );
        })}
        {!loading && dirs.length > 0 && <span className="folder-picker-count">{dirs.length}</span>}
      </div>

      {/* Path input */}
      <input
        className="folder-picker-input"
        value={inputValue}
        onChange={(e) => setInputValue(e.target.value)}
        onKeyDown={handleInputKeyDown}
        placeholder="/path/to/folder"
      />

      {/* Directory list */}
      <div className="folder-picker-list" ref={listRef}>
        {loading && (
          <div className="folder-picker-loading">
            <span className="folder-picker-spinner" />
            Loading...
          </div>
        )}
        {error && <div className="folder-picker-error">{error}</div>}
        {!loading && !error && (
          <>
            {/* Parent directory */}
            {currentPath !== '/' && (
              <div className="folder-picker-item folder-picker-parent" onClick={goUp}>
                <span className="folder-picker-item-icon">..</span>
                <span className="folder-picker-item-name folder-picker-muted">Parent directory</span>
              </div>
            )}
            {dirs.length === 0 && <div className="folder-picker-empty">No subdirectories</div>}
            {dirs.map((d, i) => (
              <div
                key={d.path}
                className={`folder-picker-item ${i === highlightIdx ? 'highlighted' : ''}`}
                onClick={() => navigateTo(d.path)}
              >
                <span className="folder-picker-item-icon">
                  {d.name.startsWith('.') ? '\uD83D\uDCC2' : '\uD83D\uDCC1'}
                </span>
                <span className="folder-picker-item-name">{d.name}</span>
              </div>
            ))}
          </>
        )}
      </div>

      {/* New folder inline input */}
      {creatingFolder && (
        <div className="folder-picker-new-folder">
          <input
            ref={newFolderRef}
            className="folder-picker-new-folder-input"
            placeholder="Folder name"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleNewFolder();
              if (e.key === 'Escape') {
                setCreatingFolder(false);
                setNewFolderName('');
              }
            }}
          />
          <button className="folder-picker-new-folder-ok" onClick={handleNewFolder}>
            Create
          </button>
        </div>
      )}

      {/* Actions */}
      <div className="folder-picker-actions">
        <button className="folder-picker-action-btn" onClick={() => setCreatingFolder((v) => !v)} title="New Folder">
          + Folder
        </button>
        <div className="folder-picker-actions-right">
          <button className="folder-picker-cancel" onClick={onCancel}>
            Cancel
          </button>
          <button className="folder-picker-select" onClick={() => onSelect(currentPath)}>
            Select
          </button>
        </div>
      </div>
    </div>
  );
}
