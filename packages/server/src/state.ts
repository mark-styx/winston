import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { ChatMessage } from './llm/provider.js';

export interface ProjectState {
  projectDir: string;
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
}

const WINSTON_DIR = path.join(os.homedir(), '.winston');
const PROJECTS_DIR = path.join(WINSTON_DIR, 'projects');

function projectKey(dir: string): string {
  // "/Users/mark/winston" → "Users-mark-winston"
  return dir.replace(/^\//, '').replace(/\//g, '-');
}

function getStatePath(projectDir: string): string {
  return path.join(PROJECTS_DIR, projectKey(projectDir), 'state.json');
}

function defaultState(projectDir: string): ProjectState {
  return {
    projectDir,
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

const MAX_CHAT_ITEMS = 200;
const MAX_CHAT_MESSAGES = 200;

export function saveState(projectDir: string, partial: Partial<ProjectState>): void {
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

  // Cap history to prevent unbounded growth
  if (merged.chatItems.length > MAX_CHAT_ITEMS) {
    merged.chatItems = merged.chatItems.slice(-MAX_CHAT_ITEMS);
  }
  if (merged.chatMessages.length > MAX_CHAT_MESSAGES) {
    // Keep system prompt at index 0 if present
    const hasSystem = merged.chatMessages[0]?.role === 'system';
    if (hasSystem) {
      merged.chatMessages = [merged.chatMessages[0], ...merged.chatMessages.slice(-(MAX_CHAT_MESSAGES - 1))];
    } else {
      merged.chatMessages = merged.chatMessages.slice(-MAX_CHAT_MESSAGES);
    }
  }

  // Atomic write: write to tmp then rename
  const tmpPath = filePath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(merged, null, 2));
  fs.renameSync(tmpPath, filePath);
}
