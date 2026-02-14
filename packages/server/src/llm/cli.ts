import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';

export interface CLIAgentConfig {
  command: string;
  args: string[];
}

export interface CLIEvent {
  type: 'text' | 'tool_call' | 'tool_result' | 'error';
  content?: string;
  toolName?: string;
  toolArgs?: string;
  toolResult?: string;
}

export interface CLIPathConfig {
  claudePath?: string;
  cursorPath?: string;
}

function buildAgentConfigs(config?: CLIPathConfig): Record<string, CLIAgentConfig> {
  return {
    claude: {
      command: config?.claudePath || 'claude',
      args: ['-p', '--output-format', 'stream-json', '--verbose'],
    },
    cursor: {
      command: config?.cursorPath || 'cursor',
      args: ['agent', '-p', '--output-format', 'stream-json'],
    },
  };
}

export function getCLIAgentConfig(agentId: string, config?: CLIPathConfig): CLIAgentConfig | undefined {
  return buildAgentConfigs(config)[agentId];
}

export function getCLIAgentIds(config?: CLIPathConfig): string[] {
  return Object.keys(buildAgentConfigs(config));
}

export class CLIProvider {
  private process: ChildProcess | null = null;
  private sessionId: string | null = null;
  private pathConfig: CLIPathConfig;

  constructor(pathConfig?: CLIPathConfig) {
    this.pathConfig = pathConfig || {};
  }

  get hasSession(): boolean {
    return this.sessionId !== null;
  }

  async *chat(agentId: string, message: string, cwd: string): AsyncIterable<CLIEvent> {
    const agentConfig = buildAgentConfigs(this.pathConfig)[agentId];
    if (!agentConfig) {
      throw new Error(`Unknown CLI agent: ${agentId}`);
    }

    const args = [...agentConfig.args];

    // Use --resume for follow-up messages, --session-id for first message
    if (agentId === 'claude') {
      if (this.sessionId) {
        args.push('--resume', this.sessionId);
      } else {
        this.sessionId = randomUUID();
        args.push('--session-id', this.sessionId);
      }
    }

    args.push(message);
    const child = spawn(agentConfig.command, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    this.process = child;

    // Collect stderr and yield it as error events
    let stderrBuf = '';
    child.stderr!.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
    });

    // Track cumulative text already yielded (CLIs send full text in each assistant message)
    let lastTextLength = 0;
    // Track the assistant message id so we can reset lastTextLength on new turns
    let lastMessageId: string | null = null;
    // Track tool_use blocks we've already seen (by id) so we don't re-emit
    const seenToolUseIds = new Set<string>();

    const rl = createInterface({ input: child.stdout! });

    try {
      for await (const line of rl) {
        if (!line.trim()) continue;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- NDJSON protocol requires dynamic shape
        let parsed: any;
        try {
          parsed = JSON.parse(line);
        } catch {
          // Non-JSON stdout line — forward as text
          yield { type: 'text', content: line + '\n' };
          continue;
        }

        // Both claude and cursor use the same NDJSON schema
        if (parsed.type === 'assistant' && parsed.message?.content) {
          // Reset text tracking when a new assistant turn begins
          const msgId = parsed.message.id;
          if (msgId && msgId !== lastMessageId) {
            lastMessageId = msgId;
            lastTextLength = 0;
          }

          for (const block of parsed.message.content) {
            if (block.type === 'text' && block.text) {
              const fullText = block.text as string;
              if (fullText.length > lastTextLength) {
                yield { type: 'text', content: fullText.slice(lastTextLength) };
                lastTextLength = fullText.length;
              }
            }
            if (block.type === 'tool_use' && block.id && !seenToolUseIds.has(block.id)) {
              seenToolUseIds.add(block.id);
              yield {
                type: 'tool_call',
                toolName: block.name || 'tool',
                toolArgs: typeof block.input === 'string' ? block.input : JSON.stringify(block.input ?? {}),
              };
            }
            if (block.type === 'tool_result') {
              const resultText =
                typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? '');
              yield {
                type: 'tool_result',
                toolName: block.tool_use_id || '',
                toolResult: resultText,
              };
            }
          }
        }

        if (parsed.type === 'result') {
          // Final result — yield any remaining text
          if (typeof parsed.result === 'string' && parsed.result.length > lastTextLength) {
            yield { type: 'text', content: parsed.result.slice(lastTextLength) };
          }
          break;
        }
      }
    } finally {
      this.kill();
    }

    // Wait for process to exit
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null) {
        resolve();
      } else {
        child.on('close', () => resolve());
      }
    });

    // Yield any collected stderr
    if (stderrBuf.trim()) {
      yield { type: 'error', content: stderrBuf.trim() };
    }
  }

  kill() {
    if (this.process && this.process.exitCode === null) {
      this.process.kill('SIGTERM');
      this.process = null;
    }
  }
}
