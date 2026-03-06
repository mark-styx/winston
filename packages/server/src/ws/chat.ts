import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import type { WinstonConfig } from '../config.js';
import type { ChatMessage } from '../llm/provider.js';
import type { ApprovalRequest } from '../agent/approval.js';
import type { ProviderOverride } from '../agent/engine.js';
import { OpenAICompatibleProvider } from '../llm/openai.js';
import { AgentEngine } from '../agent/engine.js';
import { CLIProvider } from '../llm/cli.js';
import { loadState, saveState } from '../state.js';
import { handlePing } from './heartbeat.js';

const WS_PING_INTERVAL_MS = 30000;

interface ActiveStreamState {
  sessionId: string;
  startedAt: number;
  userMessage: string;
  agentId: string;
  agentMode: boolean;
  partialResponse: string;
  toolCalls: Array<{ name: string; args: string; result?: string }>;
  messageHistory: ChatMessage[];
  streamPosition: number;
}

interface ChatSession {
  messages: ChatMessage[];
  agentMode: boolean;
  // Streaming resilience
  streamBuffer: string[];
  isStreaming: boolean;
  // All connected WebSockets (multiple tabs/windows)
  sockets: Set<WebSocket>;
  // CLI agents persist across reconnects
  cliProviders: Map<string, CLIProvider>;
  activeCLIProvider: CLIProvider | null;
  // Display state in memory — survives WS drops, always up-to-date
  displayItems: unknown[];
  displaySelectedAgent: string;
  // Active stream state for interruption recovery
  activeStreamState?: ActiveStreamState;
  // Token counter for periodic saves during streaming
  streamTokenCount: number;
  // Interrupted stream from previous session
  interruptedStream?: ActiveStreamState;
  // Phase 3.4: Pending approval requests (requestId -> { resolve, reject, timeout })
  pendingApprovals: Map<
    string,
    {
      resolve: (approved: boolean) => void;
      reject: (error: Error) => void;
      timeout: ReturnType<typeof setTimeout>;
    }
  >;
}

// Sessions persist across WS reconnects, keyed by project directory
const sessions = new Map<string, ChatSession>();

/** Send a message to all connected clients. Always buffers during streaming for replay. */
function sessionSend(session: ChatSession, msg: object) {
  const json = JSON.stringify(msg);
  // Buffer during streaming so we can replay on reconnect
  if (session.isStreaming) {
    session.streamBuffer.push(json);
  }
  for (const sock of session.sockets) {
    if (sock.readyState === 1) sock.send(json);
  }
}

function isStreamInterrupted(stream: ActiveStreamState): boolean {
  // Stream is interrupted if it started >30s ago
  return stream.startedAt < Date.now() - 30000;
}

async function saveStreamState(projectDir: string, session: ChatSession, config: WinstonConfig): Promise<void> {
  if (session.activeStreamState) {
    await saveState(projectDir, { activeStream: session.activeStreamState }, config);
  }
}

export function registerChatWs(app: FastifyInstance, config: WinstonConfig) {
  app.get('/ws/chat', { websocket: true }, (socket) => {
    const projectDir = config.project.directory;

    // Get or create persistent session
    let session = sessions.get(projectDir);
    if (!session) {
      const state = loadState(projectDir);
      const messages: ChatMessage[] =
        state.chatMessages.length > 0
          ? state.chatMessages
          : config.llm.systemPrompt
            ? [{ role: 'system', content: config.llm.systemPrompt }]
            : [];

      // Check for interrupted stream from previous server run
      const interruptedStream =
        state.activeStream && isStreamInterrupted(state.activeStream) ? state.activeStream : undefined;

      session = {
        messages,
        agentMode: state.agentMode,
        streamBuffer: [],
        isStreaming: false,
        sockets: new Set(),
        cliProviders: new Map(),
        activeCLIProvider: null,
        displayItems: state.chatItems || [],
        displaySelectedAgent: state.selectedAgent || '',
        streamTokenCount: 0,
        interruptedStream,
        pendingApprovals: new Map(),
      };
      sessions.set(projectDir, session);
    }

    // Add this socket to the session (supports multiple tabs/windows)
    session.sockets.add(socket);

    // Phase 3.4: Approval callback for agent tools
    const approvalCallback = async (request: ApprovalRequest): Promise<boolean> => {
      return new Promise((resolve, reject) => {
        // Store the promise callbacks
        const timeout = setTimeout(() => {
          session!.pendingApprovals.delete(request.requestId);
          // Send timeout notification to client
          sessionSend(session!, {
            type: 'approval_timeout',
            requestId: request.requestId,
            timestamp: Date.now(),
          });
          resolve(false); // Auto-reject on timeout
        }, 30000); // 30 second timeout

        session!.pendingApprovals.set(request.requestId, { resolve, reject, timeout });

        // Send approval request to client
        sessionSend(session!, request);
      });
    };

    // Send history from session memory (always up-to-date, survives WS drops)
    if (session.displayItems.length > 0) {
      socket.send(
        JSON.stringify({
          type: 'history',
          items: session.displayItems,
          agentMode: session.agentMode,
          selectedAgent: session.displaySelectedAgent,
        }),
      );
    }

    // If there's an interrupted stream, notify the client
    if (session.interruptedStream) {
      socket.send(
        JSON.stringify({
          type: 'streaming_interrupted',
          userMessage: session.interruptedStream.userMessage,
          agentId: session.interruptedStream.agentId,
          partialResponse: session.interruptedStream.partialResponse,
        }),
      );
    }

    // If there's a stream in progress (or one completed while disconnected), replay it
    if (session.streamBuffer.length > 0) {
      socket.send(JSON.stringify({ type: 'streaming_resume' }));
      for (const msg of session.streamBuffer) {
        socket.send(msg);
      }
      // If streaming already finished, clear buffer after replay
      if (!session.isStreaming) {
        session.streamBuffer = [];
      }
    }

    // Heartbeat — detect dead connections faster
    const pingInterval = setInterval(() => {
      if (socket.readyState === 1) {
        socket.ping();
      } else {
        clearInterval(pingInterval);
      }
    }, WS_PING_INTERVAL_MS);

    socket.on('close', () => {
      clearInterval(pingInterval);
      // Remove this socket but keep session alive — streaming continues, output buffers
      session!.sockets.delete(socket);
      // Do NOT delete session, do NOT kill CLI providers
    });

    socket.on('message', async (raw: Buffer | string) => {
      try {
        const msg = JSON.parse(raw.toString());

        // Application-level heartbeat — reply immediately so the client
        // can detect silent connection deaths (common on iOS).
        if (handlePing(msg, socket)) return;

        // Phase 3.4: Handle approval response from client
        if (msg.type === 'approval_response') {
          const { requestId, approved } = msg;
          const pending = session!.pendingApprovals.get(requestId);
          if (pending) {
            clearTimeout(pending.timeout);
            session!.pendingApprovals.delete(requestId);
            pending.resolve(approved);
          }
          return;
        }

        if (msg.type === 'restart_interrupted_stream') {
          // User wants to retry the interrupted stream
          if (session!.interruptedStream) {
            const interrupted = session!.interruptedStream;
            session!.interruptedStream = undefined; // Clear it
            await saveState(projectDir, { activeStream: undefined }, config);

            // Re-send the message to trigger a new stream
            socket.send(
              JSON.stringify({
                type: 'restart_stream',
                content: interrupted.userMessage,
                agent: interrupted.agentId,
              }),
            );
          }
          return;
        }

        if (msg.type === 'discard_interrupted_stream') {
          // User wants to discard the interrupted stream
          session!.interruptedStream = undefined;
          await saveState(projectDir, { activeStream: undefined }, config);
          return;
        }

        if (msg.type === 'save_state') {
          // Update session memory (survives WS drops)
          session!.displayItems = msg.items || [];
          session!.displaySelectedAgent = msg.selectedAgent || '';
          // Clear stream buffer — client has confirmed it has the items
          if (!session!.isStreaming) {
            session!.streamBuffer = [];
          }
          await saveState(
            projectDir,
            {
              chatItems: msg.items,
              selectedAgent: msg.selectedAgent,
            },
            config,
          );
          return;
        }

        if (msg.type === 'message' && msg.content) {
          // Don't allow concurrent streaming
          if (session!.isStreaming) return;

          let content = msg.content as string;
          const selectedAgent = msg.agent as string | undefined;
          let useAgent = session!.agentMode;

          if (content.startsWith('/agent ')) {
            content = content.slice(7);
            useAgent = true;
          }

          const ollamaModel = selectedAgent?.startsWith('ollama:') ? selectedAgent.slice('ollama:'.length) : undefined;

          // Resolve custom provider config (if selected)
          const providerOverride: ProviderOverride | undefined = selectedAgent?.startsWith('provider:')
            ? (() => {
                const p = config.llm.providers.find((p) => p.id === selectedAgent!.slice('provider:'.length));
                return p ? { baseUrl: p.baseUrl, apiKey: p.apiKey, model: p.model } : undefined;
              })()
            : undefined;

          // Begin streaming — buffer all output for replay resilience
          session!.isStreaming = true;
          session!.streamBuffer = [];
          session!.streamTokenCount = 0;

          // Initialize stream state for interruption recovery
          session!.activeStreamState = {
            sessionId: projectDir,
            startedAt: Date.now(),
            userMessage: content,
            agentId: selectedAgent || 'default',
            agentMode: useAgent,
            partialResponse: '',
            toolCalls: [],
            messageHistory: [...session!.messages],
            streamPosition: 0,
          };

          // CLI agents (claude, cursor)
          if (selectedAgent === 'claude' || selectedAgent === 'cursor') {
            session!.messages.push({ role: 'user', content });

            if (!session!.cliProviders.has(selectedAgent)) {
              session!.cliProviders.set(selectedAgent, new CLIProvider(config.cli));
            }
            const cliProvider = session!.cliProviders.get(selectedAgent)!;
            session!.activeCLIProvider = cliProvider;

            let cliContent = content;
            if (!cliProvider.hasSession) {
              const history = session!.messages.filter((m) => m.role !== 'system').slice(0, -1);
              if (history.length > 0) {
                const contextLines = history
                  .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
                  .join('\n\n');
                cliContent = `Here is the conversation so far with a different model. Continue from where it left off.\n\n${contextLines}\n\nUser: ${content}`;
              }
            }

            let cliAssistantContent = '';
            try {
              for await (const event of cliProvider.chat(selectedAgent, cliContent, config.project.directory)) {
                switch (event.type) {
                  case 'text':
                    cliAssistantContent += event.content || '';
                    sessionSend(session!, { type: 'token', content: event.content });

                    // Track tokens for periodic state saving
                    session!.streamTokenCount++;
                    if (session!.activeStreamState) {
                      session!.activeStreamState.partialResponse = cliAssistantContent;
                      session!.activeStreamState.streamPosition = session!.streamTokenCount;
                    }
                    // Save every 10 tokens
                    if (session!.streamTokenCount % 10 === 0) {
                      await saveStreamState(projectDir, session!, config);
                    }
                    break;
                  case 'tool_call':
                    sessionSend(session!, { type: 'tool_call', name: event.toolName, args: event.toolArgs });
                    // Track tool call
                    if (session!.activeStreamState) {
                      session!.activeStreamState.toolCalls.push({
                        name: event.toolName || '',
                        args: event.toolArgs || '',
                      });
                      await saveStreamState(projectDir, session!, config);
                    }
                    break;
                  case 'tool_result':
                    sessionSend(session!, { type: 'tool_result', name: event.toolName, result: event.toolResult });
                    // Update tool call result
                    if (session!.activeStreamState) {
                      const toolCall = session!.activeStreamState.toolCalls.find((t) => t.name === event.toolName);
                      if (toolCall) toolCall.result = event.toolResult || '';
                      await saveStreamState(projectDir, session!, config);
                    }
                    break;
                  case 'error':
                    sessionSend(session!, { type: 'error', content: event.content });
                    break;
                }
              }
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : 'CLI agent error';
              const hint = msg.includes('ENOENT')
                ? ' — is the CLI installed and in PATH?'
                : msg.includes('ECONNREFUSED')
                  ? ' — is the service running?'
                  : '';
              sessionSend(session!, { type: 'error', content: `${selectedAgent} error: ${msg}${hint}` });
            } finally {
              session!.activeCLIProvider = null;
            }

            if (cliAssistantContent) {
              session!.messages.push({ role: 'assistant', content: cliAssistantContent });
            }

            // Clear stream state on successful completion
            session!.activeStreamState = undefined;

            await saveState(
              projectDir,
              {
                chatMessages: session!.messages,
                agentMode: session!.agentMode,
                activeStream: undefined, // Clear from disk
              },
              config,
            );

            // Send done BEFORE clearing isStreaming so it gets buffered
            sessionSend(session!, { type: 'done' });
            session!.isStreaming = false;
            return;
          }

          // OpenAI-compatible path (ollama or default)
          session!.messages.push({ role: 'user', content });

          if (useAgent) {
            // Agent mode — tool-calling loop
            const activeAgentEngine = providerOverride
              ? new AgentEngine(config, providerOverride, approvalCallback)
              : new AgentEngine(config, undefined, approvalCallback);
            try {
              for await (const event of activeAgentEngine.run(session!.messages, selectedAgent || 'Agent')) {
                switch (event.type) {
                  case 'text':
                    sessionSend(session!, { type: 'token', content: event.content });

                    // Track tokens for periodic state saving
                    session!.streamTokenCount++;
                    if (session!.activeStreamState) {
                      session!.activeStreamState.partialResponse += event.content || '';
                      session!.activeStreamState.streamPosition = session!.streamTokenCount;
                    }
                    // Save every 10 tokens
                    if (session!.streamTokenCount % 10 === 0) {
                      await saveStreamState(projectDir, session!, config);
                    }
                    break;
                  case 'tool_call':
                    sessionSend(session!, { type: 'tool_call', name: event.toolName, args: event.toolArgs });
                    // Track tool call
                    if (session!.activeStreamState) {
                      session!.activeStreamState.toolCalls.push({
                        name: event.toolName || '',
                        args: event.toolArgs || '',
                      });
                      await saveStreamState(projectDir, session!, config);
                    }
                    break;
                  case 'tool_approval':
                    // Send approval request to client
                    if (event.approvalRequest) {
                      sessionSend(session!, event.approvalRequest);
                    }
                    break;
                  case 'tool_result':
                    sessionSend(session!, { type: 'tool_result', name: event.toolName, result: event.toolResult });
                    // Broadcast file diff when agent writes a file
                    if (event.toolName === 'write_file' && event.toolResult) {
                      try {
                        const parsed = JSON.parse(event.toolResult);
                        if (parsed.success && parsed.path) {
                          sessionSend(session!, {
                            type: 'agent_file_written',
                            path: parsed.path,
                            oldContent: parsed.oldContent || '',
                            newContent: parsed.newContent || '',
                          });
                        }
                      } catch {
                        // Not JSON — ignore
                      }
                    }
                    // Update tool call result
                    if (session!.activeStreamState) {
                      const toolCall = session!.activeStreamState.toolCalls.find((t) => t.name === event.toolName);
                      if (toolCall) toolCall.result = event.toolResult || '';
                      await saveStreamState(projectDir, session!, config);
                    }
                    break;
                  case 'error':
                    sessionSend(session!, { type: 'error', content: event.content });
                    break;
                  case 'done':
                    // AgentEngine yields done — we handle it below
                    break;
                }
              }
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : 'Agent error';
              const hint = msg.includes('ECONNREFUSED')
                ? ' — is the LLM server running?'
                : msg.includes('401')
                  ? ' — check your API key'
                  : msg.includes('404')
                    ? ' — model not found, check config'
                    : '';
              sessionSend(session!, { type: 'error', content: `Agent error: ${msg}${hint}` });
            }
          } else {
            // Simple chat mode — stream tokens
            const baseProvider = new OpenAICompatibleProvider(config);
            const activeProvider = providerOverride
              ? new OpenAICompatibleProvider({ ...config, llm: { ...config.llm, ...providerOverride } })
              : baseProvider;
            const chatModel = providerOverride ? undefined : ollamaModel;
            let assistantContent = '';
            try {
              for await (const token of activeProvider.chat(session!.messages, chatModel)) {
                assistantContent += token;
                sessionSend(session!, { type: 'token', content: token });

                // Track tokens for periodic state saving
                session!.streamTokenCount++;
                if (session!.activeStreamState) {
                  session!.activeStreamState.partialResponse = assistantContent;
                  session!.activeStreamState.streamPosition = session!.streamTokenCount;
                }
                // Save every 10 tokens
                if (session!.streamTokenCount % 10 === 0) {
                  await saveStreamState(projectDir, session!, config);
                }
              }
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : 'LLM request failed';
              const hint = msg.includes('ECONNREFUSED')
                ? ' — is the LLM server running? Check Settings > Base URL'
                : msg.includes('401') || msg.includes('Unauthorized')
                  ? ' — invalid API key, check Settings'
                  : msg.includes('404')
                    ? ' — model not found, check Settings > Model'
                    : msg.includes('429')
                      ? ' — rate limited, try again shortly'
                      : msg.includes('timeout') || msg.includes('ETIMEDOUT')
                        ? ' — request timed out, try again'
                        : '';
              sessionSend(session!, { type: 'error', content: `LLM error: ${msg}${hint}` });
            }

            if (assistantContent) {
              session!.messages.push({ role: 'assistant', content: assistantContent });
            }
          }

          // Clear stream state on successful completion
          session!.activeStreamState = undefined;

          await saveState(
            projectDir,
            {
              chatMessages: session!.messages,
              agentMode: session!.agentMode,
              activeStream: undefined, // Clear from disk
            },
            config,
          );

          sessionSend(session!, { type: 'done' });
          session!.isStreaming = false;
        }

        if (msg.type === 'toggle_agent') {
          session!.agentMode = !session!.agentMode;
          await saveState(projectDir, { agentMode: session!.agentMode }, config);
          for (const sock of session!.sockets) {
            if (sock.readyState === 1) {
              sock.send(JSON.stringify({ type: 'agent_mode', enabled: session!.agentMode }));
            }
          }
        }

        if (msg.type === 'clear_display') {
          await saveState(projectDir, { chatItems: [] }, config);
          for (const sock of session!.sockets) {
            if (sock.readyState === 1) {
              sock.send(JSON.stringify({ type: 'display_cleared' }));
            }
          }
        }

        if (msg.type === 'sync_ui') {
          // Cross-device UI state sync — save and broadcast to OTHER clients
          const uiFields = [
            'selectedFile',
            'openFiles',
            'sidebarTab',
            'activeTab',
            'activeTerminalTab',
            'chatInputDraft',
            'theme',
          ];
          const updates: Record<string, unknown> = {};
          for (const key of uiFields) {
            if (msg[key] !== undefined) updates[key] = msg[key];
          }
          if (Object.keys(updates).length > 0) {
            await saveState(projectDir, updates, config);
            // Broadcast to all OTHER sockets
            const broadcast = JSON.stringify({ type: 'ui_sync', ...updates });
            for (const sock of session!.sockets) {
              if (sock !== socket && sock.readyState === 1) {
                sock.send(broadcast);
              }
            }
          }
          return;
        }

        if (msg.type === 'clear') {
          session!.messages.length = 0;
          if (config.llm.systemPrompt) {
            session!.messages.push({ role: 'system', content: config.llm.systemPrompt });
          }
          session!.cliProviders.clear();
          session!.streamBuffer = [];
          session!.isStreaming = false;
          await saveState(
            projectDir,
            {
              chatMessages: [],
              chatItems: [],
              agentMode: session!.agentMode,
            },
            config,
          );
          for (const sock of session!.sockets) {
            if (sock.readyState === 1) {
              sock.send(JSON.stringify({ type: 'cleared' }));
            }
          }
        }
      } catch (err) {
        // SyntaxError = malformed JSON, expected for binary/invalid messages
        if (!(err instanceof SyntaxError)) {
          console.error('Chat WS message handler error:', err);
        }
      }
    });
  });
}
