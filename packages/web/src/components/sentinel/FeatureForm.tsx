import { useState, useCallback } from 'react';
import type { FeatureRefineResult } from './types.js';

interface FeatureFormProps {
  onClose: () => void;
  onSubmitted?: () => void;
}

const PRIORITY_MAP: Record<number, 'critical' | 'high' | 'medium' | 'low'> = {
  0: 'critical',
  1: 'high',
  2: 'medium',
  3: 'low',
  4: 'low',
};

export default function FeatureForm({ onClose, onSubmitted }: FeatureFormProps) {
  const [phase, setPhase] = useState<'input' | 'review'>('input');
  const [rawIdea, setRawIdea] = useState('');
  const [refining, setRefining] = useState(false);
  const [refined, setRefined] = useState<FeatureRefineResult | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [projectPath, setProjectPath] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRefine = useCallback(async () => {
    if (!rawIdea.trim()) return;
    setRefining(true);
    setError(null);
    try {
      const res = await fetch('/api/sentinel/features/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawIdea }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const result = (await res.json()) as FeatureRefineResult;
      setRefined(result);

      // Populate form fields from refined result
      setTitle(result.task);

      const descParts: string[] = [];
      if (result.assumptions.length > 0) {
        descParts.push('**Assumptions:**\n' + result.assumptions.map((a) => `- ${a}`).join('\n'));
      }
      if (result.relevantFiles.length > 0) {
        descParts.push('**Relevant files:**\n' + result.relevantFiles.map((f) => `- ${f}`).join('\n'));
      }
      setDescription(descParts.join('\n\n'));

      setPriority(PRIORITY_MAP[result.priority] ?? 'medium');
      setPhase('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refinement failed');
    } finally {
      setRefining(false);
    }
  }, [rawIdea]);

  const handleSkip = useCallback(() => {
    setPhase('review');
  }, []);

  const handleBack = useCallback(() => {
    setPhase('input');
    setRefined(null);
    setError(null);
  }, []);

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
      <div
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

        {phase === 'input' && (
          <>
            <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>Describe your idea</label>
            <textarea
              style={{ ...inputStyle, minHeight: 100, resize: 'vertical' }}
              value={rawIdea}
              onChange={(e) => setRawIdea(e.target.value)}
              placeholder="Describe a feature idea in plain language..."
              disabled={refining}
            />

            {refining && <div style={{ fontSize: 12, color: '#93c5fd', marginTop: 8 }}>Refining with AI...</div>}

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
                type="button"
                onClick={handleSkip}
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
                Skip — manual entry
              </button>
              <button
                type="button"
                onClick={() => void handleRefine()}
                disabled={refining || !rawIdea.trim()}
                style={{
                  padding: '6px 16px',
                  background: '#3b82f6',
                  border: 'none',
                  color: '#fff',
                  borderRadius: 4,
                  cursor: refining ? 'not-allowed' : 'pointer',
                  fontSize: 13,
                  opacity: refining || !rawIdea.trim() ? 0.5 : 1,
                }}
              >
                {refining ? 'Refining...' : 'Refine with AI'}
              </button>
            </div>
          </>
        )}

        {phase === 'review' && (
          <form onSubmit={(e) => void handleSubmit(e)}>
            {refined && refined.openQuestions.length > 0 && (
              <div
                style={{
                  background: '#2a2a1e',
                  border: '1px solid #665',
                  borderRadius: 4,
                  padding: '8px 10px',
                  marginBottom: 12,
                  fontSize: 12,
                  color: '#eab308',
                }}
              >
                <strong>Open questions from AI:</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
                  {refined.openQuestions.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              </div>
            )}

            {refined && refined.tags.length > 0 && (
              <div style={{ marginBottom: 12, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {refined.tags.map((tag) => (
                  <span
                    key={tag}
                    style={{
                      background: '#334155',
                      color: '#94a3b8',
                      padding: '2px 8px',
                      borderRadius: 10,
                      fontSize: 11,
                    }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}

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
                onClick={handleBack}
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
                Back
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
        )}
      </div>
    </div>
  );
}
