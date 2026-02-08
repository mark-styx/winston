import { useState, useRef, useEffect, useCallback } from 'react';
import ChatMessage from './ChatMessage';

interface TextMessage {
  kind: 'text';
  role: 'user' | 'assistant' | 'error';
  content: string;
}

interface ToolCallMessage {
  kind: 'tool_call';
  name: string;
  args: string;
  result?: string;
}

type ChatItem = TextMessage | ToolCallMessage;

interface AgentInfo {
  id: string;
  name: string;
  type: 'openai' | 'cli';
  available: boolean;
}

interface ChatProps {
  projectDir?: string;
  selectedFile?: string | null;
  onApplyCode?: (code: string, language: string) => void;
  chatInputRef?: React.RefObject<HTMLTextAreaElement | null>;
  onConnectionChange?: (connected: boolean) => void;
  initialInput?: string;
}

interface PendingMessage {
  content: string;
  agent: string;
  timestamp: number;
}

export default function Chat({ projectDir, selectedFile, onApplyCode, chatInputRef, onConnectionChange, initialInput }: ChatProps) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [connected, setConnected] = useState(false);
  const [agentMode, setAgentMode] = useState(false);
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [selectedAgent, setSelectedAgent] = useState('ollama');
  const [includeFile, setIncludeFile] = useState(false);
  const [pendingQueue, setPendingQueue] = useState<PendingMessage[]>([]);
  const [hasContext, setHasContext] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const streamingContentRef = useRef('');
  const selectedAgentRef = useRef(selectedAgent);
  const itemsRef = useRef(items);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const reconnectDelayRef = useRef(1000);
  const pendingQueueRef = useRef<PendingMessage[]>([]);
  const notificationPermAsked = useRef(false);

  // Keep refs in sync
  useEffect(() => { selectedAgentRef.current = selectedAgent; }, [selectedAgent]);
  useEffect(() => { itemsRef.current = items; }, [items]);
  useEffect(() => { pendingQueueRef.current = pendingQueue; }, [pendingQueue]);
  useEffect(() => { onConnectionChange?.(connected); }, [connected, onConnectionChange]);
  useEffect(() => { if (initialInput) setInput(initialInput); }, [initialInput]);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [items, scrollToBottom]);

  // Fetch available agents, then restore selectedAgent from persisted state
  useEffect(() => {
    let stateData: any = {};
    fetch('/api/state')
      .then((r) => r.ok ? r.json() : {})
      .then((data) => { stateData = data; })
      .catch(() => {})
      .finally(() => {
        fetch('/api/agents')
          .then((r) => r.json())
          .then((data: AgentInfo[]) => {
            setAgents(data);
            if (stateData.selectedAgent && data.some((a) => a.id === stateData.selectedAgent)) {
              setSelectedAgent(stateData.selectedAgent);
            } else {
              const firstAvailable = data.find((a) => a.available);
              if (firstAvailable) setSelectedAgent(firstAvailable.id);
            }
          })
          .catch(() => {});
      });
  }, [projectDir]);

  const sendSaveState = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === 1) {
      wsRef.current.send(JSON.stringify({
        type: 'save_state',
        items: itemsRef.current,
        selectedAgent: selectedAgentRef.current,
      }));
    }
  }, []);

  useEffect(() => {
    // Clear items when project changes (history will arrive via WS)
    setItems([]);
    setAgentMode(false);

    let disposed = false;
    let initialHistoryReceived = false;

    function connect() {
      if (disposed) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/chat`);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        reconnectDelayRef.current = 1000; // Reset backoff on success
        // Flush offline message queue
        const queue = pendingQueueRef.current;
        if (queue.length > 0) {
          for (const msg of queue) {
            ws.send(JSON.stringify({ type: 'message', content: msg.content, agent: msg.agent }));
          }
          setPendingQueue([]);
        }
      };

      ws.onclose = () => {
        setConnected(false);
        setStreaming(false);
        if (!disposed) {
          // Reconnect with exponential backoff
          const delay = reconnectDelayRef.current;
          reconnectTimerRef.current = setTimeout(connect, delay);
          reconnectDelayRef.current = Math.min(delay * 2, 30000);
        }
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);

        if (msg.type === 'history') {
          // Only replace items on the first connect — on reconnect, local state is more current
          if (!initialHistoryReceived) {
            initialHistoryReceived = true;
            setItems(msg.items || []);
            if (msg.items?.length > 0) setHasContext(true);
          }
          // Always sync agent settings
          setAgentMode(msg.agentMode || false);
          if (msg.selectedAgent) {
            setSelectedAgent(msg.selectedAgent);
          }
          return;
        }

        // Server is replaying buffered stream from a previous connection
        if (msg.type === 'streaming_resume') {
          setStreaming(true);
          streamingContentRef.current = '';
          return;
        }

        if (msg.type === 'token') {
          setStreaming(true);
          setItems((prev) => {
            const last = prev[prev.length - 1];
            if (last?.kind === 'text' && last.role === 'assistant') {
              streamingContentRef.current += msg.content;
              return [...prev.slice(0, -1), { kind: 'text', role: 'assistant', content: streamingContentRef.current }];
            }
            // New assistant bubble after tool calls — reset accumulator
            streamingContentRef.current = msg.content;
            return [...prev, { kind: 'text', role: 'assistant', content: msg.content }];
          });
        }

        if (msg.type === 'tool_call') {
          setStreaming(true);
          setItems((prev) => {
            const last = prev[prev.length - 1];
            if (last?.kind === 'tool_call' && last.name === msg.name && !last.result) {
              return [...prev.slice(0, -1), { kind: 'tool_call', name: msg.name, args: msg.args || last.args }];
            }
            return [...prev, { kind: 'tool_call', name: msg.name, args: msg.args || '' }];
          });
        }

        if (msg.type === 'tool_result') {
          setItems((prev) => {
            const idx = prev.findLastIndex((item) => item.kind === 'tool_call' && item.name === msg.name && !item.result);
            if (idx >= 0) {
              const updated = [...prev];
              updated[idx] = { ...updated[idx], result: msg.result } as ToolCallMessage;
              return updated;
            }
            return [...prev, { kind: 'tool_call', name: msg.name, args: '', result: msg.result }];
          });
        }

        if (msg.type === 'done') {
          setStreaming(false);
          streamingContentRef.current = '';
          setTimeout(() => sendSaveState(), 0);
          // Push notification when user is away
          if (document.hidden && Notification.permission === 'granted') {
            new Notification('Winston', { body: 'Agent finished', icon: '/icon.svg' });
          }
        }

        if (msg.type === 'error') {
          setStreaming(false);
          streamingContentRef.current = '';
          setItems((prev) => [...prev, { kind: 'text', role: 'error', content: msg.content }]);
        }

        if (msg.type === 'agent_mode') {
          setAgentMode(msg.enabled);
        }

        if (msg.type === 'display_cleared') {
          setItems([]);
        }

        if (msg.type === 'cleared') {
          setItems([]);
          setHasContext(false);
        }
      };
    }

    connect();

    // Reconnect immediately when app returns to foreground (iOS suspends WS)
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !disposed) {
        const ws = wsRef.current;
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          clearTimeout(reconnectTimerRef.current);
          reconnectDelayRef.current = 1000;
          connect();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      clearTimeout(reconnectTimerRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
      const ws = wsRef.current;
      if (ws) {
        // Save current state before disconnecting
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({
            type: 'save_state',
            items: itemsRef.current,
            selectedAgent: selectedAgentRef.current,
          }));
        }
        ws.close();
      }
    };
  }, [projectDir, sendSaveState]);

  const isCLIAgent = selectedAgent === 'claude' || selectedAgent === 'cursor';

  const send = useCallback(async () => {
    if (!input.trim() || streaming) return;
    let content = input.trim();
    const displayContent = content;
    setInput('');

    // Request notification permission on first user message
    if (!notificationPermAsked.current && 'Notification' in window && Notification.permission === 'default') {
      notificationPermAsked.current = true;
      Notification.requestPermission();
    }

    // Include file context if toggled on
    if (includeFile && selectedFile) {
      try {
        const resp = await fetch(`/api/files/read?path=${encodeURIComponent(selectedFile)}`);
        if (resp.ok) {
          const data = await resp.json();
          const fileName = selectedFile.split('/').pop();
          content = `[File: ${fileName}]\n\`\`\`\n${data.content}\n\`\`\`\n\n${content}`;
        }
      } catch {
        // If file fetch fails, send without context
      }
    }

    setItems((prev) => {
      const newItems = [...prev, { kind: 'text', role: 'user', content: displayContent }];
      // Save immediately so the user message is on disk before streaming starts
      if (wsRef.current?.readyState === 1) {
        wsRef.current.send(JSON.stringify({
          type: 'save_state',
          items: newItems,
          selectedAgent: selectedAgentRef.current,
        }));
      }
      return newItems;
    });
    setHasContext(true);

    // If disconnected, queue the message
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setPendingQueue((prev) => [...prev, { content, agent: selectedAgent, timestamp: Date.now() }]);
      return;
    }

    setStreaming(true);
    streamingContentRef.current = '';
    wsRef.current.send(JSON.stringify({ type: 'message', content, agent: selectedAgent }));
  }, [input, streaming, selectedAgent, includeFile, selectedFile]);

  const toggleAgent = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ type: 'toggle_agent' }));
    setAgentMode((prev) => !prev);
  }, []);

  const clearDisplay = useCallback(() => {
    if (streaming) return;
    wsRef.current?.send(JSON.stringify({ type: 'clear_display' }));
  }, [streaming]);

  const clearAll = useCallback(() => {
    if (streaming) return;
    if (!window.confirm('Reset context and clear all messages?')) return;
    wsRef.current?.send(JSON.stringify({ type: 'clear' }));
  }, [streaming]);

  const handleAgentChange = useCallback((newAgent: string) => {
    setSelectedAgent(newAgent);
    setTimeout(() => {
      if (wsRef.current && wsRef.current.readyState === 1) {
        wsRef.current.send(JSON.stringify({
          type: 'save_state',
          items: itemsRef.current,
          selectedAgent: newAgent,
        }));
      }
    }, 0);
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }, [send]);

  const selectedAgentName = agents.find((a) => a.id === selectedAgent)?.name || 'AI';
  const fileName = selectedFile?.split('/').pop();

  return (
    <div className="chat-panel">
      <div className="chat-header">
        <div className="chat-header-left">
          <select
            className="agent-select"
            value={selectedAgent}
            onChange={(e) => handleAgentChange(e.target.value)}
            disabled={streaming}
          >
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id} disabled={!agent.available}>
                {agent.name}{!agent.available ? ' (unavailable)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="chat-header-right">
          {!isCLIAgent && (
            <button
              className={`agent-toggle ${agentMode ? 'active' : ''}`}
              onClick={toggleAgent}
              title={agentMode ? 'Agent mode ON' : 'Agent mode OFF'}
            >
              Agent {agentMode ? 'ON' : 'OFF'}
            </button>
          )}
          <button
            className="chat-clear-btn"
            onClick={clearDisplay}
            disabled={streaming || items.length === 0}
            title="Clear displayed messages (keeps context)"
          >
            Clear
          </button>
          <button
            className="chat-clear-btn chat-reset-btn"
            onClick={clearAll}
            disabled={streaming || !hasContext}
            title="Reset context and clear all messages"
          >
            Reset
          </button>
          <span className={`chat-status ${connected ? 'connected' : ''}`}>
            {connected ? 'Connected' : 'Disconnected'}
          </span>
        </div>
      </div>
      <div className="chat-messages">
        {items.length === 0 && (
          <div className="chat-empty">
            Send a message to chat with {selectedAgentName}.
            {!isCLIAgent && ' Toggle Agent mode or prefix with /agent for tool-calling.'}
          </div>
        )}
        {items.map((item, i) => {
          if (item.kind === 'text') {
            return (
              <ChatMessage
                key={i}
                content={item.content}
                role={item.role}
                roleName={selectedAgentName}
                onApplyCode={item.role === 'assistant' ? onApplyCode : undefined}
              />
            );
          }
          if (item.kind === 'tool_call') {
            return (
              <div key={i} className="chat-tool-call">
                <div className="chat-tool-name">{item.name}</div>
                {item.args && (
                  <div className="chat-tool-args">{formatToolArgs(item.args)}</div>
                )}
                {item.result && (
                  <div className="chat-tool-result">{item.result}</div>
                )}
              </div>
            );
          }
          return null;
        })}
        {streaming && items[items.length - 1]?.kind !== 'text' && (
          <div className="chat-typing">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>
      <div className="chat-input-area">
        {selectedFile && (
          <button
            className={`file-context-btn ${includeFile ? 'active' : ''}`}
            onClick={() => setIncludeFile((v) => !v)}
            title={includeFile ? `Sending ${fileName} as context` : `Attach ${fileName}`}
          >
            {includeFile ? `@ ${fileName}` : `@ ${fileName}`}
          </button>
        )}
        {pendingQueue.length > 0 && (
          <div className="offline-banner">Offline — messages will send when reconnected</div>
        )}
        <textarea
          ref={chatInputRef}
          className="chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={streaming ? `${selectedAgentName} is working...` : agentMode && !isCLIAgent ? 'Ask the agent...' : `Message ${selectedAgentName}...`}
          disabled={streaming}
          rows={2}
        />
        <button
          className="chat-send"
          onClick={send}
          disabled={!input.trim() || streaming}
        >
          Send
        </button>
      </div>
    </div>
  );
}

function formatToolArgs(args: string): string {
  try {
    const parsed = JSON.parse(args);
    if (parsed.command) return `$ ${parsed.command}`;
    if (parsed.path) return parsed.path;
    return JSON.stringify(parsed, null, 2);
  } catch {
    return args;
  }
}
