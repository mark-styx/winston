import type { FastifyInstance } from 'fastify';
import type { WinstonConfig } from '../config.js';
import type { ChatMessage } from '../llm/provider.js';
import { OpenAICompatibleProvider } from '../llm/openai.js';
import { AgentEngine } from '../agent/engine.js';
import { CLIProvider } from '../llm/cli.js';
import { loadState, saveState } from '../state.js';

interface ChatSession {
  messages: ChatMessage[];
  agentMode: boolean;
}

export function registerChatWs(app: FastifyInstance, config: WinstonConfig) {
  const provider = new OpenAICompatibleProvider(config);
  const agentEngine = new AgentEngine(config);
  const sessions = new Map<string, ChatSession>();

  app.get('/ws/chat', { websocket: true }, (socket, req) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const sessionId = url.searchParams.get('session') || 'default';

    // Always load fresh state from the current project directory
    const projectDir = config.project.directory;
    const state = loadState(projectDir);

    const messages: ChatMessage[] = state.chatMessages.length > 0
      ? state.chatMessages
      : config.llm.systemPrompt
        ? [{ role: 'system', content: config.llm.systemPrompt }]
        : [];

    sessions.set(sessionId, { messages, agentMode: state.agentMode });

    // Send history to client
    if (state.chatItems.length > 0) {
      socket.send(JSON.stringify({
        type: 'history',
        items: state.chatItems,
        agentMode: state.agentMode,
        selectedAgent: state.selectedAgent,
      }));
    }

    const session = sessions.get(sessionId)!;
    let activeCLIProvider: CLIProvider | null = null;
    // Persistent CLI provider per WS connection for session continuity
    const cliProviders = new Map<string, CLIProvider>();

    socket.on('close', () => {
      sessions.delete(sessionId);
      if (activeCLIProvider) {
        activeCLIProvider.kill();
        activeCLIProvider = null;
      }
    });

    socket.on('message', async (raw: Buffer | string) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === 'save_state') {
          saveState(projectDir, {
            chatItems: msg.items,
            selectedAgent: msg.selectedAgent,
          });
          return;
        }

        if (msg.type === 'message' && msg.content) {
          let content = msg.content as string;
          const selectedAgent = msg.agent as string | undefined;
          let useAgent = session.agentMode;

          // /agent prefix triggers agent mode for this message
          if (content.startsWith('/agent ')) {
            content = content.slice(7);
            useAgent = true;
          }

          // Resolve Ollama model name from agent id (e.g. "ollama:qwen2.5-coder:7b")
          const ollamaModel = selectedAgent?.startsWith('ollama:')
            ? selectedAgent.slice('ollama:'.length)
            : undefined;

          // CLI agents (claude, cursor) — spawn CLI process
          if (selectedAgent === 'claude' || selectedAgent === 'cursor') {
            // Track user message in shared history
            session.messages.push({ role: 'user', content });

            if (!cliProviders.has(selectedAgent)) {
              cliProviders.set(selectedAgent, new CLIProvider());
            }
            const cliProvider = cliProviders.get(selectedAgent)!;
            activeCLIProvider = cliProvider;

            // Inject prior conversation context for the CLI agent's first message
            // (subsequent messages use --resume so they already have context)
            let cliContent = content;
            if (!cliProvider.hasSession) {
              const history = session.messages.filter(m => m.role !== 'system').slice(0, -1); // exclude current msg
              if (history.length > 0) {
                const contextLines = history.map(m =>
                  `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`
                ).join('\n\n');
                cliContent = `Here is the conversation so far with a different model. Continue from where it left off.\n\n${contextLines}\n\nUser: ${content}`;
              }
            }

            let cliAssistantContent = '';
            try {
              for await (const event of cliProvider.chat(selectedAgent, cliContent, config.project.directory)) {
                if (socket.readyState !== 1) break;

                switch (event.type) {
                  case 'text':
                    cliAssistantContent += event.content || '';
                    socket.send(JSON.stringify({ type: 'token', content: event.content }));
                    break;
                  case 'tool_call':
                    socket.send(JSON.stringify({
                      type: 'tool_call',
                      name: event.toolName,
                      args: event.toolArgs,
                    }));
                    break;
                  case 'tool_result':
                    socket.send(JSON.stringify({
                      type: 'tool_result',
                      name: event.toolName,
                      result: event.toolResult,
                    }));
                    break;
                  case 'error':
                    socket.send(JSON.stringify({ type: 'error', content: event.content }));
                    break;
                }
              }
            } catch (err: any) {
              if (socket.readyState === 1) {
                socket.send(JSON.stringify({ type: 'error', content: err?.message || 'CLI agent error' }));
              }
              return;
            } finally {
              activeCLIProvider = null;
            }

            // Track assistant response in shared history
            if (cliAssistantContent) {
              session.messages.push({ role: 'assistant', content: cliAssistantContent });
            }

            // Save chat messages after CLI exchange
            saveState(projectDir, {
              chatMessages: session.messages,
              agentMode: session.agentMode,
            });

            if (socket.readyState === 1) {
              socket.send(JSON.stringify({ type: 'done' }));
            }
            return;
          }

          // OpenAI-compatible path (ollama or default)
          session.messages.push({ role: 'user', content });

          if (useAgent) {
            // Agent mode — tool-calling loop
            try {
              for await (const event of agentEngine.run(session.messages)) {
                if (socket.readyState !== 1) break;

                switch (event.type) {
                  case 'text':
                    socket.send(JSON.stringify({ type: 'token', content: event.content }));
                    break;
                  case 'tool_call':
                    socket.send(JSON.stringify({
                      type: 'tool_call',
                      name: event.toolName,
                      args: event.toolArgs,
                    }));
                    break;
                  case 'tool_result':
                    socket.send(JSON.stringify({
                      type: 'tool_result',
                      name: event.toolName,
                      result: event.toolResult,
                    }));
                    break;
                  case 'error':
                    socket.send(JSON.stringify({ type: 'error', content: event.content }));
                    break;
                  case 'done':
                    socket.send(JSON.stringify({ type: 'done' }));
                    break;
                }
              }
            } catch (err: any) {
              if (socket.readyState === 1) {
                socket.send(JSON.stringify({ type: 'error', content: err?.message || 'Agent error' }));
              }
            }
          } else {
            // Simple chat mode — stream tokens
            let assistantContent = '';

            try {
              for await (const token of provider.chat(session.messages, ollamaModel)) {
                assistantContent += token;
                if (socket.readyState === 1) {
                  socket.send(JSON.stringify({ type: 'token', content: token }));
                }
              }
            } catch (err: any) {
              if (socket.readyState === 1) {
                socket.send(JSON.stringify({ type: 'error', content: err?.message || 'LLM request failed' }));
              }
              return;
            }

            session.messages.push({ role: 'assistant', content: assistantContent });

            if (socket.readyState === 1) {
              socket.send(JSON.stringify({ type: 'done' }));
            }
          }

          // Save chat messages after each exchange
          saveState(projectDir, {
            chatMessages: session.messages,
            agentMode: session.agentMode,
          });
        }

        if (msg.type === 'toggle_agent') {
          session.agentMode = !session.agentMode;
          saveState(projectDir, { agentMode: session.agentMode });
          if (socket.readyState === 1) {
            socket.send(JSON.stringify({ type: 'agent_mode', enabled: session.agentMode }));
          }
        }

        if (msg.type === 'clear_display') {
          // Clear displayed messages but keep context/history intact
          saveState(projectDir, {
            chatItems: [],
          });
          if (socket.readyState === 1) {
            socket.send(JSON.stringify({ type: 'display_cleared' }));
          }
        }

        if (msg.type === 'clear') {
          session.messages.length = 0;
          if (config.llm.systemPrompt) {
            session.messages.push({ role: 'system', content: config.llm.systemPrompt });
          }
          // Reset CLI providers so next message starts a fresh session
          cliProviders.clear();
          // Clear persisted state
          saveState(projectDir, {
            chatMessages: [],
            chatItems: [],
            agentMode: session.agentMode,
          });
          if (socket.readyState === 1) {
            socket.send(JSON.stringify({ type: 'cleared' }));
          }
        }
      } catch {
        // Ignore invalid messages
      }
    });
  });
}
