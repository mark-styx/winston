import { useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';

interface TerminalProps {
  sessionId?: string;
  projectDir?: string;
  isMobile?: boolean;
  fontSize?: number;
  onDied?: () => void;
  onFontSizeChange?: (size: number) => void;
}

export interface TerminalHandle {
  writeInput: (data: string) => void;
  clear: () => void;
  getSelection: () => string;
  focus: () => void;
  getBufferContent: (lines?: number) => string;
}

const Terminal = forwardRef<TerminalHandle, TerminalProps>(function Terminal(
  { sessionId = 'default', projectDir, isMobile, fontSize, onDied, onFontSizeChange },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const reconnectDelayRef = useRef(1000);
  const consecutiveFailsRef = useRef(0);
  const heartbeatIntervalRef = useRef<ReturnType<typeof setInterval>>();
  const heartbeatTimeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const lastMessageTimeRef = useRef(0);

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

  useEffect(() => {
    if (!containerRef.current) return;

    const initialFontSize = fontSize ?? (isMobile ? 13 : 14);

    const term = new XTerm({
      cursorBlink: true,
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
    term.open(containerRef.current);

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

    // Terminal input handler — always active regardless of WS state
    const onData = term.onData((data) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(data);
      }
    });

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

    function connect() {
      if (disposed) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/terminal?session=${sessionId}&cols=${term.cols}&rows=${term.rows}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        consecutiveFailsRef.current = 0;
        reconnectDelayRef.current = 1000;
        lastMessageTimeRef.current = Date.now();

        // Client-side heartbeat: detect silent iOS connection deaths
        clearInterval(heartbeatIntervalRef.current);
        clearTimeout(heartbeatTimeoutRef.current);
        heartbeatIntervalRef.current = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const idle = Date.now() - lastMessageTimeRef.current;
          if (idle >= 25000) {
            ws.send(JSON.stringify({ type: 'ping' }));
            clearTimeout(heartbeatTimeoutRef.current);
            heartbeatTimeoutRef.current = setTimeout(() => {
              if (Date.now() - lastMessageTimeRef.current >= 10000) {
                ws.close();
              }
            }, 10000);
          }
        }, 25000);

        // Sync PTY dimensions after connect/reconnect to prevent size mismatch
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
        term.focus();
      };

      ws.onmessage = (event) => {
        receivedData = true;
        lastMessageTimeRef.current = Date.now();
        clearTimeout(heartbeatTimeoutRef.current);
        const data = event.data as string;

        // Heartbeat pong — no terminal output needed
        try {
          const parsed = JSON.parse(data);
          if (parsed.type === 'pong') return;
        } catch {
          // Not JSON — normal terminal data, continue
        }

        // Detect server-sent exit message
        if (data.includes('[Process exited with code')) {
          // Flush pending writes before the exit message
          if (writeFrame !== null) {
            cancelAnimationFrame(writeFrame);
            flushWriteBuffer();
          }
          term.write(data);
          if (!disposed && onDied) {
            onDied();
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
        clearInterval(heartbeatIntervalRef.current);
        clearTimeout(heartbeatTimeoutRef.current);
        if (disposed) return;

        consecutiveFailsRef.current++;

        // If we've failed too many times without ever getting data, the terminal is probably dead
        if (consecutiveFailsRef.current >= 5 && !receivedData) {
          term.write('\r\n\x1b[31m[Terminal connection failed — terminal may have exited]\x1b[0m\r\n');
          if (onDied) onDied();
          return;
        }

        if (navigator.onLine) {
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

    // Network offline/online detection — avoid pointless reconnects without network
    const onOffline = () => {
      clearTimeout(reconnectTimerRef.current);
    };
    const onOnline = () => {
      if (disposed) return;
      reconnectDelayRef.current = 1000;
      clearTimeout(reconnectTimerRef.current);
      consecutiveFailsRef.current = 0;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        connect();
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    const resizeObserver = new ResizeObserver((entries) => {
      const { width, height } = entries[0]!.contentRect;
      if (width > 0 && height > 0) {
        fitAddon.fit();
      }
    });
    resizeObserver.observe(containerRef.current);

    const handleWindowResize = () => {
      const el = containerRef.current;
      if (el && el.offsetWidth > 0 && el.offsetHeight > 0) {
        fitAddon.fit();
      }
    };
    window.addEventListener('resize', handleWindowResize);

    // Handle virtual keyboard resize on mobile (visualViewport API)
    let vpHandler: (() => void) | null = null;
    if (isMobile && window.visualViewport) {
      vpHandler = () => {
        const el = containerRef.current;
        if (el && el.offsetWidth > 0 && el.offsetHeight > 0) {
          fitAddon.fit();
        }
      };
      window.visualViewport.addEventListener('resize', vpHandler);
    }

    // Pinch-to-zoom gesture handler (mobile only)
    let pinchCleanup: (() => void) | null = null;
    if (isMobile && containerRef.current) {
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

      const container = containerRef.current;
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
      clearTimeout(reconnectTimerRef.current);
      clearInterval(heartbeatIntervalRef.current);
      clearTimeout(heartbeatTimeoutRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('resize', handleWindowResize);
      if (vpHandler && window.visualViewport) {
        window.visualViewport.removeEventListener('resize', vpHandler);
      }
      pinchCleanup?.();
      resizeObserver.disconnect();
      onData.dispose();
      onResize.dispose();
      wsRef.current?.close();
      term.dispose();
    };
  }, [sessionId, projectDir, isMobile, onDied]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync fontSize prop changes to the live terminal instance
  useEffect(() => {
    if (fontSize && termRef.current && fitAddonRef.current) {
      termRef.current.options.fontSize = fontSize;
      fitAddonRef.current.fit();
    }
  }, [fontSize]);

  return <div ref={containerRef} className="terminal-container" />;
});

export default Terminal;
