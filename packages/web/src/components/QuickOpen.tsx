import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import BottomSheet from './BottomSheet';

interface QuickOpenProps {
  open: boolean;
  onClose: () => void;
  onSelect: (path: string) => void;
  projectDir?: string;
  isMobile?: boolean;
  recentFiles?: string[];
}

export default function QuickOpen({ open, onClose, onSelect, projectDir, isMobile, recentFiles = [] }: QuickOpenProps) {
  const [query, setQuery] = useState('');
  const [allFiles, setAllFiles] = useState<string[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [prevOpen, setPrevOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Reset state when transitioning from closed to open (React-recommended
  // "adjusting state during render" pattern — avoids cascading effect renders)
  if (open && !prevOpen) {
    setPrevOpen(true);
    setQuery('');
    setSelectedIndex(0);
  } else if (!open && prevOpen) {
    setPrevOpen(false);
  }

  // Load file list when opened
  useEffect(() => {
    if (!open) return;
    const params = projectDir ? `?path=${encodeURIComponent(projectDir)}` : '';
    fetch(`/api/files/list${params}`)
      .then((r) => (r.ok ? r.json() : { files: [] }))
      .then((data) => setAllFiles(data.files || []))
      .catch(() => {});
    // Focus input after render
    setTimeout(() => inputRef.current?.focus(), 50);
  }, [open, projectDir]);

  // Simple fuzzy match
  const filtered = useMemo(() => {
    if (!query.trim()) {
      // Show recent files first, then the rest
      if (recentFiles.length > 0) {
        const recentSet = new Set(recentFiles);
        const rest = allFiles.filter((f) => !recentSet.has(f)).slice(0, 50 - recentFiles.length);
        return [...recentFiles, ...rest];
      }
      return allFiles.slice(0, 50);
    }
    const q = query.toLowerCase();
    const scored = allFiles
      .map((f) => {
        const name = f.split('/').pop()!.toLowerCase();
        const rel = projectDir ? f.replace(projectDir + '/', '') : f;
        const relLower = rel.toLowerCase();
        // Exact name match = highest
        if (name === q) return { file: f, rel, score: 100 };
        // Name starts with query
        if (name.startsWith(q)) return { file: f, rel, score: 80 };
        // Name contains query
        if (name.includes(q)) return { file: f, rel, score: 60 };
        // Path contains query
        if (relLower.includes(q)) return { file: f, rel, score: 40 };
        // Subsequence match on name
        let qi = 0;
        for (const c of name) {
          if (qi < q.length && c === q[qi]) qi++;
        }
        if (qi === q.length) return { file: f, rel, score: 20 };
        return null;
      })
      .filter(Boolean) as Array<{ file: string; rel: string; score: number }>;

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 50).map((s) => s.file);
  }, [query, allFiles, projectDir, recentFiles]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, filtered.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Enter' && filtered.length > 0) {
        onSelect(filtered[selectedIndex]!);
        onClose();
      }
    },
    [filtered, selectedIndex, onSelect, onClose],
  );

  const handleQueryChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setQuery(e.target.value);
    setSelectedIndex(0);
  }, []);

  if (!open) return null;

  const content = (
    <>
      <input
        ref={inputRef}
        className="quickopen-input"
        value={query}
        onChange={handleQueryChange}
        onKeyDown={handleKeyDown}
        placeholder="Type to search files..."
      />
      <div className="quickopen-results">
        {filtered.map((file, i) => {
          const rel = projectDir ? file.replace(projectDir + '/', '') : file;
          const name = file.split('/').pop();
          const isRecent = !query.trim() && recentFiles.includes(file);
          return (
            <div
              key={file}
              className={`quickopen-item ${i === selectedIndex ? 'selected' : ''}`}
              onClick={() => {
                onSelect(file);
                onClose();
              }}
              onMouseEnter={() => setSelectedIndex(i)}
            >
              <span className="quickopen-item-name">{name}</span>
              <span className="quickopen-item-path">{rel}</span>
              {isRecent && <span className="quickopen-item-recent">recent</span>}
            </div>
          );
        })}
        {filtered.length === 0 && query && <div className="quickopen-empty">No files match</div>}
      </div>
    </>
  );

  if (isMobile) {
    return (
      <BottomSheet open={open} onClose={onClose}>
        {content}
      </BottomSheet>
    );
  }

  return (
    <div className="quickopen-overlay" onClick={onClose}>
      <div className="quickopen-modal" onClick={(e) => e.stopPropagation()}>
        {content}
      </div>
    </div>
  );
}
