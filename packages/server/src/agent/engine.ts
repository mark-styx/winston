import type { WinstonConfig } from '../config.js';
import type { ChatMessage } from '../llm/provider.js';
import { OpenAICompatibleProvider } from '../llm/openai.js';
import { agentToolDefinitions, executeTool } from './tools.js';
import { TOOLS_REQUIRING_APPROVAL, type ApprovalRequest } from './approval.js';

export interface AgentEvent {
  type: 'text' | 'tool_call' | 'tool_result' | 'tool_approval' | 'done' | 'error';
  content?: string;
  toolName?: string;
  toolArgs?: string;
  toolResult?: string;
  approvalRequest?: ApprovalRequest;
}

export type ApprovalCallback = (request: ApprovalRequest) => Promise<boolean>;

export interface ProviderOverride {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export class AgentEngine {
  private provider: OpenAICompatibleProvider;
  private maxIterations: number;
  private allowedCommands: string[];
  private approvalCallback?: ApprovalCallback;

  constructor(config: WinstonConfig, providerOverride?: ProviderOverride, approvalCallback?: ApprovalCallback) {
    const effectiveConfig = providerOverride ? { ...config, llm: { ...config.llm, ...providerOverride } } : config;
    this.provider = new OpenAICompatibleProvider(effectiveConfig);
    this.maxIterations = config.agent.maxIterations;
    this.allowedCommands = config.agent.allowedCommands;
    this.approvalCallback = approvalCallback;
  }

  async *run(messages: ChatMessage[], agentName: string = 'Agent'): AsyncIterable<AgentEvent> {
    let iterations = 0;

    while (iterations < this.maxIterations) {
      iterations++;

      let textContent = '';
      const pendingToolCalls: Array<{ id: string; name: string; arguments: string }> = [];
      let hasToolCalls = false;

      try {
        for await (const event of this.provider.chatWithTools(messages, agentToolDefinitions)) {
          if (event.type === 'text' && event.content) {
            textContent += event.content;
            yield { type: 'text', content: event.content };
          }

          if (event.type === 'tool_call' && event.toolCall) {
            hasToolCalls = true;
            yield {
              type: 'tool_call',
              toolName: event.toolCall.function.name,
              toolArgs: '',
            };
          }

          if (event.type === 'tool_call_done' && event.toolCall) {
            pendingToolCalls.push({
              id: event.toolCall.id,
              name: event.toolCall.function.name,
              arguments: event.toolCall.function.arguments,
            });
            yield {
              type: 'tool_call',
              toolName: event.toolCall.function.name,
              toolArgs: event.toolCall.function.arguments,
            };
          }
        }
      } catch (err: unknown) {
        yield { type: 'error', content: err instanceof Error ? err.message : 'LLM request failed' };
        return;
      }

      // If no tool calls, we're done
      if (!hasToolCalls || pendingToolCalls.length === 0) {
        if (textContent) {
          messages.push({ role: 'assistant', content: textContent });
        }
        yield { type: 'done' };
        return;
      }

      // Add the assistant message with tool calls
      messages.push({
        role: 'assistant',
        content: textContent || '',
        tool_calls: pendingToolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: tc.arguments },
        })),
      });

      // Execute each tool call and append results
      for (const tc of pendingToolCalls) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- executeTool requires dynamic property access
        let args: Record<string, any>;
        try {
          args = JSON.parse(tc.arguments);
        } catch {
          args = {};
        }

        // Check if this tool requires approval
        if (this.approvalCallback && TOOLS_REQUIRING_APPROVAL.has(tc.name)) {
          const approvalRequest: ApprovalRequest = {
            type: 'approval_request',
            requestId: `approval_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            agentName,
            action: `Execute ${tc.name}`,
            toolName: tc.name,
            toolArgs: args,
            timestamp: Date.now(),
          };

          // Emit approval request event
          yield {
            type: 'tool_approval',
            approvalRequest,
          };

          // Wait for approval
          const approved = await this.approvalCallback(approvalRequest);

          if (!approved) {
            const result = JSON.stringify({ error: 'Tool execution denied by user', approved: false });
            yield {
              type: 'tool_result',
              toolName: tc.name,
              toolResult: result,
            };
            messages.push({
              role: 'tool',
              content: result,
              tool_call_id: tc.id,
            });
            continue;
          }
        }

        const result = executeTool(tc.name, args, this.allowedCommands);

        yield {
          type: 'tool_result',
          toolName: tc.name,
          toolResult: result,
        };

        messages.push({
          role: 'tool',
          content: result,
          tool_call_id: tc.id,
        });
      }

      // Continue the loop — the LLM will see the tool results and decide next steps
    }

    yield { type: 'text', content: '\n\n[Agent reached maximum iterations]' };
    yield { type: 'done' };
  }
}
