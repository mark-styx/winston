import type { ProjectState } from '../state.js';
import type { ChatMessage } from '../llm/provider.js';

export interface ExportedChat {
  version: string;
  exportedAt: number;
  projectDir: string;
  agentName: string;
  messages: ChatMessage[];
  artifacts: unknown[];
}

/**
 * Export chat to JSON format (machine-readable).
 */
export function exportToJSON(state: ProjectState, agentName = 'AI'): ExportedChat {
  return {
    version: '1.0',
    exportedAt: Date.now(),
    projectDir: state.projectDir,
    agentName,
    messages: state.chatMessages,
    artifacts: state.chatItems,
  };
}

/**
 * Export chat to Markdown format (human-readable).
 */
export function exportToMarkdown(state: ProjectState, agentName = 'AI'): string {
  const date = new Date().toISOString().split('T')[0];
  const time = new Date().toLocaleTimeString();

  let md = `# Winston Chat Export\n\n`;
  md += `**Project:** ${state.projectDir}\n`;
  md += `**Agent:** ${agentName}\n`;
  md += `**Exported:** ${date} ${time}\n\n`;
  md += `---\n\n`;

  for (const msg of state.chatMessages) {
    if (msg.role === 'system') continue; // Skip system prompts

    const role = msg.role === 'user' ? '### You' : `### ${agentName}`;
    md += `${role}\n\n`;

    // Handle different content types
    if (typeof msg.content === 'string') {
      md += `${msg.content}\n\n`;
    } else if (Array.isArray(msg.content as unknown)) {
      // Handle multi-part messages
      for (const part of msg.content as unknown[]) {
        if (typeof part === 'string') {
          md += `${part}\n\n`;
        } else if (part && typeof part === 'object' && 'type' in part) {
          if (part.type === 'text' && 'text' in part) {
            md += `${part.text}\n\n`;
          } else if (part.type === 'tool_use') {
            md += `\`\`\`json\n${JSON.stringify(part, null, 2)}\n\`\`\`\n\n`;
          }
        }
      }
    }
  }

  return md;
}

/**
 * Validate imported JSON chat data.
 */
export function validateImportJSON(data: unknown): {
  valid: boolean;
  error?: string;
} {
  if (!data || typeof data !== 'object') {
    return { valid: false, error: 'Invalid JSON: not an object' };
  }

  const obj = data as Record<string, unknown>;

  if (!obj.version || typeof obj.version !== 'string') {
    return { valid: false, error: 'Missing or invalid version field' };
  }

  if (!Array.isArray(obj.messages)) {
    return { valid: false, error: 'Missing or invalid messages array' };
  }

  // Basic message validation
  for (const msg of obj.messages) {
    if (!msg || typeof msg !== 'object') {
      return { valid: false, error: 'Invalid message format' };
    }
    const m = msg as Record<string, unknown>;
    if (!m.role || typeof m.role !== 'string') {
      return { valid: false, error: 'Message missing role field' };
    }
    if (!m.content) {
      return { valid: false, error: 'Message missing content field' };
    }
  }

  return { valid: true };
}
