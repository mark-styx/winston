import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import ChatMessage from './ChatMessage';
import AgentApprovalModal, { type ApprovalRequest } from './AgentApprovalModal';
import { startHeartbeat, heartbeatOnMessage, stopHeartbeat } from '../hooks/wsHeartbeat';
import type { HeartbeatRefs } from '../hooks/wsHeartbeat';
import { handleOffline, handleOnline, shouldReconnectOnClose } from '../hooks/wsOnlineOffline';
import type { OnlineOfflineRefs } from '../hooks/wsOnlineOffline';
import { setupWakeLockEffect } from '../hooks/wakeLock';
import type { WakeLockRefs } from '../hooks/wakeLock';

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
  chatInputRef?: React.RefObject<HTMLTextAreaElement>;
  onConnectionChange?: (connected: boolean) => void;
  onDisconnect?: (disconnectedAt: number | null) => void;
  forceReconnectRef?: React.MutableRefObject<(() => void) | null>;
  initialInput?: string;
  onUiSync?: (data: Record<string, unknown>) => void;
  sendUiSyncRef?: React.MutableRefObject<((data: Record<string, unknown>) => void) | null>;
  onNewMessage?: () => void;
}

interface PendingMessage {
  content: string;
  agent: string;
  timestamp: number;
}

interface SlashCommand {
  name: string;
  description: string;
  action: 'send' | 'local';
}

const SLASH_COMMANDS: SlashCommand[] = [
  { name: '/help', description: 'Show available commands', action: 'local' },
  { name: '/clear', description: 'Clear displayed messages (keep context)', action: 'local' },
  { name: '/reset', description: 'Reset context and clear all messages', action: 'local' },
  { name: '/agent', description: 'Toggle agent mode (tool-calling)', action: 'local' },
  { name: '/model', description: 'Show current model info', action: 'local' },
  { name: '/compact', description: 'Summarize conversation context', action: 'send' },
  { name: '/diff', description: 'Show git diff of current changes', action: 'send' },
  { name: '/status', description: 'Show git status', action: 'send' },
];

export default function Chat({
  projectDir,
  selectedFile,
  onApplyCode,
  chatInputRef,
  onConnectionChange,
  onDisconnect,
  forceReconnectRef,
  initialInput,
  onUiSync,
  sendUiSyncRef,
  onNewMessage,
}: ChatProps) {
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
  const [fileSuggestions, setFileSuggestions] = useState<string[]>([]);
  const [suggestionIdx, setSuggestionIdx] = useState(0);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [slashMatches, setSlashMatches] = useState<SlashCommand[]>([]);
  const [slashIdx, setSlashIdx] = useState(0);
  const [showSlash, setShowSlash] = useState(false);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [streamStart, setStreamStart] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [interruptedStream, setInterruptedStream] = useState<{
    userMessage: string;
    agentId: string;
    partialResponse: string;
  } | null>(null);
  const [chatSearch, setChatSearch] = useState('');
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [pinnedMessages, setPinnedMessages] = useState<number[]>([]);
  const [approvalRequest, setApprovalRequest] = useState<ApprovalRequest | null>(null);
  const fileDiffsRef = useRef<Map<string, { oldContent: string; newContent: string }>>(new Map());
  const chatMessagesRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const streamingContentRef = useRef('');
  const selectedAgentRef = useRef(selectedAgent);
  const itemsRef = useRef(items);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const reconnectDelayRef = useRef(1000);
  const connectFnRef = useRef<(() => void) | null>(null);
  const heartbeatRef = useRef<HeartbeatRefs>({ interval: undefined, timeout: undefined, lastMessageTime: 0 });
  const pendingQueueRef = useRef<PendingMessage[]>([]);
  const notificationPermAsked = useRef(false);
  const messageHistory = useRef<string[]>([]);
  const fileListCache = useRef<string[]>([]);
  const inputDraft = useRef('');
  const wakeLockRef = useRef<WakeLockRefs>({ sentinel: null });

  // Keep refs in sync so WS handler always sees latest callbacks
  const onNewMessageRef = useRef(onNewMessage);
  onNewMessageRef.current = onNewMessage;
  const onUiSyncRef = useRef(onUiSync);
  onUiSyncRef.current = onUiSync;
  const onDisconnectRef = useRef(onDisconnect);
  onDisconnectRef.current = onDisconnect;
  useEffect(() => {
    selectedAgentRef.current = selectedAgent;
  }, [selectedAgent]);

  // Streaming elapsed timer
  useEffect(() => {
    if (streaming && !streamStart) setStreamStart(Date.now());
    if (!streaming) {
      setStreamStart(null);
      setElapsed(0);
    }
  }, [streaming, streamStart]);
  useEffect(() => {
    if (!streamStart) return;
    const interval = setInterval(() => setElapsed(Math.floor((Date.now() - streamStart) / 1000)), 1000);
    return () => clearInterval(interval);
  }, [streamStart]);

  // Screen Wake Lock — keep screen on during active streaming (long LLM responses)
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    return setupWakeLockEffect(wakeLockRef.current, streaming);
  }, [streaming]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    pendingQueueRef.current = pendingQueue;
  }, [pendingQueue]);
  useEffect(() => {
    onConnectionChange?.(connected);
  }, [connected, onConnectionChange]);
  useEffect(() => {
    if (initialInput) setInput(initialInput);
  }, [initialInput]);

  // Expose sendUiSync so App can push state changes through the chat WS
  useEffect(() => {
    if (sendUiSyncRef) {
      sendUiSyncRef.current = (data: Record<string, unknown>) => {
        if (wsRef.current?.readyState === 1) {
          wsRef.current.send(JSON.stringify({ type: 'sync_ui', ...data }));
        }
      };
    }
    return () => {
      if (sendUiSyncRef) sendUiSyncRef.current = null;
    };
  }, [sendUiSyncRef]);

  // Expose forceReconnect so App can trigger immediate WS reconnection
  useEffect(() => {
    if (forceReconnectRef) {
      forceReconnectRef.current = () => {
        clearTimeout(reconnectTimerRef.current);
        reconnectDelayRef.current = 1000;
        const ws = wsRef.current;
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          connectFnRef.current?.();
        }
      };
    }
    return () => {
      if (forceReconnectRef) forceReconnectRef.current = null;
    };
  }, [forceReconnectRef]);

  // Auto-resize textarea
  const autoResize = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    const maxH = 8 * 22; // ~8 lines
    el.style.height = Math.min(el.scrollHeight, maxH) + 'px';
  }, []);

  // Fetch file list for @ mentions (cached per project)
  useEffect(() => {
    fileListCache.current = [];
    if (!projectDir) return;
    fetch(`/api/files/list?path=${encodeURIComponent(projectDir)}`)
      .then((r) => (r.ok ? r.json() : { files: [] }))
      .then((data) => {
        fileListCache.current = data.files || [];
      })
      .catch(() => {});
  }, [projectDir]);

  // Extract user message history for recall
  const userMessages = useMemo(() => {
    return items.filter((m) => m.kind === 'text' && m.role === 'user').map((m) => (m as TextMessage).content);
  }, [items]);
  useEffect(() => {
    messageHistory.current = userMessages;
  }, [userMessages]);

  const scrollToBottom = useCallback(() => {
    if (autoScroll) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [autoScroll]);

  useEffect(() => {
    scrollToBottom();
  }, [items, scrollToBottom]);

  // Keep chat anchored to bottom when iOS virtual keyboard opens/closes
  useEffect(() => {
    if (!window.visualViewport) return;
    const onResize = () => {
      if (autoScroll) {
        messagesEndRef.current?.scrollIntoView({ behavior: 'instant' });
      }
    };
    window.visualViewport.addEventListener('resize', onResize);
    return () => window.visualViewport!.removeEventListener('resize', onResize);
  }, [autoScroll]);

  // Detect user scrolling up to disable auto-scroll
  const handleMessagesScroll = useCallback(() => {
    const el = chatMessagesRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    setAutoScroll(atBottom);
  }, []);

  // Fetch available agents, then restore selectedAgent from persisted state
  useEffect(() => {
    let stateData: Record<string, unknown> = {};
    fetch('/api/state', { signal: AbortSignal.timeout(10000) })
      .then((r) => (r.ok ? r.json() : {}))
      .then((data) => {
        stateData = data;
      })
      .catch(() => {})
      .finally(() => {
        fetch('/api/agents', { signal: AbortSignal.timeout(10000) })
          .then((r) => r.json())
          .then((data: AgentInfo[]) => {
            setAgents(data);
            const savedAgent = stateData.selectedAgent as string | undefined;
            if (savedAgent && data.some((a) => a.id === savedAgent)) {
              setSelectedAgent(savedAgent);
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
      wsRef.current.send(
        JSON.stringify({
          type: 'save_state',
          items: itemsRef.current,
          selectedAgent: selectedAgentRef.current,
        }),
      );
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

      // Close any existing connection before opening a new one to prevent
      // duplicate WS connections (e.g. heartbeat + visibility + online all firing)
      const prev = wsRef.current;
      if (prev && (prev.readyState === WebSocket.CONNECTING || prev.readyState === WebSocket.OPEN)) {
        prev.onclose = null; // Prevent reconnect cascade
        prev.close();
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/chat`);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        reconnectDelayRef.current = 1000; // Reset backoff on success
        onDisconnectRef.current?.(null); // Clear disconnect timestamp

        // Client-side heartbeat: detect silent iOS connection deaths
        startHeartbeat(ws, heartbeatRef.current);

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
        stopHeartbeat(heartbeatRef.current);
        onDisconnectRef.current?.(Date.now());
        if (shouldReconnectOnClose(olRefs)) {
          // Reconnect with exponential backoff (max 10s for mobile)
          const delay = reconnectDelayRef.current;
          reconnectTimerRef.current = setTimeout(connect, delay);
          reconnectDelayRef.current = Math.min(delay * 2, 10000);
        }
      };

      ws.onmessage = (event) => {
        heartbeatOnMessage(heartbeatRef.current);
        const msg = JSON.parse(event.data);

        // Heartbeat pong — no further processing needed
        if (msg.type === 'pong') return;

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

        // Server detected an interrupted stream from previous session
        if (msg.type === 'streaming_interrupted') {
          setInterruptedStream({
            userMessage: msg.userMessage,
            agentId: msg.agentId,
            partialResponse: msg.partialResponse || '',
          });
          return;
        }

        // Restart button clicked — server sends this to re-trigger the message
        if (msg.type === 'restart_stream') {
          setInterruptedStream(null);
          // Send the message again
          wsRef.current?.send(
            JSON.stringify({
              type: 'message',
              content: msg.content,
              agent: msg.agent,
            }),
          );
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
            const idx = prev.findLastIndex(
              (item) => item.kind === 'tool_call' && item.name === msg.name && !item.result,
            );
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
          onNewMessageRef.current?.();
          // Push notification when user is away
          if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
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

        if (msg.type === 'ui_sync') {
          // Cross-device state sync from another client
          onUiSyncRef.current?.(msg);
          return;
        }

        if (msg.type === 'agent_file_written') {
          fileDiffsRef.current.set(msg.path, {
            oldContent: msg.oldContent || '',
            newContent: msg.newContent || '',
          });
        }

        // Phase 3.4: Agent approval request
        if (msg.type === 'approval_request') {
          setApprovalRequest({
            requestId: msg.requestId,
            agentName: msg.agentName,
            action: msg.action,
            toolName: msg.toolName,
            toolArgs: msg.toolArgs,
            timestamp: msg.timestamp,
          });
        }

        if (msg.type === 'approval_timeout') {
          // Clear the modal if it's still showing for this request
          setApprovalRequest((prev) => (prev?.requestId === msg.requestId ? null : prev));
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

    // Shared refs for online/offline utility — kept in sync via property getters
    const olRefs: OnlineOfflineRefs = {
      get ws() {
        return wsRef.current;
      },
      get reconnectTimer() {
        return reconnectTimerRef.current;
      },
      set reconnectTimer(v) {
        reconnectTimerRef.current = v;
      },
      get reconnectDelay() {
        return reconnectDelayRef.current;
      },
      set reconnectDelay(v) {
        reconnectDelayRef.current = v;
      },
      get disposed() {
        return disposed;
      },
      connect,
    };

    // Set connectFnRef before first call so forceReconnect can use it immediately
    connectFnRef.current = connect;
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

    // Network offline/online detection — avoid pointless reconnects without network
    const onOffline = () => {
      setConnected(false);
      handleOffline(olRefs);
    };
    const onOnline = () => {
      handleOnline(olRefs);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    return () => {
      disposed = true;
      clearTimeout(reconnectTimerRef.current);
      stopHeartbeat(heartbeatRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      const ws = wsRef.current;
      if (ws) {
        // Save current state before disconnecting — delay close to ensure send completes
        if (ws.readyState === 1) {
          ws.send(
            JSON.stringify({
              type: 'save_state',
              items: itemsRef.current,
              selectedAgent: selectedAgentRef.current,
            }),
          );
          // Give the browser time to flush the send buffer before closing
          setTimeout(() => ws.close(), 100);
        } else {
          ws.close();
        }
      }
    };
  }, [projectDir, sendSaveState]);

  const isCLIAgent = selectedAgent === 'claude' || selectedAgent === 'cursor';

  const send = useCallback(async () => {
    if (!input.trim() || streaming) return;
    let content = input.trim();

    // Slash command shortcuts
    if (content === '/clear') {
      clearDisplay();
      setInput('');
      setHistoryIdx(-1);
      return;
    }
    if (content === '/reset') {
      clearAll();
      setInput('');
      setHistoryIdx(-1);
      return;
    }
    if (content === '/agent') {
      toggleAgent();
      setInput('');
      setHistoryIdx(-1);
      return;
    }
    if (content === '/help') {
      setInput('');
      setHistoryIdx(-1);
      const helpText = SLASH_COMMANDS.map((c) => `**${c.name}** — ${c.description}`).join('\n');
      const userMsg: TextMessage = { kind: 'text', role: 'user', content };
      const helpMsg: TextMessage = {
        kind: 'text',
        role: 'assistant',
        content: `Available commands:\n\n${helpText}\n\nUse **@filename** to attach file context. Arrow up/down to browse message history.`,
      };
      setItems((prev) => [...prev, userMsg, helpMsg]);
      return;
    }
    if (content === '/model') {
      setInput('');
      setHistoryIdx(-1);
      const agentInfo = agents.find((a) => a.id === selectedAgent);
      const userMsg: TextMessage = { kind: 'text', role: 'user', content };
      const infoMsg: TextMessage = {
        kind: 'text',
        role: 'assistant',
        content: `Current agent: **${agentInfo?.name || selectedAgent}** (${agentInfo?.type || 'unknown'})\nAgent mode: ${agentMode ? 'ON' : 'OFF'}`,
      };
      setItems((prev) => [...prev, userMsg, infoMsg]);
      return;
    }

    const displayContent = content;
    setInput('');
    setHistoryIdx(-1);
    setShowSuggestions(false);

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

    // Expand @filename mentions — inject file contents into the LLM message
    const atMentions = content.match(/(?:^|\s)@([\w./\-]+)/g);
    if (atMentions) {
      const seen = new Set<string>();
      for (const match of atMentions) {
        const filename = match.trim().slice(1); // strip @ prefix
        if (seen.has(filename)) continue;
        seen.add(filename);
        // Try basename match against file list cache, then exact path
        const fullPath = fileListCache.current.find((f) => {
          const base = f.split('/').pop() || '';
          return base === filename || f === filename || f.endsWith('/' + filename);
        });
        if (!fullPath) continue;
        try {
          const resp = await fetch(`/api/files/read?path=${encodeURIComponent(fullPath)}`);
          if (resp.ok) {
            const data = await resp.json();
            const ext = fullPath.split('.').pop() || '';
            content = content.replace(
              new RegExp(`@${filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`),
              `@${filename}\n\`\`\`${ext}\n${data.content}\n\`\`\``,
            );
          }
        } catch {
          // Skip if fetch fails
        }
      }
    }

    setItems((prev) => {
      const userItem: TextMessage = { kind: 'text', role: 'user', content: displayContent };
      const newItems = [...prev, userItem];
      // Save immediately so the user message is on disk before streaming starts
      if (wsRef.current?.readyState === 1) {
        wsRef.current.send(
          JSON.stringify({
            type: 'save_state',
            items: newItems,
            selectedAgent: selectedAgentRef.current,
          }),
        );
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, streaming, selectedAgent, includeFile, selectedFile, agents, agentMode]);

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

  const exportChat = useCallback(() => {
    const agentName = agents.find((a) => a.id === selectedAgent)?.name || 'AI';
    const lines = items.map((item) => {
      if (item.kind === 'text') {
        const role = item.role === 'user' ? '**You**' : item.role === 'error' ? '**Error**' : `**${agentName}**`;
        return `### ${role}\n\n${item.content}\n`;
      }
      if (item.kind === 'tool_call') {
        let s = `> **Tool: ${item.name}**`;
        if (item.args) s += `\n> \`${item.args}\``;
        if (item.result) s += `\n> Result: ${item.result.slice(0, 200)}${item.result.length > 200 ? '...' : ''}`;
        return s + '\n';
      }
      return '';
    });
    const md = `# Chat Export\n\n${lines.join('\n---\n\n')}`;
    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `winston-chat-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [items, agents, selectedAgent]);

  const handleAgentChange = useCallback((newAgent: string) => {
    setSelectedAgent(newAgent);
    setTimeout(() => {
      if (wsRef.current && wsRef.current.readyState === 1) {
        wsRef.current.send(
          JSON.stringify({
            type: 'save_state',
            items: itemsRef.current,
            selectedAgent: newAgent,
          }),
        );
      }
    }, 0);
  }, []);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const val = e.target.value;
      setInput(val);
      setHistoryIdx(-1);
      inputDraft.current = val;
      autoResize(e.target);

      // Slash command detection — when input starts with /
      if (val.startsWith('/') && !val.includes(' ')) {
        const query = val.toLowerCase();
        const matches = SLASH_COMMANDS.filter((c) => c.name.startsWith(query));
        setSlashMatches(matches);
        setSlashIdx(0);
        setShowSlash(matches.length > 0);
      } else {
        setShowSlash(false);
      }

      // @ mention detection — find @ at start of word
      const cursor = e.target.selectionStart || 0;
      const before = val.slice(0, cursor);
      const atMatch = before.match(/@([\w./\-]*)$/);
      if (atMatch) {
        const query = (atMatch[1] ?? '').toLowerCase();
        const matches = fileListCache.current
          .filter((f) => {
            const lower = f.toLowerCase();
            const basename = lower.split('/').pop() || '';
            return basename.includes(query) || lower.includes(query);
          })
          .slice(0, 10);
        setFileSuggestions(matches);
        setSuggestionIdx(0);
        setShowSuggestions(matches.length > 0);
      } else {
        setShowSuggestions(false);
      }
    },
    [autoResize],
  );

  const applySuggestion = useCallback(
    (filename: string) => {
      const el = chatInputRef?.current;
      const cursor = el?.selectionStart || input.length;
      const before = input.slice(0, cursor);
      const after = input.slice(cursor);
      const atMatch = before.match(/@([\w./\-]*)$/);
      if (atMatch) {
        const newBefore = before.slice(0, before.length - atMatch[0].length) + '@' + filename + ' ';
        setInput(newBefore + after);
        inputDraft.current = newBefore + after;
      }
      setShowSuggestions(false);
      el?.focus();
    },
    [input, chatInputRef],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Slash command navigation
      if (showSlash) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSlashIdx((i) => Math.min(i + 1, slashMatches.length - 1));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSlashIdx((i) => Math.max(i - 1, 0));
          return;
        }
        if (e.key === 'Tab' || e.key === 'Enter') {
          if (slashMatches[slashIdx]) {
            e.preventDefault();
            setInput(slashMatches[slashIdx].name);
            setShowSlash(false);
            return;
          }
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowSlash(false);
          return;
        }
      }

      // Suggestion navigation
      if (showSuggestions) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSuggestionIdx((i) => Math.min(i + 1, fileSuggestions.length - 1));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSuggestionIdx((i) => Math.max(i - 1, 0));
          return;
        }
        if (e.key === 'Tab' || e.key === 'Enter') {
          if (fileSuggestions[suggestionIdx]) {
            e.preventDefault();
            applySuggestion(fileSuggestions[suggestionIdx]);
            return;
          }
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowSuggestions(false);
          return;
        }
      }

      // Send on Enter (no shift)
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send();
        // Reset height after send
        requestAnimationFrame(() => autoResize(e.currentTarget));
        return;
      }

      // Message history with ArrowUp/Down when input is empty or already browsing
      const ta = e.currentTarget;
      const history = messageHistory.current;
      if (e.key === 'ArrowUp' && ta.selectionStart === 0 && ta.selectionEnd === 0 && history.length > 0) {
        e.preventDefault();
        const newIdx = historyIdx < 0 ? history.length - 1 : Math.max(historyIdx - 1, 0);
        if (historyIdx < 0) inputDraft.current = input;
        setHistoryIdx(newIdx);
        setInput(history[newIdx] ?? '');
        return;
      }
      if (e.key === 'ArrowDown' && historyIdx >= 0) {
        e.preventDefault();
        if (historyIdx >= history.length - 1) {
          setHistoryIdx(-1);
          setInput(inputDraft.current);
        } else {
          const newIdx = historyIdx + 1;
          setHistoryIdx(newIdx);
          setInput(history[newIdx] ?? '');
        }
        return;
      }
    },
    [
      send,
      showSlash,
      slashMatches,
      slashIdx,
      showSuggestions,
      fileSuggestions,
      suggestionIdx,
      applySuggestion,
      historyIdx,
      input,
      autoResize,
    ],
  );

  const selectedAgentName = agents.find((a) => a.id === selectedAgent)?.name || 'AI';
  const fileName = selectedFile?.split('/').pop();

  // Phase 3.4: Handle approval response
  const handleApprovalResponse = useCallback((requestId: string, approved: boolean) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'approval_response',
          requestId,
          approved,
          timestamp: Date.now(),
        }),
      );
    }
    setApprovalRequest(null);
  }, []);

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
                {agent.name}
                {!agent.available ? ' (unavailable)' : ''}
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
          {items.length > 0 && (
            <button className="chat-clear-btn" onClick={exportChat} title="Export chat as markdown">
              Export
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
          <button
            className={`chat-clear-btn ${showChatSearch ? 'active' : ''}`}
            onClick={() => {
              setShowChatSearch((v) => !v);
              if (showChatSearch) setChatSearch('');
            }}
            title="Search messages"
          >
            Find
          </button>
          <span className={`chat-status ${connected ? 'connected' : ''}`}>
            {connected ? 'Connected' : 'Disconnected'}
          </span>
        </div>
      </div>
      {showChatSearch && (
        <div className="chat-search-bar">
          <input
            className="chat-search-input"
            value={chatSearch}
            onChange={(e) => setChatSearch(e.target.value)}
            placeholder="Search messages..."
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setShowChatSearch(false);
                setChatSearch('');
              }
            }}
          />
          {chatSearch && (
            <span className="chat-search-count">
              {
                items.filter(
                  (item) => item.kind === 'text' && item.content.toLowerCase().includes(chatSearch.toLowerCase()),
                ).length
              }{' '}
              matches
            </span>
          )}
        </div>
      )}
      <div className="chat-messages" ref={chatMessagesRef} onScroll={handleMessagesScroll}>
        {/* Interrupted stream banner */}
        {interruptedStream && (
          <div className="interrupted-stream-banner">
            <div className="interrupted-stream-content">
              <div className="interrupted-stream-icon">⚠️</div>
              <div className="interrupted-stream-text">
                <div className="interrupted-stream-title">Previous stream was interrupted</div>
                <div className="interrupted-stream-message">"{interruptedStream.userMessage.slice(0, 80)}"</div>
                {interruptedStream.partialResponse && (
                  <div className="interrupted-stream-partial">
                    Partial response ({interruptedStream.partialResponse.length} chars)
                  </div>
                )}
              </div>
            </div>
            <div className="interrupted-stream-actions">
              <button
                className="interrupted-stream-btn restart"
                onClick={() => {
                  wsRef.current?.send(JSON.stringify({ type: 'restart_interrupted_stream' }));
                }}
              >
                Restart
              </button>
              <button
                className="interrupted-stream-btn discard"
                onClick={() => {
                  wsRef.current?.send(JSON.stringify({ type: 'discard_interrupted_stream' }));
                  setInterruptedStream(null);
                }}
              >
                Discard
              </button>
            </div>
          </div>
        )}
        {items.length === 0 && (
          <div className="chat-empty">
            Send a message to chat with {selectedAgentName}.
            {!isCLIAgent && ' Toggle Agent mode or prefix with /agent for tool-calling.'}
          </div>
        )}
        {/* Pinned messages section */}
        {pinnedMessages.length > 0 && (
          <div className="chat-pinned-section">
            <div className="chat-pinned-header">Pinned Messages</div>
            {pinnedMessages.map((idx) => {
              const item = items[idx];
              if (!item || item.kind !== 'text') return null;
              return (
                <div key={`pin-${idx}`} className="chat-pinned-item">
                  <div className="chat-pinned-content">
                    {item.content.slice(0, 120)}
                    {item.content.length > 120 ? '...' : ''}
                  </div>
                  <button
                    className="chat-pin-btn pinned"
                    onClick={() => setPinnedMessages((p) => p.filter((pi) => pi !== idx))}
                    title="Unpin"
                  >
                    &#9733;
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {items.map((item, i) => {
          // Filter by chat search
          if (chatSearch && item.kind === 'text' && !item.content.toLowerCase().includes(chatSearch.toLowerCase())) {
            return null;
          }
          if (item.kind === 'text') {
            return (
              <div key={i} className="chat-message-wrapper">
                <ChatMessage
                  content={item.content}
                  role={item.role}
                  roleName={selectedAgentName}
                  onApplyCode={item.role === 'assistant' ? onApplyCode : undefined}
                />
                <button
                  className={`chat-pin-btn ${pinnedMessages.includes(i) ? 'pinned' : ''}`}
                  onClick={() => setPinnedMessages((p) => (p.includes(i) ? p.filter((pi) => pi !== i) : [...p, i]))}
                  title={pinnedMessages.includes(i) ? 'Unpin message' : 'Pin message'}
                >
                  {pinnedMessages.includes(i) ? '\u2605' : '\u2606'}
                </button>
              </div>
            );
          }
          if (item.kind === 'tool_call') {
            if (chatSearch) return null; // hide tool calls during search
            return (
              <ToolCallBlock
                key={i}
                name={item.name}
                args={item.args}
                result={item.result}
                fileDiffs={fileDiffsRef.current}
              />
            );
          }
          return null;
        })}
        {streaming && (
          <div className="chat-streaming-indicator">
            <span className="streaming-pulse" />
            <span className="streaming-label">
              {items[items.length - 1]?.kind === 'tool_call' ? 'Running tool...' : 'Generating...'}
              {elapsed > 0 && <span className="streaming-elapsed">{elapsed}s</span>}
            </span>
          </div>
        )}
        <div ref={messagesEndRef} />
        {!autoScroll && (
          <button
            className="chat-scroll-btn"
            onClick={() => {
              setAutoScroll(true);
              messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            Scroll to bottom
          </button>
        )}
      </div>
      <div className="chat-input-area">
        {pendingQueue.length > 0 && <div className="offline-banner">Offline — messages will send when reconnected</div>}
        <div className="chat-input-toolbar">
          {selectedFile && (
            <button
              className={`file-context-btn ${includeFile ? 'active' : ''}`}
              onClick={() => setIncludeFile((v) => !v)}
              title={includeFile ? `Sending ${fileName} as context` : `Attach ${fileName}`}
            >
              {includeFile ? `@ ${fileName}` : `@ ${fileName}`}
            </button>
          )}
          <span className="chat-input-hint">{streaming ? '' : '/ for commands, @ to mention file'}</span>
        </div>
        <div className="chat-input-row">
          <div className="chat-input-wrapper">
            {showSlash && (
              <div className="slash-suggestions">
                {slashMatches.map((cmd, i) => (
                  <div
                    key={cmd.name}
                    className={`slash-suggestion-item ${i === slashIdx ? 'selected' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setInput(cmd.name);
                      setShowSlash(false);
                    }}
                  >
                    <span className="slash-cmd-name">{cmd.name}</span>
                    <span className="slash-cmd-desc">{cmd.description}</span>
                  </div>
                ))}
              </div>
            )}
            {showSuggestions && (
              <div className="chat-suggestions">
                {fileSuggestions.map((f, i) => {
                  const basename = f.split('/').pop() || f;
                  const dir = f.slice(0, f.length - basename.length);
                  return (
                    <div
                      key={f}
                      className={`chat-suggestion-item ${i === suggestionIdx ? 'selected' : ''}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applySuggestion(basename);
                      }}
                    >
                      <span className="suggestion-basename">{basename}</span>
                      {dir && <span className="suggestion-path">{dir}</span>}
                    </div>
                  );
                })}
              </div>
            )}
            <textarea
              ref={chatInputRef}
              className="chat-input"
              value={input}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder={
                streaming
                  ? `${selectedAgentName} is working...`
                  : agentMode && !isCLIAgent
                    ? 'Ask the agent...'
                    : `Message ${selectedAgentName}...`
              }
              disabled={streaming}
              rows={1}
            />
          </div>
          <button className="chat-send" onClick={send} disabled={!input.trim() || streaming}>
            Send
          </button>
        </div>
      </div>

      {/* Phase 3.4: Agent approval modal */}
      <AgentApprovalModal request={approvalRequest} onRespond={handleApprovalResponse} />
    </div>
  );
}

function ToolCallBlock({
  name,
  args,
  result,
  fileDiffs,
}: {
  name: string;
  args: string;
  result?: string;
  fileDiffs?: Map<string, { oldContent: string; newContent: string }>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const summary = formatToolArgs(args);
  const hasDetails = !!(args || result);

  // Check if this write_file has a diff available
  let diffData: { oldContent: string; newContent: string } | undefined;
  if (name === 'write_file' && result && fileDiffs) {
    try {
      const parsed = JSON.parse(result);
      if (parsed.path) diffData = fileDiffs.get(parsed.path);
    } catch {
      // Not JSON result
    }
  }

  return (
    <div className={`chat-tool-call ${expanded ? 'expanded' : ''}`}>
      <div className="chat-tool-header" onClick={() => hasDetails && setExpanded((v) => !v)}>
        <span className="chat-tool-chevron">{expanded ? '\u25BE' : '\u25B8'}</span>
        <span className="chat-tool-name">{name}</span>
        {!expanded && summary && <span className="chat-tool-summary">{summary}</span>}
        {result && !expanded && <span className="chat-tool-done">Done</span>}
        {diffData && !expanded && (
          <button
            className="chat-tool-diff-btn"
            onClick={(e) => {
              e.stopPropagation();
              setShowDiff((v) => !v);
            }}
          >
            View Diff
          </button>
        )}
      </div>
      {expanded && (
        <div className="chat-tool-details">
          {args && <div className="chat-tool-args">{formatToolArgs(args)}</div>}
          {result && <div className="chat-tool-result">{result}</div>}
          {diffData && (
            <button className="chat-tool-diff-btn" onClick={() => setShowDiff((v) => !v)}>
              {showDiff ? 'Hide Diff' : 'View Diff'}
            </button>
          )}
        </div>
      )}
      {showDiff && diffData && (
        <div className="chat-tool-diff">
          <pre className="chat-tool-diff-content">{formatUnifiedDiff(diffData.oldContent, diffData.newContent)}</pre>
        </div>
      )}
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

function formatUnifiedDiff(oldContent: string, newContent: string): string {
  const oldLines = oldContent.split('\n');
  const newLines = newContent.split('\n');
  const lines: string[] = [];
  const maxLen = Math.max(oldLines.length, newLines.length);
  // Simple line-by-line diff (not a true LCS, but good enough for display)
  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      lines.push(`  ${oldLines[i]}`);
      i++;
      j++;
    } else if (j < newLines.length && (i >= oldLines.length || (i < maxLen && j < maxLen))) {
      // Try to find if the old line appears later in new (deletion)
      if (i < oldLines.length && !newLines.slice(j, j + 5).includes(oldLines[i]!)) {
        lines.push(`- ${oldLines[i]}`);
        i++;
      }
      if (j < newLines.length) {
        lines.push(`+ ${newLines[j]}`);
        j++;
      }
    } else {
      if (i < oldLines.length) {
        lines.push(`- ${oldLines[i]}`);
        i++;
      }
      if (j < newLines.length) {
        lines.push(`+ ${newLines[j]}`);
        j++;
      }
    }
    // Safety: don't produce infinitely long diffs
    if (lines.length > 500) {
      lines.push('... (truncated)');
      break;
    }
  }
  return lines.join('\n');
}
