import { useState, useCallback, useEffect, useRef } from 'react';
import type { CampaignTemplate } from './types';

interface CampaignWizardProps {
  onClose: () => void;
  onCreated?: () => void;
  clusterAvailable?: boolean;
}

interface WizardState {
  // Step 1: Project Info
  projectName: string;
  projectDescription: string;
  projectPath: string;
  // Step 2: Template
  selectedTemplate: string;
  // Step 3: Goals & Constraints
  goals: string[];
  constraints: string[];
  tenets: string[];
  // Step 4: Config
  mode: string;
  budget: string;
  maxIterations: string;
  batchSize: string;
  useCluster: boolean;
  autoPR: boolean;
}

interface EnrichmentMessage {
  role: 'user' | 'assistant';
  content: string;
}

const initialState: WizardState = {
  projectName: '',
  projectDescription: '',
  projectPath: '',
  selectedTemplate: '',
  goals: [],
  constraints: [],
  tenets: [],
  mode: 'iterative',
  budget: '',
  maxIterations: '10',
  batchSize: '3',
  useCluster: false,
  autoPR: true,
};

export default function CampaignWizard({ onClose, onCreated, clusterAvailable }: CampaignWizardProps) {
  const [step, setStep] = useState(1);
  const [state, setState] = useState<WizardState>(initialState);
  const [templates, setTemplates] = useState<CampaignTemplate[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // AI enrichment state
  const [enriching, setEnriching] = useState(false);
  const [enrichmentChat, setEnrichmentChat] = useState<EnrichmentMessage[]>([]);
  const [enrichmentInput, setEnrichmentInput] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Load templates
  useEffect(() => {
    fetch('/api/sentinel/campaigns/templates')
      .then(async (res) => {
        if (res.ok) return (await res.json()) as CampaignTemplate[];
        return [];
      })
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);

  // Auto-scroll enrichment chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [enrichmentChat]);

  const updateState = useCallback((patch: Partial<WizardState>) => {
    setState((prev) => ({ ...prev, ...patch }));
  }, []);

  const applyTemplate = useCallback(
    (key: string) => {
      const tmpl = templates.find((t) => t.key === key);
      updateState({
        selectedTemplate: key,
        goals: tmpl ? [...tmpl.goals] : [],
        constraints: tmpl ? [...tmpl.constraints] : [],
        tenets: tmpl ? [...tmpl.tenets] : [],
      });
    },
    [templates, updateState],
  );

  // AI enrichment: send current state to the agent for suggestions
  const requestEnrichment = useCallback(
    async (userMessage?: string) => {
      setEnriching(true);
      const prompt = userMessage ?? 'Please review my campaign configuration and suggest improvements.';
      const newChat: EnrichmentMessage[] = [...enrichmentChat, { role: 'user', content: prompt }];
      setEnrichmentChat(newChat);
      setEnrichmentInput('');

      try {
        const res = await fetch('/api/agent/message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: buildEnrichmentPrompt(state, prompt),
            context: 'campaign-wizard',
          }),
        });

        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          setEnrichmentChat([...newChat, { role: 'assistant', content: body.error ?? `Error: HTTP ${res.status}` }]);
          setEnriching(false);
          return;
        }

        const data = (await res.json()) as { message?: string; response?: string };
        const reply = data.message ?? data.response ?? 'No response received.';
        setEnrichmentChat([...newChat, { role: 'assistant', content: reply }]);

        // Try to extract structured suggestions from the response
        applyEnrichmentSuggestions(reply, state, updateState);
      } catch (err) {
        setEnrichmentChat([
          ...newChat,
          { role: 'assistant', content: `Failed to reach AI: ${err instanceof Error ? err.message : 'Unknown error'}` },
        ]);
      } finally {
        setEnriching(false);
      }
    },
    [enrichmentChat, state, updateState],
  );

  const generateYAML = useCallback((): string => {
    const doc: Record<string, unknown> = {
      name: state.projectName,
      description: state.projectDescription,
    };
    if (state.goals.length > 0) doc.goals = state.goals;
    if (state.constraints.length > 0) doc.constraints = state.constraints;
    if (state.tenets.length > 0) doc.tenets = state.tenets;

    const config: Record<string, unknown> = {};
    if (state.budget) config.max_budget = parseFloat(state.budget);
    if (state.maxIterations && state.mode === 'iterative') config.max_iterations = parseInt(state.maxIterations);
    if (state.batchSize && state.mode === 'iterative') config.batch_size = parseInt(state.batchSize);
    if (state.autoPR) config.auto_pr = true;
    if (Object.keys(config).length > 0) doc.config = config;

    // Simple YAML serialization
    return yamlStringify(doc);
  }, [state]);

  const handleSubmit = useCallback(async () => {
    if (!state.projectName.trim()) return;
    setSubmitting(true);
    setError(null);

    try {
      const yaml = generateYAML();
      const res = await fetch('/api/sentinel/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          northStarYaml: yaml,
          mode: state.mode,
          budget: state.budget ? parseFloat(state.budget) : undefined,
          cluster: state.useCluster,
        }),
      });

      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }

      onCreated?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create campaign');
    } finally {
      setSubmitting(false);
    }
  }, [state, generateYAML, onClose, onCreated]);

  const canNext = (): boolean => {
    switch (step) {
      case 1:
        return state.projectName.trim().length > 0;
      case 2:
        return true; // template is optional
      case 3:
        return state.goals.length > 0;
      case 4:
        return true;
      default:
        return false;
    }
  };

  const totalSteps = 5;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#1e1e1e',
          border: '1px solid #333',
          borderRadius: 8,
          width: 600,
          maxWidth: '95vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #333',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <h3 style={{ margin: 0, fontSize: 15, flex: 1 }}>New Campaign</h3>
          {/* Step dots */}
          <div style={{ display: 'flex', gap: 6 }}>
            {Array.from({ length: totalSteps }, (_, i) => (
              <div
                key={i}
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: i + 1 === step ? '#8b5cf6' : i + 1 < step ? '#22c55e' : '#444',
                  transition: 'background 0.2s',
                }}
              />
            ))}
          </div>
          <span style={{ fontSize: 11, color: '#888' }}>
            Step {step}/{totalSteps}
          </span>
        </div>

        {/* Content */}
        <div style={{ flex: 1, overflow: 'auto', padding: 20, WebkitOverflowScrolling: 'touch' }}>
          {step === 1 && <Step1ProjectInfo state={state} updateState={updateState} />}
          {step === 2 && (
            <Step2Template templates={templates} selected={state.selectedTemplate} onSelect={applyTemplate} />
          )}
          {step === 3 && (
            <Step3GoalsConstraints
              state={state}
              updateState={updateState}
              enriching={enriching}
              enrichmentChat={enrichmentChat}
              enrichmentInput={enrichmentInput}
              setEnrichmentInput={setEnrichmentInput}
              requestEnrichment={requestEnrichment}
              chatEndRef={chatEndRef}
            />
          )}
          {step === 4 && <Step4Config state={state} updateState={updateState} clusterAvailable={clusterAvailable} />}
          {step === 5 && <Step5Review yaml={generateYAML()} error={error} />}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid #333',
            display: 'flex',
            gap: 8,
            justifyContent: 'flex-end',
          }}
        >
          <button onClick={onClose} style={btnStyle('transparent', '#aaa', '#555')}>
            Cancel
          </button>
          {step > 1 && (
            <button onClick={() => setStep(step - 1)} style={btnStyle('transparent', '#aaa', '#555')}>
              Back
            </button>
          )}
          {step < totalSteps ? (
            <button
              onClick={() => setStep(step + 1)}
              disabled={!canNext()}
              style={btnStyle('#8b5cf6', '#fff', 'transparent', !canNext())}
            >
              Next
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={submitting || !state.projectName.trim()}
              style={btnStyle('#22c55e', '#fff', 'transparent', submitting)}
            >
              {submitting ? 'Launching...' : 'Launch Campaign'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// --- Step Components ---

function Step1ProjectInfo({
  state,
  updateState,
}: {
  state: WizardState;
  updateState: (patch: Partial<WizardState>) => void;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 13, color: '#ccc', marginBottom: 4 }}>Tell us about your project</div>

      <label style={labelStyle}>
        Project Name *
        <input
          value={state.projectName}
          onChange={(e) => updateState({ projectName: e.target.value })}
          placeholder="My Awesome Project"
          style={inputStyle}
          autoFocus
        />
      </label>

      <label style={labelStyle}>
        Description
        <textarea
          value={state.projectDescription}
          onChange={(e) => updateState({ projectDescription: e.target.value })}
          placeholder="Describe what this project does, its goals, and target audience..."
          rows={4}
          style={{ ...inputStyle, resize: 'vertical' }}
        />
      </label>

      <label style={labelStyle}>
        Project Path
        <input
          value={state.projectPath}
          onChange={(e) => updateState({ projectPath: e.target.value })}
          placeholder="/path/to/project (optional)"
          style={inputStyle}
        />
      </label>
    </div>
  );
}

function Step2Template({
  templates,
  selected,
  onSelect,
}: {
  templates: CampaignTemplate[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  // Group templates by language
  const grouped: Record<string, CampaignTemplate[]> = {};
  for (const t of templates) {
    const lang = t.language || 'General';
    if (!grouped[lang]) grouped[lang] = [];
    grouped[lang].push(t);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 13, color: '#ccc', marginBottom: 4 }}>
        Choose a template to pre-fill goals and constraints, or start from scratch
      </div>

      {/* Custom option */}
      <div
        onClick={() => onSelect('')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSelect('');
        }}
        style={{
          ...templateCardStyle,
          borderColor: selected === '' ? '#8b5cf6' : '#333',
          background: selected === '' ? '#8b5cf622' : '#252525',
        }}
      >
        <div style={{ fontWeight: 600, fontSize: 13 }}>Custom</div>
        <div style={{ fontSize: 11, color: '#888' }}>Start with a blank north star — define everything yourself</div>
      </div>

      {Object.entries(grouped).map(([lang, tmpls]) => (
        <div key={lang}>
          <div style={{ fontSize: 11, color: '#888', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 }}>
            {lang}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8 }}>
            {tmpls.map((t) => (
              <div
                key={t.key}
                onClick={() => onSelect(t.key)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSelect(t.key);
                }}
                style={{
                  ...templateCardStyle,
                  borderColor: selected === t.key ? '#8b5cf6' : '#333',
                  background: selected === t.key ? '#8b5cf622' : '#252525',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 12 }}>{t.name}</div>
                {t.framework && <div style={{ fontSize: 10, color: '#888' }}>{t.framework}</div>}
                <div style={{ fontSize: 10, color: '#666', marginTop: 4 }}>
                  {t.suggestedFeatures?.slice(0, 3).join(' · ') ?? ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Step3GoalsConstraints({
  state,
  updateState,
  enriching,
  enrichmentChat,
  enrichmentInput,
  setEnrichmentInput,
  requestEnrichment,
  chatEndRef,
}: {
  state: WizardState;
  updateState: (patch: Partial<WizardState>) => void;
  enriching: boolean;
  enrichmentChat: EnrichmentMessage[];
  enrichmentInput: string;
  setEnrichmentInput: (v: string) => void;
  requestEnrichment: (msg?: string) => void;
  chatEndRef: React.RefObject<HTMLDivElement>;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 13, color: '#ccc', marginBottom: 4 }}>Define what this campaign should achieve</div>

      {/* AI Enrichment Panel */}
      <div style={{ background: '#252525', border: '1px solid #444', borderRadius: 6, padding: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#a78bfa' }}>AI Assistant</span>
          <span style={{ fontSize: 10, color: '#888' }}>
            Ask Claude to help refine your goals, suggest constraints, or improve your campaign
          </span>
        </div>

        {/* Chat messages */}
        {enrichmentChat.length > 0 && (
          <div
            style={{
              maxHeight: 200,
              overflow: 'auto',
              marginBottom: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {enrichmentChat.map((msg, i) => (
              <div
                key={i}
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  fontSize: 12,
                  lineHeight: 1.5,
                  background: msg.role === 'user' ? '#3b82f622' : '#8b5cf622',
                  borderLeft: `3px solid ${msg.role === 'user' ? '#3b82f6' : '#8b5cf6'}`,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {msg.content}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
        )}

        {/* Quick actions */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          <button
            onClick={() =>
              requestEnrichment('Suggest 3-5 goals for this project based on the description and template.')
            }
            disabled={enriching}
            style={enrichBtnStyle}
          >
            Suggest Goals
          </button>
          <button
            onClick={() => requestEnrichment('Suggest constraints and best practices for this type of project.')}
            disabled={enriching}
            style={enrichBtnStyle}
          >
            Suggest Constraints
          </button>
          <button
            onClick={() =>
              requestEnrichment('Review my current goals and constraints. Are they comprehensive? What am I missing?')
            }
            disabled={enriching}
            style={enrichBtnStyle}
          >
            Review & Improve
          </button>
          <button
            onClick={() => requestEnrichment('Suggest architectural tenets that would guide this project well.')}
            disabled={enriching}
            style={enrichBtnStyle}
          >
            Suggest Tenets
          </button>
        </div>

        {/* Free-form input */}
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            value={enrichmentInput}
            onChange={(e) => setEnrichmentInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && enrichmentInput.trim()) requestEnrichment(enrichmentInput);
            }}
            placeholder="Ask Claude anything about your campaign..."
            style={{ ...inputStyle, flex: 1 }}
            disabled={enriching}
          />
          <button
            onClick={() => enrichmentInput.trim() && requestEnrichment(enrichmentInput)}
            disabled={enriching || !enrichmentInput.trim()}
            style={btnStyle('#8b5cf6', '#fff', 'transparent', enriching || !enrichmentInput.trim())}
          >
            {enriching ? '...' : 'Ask'}
          </button>
        </div>
      </div>

      {/* Goals */}
      <ListEditor
        label="Goals *"
        items={state.goals}
        onChange={(goals) => updateState({ goals })}
        placeholder="e.g., Build a reliable, well-tested backend"
      />

      {/* Constraints */}
      <ListEditor
        label="Constraints"
        items={state.constraints}
        onChange={(constraints) => updateState({ constraints })}
        placeholder="e.g., Go 1.22+ standard library preferred"
      />

      {/* Tenets (collapsible) */}
      <CollapsibleSection label="Tenets (optional)">
        <ListEditor
          label=""
          items={state.tenets}
          onChange={(tenets) => updateState({ tenets })}
          placeholder="e.g., Simplicity over cleverness"
        />
      </CollapsibleSection>
    </div>
  );
}

function Step4Config({
  state,
  updateState,
  clusterAvailable,
}: {
  state: WizardState;
  updateState: (patch: Partial<WizardState>) => void;
  clusterAvailable?: boolean;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 13, color: '#ccc', marginBottom: 4 }}>Campaign execution settings</div>

      <label style={labelStyle}>
        Mode
        <select value={state.mode} onChange={(e) => updateState({ mode: e.target.value })} style={inputStyle}>
          <option value="iterative">Iterative (recommended) — AI plans work each iteration</option>
          <option value="distributed">Distributed — parallel execution across cluster</option>
        </select>
      </label>

      <label style={labelStyle}>
        Budget (USD, optional)
        <input
          type="number"
          value={state.budget}
          onChange={(e) => updateState({ budget: e.target.value })}
          placeholder="No limit"
          min="0"
          step="10"
          style={inputStyle}
        />
      </label>

      {state.mode === 'iterative' && (
        <>
          <label style={labelStyle}>
            Max Iterations
            <input
              type="number"
              value={state.maxIterations}
              onChange={(e) => updateState({ maxIterations: e.target.value })}
              min="1"
              max="100"
              style={inputStyle}
            />
          </label>
          <label style={labelStyle}>
            Batch Size
            <input
              type="number"
              value={state.batchSize}
              onChange={(e) => updateState({ batchSize: e.target.value })}
              min="1"
              max="10"
              style={inputStyle}
            />
          </label>
        </>
      )}

      {clusterAvailable && (
        <label style={{ ...labelStyle, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            checked={state.useCluster}
            onChange={(e) => updateState({ useCluster: e.target.checked })}
          />
          <span>Use cluster for parallel execution</span>
        </label>
      )}

      <label style={{ ...labelStyle, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <input type="checkbox" checked={state.autoPR} onChange={(e) => updateState({ autoPR: e.target.checked })} />
        <span>Auto-create PRs for completed features</span>
      </label>
    </div>
  );
}

function Step5Review({ yaml, error }: { yaml: string; error: string | null }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 13, color: '#ccc', marginBottom: 4 }}>Review your North Star YAML</div>

      <pre
        style={{
          background: '#111',
          border: '1px solid #333',
          borderRadius: 6,
          padding: 16,
          fontSize: 12,
          fontFamily: 'monospace',
          lineHeight: 1.6,
          overflow: 'auto',
          maxHeight: 400,
          whiteSpace: 'pre-wrap',
          color: '#e5e5e5',
        }}
      >
        {yaml}
      </pre>

      {error && (
        <div style={{ color: '#f87171', fontSize: 12, padding: '8px 12px', background: '#ef444422', borderRadius: 4 }}>
          {error}
        </div>
      )}
    </div>
  );
}

// --- Shared Sub-Components ---

function ListEditor({
  label,
  items,
  onChange,
  placeholder,
}: {
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
}) {
  const [newItem, setNewItem] = useState('');

  const addItem = () => {
    const trimmed = newItem.trim();
    if (trimmed && !items.includes(trimmed)) {
      onChange([...items, trimmed]);
      setNewItem('');
    }
  };

  return (
    <div>
      {label && <div style={{ fontSize: 12, color: '#aaa', marginBottom: 4 }}>{label}</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {items.map((item, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              value={item}
              onChange={(e) => {
                const updated = [...items];
                updated[i] = e.target.value;
                onChange(updated);
              }}
              style={{ ...inputStyle, flex: 1 }}
            />
            <button
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              style={{
                background: 'none',
                border: 'none',
                color: '#ef4444',
                cursor: 'pointer',
                fontSize: 14,
                padding: '0 4px',
              }}
            >
              &#10007;
            </button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            value={newItem}
            onChange={(e) => setNewItem(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addItem();
              }
            }}
            placeholder={placeholder}
            style={{ ...inputStyle, flex: 1 }}
          />
          <button
            onClick={addItem}
            disabled={!newItem.trim()}
            style={btnStyle('#333', '#aaa', '#555', !newItem.trim())}
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}

function CollapsibleSection({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div
        onClick={() => setOpen(!open)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') setOpen(!open);
        }}
        style={{ fontSize: 12, color: '#888', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
      >
        <span style={{ transition: 'transform 0.2s', transform: open ? 'rotate(90deg)' : 'none' }}>&#9654;</span>
        {label}
      </div>
      {open && <div style={{ marginTop: 8 }}>{children}</div>}
    </div>
  );
}

// --- Helpers ---

function buildEnrichmentPrompt(state: WizardState, userMessage: string): string {
  const parts = [`Campaign Wizard Context:`];
  if (state.projectName) parts.push(`Project: ${state.projectName}`);
  if (state.projectDescription) parts.push(`Description: ${state.projectDescription}`);
  if (state.selectedTemplate) parts.push(`Template: ${state.selectedTemplate}`);
  if (state.goals.length > 0) parts.push(`Current Goals:\n${state.goals.map((g) => `- ${g}`).join('\n')}`);
  if (state.constraints.length > 0)
    parts.push(`Current Constraints:\n${state.constraints.map((c) => `- ${c}`).join('\n')}`);
  if (state.tenets.length > 0) parts.push(`Current Tenets:\n${state.tenets.map((t) => `- ${t}`).join('\n')}`);
  parts.push(`\nUser Request: ${userMessage}`);
  parts.push(
    `\nPlease respond with specific, actionable suggestions. If suggesting items to add, format them as bullet points starting with "- ".`,
  );
  return parts.join('\n');
}

function applyEnrichmentSuggestions(
  response: string,
  state: WizardState,
  updateState: (patch: Partial<WizardState>) => void,
) {
  // Extract bullet points from the response and offer them as suggestions
  // This is a best-effort extraction — the AI enrichment is primarily conversational
  const lines = response.split('\n');
  const bullets: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      bullets.push(trimmed.slice(2).trim());
    }
  }

  // If the response contains goal-like suggestions and we have few goals, auto-add
  if (bullets.length > 0 && state.goals.length === 0) {
    // Only auto-add to goals if the context suggests goal suggestions
    const lowerResponse = response.toLowerCase();
    if (lowerResponse.includes('goal')) {
      updateState({ goals: [...state.goals, ...bullets.slice(0, 5)] });
    } else if (lowerResponse.includes('constraint')) {
      updateState({ constraints: [...state.constraints, ...bullets.slice(0, 5)] });
    } else if (lowerResponse.includes('tenet')) {
      updateState({ tenets: [...state.tenets, ...bullets.slice(0, 5)] });
    }
  }
}

function yamlStringify(obj: Record<string, unknown>, indent = 0): string {
  const pad = '  '.repeat(indent);
  const lines: string[] = [];

  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) continue;

    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      lines.push(`${pad}${key}:`);
      for (const item of value) {
        if (typeof item === 'string') {
          lines.push(`${pad}  - ${yamlEscape(item)}`);
        } else {
          lines.push(`${pad}  - ${JSON.stringify(item)}`);
        }
      }
    } else if (typeof value === 'object') {
      lines.push(`${pad}${key}:`);
      lines.push(yamlStringify(value as Record<string, unknown>, indent + 1));
    } else if (typeof value === 'string') {
      lines.push(`${pad}${key}: ${yamlEscape(value)}`);
    } else {
      lines.push(`${pad}${key}: ${value}`);
    }
  }

  return lines.join('\n');
}

function yamlEscape(s: string): string {
  if (
    s.includes(':') ||
    s.includes('#') ||
    s.includes('"') ||
    s.includes("'") ||
    s.startsWith(' ') ||
    s.endsWith(' ')
  ) {
    return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return s;
}

// --- Styles ---

const inputStyle: React.CSSProperties = {
  background: '#111',
  border: '1px solid #444',
  borderRadius: 4,
  padding: '8px 10px',
  color: '#e5e5e5',
  fontSize: 13,
  fontFamily: 'inherit',
  width: '100%',
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  fontSize: 12,
  color: '#aaa',
};

const templateCardStyle: React.CSSProperties = {
  padding: '10px 14px',
  border: '1px solid #333',
  borderRadius: 6,
  cursor: 'pointer',
  transition: 'border-color 0.2s, background 0.2s',
};

const enrichBtnStyle: React.CSSProperties = {
  padding: '4px 10px',
  background: '#333',
  border: '1px solid #555',
  color: '#ccc',
  borderRadius: 4,
  cursor: 'pointer',
  fontSize: 11,
};

function btnStyle(bg: string, color: string, border: string, disabled?: boolean): React.CSSProperties {
  return {
    padding: '8px 16px',
    background: disabled ? '#333' : bg,
    border: `1px solid ${disabled ? '#444' : border}`,
    color: disabled ? '#666' : color,
    borderRadius: 4,
    cursor: disabled ? 'not-allowed' : 'pointer',
    fontSize: 12,
    fontWeight: 500,
  };
}
