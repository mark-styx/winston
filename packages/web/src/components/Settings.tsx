import { useState, useEffect, useCallback } from 'react';
import BottomSheet from './BottomSheet';

interface SettingsProps {
  open: boolean;
  onClose: () => void;
  onProjectDirChange?: () => void;
  isMobile?: boolean;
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

export default function Settings({ open, onClose, onProjectDirChange, isMobile }: SettingsProps) {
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
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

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
      });
  }, [open]);

  const save = useCallback(async () => {
    setSaving(true);
    setStatus('');
    try {
      // Save LLM config
      const body: Record<string, string> = {
        baseUrl: config.baseUrl,
        model: config.model,
        systemPrompt: config.systemPrompt,
      };
      if (config.apiKey) {
        body.apiKey = config.apiKey;
      }
      const llmRes = await fetch('/api/config/llm', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      // Save project directory
      const projRes = await fetch('/api/config/project', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ directory: projectDir }),
      });
      const projData = await projRes.json();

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
  }, [config, projectDir, onProjectDirChange]);

  if (!open) return null;

  const settingsContent = (
    <>
      <div className="settings-header">
        <span className="settings-title">Settings</span>
        <button className="settings-close" onClick={onClose}>&times;</button>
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
              onChange={(e) => setAgentConfig((c) => ({ ...c, allowedCommands: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }))}
              placeholder="* (all), or: git, npm, node"
            />
          </label>

          <div className="settings-section-title">Terminal</div>
          <label className="settings-label">
            Shell
            <input
              className="settings-input"
              value={terminalConfig.shell}
              readOnly
              title="Configured via config.yaml"
            />
          </label>
          <label className="settings-label">
            Working Directory
            <input
              className="settings-input"
              value={terminalConfig.cwd}
              readOnly
              title="Configured via config.yaml"
            />
          </label>

          <div className="settings-section-title">Server</div>
          <div className="settings-info-row">
            <span className="settings-info-label">Host</span>
            <span className="settings-info-value">{serverConfig.host}:{serverConfig.port}</span>
          </div>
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
