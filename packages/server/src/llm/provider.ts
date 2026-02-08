export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatEvent {
  type: 'text' | 'tool_call' | 'tool_call_done' | 'done' | 'error';
  content?: string;
  toolCall?: ToolCall;
}

export interface LLMProvider {
  chat(messages: ChatMessage[], model?: string): AsyncIterable<string>;
  chatWithTools(messages: ChatMessage[], tools: ToolDefinition[], model?: string): AsyncIterable<ChatEvent>;
}
