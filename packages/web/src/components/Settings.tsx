import { useState, useEffect, useCallback, useRef } from 'react';
import BottomSheet from './BottomSheet';

interface SettingsProps {
  open: boolean;
  onClose: () => void;
  onProjectDirChange?: () => void;
  isMobile?: boolean;
  theme?: string;
  onThemeChange?: (theme: string) => void;
}

const THEMES: { id: string; name: string; colors: [string, string, string] }[] = [
  { id: 'system', name: 'System', colors: ['#808080', '#7aa2f7', '#ffffff'] },
  { id: 'tokyo-night', name: 'Tokyo Night', colors: ['#1a1b26', '#7aa2f7', '#9ece6a'] },
  { id: 'catppuccin-mocha', name: 'Catppuccin', colors: ['#1e1e2e', '#89b4fa', '#a6e3a1'] },
  { id: 'dracula', name: 'Dracula', colors: ['#282a36', '#bd93f9', '#50fa7b'] },
  { id: 'nord', name: 'Nord', colors: ['#2e3440', '#88c0d0', '#a3be8c'] },
  { id: 'one-dark', name: 'One Dark', colors: ['#282c34', '#61afef', '#98c379'] },
  { id: 'solarized-dark', name: 'Solarized', colors: ['#002b36', '#268bd2', '#859900'] },
  { id: 'gruvbox-dark', name: 'Gruvbox', colors: ['#282828', '#83a598', '#b8bb26'] },
  { id: 'github-light', name: 'Light', colors: ['#ffffff', '#0969da', '#1a7f37'] },
];

interface ProviderConfig {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

interface LLMConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  systemPrompt: string;
}

interface AgentConfig {
  maxIterations: number;
  allowedCommands: string[];
}

interface TerminalConfig {
  shell: string;
  cwd: string;
}

interface ServerConfig {
  port: number;
  host: string;
}

interface ServerDiagnostics {
  server: {
    host: string;
    port: number;
    origin: string;
  };
  auth: {
    enabled: boolean;
    mode: 'token' | 'loopback-only';
    cookieName: string;
  };
  access: {
    loopbackUrl: string;
    lanUrls: string[];
    bootstrapTokenParam: string;
  };
}

export default function Settings({ open, onClose, onProjectDirChange, isMobile, theme, onThemeChange }: SettingsProps) {
  const [config, setConfig] = useState<LLMConfig>({
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3.2',
    apiKey: '',
    systemPrompt: 'You are a helpful coding assistant.',
  });
  const [agentConfig, setAgentConfig] = useState<AgentConfig>({
    maxIterations: 10,
    allowedCommands: ['*'],
  });
  const [terminalConfig, setTerminalConfig] = useState<TerminalConfig>({
    shell: '',
    cwd: '',
  });
  const [serverConfig, setServerConfig] = useState<ServerConfig>({
    port: 3000,
    host: 'localhost',
  });
  const [projectDir, setProjectDir] = useState('');
  const [formatOnSave, setFormatOnSave] = useState(false);
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [quickCommands, setQuickCommands] = useState<Array<{ name: string; cmd: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [serverDiagnostics, setServerDiagnostics] = useState<ServerDiagnostics | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const forceRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // Clear all SW caches
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      // Unregister service workers
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((r) => r.unregister()));
    } catch {
      // SW API may not be available — still reload
    }
    // Small delay so the user sees the button state, then hard reload
    refreshTimerRef.current = setTimeout(() => {
      window.location.reload();
    }, 300);
  }, []);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    fetch('/api/config')
      .then((r) => r.json())
      .then((data) => {
        setConfig({
          baseUrl: data.llm.baseUrl,
          model: data.llm.model,
          apiKey: data.llm.apiKey === '***' ? '' : data.llm.apiKey,
          systemPrompt: data.llm.systemPrompt,
        });
        if (data.agent) {
          setAgentConfig({
            maxIterations: data.agent.maxIterations,
            allowedCommands: data.agent.allowedCommands || ['*'],
          });
        }
        if (data.terminal) {
          setTerminalConfig({
            shell: data.terminal.shell || '',
            cwd: data.terminal.cwd || '',
          });
        }
        if (data.server) {
          setServerConfig({
            port: data.server.port,
            host: data.server.host,
          });
        }
        if (data.project?.directory) {
          setProjectDir(data.project.directory);
        }
        if (data.editor !== undefined) {
          setFormatOnSave(data.editor.formatOnSave ?? false);
        }
        if (data.llm.providers) {
          setProviders(data.llm.providers);
        }
        if (data.quickCommands) {
          setQuickCommands(data.quickCommands);
        }
      });
    fetch('/api/config/server-diagnostics')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setServerDiagnostics(data))
      .catch(() => setServerDiagnostics(null));
  }, [open]);

  const save = useCallback(async () => {
    setSaving(true);
    setStatus('');
    try {
      // Save LLM config (including providers)
      const llmBody: Record<string, unknown> = {
        baseUrl: config.baseUrl,
        model: config.model,
        systemPrompt: config.systemPrompt,
        providers: providers.filter((p) => p.id && p.name),
      };
      if (config.apiKey) {
        llmBody.apiKey = config.apiKey;
      }
      const llmRes = await fetch('/api/config/llm', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(llmBody),
      });

      // Save project directory
      const projRes = await fetch('/api/config/project', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ directory: projectDir }),
      });
      const projData = await projRes.json();

      // Save editor config
      await fetch('/api/config/editor', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formatOnSave }),
      });

      // Save quick commands
      await fetch('/api/config/quickcommands', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quickCommands }),
      });

      if (llmRes.ok && projRes.ok && projData.success) {
        setStatus('Saved');
        onProjectDirChange?.();
        setTimeout(() => setStatus(''), 2000);
      } else {
        setStatus(projData.error || 'Failed to save');
      }
    } finally {
      setSaving(false);
    }
  }, [config, projectDir, formatOnSave, quickCommands, providers, onProjectDirChange]);

  if (!open) return null;

  const settingsContent = (
    <>
      <div className="settings-header">
        <span className="settings-title">Settings</span>
        <button className="settings-close" onClick={onClose}>
          &times;
        </button>
      </div>
      <div className="settings-body">
        <div className="settings-section-title">Project</div>
        <label className="settings-label">
          Project Directory
          <input
            className="settings-input"
            value={projectDir}
            onChange={(e) => setProjectDir(e.target.value)}
            placeholder="/path/to/project"
          />
        </label>

        <div className="settings-section-title">Theme</div>
        <div className="theme-grid">
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={`theme-option ${theme === t.id ? 'active' : ''}`}
              onClick={() => onThemeChange?.(t.id)}
            >
              <span className="theme-swatch">
                {t.colors.map((c, i) => (
                  <span key={i} className="theme-swatch-dot" style={{ background: c }} />
                ))}
              </span>
              {t.name}
            </button>
          ))}
        </div>

        <div className="settings-section-title">LLM (Ollama)</div>
        <label className="settings-label">
          Base URL
          <input
            className="settings-input"
            value={config.baseUrl}
            onChange={(e) => setConfig((c) => ({ ...c, baseUrl: e.target.value }))}
            placeholder="http://localhost:11434/v1"
          />
        </label>
        <label className="settings-label">
          Model
          <input
            className="settings-input"
            value={config.model}
            onChange={(e) => setConfig((c) => ({ ...c, model: e.target.value }))}
            placeholder="llama3.2"
          />
        </label>
        <label className="settings-label">
          API Key
          <input
            className="settings-input"
            type="password"
            value={config.apiKey}
            onChange={(e) => setConfig((c) => ({ ...c, apiKey: e.target.value }))}
            placeholder="Leave blank if not needed"
          />
        </label>
        <label className="settings-label">
          System Prompt
          <textarea
            className="settings-textarea"
            value={config.systemPrompt}
            onChange={(e) => setConfig((c) => ({ ...c, systemPrompt: e.target.value }))}
            rows={3}
          />
        </label>

        <div className="settings-section-title">LLM Providers</div>
        <p className="settings-hint">
          Add external LLM APIs (e.g. GLM-5, OpenRouter). They appear in the agent dropdown.
        </p>
        <div className="settings-providers">
          {providers.map((p, i) => (
            <div key={i} className="settings-provider-card">
              <div className="settings-provider-row">
                <input
                  className="settings-input settings-provider-id"
                  value={p.id}
                  onChange={(e) =>
                    setProviders((prev) => prev.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))
                  }
                  placeholder="ID (e.g. glm-5)"
                />
                <input
                  className="settings-input settings-provider-name"
                  value={p.name}
                  onChange={(e) =>
                    setProviders((prev) => prev.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                  }
                  placeholder="Display Name"
                />
                <button
                  className="settings-qc-delete"
                  onClick={() => setProviders((prev) => prev.filter((_, j) => j !== i))}
                >
                  &times;
                </button>
              </div>
              <input
                className="settings-input"
                value={p.baseUrl}
                onChange={(e) =>
                  setProviders((prev) => prev.map((x, j) => (j === i ? { ...x, baseUrl: e.target.value } : x)))
                }
                placeholder="Base URL (e.g. https://api.openai.com/v1)"
              />
              <input
                className="settings-input"
                value={p.model}
                onChange={(e) =>
                  setProviders((prev) => prev.map((x, j) => (j === i ? { ...x, model: e.target.value } : x)))
                }
                placeholder="Model (e.g. gpt-4o)"
              />
              <input
                className="settings-input"
                type="password"
                value={p.apiKey}
                onChange={(e) =>
                  setProviders((prev) => prev.map((x, j) => (j === i ? { ...x, apiKey: e.target.value } : x)))
                }
                placeholder="API Key"
              />
            </div>
          ))}
          <button
            className="settings-qc-add"
            onClick={() => setProviders((prev) => [...prev, { id: '', name: '', baseUrl: '', apiKey: '', model: '' }])}
          >
            + Add Provider
          </button>
        </div>

        <div className="settings-section-title">Agent</div>
        <label className="settings-label">
          Max Iterations
          <input
            className="settings-input"
            type="number"
            min={1}
            max={100}
            value={agentConfig.maxIterations}
            onChange={(e) => setAgentConfig((c) => ({ ...c, maxIterations: Number(e.target.value) || 10 }))}
          />
        </label>
        <label className="settings-label">
          Allowed Commands
          <input
            className="settings-input"
            value={agentConfig.allowedCommands.join(', ')}
            onChange={(e) =>
              setAgentConfig((c) => ({
                ...c,
                allowedCommands: e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              }))
            }
            placeholder="* (all), or: git, npm, node"
          />
        </label>

        <div className="settings-section-title">Editor</div>
        <label className="settings-label settings-toggle-row">
          <span>Format on save</span>
          <input type="checkbox" checked={formatOnSave} onChange={(e) => setFormatOnSave(e.target.checked)} />
        </label>

        <div className="settings-section-title">Quick Commands</div>
        <div className="settings-quick-commands">
          {quickCommands.map((qc, i) => (
            <div key={i} className="settings-qc-row">
              <input
                className="settings-input settings-qc-name"
                value={qc.name}
                onChange={(e) =>
                  setQuickCommands((prev) => prev.map((c, j) => (j === i ? { ...c, name: e.target.value } : c)))
                }
                placeholder="Name"
              />
              <input
                className="settings-input settings-qc-cmd"
                value={qc.cmd}
                onChange={(e) =>
                  setQuickCommands((prev) => prev.map((c, j) => (j === i ? { ...c, cmd: e.target.value } : c)))
                }
                placeholder="Command"
              />
              <button
                className="settings-qc-delete"
                onClick={() => setQuickCommands((prev) => prev.filter((_, j) => j !== i))}
              >
                &times;
              </button>
            </div>
          ))}
          <button
            className="settings-qc-add"
            onClick={() => setQuickCommands((prev) => [...prev, { name: '', cmd: '' }])}
          >
            + Add Command
          </button>
        </div>

        <div className="settings-section-title">Terminal</div>
        <label className="settings-label">
          Shell
          <input className="settings-input" value={terminalConfig.shell} readOnly title="Configured via config.yaml" />
        </label>
        <label className="settings-label">
          Working Directory
          <input className="settings-input" value={terminalConfig.cwd} readOnly title="Configured via config.yaml" />
        </label>

        <div className="settings-section-title">Server</div>
        <div className="settings-info-row">
          <span className="settings-info-label">Host</span>
          <span className="settings-info-value">
            {serverConfig.host}:{serverConfig.port}
          </span>
        </div>
        {serverDiagnostics && (
          <>
            <div className="settings-info-row">
              <span className="settings-info-label">Auth Mode</span>
              <span className="settings-info-value">
                {serverDiagnostics.auth.mode === 'token' ? 'Token required' : 'Loopback only'}
              </span>
            </div>
            <div className="settings-info-row">
              <span className="settings-info-label">Local URL</span>
              <span className="settings-info-value settings-mono">{serverDiagnostics.access.loopbackUrl}</span>
            </div>
            {serverDiagnostics.access.lanUrls.length > 0 && (
              <div className="settings-info-row">
                <span className="settings-info-label">LAN URL</span>
                <span className="settings-info-value settings-mono">{serverDiagnostics.access.lanUrls[0]}</span>
              </div>
            )}
            {serverDiagnostics.auth.enabled && (
              <div className="settings-hint settings-mono">
                Browser bootstrap: {serverDiagnostics.access.loopbackUrl}
                {serverDiagnostics.access.bootstrapTokenParam}
              </div>
            )}
            {serverDiagnostics.auth.enabled && (
              <div className="settings-hint">
                Cookie `{serverDiagnostics.auth.cookieName}` is set after first tokenized request.
              </div>
            )}
          </>
        )}

        <div className="settings-section-title">Troubleshooting</div>
        <p className="settings-hint">Clears cached assets and reloads fresh from the server.</p>
        <button className="settings-force-refresh" onClick={forceRefresh} disabled={refreshing}>
          {refreshing ? 'Refreshing...' : 'Force Refresh'}
        </button>
      </div>
      <div className="settings-footer">
        {status && <span className="settings-status">{status}</span>}
        <button className="settings-save" onClick={save} disabled={saving}>
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>
    </>
  );

  if (isMobile) {
    return (
      <BottomSheet open={open} onClose={onClose} height="95vh">
        {settingsContent}
      </BottomSheet>
    );
  }

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        {settingsContent}
      </div>
    </div>
  );
}
