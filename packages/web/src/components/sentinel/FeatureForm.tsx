import { useState, useCallback, useMemo } from 'react';
import type { FeatureRefineResult, ProjectInfo, RequestImpactArea, RequestPriority, RequestType } from './types.js';

interface FeatureFormProps {
  projects: ProjectInfo[];
  onClose: () => void;
  onSubmitted?: () => void;
}

const PRIORITY_MAP: Record<number, RequestPriority> = {
  0: 'critical',
  1: 'high',
  2: 'medium',
  3: 'low',
  4: 'low',
};

export default function FeatureForm({ projects, onClose, onSubmitted }: FeatureFormProps) {
  const [phase, setPhase] = useState<'input' | 'review'>('input');
  const [rawIdea, setRawIdea] = useState('');
  const [refining, setRefining] = useState(false);
  const [refined, setRefined] = useState<FeatureRefineResult | null>(null);

  const [projectQuery, setProjectQuery] = useState('');
  const [projectId, setProjectId] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectPath, setNewProjectPath] = useState('');

  const [requestType, setRequestType] = useState<RequestType>('feature');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<RequestPriority>('medium');
  const [impactArea, setImpactArea] = useState<RequestImpactArea>('other');
  const [reproducibility, setReproducibility] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const projectMatches = useMemo(() => {
    const q = projectQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((project) => {
      const haystack = `${project.name} ${project.path}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [projects, projectQuery]);

  const resolveProject = useCallback(async () => {
    if (projectId) return projectId;
    if (!newProjectName.trim() || !newProjectPath.trim()) {
      return '';
    }
    const res = await fetch('/api/sentinel/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newProjectName.trim(), path: newProjectPath.trim() }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { error?: string };
      throw new Error(body.error ?? `HTTP ${res.status}`);
    }
    const created = (await res.json()) as ProjectInfo;
    setProjectId(created.id);
    return created.id;
  }, [newProjectName, newProjectPath, projectId]);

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
      setTitle(result.task);

      const descParts: string[] = [];
      if (result.assumptions.length > 0) {
        descParts.push('Assumptions:\n' + result.assumptions.map((a) => `- ${a}`).join('\n'));
      }
      if (result.relevantFiles.length > 0) {
        descParts.push('Relevant files:\n' + result.relevantFiles.map((f) => `- ${f}`).join('\n'));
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

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!title.trim()) return;

      setSubmitting(true);
      setError(null);

      try {
        const finalProjectId = await resolveProject();
        if (!finalProjectId) {
          setError('Project is required. Pick an existing project or create one.');
          return;
        }

        const res = await fetch('/api/sentinel/requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: finalProjectId,
            type: requestType,
            title,
            description,
            priority,
            impactArea,
            reproducibility,
          }),
        });

        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }

        onSubmitted?.();
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Submission failed');
      } finally {
        setSubmitting(false);
      }
    },
    [title, resolveProject, requestType, description, priority, impactArea, reproducibility, onSubmitted, onClose],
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
          width: 520,
          maxWidth: '92vw',
          maxHeight: '85vh',
          overflow: 'auto',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <h3 style={{ margin: '0 0 16px', fontSize: 16, color: '#e5e5e5' }}>New Request</h3>

        {phase === 'input' && (
          <>
            <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>
              Describe your request idea
            </label>
            <textarea
              style={{ ...inputStyle, minHeight: 100, resize: 'vertical' }}
              value={rawIdea}
              onChange={(e) => setRawIdea(e.target.value)}
              placeholder="Describe a feature, bug, or feedback item in plain language..."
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
                onClick={() => setPhase('review')}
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
                Skip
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
            <div style={{ display: 'grid', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>
                  Project (required)
                </label>
                <input
                  style={inputStyle}
                  list="sentinel-projects"
                  value={projectQuery}
                  onChange={(e) => {
                    const nextQuery = e.target.value;
                    setProjectQuery(nextQuery);
                    const matched = projects.find(
                      (project) => `${project.name} (${project.path})` === nextQuery || project.path === nextQuery,
                    );
                    setProjectId(matched?.id ?? '');
                  }}
                  placeholder="Search projects by name or path"
                />
                <datalist id="sentinel-projects">
                  {projectMatches.map((project) => (
                    <option key={project.id} value={`${project.name} (${project.path})`} />
                  ))}
                </datalist>
                {!projectId && (
                  <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
                    <input
                      style={inputStyle}
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder="New project name (if not in list)"
                    />
                    <input
                      style={inputStyle}
                      value={newProjectPath}
                      onChange={(e) => setNewProjectPath(e.target.value)}
                      placeholder="New project path (required to create)"
                    />
                  </div>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>Type</label>
                  <select
                    style={inputStyle}
                    value={requestType}
                    onChange={(e) => setRequestType(e.target.value as RequestType)}
                  >
                    <option value="feature">Feature</option>
                    <option value="feedback">Feedback</option>
                    <option value="bug">Bug</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>Priority</label>
                  <select
                    style={inputStyle}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as RequestPriority)}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>Title</label>
                <input
                  style={inputStyle}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Short request summary"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>Description</label>
                <textarea
                  style={{ ...inputStyle, minHeight: 100, resize: 'vertical' }}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Context, expected behavior, and desired outcome"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>Impact area</label>
                  <select
                    style={inputStyle}
                    value={impactArea}
                    onChange={(e) => setImpactArea(e.target.value as RequestImpactArea)}
                  >
                    <option value="ux">UX</option>
                    <option value="terminal">Terminal</option>
                    <option value="editor">Editor</option>
                    <option value="agent">Agent</option>
                    <option value="infra">Infra</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#aaa', marginBottom: 4 }}>
                    Reproducibility
                  </label>
                  <input
                    style={inputStyle}
                    value={reproducibility}
                    onChange={(e) => setReproducibility(e.target.value)}
                    placeholder="always / intermittent / unknown"
                  />
                </div>
              </div>
            </div>

            {refined && refined.openQuestions.length > 0 && (
              <div
                style={{
                  background: '#2a2a1e',
                  border: '1px solid #665',
                  borderRadius: 4,
                  padding: '8px 10px',
                  marginTop: 12,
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

            {error && <div style={{ color: '#f87171', fontSize: 12, marginTop: 10 }}>{error}</div>}

            <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'space-between' }}>
              <button
                type="button"
                onClick={() => {
                  setPhase('input');
                  setError(null);
                }}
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
              <div style={{ display: 'flex', gap: 8 }}>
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
                    background: '#22c55e',
                    border: 'none',
                    color: '#fff',
                    borderRadius: 4,
                    cursor: submitting ? 'not-allowed' : 'pointer',
                    fontSize: 13,
                    opacity: submitting || !title.trim() ? 0.5 : 1,
                  }}
                >
                  {submitting ? 'Submitting...' : 'Create Request'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
