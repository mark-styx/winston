import { useEffect, useRef, useImperativeHandle, forwardRef, useState, useCallback } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { startHeartbeat, heartbeatOnMessage, stopHeartbeat } from '../hooks/wsHeartbeat';
import type { HeartbeatRefs } from '../hooks/wsHeartbeat';
import { handleOffline, handleOnline, shouldReconnectOnClose } from '../hooks/wsOnlineOffline';
import type { OnlineOfflineRefs } from '../hooks/wsOnlineOffline';

interface TerminalProps {
  sessionId?: string;
  projectDir?: string;
  isMobile?: boolean;
  fontSize?: number;
  onDied?: () => void;
  onFontSizeChange?: (size: number) => void;
  onToast?: (msg: string, type: 'success' | 'error') => void;
  onSendToChat?: (text: string) => void;
}

export interface TerminalHandle {
  writeInput: (data: string) => void;
  clear: () => void;
  getSelection: () => string;
  focus: () => void;
  getBufferContent: (lines?: number) => string;
}

const Terminal = forwardRef<TerminalHandle, TerminalProps>(function Terminal(
  { sessionId = 'default', projectDir, isMobile, fontSize, onDied, onFontSizeChange, onToast, onSendToChat },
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

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied'>('idle');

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
      await navigator.clipboard.writeText(selection);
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

  // Copy all terminal content handler
  const handleCopyAll = useCallback(async () => {
    const term = termRef.current;
    if (!term) return;

    // Get all buffer content (visible + scrollback)
    const buffer = term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i);
      if (line) lines.push(line.translateToString(true));
    }

    // Trim trailing empty lines
    while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') {
      lines.pop();
    }

    const text = lines.join('\n');
    if (!text.trim()) {
      onToast?.('Terminal is empty', 'error');
      return;
    }

    try {
      await navigator.clipboard.writeText(text);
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
  }, [onToast]);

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

    // Snapshot restore: if we have a canvas screenshot from the previous page
    // load, display it as an image overlay so the terminal appears populated
    // before the WebSocket reconnects. serializeAddon.serialize() returns empty
    // for tmux-backed terminals (alternate buffer issue), so we capture the
    // actual rendered pixels instead.
    const snapshotKey = `winston-term-snapshot-${sessionId}`;
    const snapshot = sessionStorage.getItem(snapshotKey);
    let restoredFromSnapshot = false;
    let screenshotEl: HTMLImageElement | null = null;

    if (snapshot && snapshot.startsWith('data:image/')) {
      sessionStorage.removeItem(snapshotKey);
      restoredFromSnapshot = true;

      // Remove the CSS-level opacity override once no snapshots remain.
      let hasMore = false;
      for (let i = 0; i < sessionStorage.length; i++) {
        if ((sessionStorage.key(i) || '').indexOf('winston-term-snapshot-') === 0) {
          hasMore = true;
          break;
        }
      }
      if (!hasMore) {
        document.documentElement.classList.remove('has-term-snapshot');
      }

      // Insert screenshot as an image overlay on top of the xterm canvas.
      // The .xterm element (position:relative) is our positioning context.
      const xtermEl = containerRef.current?.querySelector('.xterm');
      if (xtermEl && snapshot) {
        screenshotEl = document.createElement('img');
        screenshotEl.src = snapshot;
        screenshotEl.style.cssText =
          'position:absolute;top:0;left:0;width:100%;height:100%;z-index:5;pointer-events:none;';
        xtermEl.appendChild(screenshotEl);
      }
    }

    // Save terminal canvas screenshot to sessionStorage on page unload so the
    // next page load can display it instantly as a visual placeholder.
    const handleBeforeUnload = () => {
      try {
        const screenEl = containerRef.current?.querySelector('.xterm-screen');
        if (!screenEl) return;
        const canvases = Array.from(screenEl.querySelectorAll('canvas'));
        if (canvases.length === 0) return;

        // Composite all xterm canvas layers into one image
        const first = canvases[0]!;
        const composite = document.createElement('canvas');
        composite.width = first.width;
        composite.height = first.height;
        const ctx = composite.getContext('2d');
        if (!ctx) return;

        for (const c of canvases) {
          ctx.drawImage(c, 0, 0);
        }

        sessionStorage.setItem(snapshotKey, composite.toDataURL('image/png'));
      } catch {
        // Canvas capture can fail if terminal is in a bad state — ignore
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    // Smooth reveal: hide terminal during initial data burst (scrollback + tmux redraw),
    // then fade in once data settles. Prevents the flash of colorless scrollback
    // followed by tmux's screen redraw.
    // When restored from snapshot, skip the fade — terminal already has content.
    let revealed = restoredFromSnapshot;
    if (restoredFromSnapshot) {
      containerRef.current?.classList.add('terminal-ready');
    } else {
      containerRef.current?.classList.remove('terminal-ready');
    }
    let revealTimer: ReturnType<typeof setTimeout>;
    let revealDeadline = 0;

    function revealTerminal() {
      if (revealed) return;
      revealed = true;
      clearTimeout(revealTimer);
      containerRef.current?.classList.add('terminal-ready');
      // Fade out screenshot overlay once real terminal content is visible
      if (screenshotEl) {
        screenshotEl.style.transition = 'opacity 80ms ease-out';
        screenshotEl.style.opacity = '0';
        setTimeout(() => {
          screenshotEl?.remove();
          screenshotEl = null;
        }, 80);
      }
    }

    function scheduleReveal() {
      if (revealed) return;
      // First data? Set a hard deadline so continuous output still reveals
      if (!revealDeadline) revealDeadline = Date.now() + 300;
      // Past deadline — reveal now
      if (Date.now() >= revealDeadline) {
        revealTerminal();
        return;
      }
      // Reset settle timer — reveal 80ms after data stops arriving
      clearTimeout(revealTimer);
      revealTimer = setTimeout(revealTerminal, 80);
    }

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

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/terminal?session=${sessionId}&cols=${term.cols}&rows=${term.rows}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        consecutiveFailsRef.current = 0;
        reconnectDelayRef.current = 1000;

        // Client-side heartbeat: detect silent iOS connection deaths
        startHeartbeat(ws, heartbeatRef.current);

        // Sync PTY dimensions after connect/reconnect to prevent size mismatch
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));

        term.focus();
      };

      ws.onmessage = (event) => {
        receivedData = true;
        heartbeatOnMessage(heartbeatRef.current);
        const data = event.data as string;

        // Heartbeat pong — exact string match avoids JSON.parse overhead
        // on high-volume terminal output
        if (data === '{"type":"pong"}') return;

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

        scheduleReveal();
      };

      ws.onclose = () => {
        stopHeartbeat(heartbeatRef.current);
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
      const viewport = containerRef.current?.querySelector('.xterm-viewport') as HTMLElement;
      if (viewport) {
        viewportRef.current = viewport;

        if (isMobile) {
          // Track user scroll position — passive so it never blocks scrolling
          const handleScroll = () => {
            wasAtBottomRef.current = isScrolledToBottom(viewport);
          };
          viewport.addEventListener('scroll', handleScroll, { passive: true });

          // Long-press detection via passive native listeners so touch scrolling
          // is never blocked. React synthetic handlers are non-passive by default
          // which stalls the scroll pipeline on mobile.
          let lpTimer: ReturnType<typeof setTimeout> | undefined;
          let lpStartX = 0;
          let lpStartY = 0;

          const lpTouchStart = (e: TouchEvent) => {
            const t = e.touches[0]!;
            lpStartX = t.clientX;
            lpStartY = t.clientY;
            lpTimer = setTimeout(() => {
              setContextMenu({ x: t.clientX, y: t.clientY });
            }, 500);
          };
          const lpTouchMove = (e: TouchEvent) => {
            const t = e.touches[0]!;
            const dx = t.clientX - lpStartX;
            const dy = t.clientY - lpStartY;
            if (Math.sqrt(dx * dx + dy * dy) > 10) clearTimeout(lpTimer);
          };
          const lpTouchEnd = () => clearTimeout(lpTimer);

          viewport.addEventListener('touchstart', lpTouchStart, { passive: true });
          viewport.addEventListener('touchmove', lpTouchMove, { passive: true });
          viewport.addEventListener('touchend', lpTouchEnd, { passive: true });

          scrollCleanupRef.current = () => {
            viewport.removeEventListener('scroll', handleScroll);
            viewport.removeEventListener('touchstart', lpTouchStart);
            viewport.removeEventListener('touchmove', lpTouchMove);
            viewport.removeEventListener('touchend', lpTouchEnd);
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
      clearTimeout(revealTimer);
      clearTimeout(reconnectTimerRef.current);
      stopHeartbeat(heartbeatRef.current);
      screenshotEl?.remove();
      window.removeEventListener('beforeunload', handleBeforeUnload);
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
  }, [sessionId, projectDir, isMobile, onDied]); // eslint-disable-line react-hooks/exhaustive-deps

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

      {contextMenu && isMobile && (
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
