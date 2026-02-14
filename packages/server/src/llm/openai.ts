import OpenAI from 'openai';
import type { WinstonConfig } from '../config.js';
import type { ChatMessage, ChatEvent, LLMProvider, ToolDefinition, ToolCall } from './provider.js';

export class OpenAICompatibleProvider implements LLMProvider {
  private config: WinstonConfig;

  constructor(config: WinstonConfig) {
    this.config = config;
  }

  private getClient(): OpenAI {
    return new OpenAI({
      baseURL: this.config.llm.baseUrl,
      apiKey: this.config.llm.apiKey || 'not-needed',
    });
  }

  async *chat(messages: ChatMessage[], model?: string): AsyncIterable<string> {
    const stream = await this.getClient().chat.completions.create({
      model: model || this.config.llm.model,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- OpenAI SDK type bridge
      messages: messages as any,
      stream: true,
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        yield content;
      }
    }
  }

  async *chatWithTools(messages: ChatMessage[], tools: ToolDefinition[], model?: string): AsyncIterable<ChatEvent> {
    const stream = await this.getClient().chat.completions.create({
      model: model || this.config.llm.model,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- OpenAI SDK type bridge
      messages: messages as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- OpenAI SDK type bridge
      tools: tools as any,
      stream: true,
    });

    let currentToolCall: Partial<ToolCall> | null = null;
    let argBuffer = '';

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta;

      if (delta?.content) {
        yield { type: 'text', content: delta.content };
      }

      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          if (tc.id) {
            // New tool call starting
            if (currentToolCall?.id) {
              // Finish previous tool call
              yield {
                type: 'tool_call_done',
                toolCall: {
                  id: currentToolCall.id,
                  type: 'function',
                  function: {
                    name: currentToolCall.function!.name,
                    arguments: argBuffer,
                  },
                },
              };
            }
            currentToolCall = {
              id: tc.id,
              type: 'function',
              function: { name: tc.function?.name || '', arguments: '' },
            };
            argBuffer = tc.function?.arguments || '';
            yield {
              type: 'tool_call',
              toolCall: {
                id: tc.id,
                type: 'function',
                function: { name: tc.function?.name || '', arguments: '' },
              },
            };
          } else if (tc.function?.arguments) {
            argBuffer += tc.function.arguments;
          }
        }
      }

      if (chunk.choices[0]?.finish_reason) {
        if (currentToolCall?.id) {
          yield {
            type: 'tool_call_done',
            toolCall: {
              id: currentToolCall.id,
              type: 'function',
              function: {
                name: currentToolCall.function!.name,
                arguments: argBuffer,
              },
            },
          };
        }
        yield { type: 'done' };
      }
    }
  }
}
