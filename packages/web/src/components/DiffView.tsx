import { useEffect, useState, lazy, Suspense } from 'react';
import BottomSheet from './BottomSheet';

const DiffEditor = lazy(() => import('@monaco-editor/react').then((m) => ({ default: m.DiffEditor })));

interface DiffViewProps {
  open: boolean;
  filePath: string;
  newContent: string;
  language: string;
  onApply: () => void;
  onClose: () => void;
  isMobile?: boolean;
}

export default function DiffView({ open, filePath, newContent, language, onApply, onClose, isMobile }: DiffViewProps) {
  const [original, setOriginal] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open || !filePath) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading state for async fetch
    setLoading(true);
    fetch(`/api/files/read?path=${encodeURIComponent(filePath)}`)
      .then((r) => (r.ok ? r.json() : { content: '' }))
      .then((data) => setOriginal(data.content || ''))
      .catch(() => setOriginal(''))
      .finally(() => setLoading(false));
  }, [open, filePath]);

  if (!open) return null;

  const fileName = filePath.split('/').pop() || filePath;

  const diffContent = (
    <>
      <div className="diff-header">
        <span className="diff-title">Apply to {fileName}</span>
        <div className="diff-actions">
          <button className="diff-cancel-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="diff-apply-btn" onClick={onApply}>
            Apply Changes
          </button>
        </div>
      </div>
      <div className="diff-content">
        {loading ? (
          <div className="diff-loading">Loading...</div>
        ) : isMobile ? (
          <pre className="diff-mobile-pre">{newContent}</pre>
        ) : (
          <Suspense fallback={<div className="diff-loading">Loading diff...</div>}>
            <DiffEditor
              original={original}
              modified={newContent}
              language={language}
              theme="vs-dark"
              options={{
                readOnly: true,
                minimap: { enabled: false },
                fontSize: 13,
                fontFamily: "'SF Mono', 'Monaco', 'Menlo', monospace",
                scrollBeyondLastLine: false,
                renderSideBySide: true,
                automaticLayout: true,
              }}
            />
          </Suspense>
        )}
      </div>
    </>
  );

  if (isMobile) {
    return (
      <BottomSheet open={open} onClose={onClose} height="95vh">
        {diffContent}
      </BottomSheet>
    );
  }

  return (
    <div className="diff-overlay" onClick={onClose}>
      <div className="diff-modal" onClick={(e) => e.stopPropagation()}>
        {diffContent}
      </div>
    </div>
  );
}
