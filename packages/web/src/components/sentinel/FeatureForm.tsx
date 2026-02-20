import { useState, useCallback } from 'react';

interface FeatureFormProps {
  onClose: () => void;
  onSubmitted?: () => void;
}

export default function FeatureForm({ onClose, onSubmitted }: FeatureFormProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [projectPath, setProjectPath] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!title.trim()) return;

      setSubmitting(true);
      setError(null);

      try {
        const res = await fetch('/api/sentinel/features', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, description, priority, projectPath }),
        });
        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        if (onSubmitted) onSubmitted();
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Submission failed');
      } finally {
        setSubmitting(false);
      }
    },
    [title, description, priority, projectPath, onClose, onSubmitted],
  );

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 10px',
    background: '#2a2a2a',
    border: '1px solid #444',
    borderRadius: 4,
    color: '#e5e5e5',
    fontSize: 13,
    outline: 'none',
    boxSizing: 'border-box',
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        overscrollBehavior: 'contain',
      }}
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#1e1e1e',
          border: '1px solid #333',
          borderRadius: 8,
          padding: 24,
          width: 420,
          maxWidth: '90vw',
          maxHeight: '80vh',
          overflow: 'auto',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <h3 style={{ margin: '0 0 16px', fontSize: 16, color: '#e5e5e5' }}>New Feature Request</h3>

        <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>Title</label>
        <input
          style={inputStyle}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Feature title"
          required
        />

        <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4, marginTop: 12 }}>
          Description
        </label>
        <textarea
          style={{ ...inputStyle, minHeight: 80, resize: 'vertical' }}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe the feature..."
        />

        <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4, marginTop: 12 }}>
          Priority
        </label>
        <select
          style={inputStyle}
          value={priority}
          onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high' | 'critical')}
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </select>

        <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4, marginTop: 12 }}>
          Project Path
        </label>
        <input
          style={inputStyle}
          value={projectPath}
          onChange={(e) => setProjectPath(e.target.value)}
          placeholder="/path/to/project"
        />

        {error && <div style={{ color: '#f87171', fontSize: 12, marginTop: 8 }}>{error}</div>}

        <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '6px 16px',
              background: 'transparent',
              border: '1px solid #555',
              color: '#aaa',
              borderRadius: 4,
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            style={{
              padding: '6px 16px',
              background: '#3b82f6',
              border: 'none',
              color: '#fff',
              borderRadius: 4,
              cursor: submitting ? 'not-allowed' : 'pointer',
              fontSize: 13,
              opacity: submitting || !title.trim() ? 0.5 : 1,
            }}
          >
            {submitting ? 'Submitting...' : 'Submit'}
          </button>
        </div>
      </form>
    </div>
  );
}
