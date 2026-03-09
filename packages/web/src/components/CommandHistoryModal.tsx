import { useEffect, useMemo, useRef, useState } from 'react';

export interface CommandHistoryEntry {
  command: string;
  count: number;
  lastUsed: number;
}

interface CommandHistoryModalProps {
  open: boolean;
  history: CommandHistoryEntry[];
  onRun: (command: string) => void;
  onClose: () => void;
}

export default function CommandHistoryModal({ open, history, onRun, onClose }: CommandHistoryModalProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return history;
    return history.filter((h) => h.command.toLowerCase().includes(normalized));
  }, [history, query]);

  if (!open) return null;

  return (
    <div className="cmd-history-overlay" onClick={onClose}>
      <div className="cmd-history-modal" onClick={(e) => e.stopPropagation()}>
        <div className="cmd-history-header">
          <div className="cmd-history-title">Command History</div>
          <button className="cmd-history-close" onClick={onClose}>
            ×
          </button>
        </div>

        <input
          ref={inputRef}
          className="cmd-history-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search commands..."
        />

        <div className="cmd-history-list">
          {filtered.length === 0 ? (
            <div className="cmd-history-empty">No matching commands</div>
          ) : (
            filtered.map((entry) => (
              <button
                key={entry.command}
                className="cmd-history-item"
                onClick={() => onRun(entry.command)}
                title={entry.command}
              >
                <span className="cmd-history-command">{entry.command}</span>
                <span className="cmd-history-meta">{entry.count}x</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
