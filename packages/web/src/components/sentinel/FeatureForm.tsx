import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import type {
  FeatureRefineResult,
  ProjectInfo,
  RequestImpactArea,
  RequestPriority,
  RequestScreenshotAnalysis,
  RequestType,
  SimilarRequestInfo,
} from './types.js';

interface FeatureFormProps {
  projects: ProjectInfo[];
  onClose: () => void;
  onSubmitted?: () => void;
}

interface LocalAttachment {
  id: string;
  file: File;
  previewUrl: string;
  analysis?: RequestScreenshotAnalysis;
  analyzing: boolean;
  error?: string;
}

interface AttachmentMetaPayload {
  index: number;
  localId: string;
  analysis?: RequestScreenshotAnalysis;
}

const PRIORITY_MAP: Record<number, RequestPriority> = {
  0: 'critical',
  1: 'high',
  2: 'medium',
  3: 'low',
  4: 'low',
};

const REQUEST_TYPE_COPY: Record<
  RequestType,
  { title: string; description: string; prompt: string; color: string; border: string }
> = {
  feedback: {
    title: 'Something feels off',
    description: 'Share confusion, friction, or rough edges without having to diagnose the cause.',
    prompt: 'What felt confusing, frustrating, or harder than it should have been?',
    color: '#fbbf24',
    border: 'rgba(251, 191, 36, 0.35)',
  },
  bug: {
    title: 'Something is broken',
    description: 'Report behavior that failed, disappeared, or worked differently than expected.',
    prompt: 'What were you trying to do, and what went wrong?',
    color: '#f87171',
    border: 'rgba(248, 113, 113, 0.35)',
  },
  feature: {
    title: 'I want something new',
    description: 'Describe a capability, shortcut, or workflow you wish Winston had.',
    prompt: 'What should Winston help you do that it cannot do well today?',
    color: '#60a5fa',
    border: 'rgba(96, 165, 250, 0.35)',
  },
};

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function buildAnalysisDescription(analysis: RequestScreenshotAnalysis): string {
  const parts = [analysis.summary];
  if (analysis.observations.length > 0) {
    parts.push(`Observed in screenshot:\n${analysis.observations.map((item) => `- ${item}`).join('\n')}`);
  }
  if (analysis.extractedText) {
    parts.push(`Visible text:\n${analysis.extractedText}`);
  }
  return parts.filter(Boolean).join('\n\n');
}

function analysisModeLabel(mode: RequestScreenshotAnalysis['mode']): string | null {
  switch (mode) {
    case 'vision':
      return 'Vision parsed';
    case 'ocr_summary':
      return 'OCR summary';
    case 'ocr_text_only':
      return 'OCR only';
    default:
      return null;
  }
}

function analysisModeColor(mode: RequestScreenshotAnalysis['mode']): string {
  switch (mode) {
    case 'vision':
      return '#164e63';
    case 'ocr_summary':
      return '#4338ca';
    case 'ocr_text_only':
      return '#9a3412';
    default:
      return '#334155';
  }
}

function buildAttachmentId(file: File): string {
  return `${file.name}-${file.size}-${file.lastModified}`;
}

function toLocalAttachment(file: File): LocalAttachment {
  return {
    id: buildAttachmentId(file),
    file,
    previewUrl: URL.createObjectURL(file),
    analyzing: false,
  };
}

function collectClipboardFiles(event: React.ClipboardEvent<HTMLElement>): File[] {
  const fromFiles = Array.from(event.clipboardData.files ?? []);
  if (fromFiles.length > 0) return fromFiles;
  return Array.from(event.clipboardData.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));
}

export default function FeatureForm({ projects, onClose, onSubmitted }: FeatureFormProps) {
  const [phase, setPhase] = useState<'intake' | 'review'>('intake');
  const [rawIdea, setRawIdea] = useState('');
  const [refining, setRefining] = useState(false);
  const [refined, setRefined] = useState<FeatureRefineResult | null>(null);

  const [projectQuery, setProjectQuery] = useState('');
  const [projectId, setProjectId] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectPath, setNewProjectPath] = useState('');

  const [requestType, setRequestType] = useState<RequestType>('feedback');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<RequestPriority>('medium');
  const [impactArea, setImpactArea] = useState<RequestImpactArea>('other');
  const [affectedUsers, setAffectedUsers] = useState('');
  const [isBlocking, setIsBlocking] = useState(false);
  const [affectedScope, setAffectedScope] = useState('');
  const [reproducibility, setReproducibility] = useState('');
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [similarRequests, setSimilarRequests] = useState<SimilarRequestInfo[]>([]);
  const [loadingSimilar, setLoadingSimilar] = useState(false);
  const attachmentsRef = useRef<LocalAttachment[]>([]);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    return () => {
      for (const attachment of attachmentsRef.current) {
        URL.revokeObjectURL(attachment.previewUrl);
      }
    };
  }, []);

  const projectMatches = useMemo(() => {
    const q = projectQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((project) => {
      const haystack = `${project.name} ${project.path}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [projects, projectQuery]);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === projectId) ?? null,
    [projectId, projects],
  );

  const imageAttachments = attachments.filter((attachment) => attachment.file.type.startsWith('image/'));
  const currentPrompt = REQUEST_TYPE_COPY[requestType].prompt;
  const analysisReady = imageAttachments.some((attachment) => attachment.analysis);
  const parsedAffectedUsers = useMemo(() => {
    const trimmed = affectedUsers.trim();
    if (!trimmed) return undefined;
    const next = Number.parseInt(trimmed, 10);
    return Number.isFinite(next) && next > 0 ? next : undefined;
  }, [affectedUsers]);

  const applyAnalysisToDraft = useCallback((analysis: RequestScreenshotAnalysis) => {
    setTitle((current) => current || analysis.suggestedTitle || 'Visual feedback from screenshot');
    setDescription((current) => {
      const nextChunk = buildAnalysisDescription(analysis);
      return current.includes(nextChunk) ? current : [current, nextChunk].filter(Boolean).join('\n\n');
    });
    if (analysis.suggestedImpactArea) setImpactArea(analysis.suggestedImpactArea);
    if (analysis.suggestedType) setRequestType(analysis.suggestedType);
  }, []);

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
      if (rawIdea.trim()) {
        descParts.push(`Original report:\n${rawIdea.trim()}`);
      }
      if (result.assumptions.length > 0) {
        descParts.push(`Assumptions:\n${result.assumptions.map((item) => `- ${item}`).join('\n')}`);
      }
      if (result.openQuestions.length > 0) {
        descParts.push(`Open questions:\n${result.openQuestions.map((item) => `- ${item}`).join('\n')}`);
      }
      if (result.relevantFiles.length > 0) {
        descParts.push(`Relevant files:\n${result.relevantFiles.map((item) => `- ${item}`).join('\n')}`);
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

  const addAttachments = useCallback((files: Iterable<File>) => {
    const nextEntries = Array.from(files).map(toLocalAttachment);
    if (nextEntries.length === 0) return;
    setAttachments((current) => {
      const existingIds = new Set(current.map((attachment) => attachment.id));
      const unique = nextEntries.filter((attachment) => {
        if (existingIds.has(attachment.id)) {
          URL.revokeObjectURL(attachment.previewUrl);
          return false;
        }
        existingIds.add(attachment.id);
        return true;
      });
      return unique.length > 0 ? [...current, ...unique] : current;
    });
  }, []);

  const handleAttachmentSelection = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      addAttachments(Array.from(files));
    },
    [addAttachments],
  );

  const handleAttachmentDrop = useCallback(
    (event: React.DragEvent<HTMLElement>) => {
      event.preventDefault();
      setDragActive(false);
      if (event.dataTransfer.files.length === 0) return;
      addAttachments(Array.from(event.dataTransfer.files));
    },
    [addAttachments],
  );

  const handleAttachmentPaste = useCallback(
    (event: React.ClipboardEvent<HTMLElement>) => {
      const files = collectClipboardFiles(event);
      if (files.length === 0) return;
      event.preventDefault();
      addAttachments(files);
    },
    [addAttachments],
  );

  const removeAttachment = useCallback((attachmentId: string) => {
    setAttachments((current) => {
      const target = current.find((attachment) => attachment.id === attachmentId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return current.filter((attachment) => attachment.id !== attachmentId);
    });
  }, []);

  const handleAnalyzeScreenshots = useCallback(async () => {
    const pendingAttachments = imageAttachments.filter(
      (attachment) => !attachment.analyzing && (!attachment.analysis || attachment.analysis.unavailableReason),
    );
    if (pendingAttachments.length === 0) return;
    setError(null);

    for (const attachment of pendingAttachments) {
      setAttachments((current) =>
        current.map((entry) => (entry.id === attachment.id ? { ...entry, analyzing: true, error: undefined } : entry)),
      );

      try {
        const formData = new FormData();
        formData.append('file', attachment.file);
        formData.append('requestType', requestType);
        formData.append('context', rawIdea || description || title);
        const res = await fetch('/api/sentinel/requests/analyze-screenshot', {
          method: 'POST',
          body: formData,
        });
        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const payload = (await res.json()) as { analysis: RequestScreenshotAnalysis };
        setAttachments((current) =>
          current.map((entry) =>
            entry.id === attachment.id
              ? { ...entry, analyzing: false, analysis: payload.analysis, error: payload.analysis.unavailableReason }
              : entry,
          ),
        );
        if (!payload.analysis.unavailableReason) {
          applyAnalysisToDraft(payload.analysis);
        }
      } catch (err) {
        setAttachments((current) =>
          current.map((entry) =>
            entry.id === attachment.id
              ? {
                  ...entry,
                  analyzing: false,
                  error: err instanceof Error ? err.message : 'Screenshot analysis failed',
                }
              : entry,
          ),
        );
      }
    }
  }, [applyAnalysisToDraft, description, imageAttachments, rawIdea, requestType, title]);

  const continueToReview = useCallback(() => {
    if (rawIdea.trim() && !description.trim()) {
      setDescription(`Reporter context:\n${rawIdea.trim()}`);
    }
    if (!title.trim() && rawIdea.trim()) {
      const firstSentence =
        rawIdea
          .trim()
          .split(/[.!?\n]/)[0]
          ?.trim() || '';
      setTitle(firstSentence.slice(0, 80) || 'New request');
    }
    setPhase('review');
  }, [description, rawIdea, title]);

  useEffect(() => {
    if (phase !== 'review' || !projectId || !title.trim()) {
      setSimilarRequests([]);
      setLoadingSimilar(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoadingSimilar(true);
      try {
        const res = await fetch('/api/sentinel/requests/similar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId,
            title: title.trim(),
            description: [rawIdea, description].filter(Boolean).join('\n\n'),
            limit: 3,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        setSimilarRequests((await res.json()) as SimilarRequestInfo[]);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setSimilarRequests([]);
      } finally {
        setLoadingSimilar(false);
      }
    }, 240);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [description, phase, projectId, rawIdea, title]);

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

        const requestRes = await fetch('/api/sentinel/requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: finalProjectId,
            type: requestType,
            title,
            description,
            priority,
            impactArea,
            affectedUsers: parsedAffectedUsers,
            isBlocking,
            affectedScope: affectedScope.trim() || undefined,
            reproducibility,
          }),
        });

        if (!requestRes.ok) {
          const body = (await requestRes.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${requestRes.status}`);
        }

        const created = (await requestRes.json()) as { id: string };

        if (attachments.length > 0) {
          const formData = new FormData();
          formData.append('parseScreenshots', imageAttachments.length > 0 ? '1' : '0');
          formData.append('requestType', requestType);
          formData.append('context', [rawIdea, description, title].filter(Boolean).join('\n\n'));
          attachments.forEach((attachment, index) => {
            const meta: AttachmentMetaPayload = {
              index,
              localId: attachment.id,
              analysis: attachment.analysis,
            };
            formData.append('attachmentMeta', JSON.stringify(meta));
            formData.append('attachment', attachment.file);
          });
          const attachmentRes = await fetch(`/api/sentinel/requests/${created.id}/attachments`, {
            method: 'POST',
            body: formData,
          });
          if (!attachmentRes.ok) {
            const body = (await attachmentRes.json()) as { error?: string };
            throw new Error(body.error ?? `HTTP ${attachmentRes.status}`);
          }
        }

        onSubmitted?.();
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Submission failed');
      } finally {
        setSubmitting(false);
      }
    },
    [
      attachments,
      description,
      imageAttachments.length,
      impactArea,
      onClose,
      onSubmitted,
      parsedAffectedUsers,
      priority,
      rawIdea,
      affectedScope,
      isBlocking,
      reproducibility,
      requestType,
      resolveProject,
      title,
    ],
  );

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '10px 12px',
    background: '#181b20',
    border: '1px solid #2f3540',
    borderRadius: 10,
    color: '#f4f4f5',
    fontSize: 13,
    outline: 'none',
    boxSizing: 'border-box',
  };

  const sectionStyle: React.CSSProperties = {
    border: '1px solid #262b36',
    borderRadius: 16,
    background: 'linear-gradient(180deg, rgba(20,24,31,0.98) 0%, rgba(15,18,24,0.98) 100%)',
    padding: 16,
    display: 'grid',
    gap: 12,
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(3, 7, 18, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: 20,
        overscrollBehavior: 'contain',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'radial-gradient(circle at top left, rgba(59,130,246,0.14), transparent 38%), #0e1116',
          border: '1px solid #263041',
          borderRadius: 24,
          padding: 24,
          width: 980,
          maxWidth: '96vw',
          maxHeight: '90vh',
          overflow: 'auto',
          boxShadow: '0 30px 80px rgba(0,0,0,0.45)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 11, letterSpacing: 1.1, textTransform: 'uppercase', color: '#7dd3fc' }}>
              Sentinel Intake
            </div>
            <h3 style={{ margin: '6px 0 0', fontSize: 26, color: '#f8fafc' }}>
              Capture feedback without writing a ticket
            </h3>
            <p style={{ margin: '8px 0 0', color: '#94a3b8', fontSize: 14, maxWidth: 620 }}>
              Pick the project, describe what happened in plain language, and attach screenshots if they explain the
              problem better than words.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              border: '1px solid #374151',
              background: 'transparent',
              color: '#94a3b8',
              borderRadius: 999,
              padding: '8px 12px',
              cursor: 'pointer',
            }}
          >
            Close
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: phase === 'intake' ? '1.35fr 0.9fr' : '1.2fr 0.95fr',
            gap: 18,
            marginTop: 20,
          }}
        >
          <div style={{ display: 'grid', gap: 16 }}>
            <section style={sectionStyle}>
              <div>
                <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8, color: '#7dd3fc' }}>
                  1. Project
                </div>
                <h4 style={{ margin: '6px 0 0', fontSize: 16, color: '#f8fafc' }}>Where did this happen?</h4>
              </div>

              <div style={{ display: 'grid', gap: 8 }}>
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
                  aria-label="Project"
                />
                <datalist id="sentinel-projects">
                  {projectMatches.map((project) => (
                    <option key={project.id} value={`${project.name} (${project.path})`} />
                  ))}
                </datalist>
                {selectedProject && (
                  <div
                    style={{
                      borderRadius: 12,
                      border: '1px solid #23435e',
                      background: 'rgba(14, 116, 144, 0.16)',
                      padding: 12,
                    }}
                  >
                    <div style={{ color: '#e0f2fe', fontSize: 13, fontWeight: 600 }}>{selectedProject.name}</div>
                    <div style={{ color: '#93c5fd', fontSize: 12, marginTop: 2 }}>{selectedProject.path}</div>
                  </div>
                )}
                {!projectId && (
                  <div style={{ display: 'grid', gap: 8, gridTemplateColumns: '1fr 1.2fr' }}>
                    <input
                      style={inputStyle}
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder="New project name"
                    />
                    <input
                      style={inputStyle}
                      value={newProjectPath}
                      onChange={(e) => setNewProjectPath(e.target.value)}
                      placeholder="Project path"
                    />
                  </div>
                )}
              </div>
            </section>

            <section style={sectionStyle}>
              <div>
                <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8, color: '#7dd3fc' }}>
                  2. What kind of request is this?
                </div>
                <h4 style={{ margin: '6px 0 0', fontSize: 16, color: '#f8fafc' }}>
                  Use plain language. Winston will structure it later.
                </h4>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
                {(Object.keys(REQUEST_TYPE_COPY) as RequestType[]).map((type) => {
                  const active = requestType === type;
                  const copy = REQUEST_TYPE_COPY[type];
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setRequestType(type)}
                      style={{
                        textAlign: 'left',
                        borderRadius: 14,
                        padding: 14,
                        border: `1px solid ${active ? copy.border : '#29303d'}`,
                        background: active ? 'rgba(18, 24, 34, 0.95)' : 'rgba(14, 18, 24, 0.72)',
                        cursor: 'pointer',
                        display: 'grid',
                        gap: 8,
                      }}
                    >
                      <div style={{ color: copy.color, fontSize: 13, fontWeight: 700 }}>{copy.title}</div>
                      <div style={{ color: '#9ca3af', fontSize: 12, lineHeight: 1.5 }}>{copy.description}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section style={sectionStyle}>
              <div>
                <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8, color: '#7dd3fc' }}>
                  3. Tell us what happened
                </div>
                <h4 style={{ margin: '6px 0 0', fontSize: 16, color: '#f8fafc' }}>{currentPrompt}</h4>
              </div>
              <textarea
                style={{ ...inputStyle, minHeight: 160, resize: 'vertical' }}
                value={rawIdea}
                onChange={(e) => setRawIdea(e.target.value)}
                placeholder="Use the words you would use with a teammate. You do not need to know the root cause or the right technical term."
                aria-label="Describe what happened"
              />
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={continueToReview}
                  style={{
                    padding: '9px 14px',
                    background: 'transparent',
                    border: '1px solid #3b4454',
                    color: '#cbd5e1',
                    borderRadius: 999,
                    cursor: 'pointer',
                    fontSize: 13,
                  }}
                >
                  Continue without AI
                </button>
                <button
                  type="button"
                  onClick={() => void handleRefine()}
                  disabled={refining || !rawIdea.trim()}
                  style={{
                    padding: '9px 14px',
                    background: 'linear-gradient(135deg, #2563eb, #0ea5e9)',
                    border: 'none',
                    color: '#fff',
                    borderRadius: 999,
                    cursor: refining || !rawIdea.trim() ? 'not-allowed' : 'pointer',
                    opacity: refining || !rawIdea.trim() ? 0.5 : 1,
                    fontSize: 13,
                  }}
                >
                  {refining ? 'Refining...' : 'Refine with AI'}
                </button>
              </div>
            </section>
          </div>

          <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
            <section style={sectionStyle}>
              <div>
                <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8, color: '#7dd3fc' }}>
                  Evidence
                </div>
                <h4 style={{ margin: '6px 0 0', fontSize: 16, color: '#f8fafc' }}>Attach screenshots or files</h4>
                <p style={{ margin: '8px 0 0', color: '#94a3b8', fontSize: 13 }}>
                  Screenshots are especially useful for layout issues, hidden controls, and unclear states.
                </p>
              </div>

              <label
                aria-label="Attachment dropzone"
                tabIndex={0}
                onDragEnter={() => setDragActive(true)}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
                  if (!dragActive) setDragActive(true);
                }}
                onDragLeave={(event) => {
                  if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                  setDragActive(false);
                }}
                onDrop={handleAttachmentDrop}
                onPaste={handleAttachmentPaste}
                style={{
                  display: 'grid',
                  gap: 8,
                  border: `1px dashed ${dragActive ? '#7dd3fc' : '#31506f'}`,
                  borderRadius: 16,
                  padding: 18,
                  background: dragActive ? 'rgba(18, 56, 88, 0.34)' : 'rgba(12, 18, 28, 0.72)',
                  cursor: 'pointer',
                  outline: 'none',
                  boxShadow: dragActive ? '0 0 0 1px rgba(125, 211, 252, 0.18)' : 'none',
                }}
              >
                <span style={{ color: '#e0f2fe', fontSize: 13, fontWeight: 600 }}>
                  Drop screenshots here, paste with Cmd/Ctrl+V, or choose files
                </span>
                <span style={{ color: '#94a3b8', fontSize: 12 }}>
                  PNG, JPG, GIF, PDF, logs, or anything else that explains the report.
                </span>
                <span style={{ color: '#64748b', fontSize: 11 }}>
                  Tip: click this area first, then paste directly from your clipboard.
                </span>
                <input
                  type="file"
                  multiple
                  onChange={(e) => handleAttachmentSelection(e.target.files)}
                  style={{ display: 'none' }}
                />
              </label>

              {imageAttachments.length > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                  <div style={{ color: '#94a3b8', fontSize: 12 }}>
                    {
                      imageAttachments.filter(
                        (attachment) => !attachment.analysis || attachment.analysis.unavailableReason,
                      ).length
                    }{' '}
                    screenshot
                    {imageAttachments.filter(
                      (attachment) => !attachment.analysis || attachment.analysis.unavailableReason,
                    ).length === 1
                      ? ''
                      : 's'}{' '}
                    ready for analysis
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleAnalyzeScreenshots()}
                    disabled={imageAttachments.every(
                      (attachment) =>
                        attachment.analyzing || (attachment.analysis && !attachment.analysis.unavailableReason),
                    )}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 999,
                      border: '1px solid #2f5b87',
                      background: 'rgba(37, 99, 235, 0.18)',
                      color: '#bfdbfe',
                      cursor: 'pointer',
                      fontSize: 12,
                    }}
                  >
                    Analyze screenshots
                  </button>
                </div>
              )}

              {attachments.length === 0 && (
                <div style={{ color: '#64748b', fontSize: 12 }}>No attachments added yet.</div>
              )}

              {attachments.length > 0 && (
                <div style={{ display: 'grid', gap: 10 }}>
                  {attachments.map((attachment) => (
                    <div
                      key={attachment.id}
                      style={{
                        border: '1px solid #29303d',
                        borderRadius: 14,
                        padding: 12,
                        display: 'grid',
                        gap: 10,
                        background: 'rgba(10, 14, 20, 0.7)',
                      }}
                    >
                      <div style={{ display: 'flex', gap: 10 }}>
                        {attachment.file.type.startsWith('image/') ? (
                          <img
                            src={attachment.previewUrl}
                            alt={attachment.file.name}
                            style={{
                              width: 72,
                              height: 72,
                              objectFit: 'cover',
                              borderRadius: 10,
                              border: '1px solid #334155',
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 72,
                              height: 72,
                              borderRadius: 10,
                              border: '1px solid #334155',
                              display: 'grid',
                              placeItems: 'center',
                              color: '#94a3b8',
                              fontSize: 11,
                            }}
                          >
                            File
                          </div>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              color: '#f8fafc',
                              fontSize: 13,
                              fontWeight: 600,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {attachment.file.name}
                          </div>
                          <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 3 }}>
                            {formatBytes(attachment.file.size)} • {attachment.file.type || 'unknown type'}
                          </div>
                          {attachment.analyzing && (
                            <div style={{ color: '#7dd3fc', fontSize: 12, marginTop: 6 }}>Analyzing screenshot...</div>
                          )}
                          {attachment.error && (
                            <div style={{ color: '#fda4af', fontSize: 12, marginTop: 6 }}>{attachment.error}</div>
                          )}
                          {attachment.analysis && (
                            <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {analysisModeLabel(attachment.analysis.mode) && (
                                  <span
                                    style={{
                                      fontSize: 10,
                                      textTransform: 'uppercase',
                                      letterSpacing: 0.6,
                                      color: '#e2e8f0',
                                      background: analysisModeColor(attachment.analysis.mode),
                                      borderRadius: 999,
                                      padding: '3px 7px',
                                    }}
                                  >
                                    {analysisModeLabel(attachment.analysis.mode)}
                                  </span>
                                )}
                              </div>
                              <div style={{ color: '#e2e8f0', fontSize: 12 }}>{attachment.analysis.summary}</div>
                              {attachment.analysis.observations.length > 0 && (
                                <div style={{ color: '#93c5fd', fontSize: 11 }}>
                                  {attachment.analysis.observations.slice(0, 2).join(' • ')}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeAttachment(attachment.id)}
                          style={{
                            alignSelf: 'start',
                            border: '1px solid #3f3f46',
                            background: 'transparent',
                            color: '#94a3b8',
                            borderRadius: 999,
                            padding: '6px 10px',
                            cursor: 'pointer',
                            fontSize: 11,
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section style={sectionStyle}>
              <div style={{ display: 'grid', gap: 6 }}>
                <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8, color: '#7dd3fc' }}>
                  Draft status
                </div>
                <div style={{ color: '#e2e8f0', fontSize: 13 }}>
                  {phase === 'intake' ? 'Waiting for structured review' : 'Ready to submit'}
                </div>
                <div style={{ color: '#94a3b8', fontSize: 12 }}>
                  {analysisReady
                    ? 'Screenshot analysis has already suggested structured details.'
                    : 'You can continue without screenshot analysis. It is optional.'}
                </div>
                {refined && (
                  <div style={{ color: '#93c5fd', fontSize: 12 }}>
                    AI refinement found {refined.relevantFiles.length} relevant file
                    {refined.relevantFiles.length === 1 ? '' : 's'}.
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>

        {phase === 'review' && (
          <form onSubmit={(e) => void handleSubmit(e)} style={{ marginTop: 18, display: 'grid', gap: 16 }}>
            <section style={sectionStyle}>
              <div>
                <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8, color: '#7dd3fc' }}>
                  4. Review what Winston will track
                </div>
                <h4 style={{ margin: '6px 0 0', fontSize: 16, color: '#f8fafc' }}>
                  Adjust the structured details if needed
                </h4>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.8fr 0.8fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>
                    Short title
                  </label>
                  <input
                    style={inputStyle}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Brief summary"
                    required
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>Type</label>
                  <select
                    style={inputStyle}
                    value={requestType}
                    onChange={(e) => setRequestType(e.target.value as RequestType)}
                  >
                    <option value="feedback">Feedback</option>
                    <option value="bug">Bug</option>
                    <option value="feature">Feature</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>Priority</label>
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
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>
                  Detailed description
                </label>
                <textarea
                  style={{ ...inputStyle, minHeight: 180, resize: 'vertical' }}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Expected behavior, what happened, and what you want to see change"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>
                    Impact area
                  </label>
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
                  <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>
                    How often can you reproduce it?
                  </label>
                  <input
                    style={inputStyle}
                    value={reproducibility}
                    onChange={(e) => setReproducibility(e.target.value)}
                    placeholder="Always, sometimes, once, or steps to reproduce"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '0.8fr 0.9fr 1.2fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>
                    Affected users
                  </label>
                  <input
                    style={inputStyle}
                    inputMode="numeric"
                    value={affectedUsers}
                    onChange={(e) => setAffectedUsers(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="How many people?"
                  />
                </div>
                <label
                  style={{
                    display: 'grid',
                    gap: 8,
                    alignContent: 'start',
                    color: '#e5e7eb',
                    fontSize: 12,
                  }}
                >
                  <span style={{ color: '#94a3b8' }}>Does this block work?</span>
                  <button
                    type="button"
                    onClick={() => setIsBlocking((current) => !current)}
                    style={{
                      ...inputStyle,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                    }}
                  >
                    <span>{isBlocking ? 'Blocking' : 'Not blocking'}</span>
                    <span style={{ color: isBlocking ? '#fca5a5' : '#94a3b8' }}>{isBlocking ? 'Yes' : 'No'}</span>
                  </button>
                </label>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>
                    Affected team or account
                  </label>
                  <input
                    style={inputStyle}
                    value={affectedScope}
                    onChange={(e) => setAffectedScope(e.target.value)}
                    placeholder="Which team, customer, or workflow is affected?"
                  />
                </div>
              </div>

              <div
                style={{
                  border: '1px solid #243041',
                  borderRadius: 12,
                  padding: 12,
                  background: 'rgba(15, 23, 42, 0.42)',
                  display: 'grid',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                  <div>
                    <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>Similar open requests</div>
                    <div style={{ color: '#94a3b8', fontSize: 12 }}>
                      Winston checks for likely duplicates before this goes into triage.
                    </div>
                  </div>
                  {loadingSimilar && <div style={{ color: '#93c5fd', fontSize: 12 }}>Checking...</div>}
                </div>
                {similarRequests.length === 0 && !loadingSimilar && (
                  <div style={{ color: '#64748b', fontSize: 12 }}>No close matches found in this project.</div>
                )}
                {similarRequests.length > 0 && (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div style={{ color: '#fbbf24', fontSize: 12 }}>
                      A similar request already exists. Submit this if it is still a separate report; triage can roll it
                      into the canonical request later.
                    </div>
                    {similarRequests.map((match) => (
                      <div
                        key={match.request.id}
                        style={{
                          border: '1px solid #3f3f46',
                          borderRadius: 10,
                          padding: '9px 10px',
                          background: 'rgba(10, 14, 20, 0.76)',
                          display: 'grid',
                          gap: 4,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                          <div style={{ color: '#e5e7eb', fontSize: 12, fontWeight: 600 }}>{match.request.title}</div>
                          <div style={{ color: '#93c5fd', fontSize: 11 }}>{Math.round(match.score * 100)}% match</div>
                        </div>
                        <div style={{ color: '#94a3b8', fontSize: 11 }}>
                          {match.request.status.replace('_', ' ')} • {match.request.priority} priority
                          {match.request.duplicateCount ? ` • ${match.request.duplicateCount} duplicates` : ''}
                        </div>
                        {match.reasons.length > 0 && (
                          <div style={{ color: '#cbd5e1', fontSize: 11 }}>{match.reasons.join(' • ')}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {error && <div style={{ color: '#fda4af', fontSize: 13 }}>{error}</div>}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setPhase('intake')}
                style={{
                  padding: '10px 16px',
                  background: 'transparent',
                  border: '1px solid #3b4454',
                  color: '#cbd5e1',
                  borderRadius: 999,
                  cursor: 'pointer',
                }}
              >
                Back to intake
              </button>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    padding: '10px 16px',
                    background: 'transparent',
                    border: '1px solid #3b4454',
                    color: '#94a3b8',
                    borderRadius: 999,
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !title.trim()}
                  style={{
                    padding: '10px 18px',
                    background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                    border: 'none',
                    color: '#052e16',
                    borderRadius: 999,
                    cursor: submitting || !title.trim() ? 'not-allowed' : 'pointer',
                    opacity: submitting || !title.trim() ? 0.6 : 1,
                    fontWeight: 700,
                  }}
                >
                  {submitting ? 'Submitting...' : 'Submit request'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
