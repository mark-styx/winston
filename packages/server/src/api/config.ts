import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { type WinstonConfig, saveConfig } from '../config.js';
import { getCLIAgentIds, getCLIAgentConfig } from '../llm/cli.js';
import { loadState, saveState, listRecentProjects, removeProject } from '../state.js';
import { exportToJSON, exportToMarkdown, validateImportJSON } from '../chat/export.js';
import type { ChatMessage } from '../llm/provider.js';

const execFileAsync = promisify(execFile);
const AUTH_COOKIE_NAME = 'winston_auth';

function listLanIpv4Urls(port: number): string[] {
  const nets = os.networkInterfaces();
  const urls = new Set<string>();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (!net || net.family !== 'IPv4' || net.internal) continue;
      urls.add(`http://${net.address}:${port}`);
    }
  }
  return Array.from(urls).sort();
}

function buildLoopbackUrl(host: string, port: number): string {
  if (host === '0.0.0.0' || host === '::') return `http://127.0.0.1:${port}`;
  return `http://${host}:${port}`;
}

export function registerConfigApi(app: FastifyInstance, config: WinstonConfig) {
  app.get('/api/config', async () => {
    return {
      server: config.server,
      llm: {
        baseUrl: config.llm.baseUrl,
        model: config.llm.model,
        systemPrompt: config.llm.systemPrompt,
        apiKey: config.llm.apiKey ? '***' : '',
        providers: config.llm.providers.map((p) => ({
          ...p,
          apiKey: p.apiKey ? '***' : '',
        })),
      },
      agent: config.agent,
      terminal: config.terminal,
      project: config.project,
      editor: config.editor,
      quickCommands: config.quickCommands,
    };
  });

  app.get('/api/config/server-diagnostics', async (req) => {
    const token = config.server.authToken?.trim() || '';
    const hostHeader = req.headers.host || `${config.server.host}:${config.server.port}`;
    const protocolHeader = req.headers['x-forwarded-proto'];
    const protocol = Array.isArray(protocolHeader) ? protocolHeader[0] : protocolHeader || 'http';
    const origin = `${protocol}://${hostHeader}`;
    const loopbackUrl = buildLoopbackUrl(config.server.host, config.server.port);
    const lanUrls = listLanIpv4Urls(config.server.port);
    return {
      server: {
        host: config.server.host,
        port: config.server.port,
        origin,
      },
      auth: {
        enabled: token.length > 0,
        mode: token.length > 0 ? 'token' : 'loopback-only',
        cookieName: AUTH_COOKIE_NAME,
      },
      access: {
        loopbackUrl,
        lanUrls,
        bootstrapTokenParam: '?token=<SERVER_AUTH_TOKEN>',
      },
    };
  });

  app.put<{ Body: { formatOnSave?: boolean; historyEnabled?: boolean; historyMaxSnapshots?: number } }>(
    '/api/config/editor',
    async (req) => {
      const { formatOnSave, historyEnabled, historyMaxSnapshots } = req.body;
      if (formatOnSave !== undefined) config.editor.formatOnSave = formatOnSave;
      if (historyEnabled !== undefined) config.editor.historyEnabled = historyEnabled;
      if (historyMaxSnapshots !== undefined) config.editor.historyMaxSnapshots = historyMaxSnapshots;
      saveConfig(config);
      return { success: true, editor: config.editor };
    },
  );

  app.put<{ Body: { quickCommands: Array<{ name: string; cmd: string }> } }>(
    '/api/config/quickcommands',
    async (req) => {
      config.quickCommands = (req.body.quickCommands || []).filter((c) => c.name && c.cmd);
      saveConfig(config);
      return { success: true, quickCommands: config.quickCommands };
    },
  );

  app.put<{
    Body: {
      baseUrl?: string;
      model?: string;
      apiKey?: string;
      systemPrompt?: string;
      providers?: Array<{ id: string; name: string; baseUrl: string; apiKey: string; model: string }>;
    };
  }>('/api/config/llm', async (req) => {
    const { baseUrl, model, apiKey, systemPrompt, providers } = req.body;
    if (baseUrl !== undefined) config.llm.baseUrl = baseUrl;
    if (model !== undefined) config.llm.model = model;
    if (apiKey !== undefined) config.llm.apiKey = apiKey;
    if (systemPrompt !== undefined) config.llm.systemPrompt = systemPrompt;
    if (providers !== undefined) {
      // Preserve existing apiKeys for entries sent as '***'
      config.llm.providers = providers.map((p) => {
        if (p.apiKey === '***') {
          const existing = config.llm.providers.find((e) => e.id === p.id);
          return { ...p, apiKey: existing?.apiKey || '' };
        }
        return p;
      });
    }
    saveConfig(config);
    return {
      success: true,
      llm: {
        baseUrl: config.llm.baseUrl,
        model: config.llm.model,
        systemPrompt: config.llm.systemPrompt,
        apiKey: config.llm.apiKey ? '***' : '',
        providers: config.llm.providers.map((p) => ({
          ...p,
          apiKey: p.apiKey ? '***' : '',
        })),
      },
    };
  });

  app.put<{ Body: { directory?: string } }>('/api/config/project', async (req) => {
    const { directory } = req.body;
    if (directory !== undefined) {
      const resolved = directory.startsWith('~') ? directory.replace('~', os.homedir()) : directory;
      if (!fs.existsSync(resolved)) {
        return { success: false, error: 'Directory does not exist' };
      }
      config.project.directory = resolved;
    }
    saveConfig(config);
    return { success: true, project: config.project };
  });

  app.get('/api/agents', async () => {
    const agents: Array<{
      id: string;
      name: string;
      type: 'openai' | 'cli';
      available: boolean;
    }> = [];

    // Enumerate installed Ollama models
    const EMBEDDING_FAMILIES = new Set(['nomic-bert', 'bert', 'all-minilm']);
    try {
      const ollamaBase = config.llm.baseUrl.replace(/\/v1\/?$/, '');
      const resp = await fetch(`${ollamaBase}/api/tags`);
      if (resp.ok) {
        const data = (await resp.json()) as {
          models: Array<{ name: string; details?: { family?: string }; size?: number }>;
        };
        for (const model of data.models) {
          const family = model.details?.family || '';
          if (EMBEDDING_FAMILIES.has(family)) continue;
          agents.push({
            id: `ollama:${model.name}`,
            name: model.name,
            type: 'openai',
            available: true,
          });
        }
      }
    } catch {
      // Ollama not running — no models to list
    }

    // Check CLI agents
    for (const agentId of getCLIAgentIds(config.cli)) {
      const agentConfig = getCLIAgentConfig(agentId, config.cli)!;
      let available = false;
      try {
        await execFileAsync('which', [agentConfig.command]);
        available = true;
      } catch {
        // which failed — try direct fs.access
        try {
          fs.accessSync(agentConfig.command, fs.constants.X_OK);
          available = true;
        } catch {
          available = false;
        }
      }
      const name = agentId === 'claude' ? 'Claude Code' : agentId === 'cursor' ? 'Cursor Agent' : agentId;
      agents.push({ id: agentId, name, type: 'cli', available });
    }

    // Custom LLM providers from config
    for (const p of config.llm.providers) {
      agents.push({ id: `provider:${p.id}`, name: p.name, type: 'openai', available: !!p.apiKey });
    }

    return agents;
  });

  app.get('/api/state', async () => {
    const state = loadState(config.project.directory);
    return {
      selectedAgent: state.selectedAgent,
      selectedFile: state.selectedFile,
      agentMode: state.agentMode,
      openFiles: state.openFiles,
      sidebarTab: state.sidebarTab,
      activeTab: state.activeTab,
      activeTerminalTab: state.activeTerminalTab,
      chatInputDraft: state.chatInputDraft,
      theme: state.theme,
    };
  });

  app.put<{ Body: Record<string, unknown> }>('/api/state', async (req) => {
    const allowed = [
      'selectedFile',
      'openFiles',
      'sidebarTab',
      'activeTab',
      'activeTerminalTab',
      'chatInputDraft',
      'theme',
    ];
    const updates: Record<string, unknown> = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }
    await saveState(config.project.directory, updates, config);
    return { success: true };
  });

  app.get('/api/projects/recent', async () => {
    return listRecentProjects();
  });

  app.delete<{ Body: { directory: string } }>('/api/projects/recent', async (req) => {
    const { directory } = req.body;
    if (!directory) return { success: false, error: 'Missing directory' };
    const ok = removeProject(directory);
    return { success: ok };
  });

  // Chat export endpoint
  app.get<{ Params: { format: string } }>('/api/chat/export/:format', async (req, reply) => {
    const { format } = req.params;
    const state = loadState(config.project.directory);
    const agentName = state.selectedAgent || 'AI';

    if (format === 'json') {
      const data = exportToJSON(state, agentName);
      const filename = `winston-chat-${Date.now()}.json`;
      return { success: true, data, filename };
    } else if (format === 'markdown') {
      const data = exportToMarkdown(state, agentName);
      const filename = `winston-chat-${Date.now()}.md`;
      return { success: true, data, filename };
    }

    return reply.status(400).send({ success: false, error: 'Invalid format. Use json or markdown.' });
  });

  // Chat import endpoint
  app.post<{ Body: { data: unknown; mergeStrategy: string } }>('/api/chat/import', async (req, reply) => {
    const { data, mergeStrategy } = req.body;

    // Validate imported data
    const validation = validateImportJSON(data);
    if (!validation.valid) {
      return reply.status(400).send({ success: false, error: validation.error });
    }

    const importedChat = data as { messages: ChatMessage[]; artifacts?: unknown[] };
    const state = loadState(config.project.directory);

    // Apply merge strategy
    if (mergeStrategy === 'replace') {
      state.chatMessages = importedChat.messages;
      state.chatItems = importedChat.artifacts || [];
    } else if (mergeStrategy === 'append') {
      state.chatMessages.push(...importedChat.messages);
      if (importedChat.artifacts) {
        state.chatItems.push(...importedChat.artifacts);
      }
    } else if (mergeStrategy === 'prepend') {
      state.chatMessages.unshift(...importedChat.messages);
      if (importedChat.artifacts) {
        state.chatItems.unshift(...importedChat.artifacts);
      }
    } else {
      return reply.status(400).send({ success: false, error: 'Invalid merge strategy' });
    }

    await saveState(config.project.directory, state, config);
    return { success: true, imported: importedChat.messages.length };
  });
}
