import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { ChatMessage } from './llm/provider.js';
import type { WinstonConfig } from './config.js';
import { archiveChat } from './chat/archive.js';

export interface ProjectState {
  projectDir: string;
  stateVersion: number; // Incremented on every save for version tracking
  chatMessages: ChatMessage[];
  chatItems: unknown[];
  agentMode: boolean;
  selectedAgent: string;
  selectedFile: string | null;
  terminalTabs: { id: string; name: string }[];
  // UI state for cross-device sync
  openFiles: string[];
  sidebarTab: string;
  activeTab: string;
  activeTerminalTab: string;
  chatInputDraft: string;
  theme: string;
  // Terminal session persistence
  terminalSessions?: {
    [sessionId: string]: {
      scrollback: string;
      cwd: string;
      lastActivity: number;
    };
  };
  // Active streaming state for recovery
  activeStream?: {
    sessionId: string;
    startedAt: number;
    userMessage: string;
    agentId: string;
    agentMode: boolean;
    partialResponse: string;
    toolCalls: Array<{ name: string; args: string; result?: string }>;
    messageHistory: ChatMessage[];
    streamPosition: number;
  };
}

const WINSTON_DIR = path.join(os.homedir(), '.winston');
const PROJECTS_DIR = path.join(WINSTON_DIR, 'projects');

export function projectKey(dir: string): string {
  // "/Users/mark/winston" → "Users-mark-winston"
  return dir.replace(/^\//, '').replace(/\//g, '-');
}

function getStatePath(projectDir: string): string {
  return path.join(PROJECTS_DIR, projectKey(projectDir), 'state.json');
}

function defaultState(projectDir: string): ProjectState {
  return {
    projectDir,
    stateVersion: 0,
    chatMessages: [],
    chatItems: [],
    agentMode: false,
    selectedAgent: '',
    selectedFile: null,
    terminalTabs: [],
    openFiles: [],
    sidebarTab: 'files',
    activeTab: 'terminal',
    activeTerminalTab: '',
    chatInputDraft: '',
    theme: '',
  };
}

export function listRecentProjects(): Array<{ directory: string; lastAccessed: number }> {
  try {
    if (!fs.existsSync(PROJECTS_DIR)) return [];
    const dirs = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true });
    const projects: Array<{ directory: string; lastAccessed: number }> = [];
    for (const entry of dirs) {
      if (!entry.isDirectory()) continue;
      const statePath = path.join(PROJECTS_DIR, entry.name, 'state.json');
      try {
        const raw = fs.readFileSync(statePath, 'utf-8');
        const state = JSON.parse(raw);
        const stat = fs.statSync(statePath);
        if (state.projectDir) {
          projects.push({ directory: state.projectDir, lastAccessed: stat.mtimeMs });
        }
      } catch {
        // Skip corrupted state files
      }
    }
    projects.sort((a, b) => b.lastAccessed - a.lastAccessed);
    return projects;
  } catch {
    return [];
  }
}

export function removeProject(projectDir: string): boolean {
  const dir = path.join(PROJECTS_DIR, projectKey(projectDir));
  try {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true });
    }
    return true;
  } catch {
    return false;
  }
}

export function loadState(projectDir: string): ProjectState {
  const filePath = getStatePath(projectDir);
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return { ...defaultState(projectDir), ...parsed, projectDir };
  } catch {
    return defaultState(projectDir);
  }
}

export async function saveState(
  projectDir: string,
  partial: Partial<ProjectState>,
  config?: WinstonConfig,
): Promise<void> {
  const filePath = getStatePath(projectDir);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  let existing: ProjectState;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    existing = { ...defaultState(projectDir), ...JSON.parse(raw) };
  } catch {
    existing = defaultState(projectDir);
  }

  const merged = { ...existing, ...partial, projectDir };

  // Increment state version for change tracking
  merged.stateVersion = (merged.stateVersion || 0) + 1;

  // Auto-archive and cap history when config is provided
  if (config) {
    const { maxMessages, maxDisplayItems, archiveThreshold } = config.chat;

    // Archive if exceeding threshold
    if (merged.chatMessages.length > archiveThreshold) {
      try {
        await archiveChat(projectDir, merged, config);
        // Trim to maxMessages after archiving
        const firstMsg = merged.chatMessages[0];
        if (firstMsg?.role === 'system') {
          merged.chatMessages = [firstMsg, ...merged.chatMessages.slice(-(maxMessages - 1))];
        } else {
          merged.chatMessages = merged.chatMessages.slice(-maxMessages);
        }
        merged.chatItems = merged.chatItems.slice(-maxDisplayItems);
      } catch (err) {
        console.error('Failed to archive chat:', err);
      }
    }

    // Cap history to prevent unbounded growth (even if not archiving)
    if (merged.chatItems.length > maxDisplayItems) {
      merged.chatItems = merged.chatItems.slice(-maxDisplayItems);
    }
    if (merged.chatMessages.length > maxMessages) {
      // Keep system prompt at index 0 if present
      const firstMsg = merged.chatMessages[0];
      if (firstMsg?.role === 'system') {
        merged.chatMessages = [firstMsg, ...merged.chatMessages.slice(-(maxMessages - 1))];
      } else {
        merged.chatMessages = merged.chatMessages.slice(-maxMessages);
      }
    }
  } else {
    // Fallback to hard-coded limits when config not provided (backward compatibility)
    const MAX_ITEMS = 500;
    const MAX_MESSAGES = 500;
    if (merged.chatItems.length > MAX_ITEMS) {
      merged.chatItems = merged.chatItems.slice(-MAX_ITEMS);
    }
    if (merged.chatMessages.length > MAX_MESSAGES) {
      const firstMsg = merged.chatMessages[0];
      if (firstMsg?.role === 'system') {
        merged.chatMessages = [firstMsg, ...merged.chatMessages.slice(-(MAX_MESSAGES - 1))];
      } else {
        merged.chatMessages = merged.chatMessages.slice(-MAX_MESSAGES);
      }
    }
  }

  // Clean up terminal sessions older than 7 days
  if (merged.terminalSessions) {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const [id, data] of Object.entries(merged.terminalSessions)) {
      if (data.lastActivity < sevenDaysAgo) {
        delete merged.terminalSessions[id];
      }
    }
  }

  // Atomic write: write to tmp then rename
  const tmpPath = filePath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(merged, null, 2));
  fs.renameSync(tmpPath, filePath);
}
