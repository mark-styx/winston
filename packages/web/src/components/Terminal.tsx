import { useEffect, useRef, useImperativeHandle, forwardRef, useState, useCallback } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { CanvasAddon } from '@xterm/addon-canvas';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { startHeartbeat, heartbeatOnMessage, stopHeartbeat } from '../hooks/wsHeartbeat';
import type { HeartbeatRefs } from '../hooks/wsHeartbeat';
import { handleOffline, handleOnline, shouldReconnectOnClose } from '../hooks/wsOnlineOffline';
import type { OnlineOfflineRefs } from '../hooks/wsOnlineOffline';
import { copyTextToClipboard } from '../utils/clipboard';
import { buildWsUrl } from '../utils/auth';
import { findScrollbackMatches } from '../utils/terminalSearch';

interface TerminalProps {
  sessionId?: string;
  projectDir?: string;
  isMobile?: boolean;
  fontSize?: number;
  onDied?: () => void;
  onFontSizeChange?: (size: number) => void;
  onToast?: (msg: string, type: 'success' | 'error') => void;
  onSendToChat?: (text: string) => void;
  onActiveTask?: (task: string | null) => void;
  onCommandSubmitted?: (command: string) => void;
  onActivity?: () => void;
}

export interface TerminalHandle {
  writeInput: (data: string) => void;
  clear: () => void;
  getSelection: () => string;
  focus: () => void;
  getBufferContent: (lines?: number) => string;
}

const Terminal = forwardRef<TerminalHandle, TerminalProps>(function Terminal(
  {
    sessionId = 'default',
    projectDir,
    isMobile,
    fontSize,
    onDied,
    onFontSizeChange,
    onToast,
    onSendToChat,
    onActiveTask,
    onCommandSubmitted,
    onActivity,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const reconnectDelayRef = useRef(1000);
  const consecutiveFailsRef = useRef(0);
  const heartbeatRef = useRef<HeartbeatRefs>({ interval: undefined, timeout: undefined, lastMessageTime: 0 });
  const wasAtBottomRef = useRef(true); // Track if user was at bottom
  const viewportRef = useRef<HTMLElement | null>(null); // Cache viewport
  const scrollCleanupRef = useRef<(() => void) | null>(null); // Cleanup function

  // Stable refs for callbacks — prevents main effect from re-running when parent re-renders
  const onDiedRef = useRef(onDied);
  onDiedRef.current = onDied;
  const onActiveTaskRef = useRef(onActiveTask);
  onActiveTaskRef.current = onActiveTask;

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied'>('idle');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<number[]>([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchRunKey, setSearchRunKey] = useState('');
  const [bookmarks, setBookmarks] = useState<Array<{ line: number; preview: string }>>([]);
  const [recording, setRecording] = useState(false);
  const recordingChunksRef = useRef<string[]>([]);
  const recordingRef = useRef(false);
  const onCommandSubmittedRef = useRef(onCommandSubmitted);
  onCommandSubmittedRef.current = onCommandSubmitted;
  const onActivityRef = useRef(onActivity);
  onActivityRef.current = onActivity;

  const bookmarksStorageKey = `winston-terminal-bookmarks:${sessionId}`;

  // Phase 3.1: Long-running task detection
  const activeTaskRef = useRef<string | null>(null);

  // Common long-running command patterns
  // Order matters: more specific patterns must come before general ones
  const LONG_RUNNING_PATTERNS = [
    { pattern: /^(npm run build|yarn build|pnpm build|make|cargo build|gradle build)/i, name: 'Building project' },
    { pattern: /^(npm test|yarn test|pnpm test|pytest|cargo test)/i, name: 'Running tests' },
    { pattern: /^(npm run dev|yarn dev|pnpm dev|npm start|yarn start)/i, name: 'Starting dev server' },
    { pattern: /^(npm run|yarn run|pnpm run)/i, name: 'Running script' },
    { pattern: /^(npm install|npm i|yarn install|pnpm install)/i, name: 'Installing dependencies' },
    { pattern: /^yarn$/i, name: 'Installing dependencies' },
    { pattern: /^(pip install|poetry install)/i, name: 'Installing Python dependencies' },
    { pattern: /^(docker build|docker compose up)/i, name: 'Running Docker' },
    { pattern: /^(git clone|git fetch|git pull)/i, name: 'Git operation' },
  ];

  const getAllBufferLines = useCallback((): string[] => {
    const term = termRef.current;
    if (!term) return [];
    const buffer = term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i);
      if (line) lines.push(line.translateToString(true));
    }
    while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') {
      lines.pop();
    }
    return lines;
  }, []);

  useImperativeHandle(ref, () => ({
    writeInput(data: string) {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(data);
      }
    },
    clear() {
      termRef.current?.clear();
    },
    getSelection() {
      return termRef.current?.getSelection() || '';
    },
    focus() {
      termRef.current?.focus();
    },
    getBufferContent(lines = 50) {
      const term = termRef.current;
      if (!term) return '';
      const buf = term.buffer.active;
      const totalLines = buf.length;
      const start = Math.max(0, totalLines - lines);
      const result: string[] = [];
      for (let i = start; i < totalLines; i++) {
        const line = buf.getLine(i);
        if (line) result.push(line.translateToString(true));
      }
      // Trim trailing empty lines
      while (result.length > 0 && result[result.length - 1]!.trim() === '') result.pop();
      return result.join('\n');
    },
  }));

  // Haptic feedback helper
  function haptic(ms = 10) {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* no-op on iOS */
    }
  }

  // Copy selection handler
  const handleCopySelection = useCallback(async () => {
    const selection = termRef.current?.getSelection();
    if (!selection || !selection.trim()) {
      onToast?.('No text selected', 'error');
      return;
    }

    try {
      const copied = await copyTextToClipboard(selection);
      if (!copied) throw new Error('Copy failed');
      haptic();
      setCopyStatus('copied');
      setTimeout(() => {
        setCopyStatus('idle');
        setContextMenu(null);
      }, 1500);
      onToast?.('Copied to clipboard', 'success');
    } catch {
      onToast?.('Failed to copy', 'error');
    }
  }, [onToast]);

  const handlePasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        onToast?.('Clipboard is empty', 'error');
        return;
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(text);
      } else {
        onToast?.('Terminal is disconnected', 'error');
      }
    } catch {
      onToast?.('Failed to paste', 'error');
    }
  }, [onToast]);

  const handleSelectAll = useCallback(() => {
    termRef.current?.selectAll();
  }, []);

  // Copy all terminal content handler
  const handleCopyAll = useCallback(async () => {
    const lines = getAllBufferLines();

    const text = lines.join('\n');
    if (!text.trim()) {
      onToast?.('Terminal is empty', 'error');
      return;
    }

    try {
      const copied = await copyTextToClipboard(text);
      if (!copied) throw new Error('Copy failed');
      haptic();
      setCopyStatus('copied');
      setTimeout(() => {
        setCopyStatus('idle');
        setContextMenu(null);
      }, 1500);
      onToast?.(`Copied ${lines.length} lines to clipboard`, 'success');
    } catch {
      onToast?.('Failed to copy', 'error');
    }
  }, [getAllBufferLines, onToast]);

  const jumpToLine = useCallback((line: number) => {
    const term = termRef.current;
    if (!term) return;
    term.scrollToLine(Math.max(0, line));
  }, []);

  const runSearch = useCallback(
    (query: string, direction: 1 | -1 = 1, suppressNoMatchToast = false) => {
      const key = `${query.trim()}|${searchCaseSensitive ? '1' : '0'}|${searchRegex ? '1' : '0'}`;
      if (!query.trim()) {
        setSearchMatches([]);
        setActiveMatchIdx(0);
        setSearchRunKey('');
        return;
      }
      const lines = getAllBufferLines();
      const { matches, invalidRegex } = findScrollbackMatches(lines, query, {
        caseSensitive: searchCaseSensitive,
        regex: searchRegex,
      });
      if (invalidRegex) {
        onToast?.('Invalid regular expression', 'error');
        setSearchMatches([]);
        setActiveMatchIdx(0);
        setSearchRunKey(key);
        return;
      }
      setSearchMatches(matches);
      const firstMatchIdx = direction === -1 ? Math.max(matches.length - 1, 0) : 0;
      setActiveMatchIdx(firstMatchIdx);
      setSearchRunKey(key);
      if (matches.length > 0) {
        jumpToLine(matches[firstMatchIdx]!);
      }
      if (!suppressNoMatchToast && matches.length === 0) {
        onToast?.('No matches in terminal scrollback', 'error');
      }
    },
    [getAllBufferLines, jumpToLine, onToast, searchCaseSensitive, searchRegex],
  );

  const jumpSearch = useCallback(
    (direction: 1 | -1) => {
      if (searchMatches.length === 0) return;
      const nextIdx = (activeMatchIdx + direction + searchMatches.length) % searchMatches.length;
      setActiveMatchIdx(nextIdx);
      jumpToLine(searchMatches[nextIdx]!);
    },
    [activeMatchIdx, jumpToLine, searchMatches],
  );

  const addBookmark = useCallback(() => {
    const term = termRef.current;
    if (!term) return;
    const buffer = term.buffer.active;
    const currentLine = buffer.viewportY + buffer.cursorY;
    const preview = buffer.getLine(currentLine)?.translateToString(true).trim() || `Line ${currentLine + 1}`;
    setBookmarks((prev) => {
      if (prev.some((b) => b.line === currentLine)) return prev;
      return [...prev, { line: currentLine, preview: preview.slice(0, 120) }].sort((a, b) => a.line - b.line);
    });
    onToast?.(`Bookmarked line ${currentLine + 1}`, 'success');
  }, [onToast]);

  const jumpToNextBookmark = useCallback(() => {
    if (bookmarks.length === 0) {
      onToast?.('No terminal bookmarks', 'error');
      return;
    }
    const term = termRef.current;
    if (!term) return;
    const currentLine = term.buffer.active.viewportY + term.buffer.active.cursorY;
    const next = bookmarks.find((b) => b.line > currentLine) || bookmarks[0]!;
    jumpToLine(next.line);
    onToast?.(`Jumped to bookmark at line ${next.line + 1}`, 'success');
  }, [bookmarks, jumpToLine, onToast]);

  const exportTerminalLog = useCallback(() => {
    const text =
      recording && recordingChunksRef.current.length > 0
        ? recordingChunksRef.current.join('')
        : getAllBufferLines().join('\n');
    if (!text.trim()) {
      onToast?.('Nothing to export', 'error');
      return;
    }
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    a.href = url;
    a.download = `terminal-${sessionId}-${stamp}.log`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast?.('Terminal log exported', 'success');
  }, [getAllBufferLines, onToast, recording, sessionId]);

  const toggleRecording = useCallback(() => {
    setRecording((prev) => {
      const next = !prev;
      if (next) {
        recordingChunksRef.current = [];
        onToast?.('Session recording started', 'success');
      } else {
        onToast?.('Session recording stopped', 'success');
      }
      return next;
    });
  }, [onToast]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(bookmarksStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Array<{ line: number; preview: string }>;
      setBookmarks(Array.isArray(parsed) ? parsed : []);
    } catch {
      setBookmarks([]);
    }
  }, [bookmarksStorageKey]);

  useEffect(() => {
    localStorage.setItem(bookmarksStorageKey, JSON.stringify(bookmarks));
  }, [bookmarks, bookmarksStorageKey]);

  useEffect(() => {
    recordingRef.current = recording;
  }, [recording]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const container = containerRef.current;
      const isTerminalFocused = !!(container && document.activeElement && container.contains(document.activeElement));
      if (!isTerminalFocused) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (searchOpen && e.key === 'F3') {
        e.preventDefault();
        jumpSearch(e.shiftKey ? -1 : 1);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        void handleCopySelection();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        void handlePasteFromClipboard();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleSelectAll();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        addBookmark();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        jumpToNextBookmark();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        toggleRecording();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        exportTerminalLog();
        return;
      }

      if (searchOpen && e.key === 'Escape') {
        setSearchOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    addBookmark,
    exportTerminalLog,
    handleCopySelection,
    handlePasteFromClipboard,
    handleSelectAll,
    jumpToNextBookmark,
    jumpSearch,
    searchOpen,
    toggleRecording,
  ]);

  useEffect(() => {
    if (!searchOpen || !searchQuery.trim()) return;
    runSearch(searchQuery, 1, true);
  }, [runSearch, searchCaseSensitive, searchOpen, searchQuery, searchRegex]);

  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current; // capture for cleanup closure
    const heartbeat = heartbeatRef.current;

    const initialFontSize = fontSize ?? (isMobile ? 13 : 14);

    const term = new XTerm({
      cursorBlink: !isMobile,
      allowProposedApi: true,
      fontSize: initialFontSize,
      fontFamily: "'SF Mono', 'Monaco', 'Menlo', 'Courier New', monospace",
      theme: {
        background: '#1a1b26',
        foreground: '#c0caf5',
        cursor: '#c0caf5',
        selectionBackground: '#33467c',
        black: '#15161e',
        red: '#f7768e',
        green: '#9ece6a',
        yellow: '#e0af68',
        blue: '#7aa2f7',
        magenta: '#bb9af7',
        cyan: '#7dcfff',
        white: '#a9b1d6',
        brightBlack: '#414868',
        brightRed: '#f7768e',
        brightGreen: '#9ece6a',
        brightYellow: '#e0af68',
        brightBlue: '#7aa2f7',
        brightMagenta: '#bb9af7',
        brightCyan: '#7dcfff',
        brightWhite: '#c0caf5',
      },
    });

    const fitAddon = new FitAddon();
    const webLinksAddon = new WebLinksAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(webLinksAddon);
    term.open(container);
    // Canvas renderer must be loaded after open() — dramatically faster than DOM renderer
    try {
      term.loadAddon(new CanvasAddon());
    } catch {
      // Fall back to DOM renderer silently if canvas is unavailable
    }

    termRef.current = term;
    fitAddonRef.current = fitAddon;
    reconnectDelayRef.current = 1000;
    consecutiveFailsRef.current = 0;

    let disposed = false;
    let receivedData = false;

    // Write batching: collect WS messages and flush once per animation frame
    // to avoid rendering jank from many rapid small writes
    let writeBuffer = '';
    let writeFrame: number | null = null;

    // Phase 3.1: Task detection state
    let lastCommandRef = '';
    let taskActive = false;
    let lastCommandSubmittedAt = 0;

    const stripAnsi = (text: string): string =>
      text
        .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
        .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '')
        .replace(/\r/g, '');

    const hasOsc133CommandDone = (text: string): boolean => /\x1b\]133;D(?:;[0-9]+)?(?:\x07|\x1b\\)/.test(text);
    const hasOsc133PromptStart = (text: string): boolean => /\x1b\]133;A(?:;[^\x07\x1b]*)?(?:\x07|\x1b\\)/.test(text);
    const fallbackPromptDetected = (text: string): boolean => {
      const clean = stripAnsi(text).trimEnd();
      if (!clean) return false;
      const lastLine = clean.split('\n').at(-1) || '';
      return /(?:^| )(\$|#|❯|›|➜)\s*$/.test(lastLine);
    };

    // Terminal input handler — always active regardless of WS state
    const onData = term.onData((data) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(data);

        // Phase 3.1: Detect long-running command start
        // Check if data is a newline (command submission)
        if (data === '\r' || data === '\n') {
          const command = lastCommandRef.trim();
          if (command) {
            onCommandSubmittedRef.current?.(command);
          }
          if (command && !taskActive) {
            lastCommandSubmittedAt = Date.now();
            for (const { pattern, name } of LONG_RUNNING_PATTERNS) {
              if (pattern.test(command)) {
                taskActive = true;
                if (!disposed && onActiveTaskRef.current) {
                  activeTaskRef.current = name;
                  onActiveTaskRef.current(name);
                }
                break;
              }
            }
          }
          lastCommandRef = '';
        } else if (data.charCodeAt(0) >= 32) {
          // Printable character - append to command buffer
          lastCommandRef += data;
        } else if (data === '\x7f' || data === '\x08') {
          // Backspace - remove last character
          lastCommandRef = lastCommandRef.slice(0, -1);
        } else if (data === '\x15') {
          // Ctrl+U - clear line
          lastCommandRef = '';
        }
      }
    });

    // Belt-and-suspenders paste: catches browser right-click→Paste and
    // programmatic paste events that xterm.js might not intercept on all browsers.
    const onContainerPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData('text');
      if (text && wsRef.current?.readyState === WebSocket.OPEN) {
        e.preventDefault();
        wsRef.current.send(text);
      }
    };
    container.addEventListener('paste', onContainerPaste);

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      setContextMenu({ x: e.clientX, y: e.clientY });
    };
    container.addEventListener('contextmenu', onContextMenu);

    const onResize = term.onResize(({ cols, rows }) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'resize', cols, rows }));
      }
    });

    function flushWriteBuffer() {
      if (writeBuffer) {
        term.write(writeBuffer);
        writeBuffer = '';
      }
      writeFrame = null;
    }

    function isScrolledToBottom(viewport: HTMLElement): boolean {
      const scrollBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      return scrollBottom < 30; // 30px tolerance for fractional pixels
    }

    function scrollTerminalToBottom(instant = false) {
      const viewport = viewportRef.current;
      if (!viewport) return;
      if (instant) {
        termRef.current?.scrollToBottom(); // xterm API - instant
      } else {
        viewport.scrollTop = viewport.scrollHeight; // Native - smooth
      }
    }

    function connect() {
      if (disposed) return;

      // Close any existing connection before opening a new one to prevent
      // duplicate WS connections (e.g. heartbeat + visibility + online all firing)
      const prev = wsRef.current;
      if (prev && (prev.readyState === WebSocket.CONNECTING || prev.readyState === WebSocket.OPEN)) {
        prev.onclose = null; // Prevent reconnect cascade from closing the old one
        prev.close();
      }

      const wsUrl = buildWsUrl('/ws/terminal', { session: sessionId, cols: term.cols, rows: term.rows });
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        consecutiveFailsRef.current = 0;
        reconnectDelayRef.current = 1000;

        // Client-side heartbeat: detect silent iOS connection deaths
        startHeartbeat(ws, heartbeat);
      };

      ws.onmessage = (event) => {
        receivedData = true;
        heartbeatOnMessage(heartbeat);
        const data = event.data as string;
        if (recordingRef.current) {
          recordingChunksRef.current.push(data);
        }

        // Heartbeat pong — exact string match avoids JSON.parse overhead
        // on high-volume terminal output
        if (data === '{"type":"pong"}') return;
        onActivityRef.current?.();

        // Phase 3.1: Task detection
        // Check for command start (user input sent via onData)
        // and command completion (prompt pattern in output)
        const isPrompt = hasOsc133CommandDone(data) || hasOsc133PromptStart(data) || fallbackPromptDetected(data);
        const enoughTimeElapsed = Date.now() - lastCommandSubmittedAt > 150;
        if (taskActive && isPrompt && enoughTimeElapsed) {
          // Command completed - clear task
          taskActive = false;
          if (!disposed && onActiveTaskRef.current && activeTaskRef.current) {
            activeTaskRef.current = null;
            onActiveTaskRef.current(null);
          }
        }

        // Detect server-sent exit message
        if (data.includes('[Process exited with code')) {
          // Flush pending writes before the exit message
          if (writeFrame !== null) {
            cancelAnimationFrame(writeFrame);
            flushWriteBuffer();
          }
          term.write(data);
          if (!disposed && onDiedRef.current) {
            onDiedRef.current();
          }
          return;
        }
        // Batch writes into a single animation frame for smoother rendering
        writeBuffer += data;
        if (writeFrame === null) {
          writeFrame = requestAnimationFrame(flushWriteBuffer);
        }
      };

      ws.onclose = () => {
        stopHeartbeat(heartbeat);
        if (disposed) return;

        consecutiveFailsRef.current++;

        // If we've failed too many times without ever getting data, the terminal is probably dead
        if (consecutiveFailsRef.current >= 5 && !receivedData) {
          term.write('\r\n\x1b[31m[Terminal connection failed — terminal may have exited]\x1b[0m\r\n');
          if (onDied) onDied();
          return;
        }

        if (shouldReconnectOnClose(olRefs)) {
          term.write('\r\n\x1b[33m[Reconnecting...]\x1b[0m\r\n');
          const delay = reconnectDelayRef.current;
          reconnectTimerRef.current = setTimeout(connect, delay);
          reconnectDelayRef.current = Math.min(delay * 1.5, 15000);
        } else {
          term.write('\r\n\x1b[33m[Offline — waiting for network...]\x1b[0m\r\n');
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    // Fit the terminal BEFORE connecting so the PTY gets correct dimensions
    requestAnimationFrame(() => {
      const viewport = container.querySelector('.xterm-viewport') as HTMLElement;
      if (viewport) {
        viewportRef.current = viewport;

        if (isMobile) {
          // Force touch-action:none on xterm-screen directly — iOS Safari
          // ignores inherited touch-action from ancestors, causing native
          // gesture handling to swallow touch events before JS sees them.
          // Belt-and-suspenders: also set via CSS (.app.mobile .xterm-screen).
          const screen = container.querySelector('.xterm-screen') as HTMLElement;
          if (screen) screen.style.touchAction = 'none';
          viewport.style.touchAction = 'none';

          const handleScroll = () => {
            wasAtBottomRef.current = isScrolledToBottom(viewport);
          };
          viewport.addEventListener('scroll', handleScroll, { passive: true });

          // === Mobile touch: scroll, momentum, long-press, text selection ===
          //
          // xterm.js's built-in touch scroll relies on manipulating
          // .xterm-viewport.scrollTop, but .xterm-screen is a SIBLING of
          // .xterm-viewport — touch events never bubble through it, and the
          // JS fallback in Viewport.handleTouchMove is unreliable on iOS.
          //
          // We bypass it entirely: capture-phase handlers intercept touch
          // before xterm sees it, and we call term.scrollLines() — xterm's
          // own public API — to scroll the buffer directly.
          let activeTouchId: number | null = null;
          let startX = 0;
          let startY = 0;
          let lastY = 0;
          let isScrolling = false;
          let isSelecting = false; // drag-to-select mode after long-press
          let selAnchorCol = 0; // selection anchor (where long-press started)
          let selAnchorRow = 0;
          let scrollAccum = 0; // sub-line accumulator
          let lpTimer: ReturnType<typeof setTimeout> | undefined;
          const velSamples: Array<{ y: number; t: number }> = [];
          let momentumFrame: number | null = null;
          let momentumAccum = 0;

          const lineHeight = () => viewport.clientHeight / term.rows;
          const charWidth = () => viewport.clientWidth / term.cols;

          // Scroll helper: handles both normal viewport scrolling and
          // mouse-mode scrolling (e.g. tmux with `mouse on`).
          // When mouse tracking is active, xterm's alternate buffer has
          // no scrollback so term.scrollLines() is a no-op. Instead we
          // send SGR-encoded mouse wheel events through the WebSocket so
          // tmux receives them and scrolls its own history.
          const doScroll = (lines: number) => {
            if (lines === 0) return;
            if (term.modes.mouseTrackingMode !== 'none') {
              // Mouse mode active — send wheel events to the application
              const ws = wsRef.current;
              if (!ws || ws.readyState !== WebSocket.OPEN) return;
              const col = Math.floor(term.cols / 2) + 1; // 1-indexed center
              const row = Math.floor(term.rows / 2) + 1;
              const code = lines > 0 ? 65 : 64; // 65=wheel-down, 64=wheel-up
              const count = Math.abs(lines);
              let data = '';
              for (let i = 0; i < count; i++) {
                data += `\x1b[<${code};${col};${row}M`;
              }
              ws.send(data);
            } else {
              term.scrollLines(lines);
            }
          };

          // Convert touch position to buffer (col, row)
          const touchToCell = (clientX: number, clientY: number) => {
            const lh = lineHeight();
            const cw = charWidth();
            const rect = viewport.getBoundingClientRect();
            const col = Math.min(Math.max(Math.floor((clientX - rect.left) / cw), 0), term.cols - 1);
            const row = Math.min(Math.max(Math.floor((clientY - rect.top) / lh), 0), term.rows - 1);
            return { col, bufRow: row + term.buffer.active.viewportY };
          };

          const cancelMomentum = () => {
            if (momentumFrame !== null) {
              cancelAnimationFrame(momentumFrame);
              momentumFrame = null;
            }
            momentumAccum = 0;
          };
          const cancelLongPress = () => {
            if (lpTimer !== undefined) {
              clearTimeout(lpTimer);
              lpTimer = undefined;
            }
          };
          const reset = () => {
            cancelMomentum();
            cancelLongPress();
            activeTouchId = null;
            isScrolling = false;
            isSelecting = false;
            scrollAccum = 0;
          };

          // --- touchstart (capture, passive) ---
          const onStart = (e: TouchEvent) => {
            if (e.touches.length !== 1) {
              reset();
              return;
            }
            cancelMomentum();
            const t = e.touches[0]!;
            activeTouchId = t.identifier;
            startX = t.clientX;
            startY = t.clientY;
            lastY = t.pageY;
            isScrolling = false;
            isSelecting = false;
            scrollAccum = 0;
            velSamples.length = 0;
            velSamples.push({ y: t.pageY, t: performance.now() });

            const lx = t.clientX,
              ly = t.clientY;
            lpTimer = setTimeout(() => {
              lpTimer = undefined;
              if (!isScrolling) {
                // Enter drag-to-select mode
                isSelecting = true;
                haptic(15);

                // Set anchor at touch position
                const { col, bufRow } = touchToCell(lx, ly);
                selAnchorCol = col;
                selAnchorRow = bufRow;

                // Initial selection: select the word under the finger
                const line = term.buffer.active.getLine(bufRow);
                if (line) {
                  const text = line.translateToString(true);
                  let wStart = col;
                  let wEnd = col;
                  while (wStart > 0 && /\S/.test(text[wStart - 1] ?? '')) wStart--;
                  while (wEnd < text.length - 1 && /\S/.test(text[wEnd + 1] ?? '')) wEnd++;
                  const len = wEnd - wStart + 1;
                  if (len > 0 && text.slice(wStart, wEnd + 1).trim()) {
                    term.select(wStart, bufRow, len);
                  } else {
                    // No word — select single char as visual feedback
                    term.select(col, bufRow, 1);
                  }
                }
              }
            }, 500);
          };

          // --- touchmove (capture, non-passive) ---
          const onMove = (e: TouchEvent) => {
            if (e.touches.length !== 1) {
              reset();
              return;
            }
            const t = e.touches[0]!;

            // Re-init after multi-touch ended
            if (activeTouchId === null) {
              activeTouchId = t.identifier;
              startX = t.clientX;
              startY = t.clientY;
              lastY = t.pageY;
              isScrolling = false;
              isSelecting = false;
              scrollAccum = 0;
              velSamples.length = 0;
              velSamples.push({ y: t.pageY, t: performance.now() });
              return;
            }
            if (t.identifier !== activeTouchId) return;

            // In selection mode: drag extends the selection
            if (isSelecting) {
              e.preventDefault();
              e.stopPropagation();

              const { col: curCol, bufRow: curRow } = touchToCell(t.clientX, t.clientY);

              // Determine start and end (handle dragging backwards)
              let sCol: number, sRow: number, eCol: number, eRow: number;
              if (curRow < selAnchorRow || (curRow === selAnchorRow && curCol < selAnchorCol)) {
                sCol = curCol;
                sRow = curRow;
                eCol = selAnchorCol;
                eRow = selAnchorRow;
              } else {
                sCol = selAnchorCol;
                sRow = selAnchorRow;
                eCol = curCol;
                eRow = curRow;
              }

              // Calculate selection length spanning rows
              const cols = term.cols;
              let length: number;
              if (sRow === eRow) {
                length = eCol - sCol + 1;
              } else {
                length = cols - sCol + (eRow - sRow - 1) * cols + eCol + 1;
              }

              if (length > 0) {
                term.select(sCol, sRow, length);
              }
              return;
            }

            const dy = t.clientY - startY;
            const dx = t.clientX - startX;
            if (Math.abs(dy) > 10 || Math.abs(dx) > 10) cancelLongPress();

            if (!isScrolling && Math.abs(dy) > 5) {
              isScrolling = true;
              cancelLongPress();
            }

            if (isScrolling) {
              e.preventDefault();
              e.stopPropagation();

              const deltaPx = lastY - t.pageY; // positive = scroll down
              const lh = lineHeight();
              scrollAccum += deltaPx / lh;
              const lines = Math.trunc(scrollAccum);
              if (lines !== 0) {
                doScroll(lines);
                scrollAccum -= lines;
              }

              velSamples.push({ y: t.pageY, t: performance.now() });
              if (velSamples.length > 6) velSamples.shift();
            }

            lastY = t.pageY;
          };

          // --- touchend (capture, passive) ---
          const onEnd = (e: TouchEvent) => {
            let found = false;
            for (let i = 0; i < e.changedTouches.length; i++) {
              if (e.changedTouches[i]!.identifier === activeTouchId) {
                found = true;
                break;
              }
            }
            if (!found) return;
            cancelLongPress();

            // Selection mode: show context menu on release
            if (isSelecting) {
              e.stopPropagation();
              const touch = e.changedTouches[0]!;
              const sel = term.getSelection();
              if (sel && sel.trim()) {
                setContextMenu({ x: touch.clientX, y: touch.clientY });
              }
              isSelecting = false;
              activeTouchId = null;
              return;
            }

            if (isScrolling) {
              e.stopPropagation();
              // Momentum
              if (velSamples.length >= 2) {
                const last = velSamples[velSamples.length - 1]!;
                const first = velSamples[0]!;
                const dt = last.t - first.t;
                if (dt > 0 && dt < 300) {
                  let vel = -(last.y - first.y) / dt; // px/ms
                  if (Math.abs(vel) > 0.3) {
                    vel = Math.max(-4, Math.min(4, vel));
                    let lastTime = performance.now();
                    momentumAccum = 0;

                    const step = () => {
                      const now = performance.now();
                      const frameDt = now - lastTime;
                      lastTime = now;

                      const lh = lineHeight();
                      momentumAccum += (vel * frameDt) / lh;
                      const lines = Math.trunc(momentumAccum);
                      if (lines !== 0) {
                        doScroll(lines);
                        momentumAccum -= lines;
                      }

                      vel *= Math.pow(0.97, frameDt / 16);
                      if (Math.abs(vel) > 0.05) {
                        momentumFrame = requestAnimationFrame(step);
                      } else {
                        momentumFrame = null;
                      }
                    };
                    momentumFrame = requestAnimationFrame(step);
                  }
                }
              }
            }

            activeTouchId = null;
            isScrolling = false;
            scrollAccum = 0;
          };

          // Capture phase fires before xterm.js's bubbling handlers on .xterm
          container.addEventListener('touchstart', onStart, { capture: true, passive: true });
          container.addEventListener('touchmove', onMove, { capture: true, passive: false });
          container.addEventListener('touchend', onEnd, { capture: true, passive: true });
          container.addEventListener('touchcancel', reset, { capture: true, passive: true });

          scrollCleanupRef.current = () => {
            viewport.removeEventListener('scroll', handleScroll);
            container.removeEventListener('touchstart', onStart, { capture: true } as EventListenerOptions);
            container.removeEventListener('touchmove', onMove, { capture: true } as EventListenerOptions);
            container.removeEventListener('touchend', onEnd, { capture: true } as EventListenerOptions);
            container.removeEventListener('touchcancel', reset, { capture: true } as EventListenerOptions);
            reset();
          };
        }
      }

      fitAddon.fit();
      connect();
    });

    // Reconnect immediately when app returns to foreground (iOS suspends WS)
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !disposed) {
        const ws = wsRef.current;
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          clearTimeout(reconnectTimerRef.current);
          reconnectDelayRef.current = 1000;
          consecutiveFailsRef.current = 0;
          connect();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Shared refs for online/offline utility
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

    // Network offline/online detection — avoid pointless reconnects without network
    const onOffline = () => {
      handleOffline(olRefs);
    };
    const onOnline = () => {
      consecutiveFailsRef.current = 0;
      handleOnline(olRefs);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    let resizeFrame: ReturnType<typeof setTimeout> | null = null;
    const resizeObserver = new ResizeObserver((entries) => {
      const { width, height } = entries[0]!.contentRect;
      if (width > 0 && height > 0) {
        if (resizeFrame !== null) clearTimeout(resizeFrame);
        resizeFrame = setTimeout(() => {
          resizeFrame = null;
          fitAddon.fit();
        }, 50);
      }
    });
    resizeObserver.observe(container);

    const handleWindowResize = () => {
      if (container.offsetWidth > 0 && container.offsetHeight > 0) {
        fitAddon.fit();
      }
    };
    window.addEventListener('resize', handleWindowResize);

    // Handle virtual keyboard resize on mobile (visualViewport API)
    let vpHandler: (() => void) | null = null;
    if (isMobile && window.visualViewport) {
      vpHandler = () => {
        const el = container;
        const viewport = viewportRef.current;
        if (!el || el.offsetWidth <= 0 || el.offsetHeight <= 0) return;

        // Get cursor position BEFORE resize (dimensions change after fit)
        const term = termRef.current;
        const buffer = term?.buffer.active;
        const cursorY = buffer?.cursorY ?? 0;
        const viewportY = buffer?.viewportY ?? 0;
        const rows = term?.rows ?? 24;

        // Check if cursor was visible before resize
        const cursorWasVisible = cursorY >= viewportY && cursorY < viewportY + rows;

        // Resize terminal dimensions
        fitAddon.fit();

        // Smart scroll logic after resize
        requestAnimationFrame(() => {
          if (!viewport) return;

          // Auto-scroll if: (1) user was at bottom OR (2) cursor was visible
          if (wasAtBottomRef.current || cursorWasVisible) {
            scrollTerminalToBottom(true); // Instant scroll
            wasAtBottomRef.current = true; // Reset to bottom state
          }
          // Otherwise: maintain scroll position (do nothing)
        });
      };
      window.visualViewport.addEventListener('resize', vpHandler);
    }

    // Pinch-to-zoom gesture handler (mobile only)
    let pinchCleanup: (() => void) | null = null;
    if (isMobile && container) {
      let pinchInitialDistance = 0;
      let pinchStartFontSize = term.options.fontSize ?? 13;
      let pinchCurrentFontSize = pinchStartFontSize;

      const getDistance = (t1: Touch, t2: Touch) => {
        const dx = t1.clientX - t2.clientX;
        const dy = t1.clientY - t2.clientY;
        return Math.sqrt(dx * dx + dy * dy);
      };

      const onPinchStart = (e: TouchEvent) => {
        if (e.touches.length === 2) {
          pinchInitialDistance = getDistance(e.touches[0]!, e.touches[1]!);
          pinchStartFontSize = term.options.fontSize ?? 13;
          pinchCurrentFontSize = pinchStartFontSize;
        }
      };

      const onPinchMove = (e: TouchEvent) => {
        if (e.touches.length !== 2) return;
        e.preventDefault();
        const currentDistance = getDistance(e.touches[0]!, e.touches[1]!);
        const scale = currentDistance / pinchInitialDistance;
        const newSize = Math.round(Math.min(Math.max(pinchStartFontSize * scale, 9), 20));
        if (newSize !== pinchCurrentFontSize) {
          pinchCurrentFontSize = newSize;
          term.options.fontSize = newSize;
          fitAddon.fit();
        }
      };

      const onPinchEnd = (e: TouchEvent) => {
        if (e.touches.length < 2 && pinchCurrentFontSize !== pinchStartFontSize) {
          onFontSizeChange?.(pinchCurrentFontSize);
        }
      };

      container.addEventListener('touchstart', onPinchStart, { passive: true });
      container.addEventListener('touchmove', onPinchMove, { passive: false });
      container.addEventListener('touchend', onPinchEnd, { passive: true });

      pinchCleanup = () => {
        container.removeEventListener('touchstart', onPinchStart);
        container.removeEventListener('touchmove', onPinchMove);
        container.removeEventListener('touchend', onPinchEnd);
      };
    }

    return () => {
      disposed = true;
      if (writeFrame !== null) cancelAnimationFrame(writeFrame);
      if (resizeFrame !== null) clearTimeout(resizeFrame);
      container.removeEventListener('paste', onContainerPaste);
      container.removeEventListener('contextmenu', onContextMenu);
      clearTimeout(reconnectTimerRef.current);
      stopHeartbeat(heartbeat);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('resize', handleWindowResize);
      if (vpHandler && window.visualViewport) {
        window.visualViewport.removeEventListener('resize', vpHandler);
      }
      scrollCleanupRef.current?.(); // Clean up scroll listener
      pinchCleanup?.();
      resizeObserver.disconnect();
      onData.dispose();
      onResize.dispose();
      wsRef.current?.close();
      term.dispose();
    };
  }, [sessionId, projectDir, isMobile]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync fontSize prop changes to the live terminal instance
  useEffect(() => {
    if (fontSize && termRef.current && fitAddonRef.current) {
      termRef.current.options.fontSize = fontSize;
      fitAddonRef.current.fit();
    }
  }, [fontSize]);

  return (
    <>
      <div ref={containerRef} className="terminal-container" />
      {searchOpen && (
        <div className="terminal-search-bar">
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.altKey && e.key.toLowerCase() === 'c') {
                e.preventDefault();
                setSearchCaseSensitive((prev) => !prev);
                return;
              }
              if (e.altKey && e.key.toLowerCase() === 'r') {
                e.preventDefault();
                setSearchRegex((prev) => !prev);
                return;
              }
              if (e.key === 'Enter') {
                const key = `${searchQuery.trim()}|${searchCaseSensitive ? '1' : '0'}|${searchRegex ? '1' : '0'}`;
                if (searchMatches.length > 0 && key === searchRunKey) {
                  jumpSearch(e.shiftKey ? -1 : 1);
                } else {
                  runSearch(searchQuery, e.shiftKey ? -1 : 1);
                }
                e.preventDefault();
              }
              if (e.key === 'Escape') {
                setSearchOpen(false);
                e.preventDefault();
              }
            }}
            placeholder="Find in scrollback..."
          />
          <button
            className={`terminal-search-toggle ${searchCaseSensitive ? 'active' : ''}`}
            onClick={() => setSearchCaseSensitive((prev) => !prev)}
            title="Toggle case sensitive (Alt+C)"
          >
            Aa
          </button>
          <button
            className={`terminal-search-toggle ${searchRegex ? 'active' : ''}`}
            onClick={() => setSearchRegex((prev) => !prev)}
            title="Toggle regex (Alt+R)"
          >
            .*
          </button>
          <span className="terminal-search-count">
            {searchMatches.length > 0 ? `${activeMatchIdx + 1}/${searchMatches.length}` : '0/0'}
          </span>
          <button onClick={() => jumpSearch(-1)} disabled={searchMatches.length === 0}>
            Prev
          </button>
          <button onClick={() => jumpSearch(1)} disabled={searchMatches.length === 0}>
            Next
          </button>
          <button onClick={() => runSearch(searchQuery)}>Find</button>
          <button onClick={() => setSearchOpen(false)}>Close</button>
        </div>
      )}

      {contextMenu && (
        <>
          {/* Backdrop to dismiss menu */}
          <div
            className="terminal-context-backdrop"
            onClick={() => setContextMenu(null)}
            onTouchStart={() => setContextMenu(null)}
          />

          {/* Context menu */}
          <div
            className="terminal-context-menu"
            style={{
              left: Math.min(contextMenu.x, window.innerWidth - 180),
              top: Math.min(contextMenu.y, window.innerHeight - 150),
            }}
          >
            <button
              className="terminal-context-item"
              onClick={handleCopySelection}
              disabled={!termRef.current?.getSelection()?.trim()}
            >
              {copyStatus === 'copied' ? '✓ Copied!' : 'Copy Selection'}
            </button>

            <div className="terminal-context-separator" />

            <button className="terminal-context-item" onClick={handleCopyAll}>
              {copyStatus === 'copied' ? '✓ Copied!' : 'Copy All'}
            </button>

            <button
              className="terminal-context-item"
              onClick={() => {
                void handlePasteFromClipboard();
                setContextMenu(null);
              }}
            >
              Paste
            </button>

            <button
              className="terminal-context-item"
              onClick={() => {
                handleSelectAll();
              }}
            >
              Select All
            </button>

            <div className="terminal-context-separator" />

            <button
              className="terminal-context-item"
              onClick={() => {
                addBookmark();
                setContextMenu(null);
              }}
            >
              Add Bookmark
            </button>

            <button
              className="terminal-context-item"
              onClick={() => {
                jumpToNextBookmark();
                setContextMenu(null);
              }}
            >
              Next Bookmark
            </button>

            <button
              className="terminal-context-item"
              onClick={() => {
                toggleRecording();
                setContextMenu(null);
              }}
            >
              {recording ? 'Stop Recording' : 'Start Recording'}
            </button>

            <button
              className="terminal-context-item"
              onClick={() => {
                exportTerminalLog();
                setContextMenu(null);
              }}
            >
              Export Log
            </button>

            {onSendToChat && termRef.current?.getSelection()?.trim() && (
              <>
                <div className="terminal-context-separator" />
                <button
                  className="terminal-context-item"
                  onClick={() => {
                    const sel = termRef.current?.getSelection() || '';
                    if (sel.trim()) {
                      onSendToChat(`\`\`\`\n${sel}\n\`\`\``);
                      setContextMenu(null);
                    }
                  }}
                >
                  Send to Chat
                </button>
              </>
            )}

            <div className="terminal-context-separator" />

            <button className="terminal-context-item terminal-context-cancel" onClick={() => setContextMenu(null)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </>
  );
});

export default Terminal;
