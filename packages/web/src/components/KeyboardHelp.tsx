import { useEffect, useCallback } from 'react';

interface KeyboardHelpProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: 'Cmd+P', desc: 'Quick Open file' },
  { keys: 'Cmd+Shift+P', desc: 'Command Palette' },
  { keys: 'Cmd+K', desc: 'Focus chat input' },
  { keys: 'Cmd+B', desc: 'Cycle sidebar tabs' },
  { keys: 'Cmd+,', desc: 'Open Settings' },
  { keys: 'Cmd+/', desc: 'Show this help' },
  { keys: 'Enter', desc: 'Send chat message' },
  { keys: 'Shift+Enter', desc: 'New line in chat' },
  { keys: 'Arrow Up', desc: 'Browse message history' },
  { keys: '/', desc: 'Slash commands (in chat)' },
  { keys: '@', desc: 'Mention file (in chat)' },
  { keys: 'Cmd+S', desc: 'Save file (in editor)' },
];

export default function KeyboardHelp({ open, onClose }: KeyboardHelpProps) {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    },
    [onClose],
  );

  useEffect(() => {
    if (!open) return;
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, handleKeyDown]);

  if (!open) return null;

  return (
    <div className="keyboard-help-overlay" onClick={onClose}>
      <div className="keyboard-help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="keyboard-help-title">Keyboard Shortcuts</div>
        <div className="keyboard-help-list">
          {SHORTCUTS.map((s) => (
            <div key={s.keys} className="keyboard-help-row">
              <kbd className="keyboard-help-keys">{s.keys}</kbd>
              <span className="keyboard-help-desc">{s.desc}</span>
            </div>
          ))}
        </div>
        <div className="keyboard-help-footer">
          <span className="keyboard-help-hint">Press Esc to close</span>
        </div>
      </div>
    </div>
  );
}
