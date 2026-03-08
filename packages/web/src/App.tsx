import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Allotment } from 'allotment';
import 'allotment/dist/style.css';
import FileTree from './components/FileTree';
import Editor from './components/Editor';
import TerminalTabs from './components/TerminalTabs';
import Chat from './components/Chat';
import Settings from './components/Settings';
import SearchPanel from './components/SearchPanel';
import ProjectSwitcher from './components/ProjectSwitcher';
import GitPanel from './components/GitPanel';
import QuickOpen from './components/QuickOpen';
import CommandPalette, { type PaletteCommand } from './components/CommandPalette';
import DiffView from './components/DiffView';
const LazyDiffEditor = lazy(() => import('@monaco-editor/react').then((m) => ({ default: m.DiffEditor })));
import KeyboardHelp from './components/KeyboardHelp';
import StatusBar from './components/StatusBar';
import SymbolOutline from './components/SymbolOutline';
import SentinelDashboard from './components/sentinel/Dashboard';
import { SentinelProvider, useSentinel } from './components/sentinel/SentinelProvider';
import AlertToast from './components/sentinel/AlertToast';
import { SwUpdateBanner } from './components/SwUpdateBanner';
import { ToastProvider, useToast } from './components/Toast';
import { useSwUpdate } from './hooks/useSwUpdate';

import type { SelectionInfo } from './components/Editor';

type MobileTab = 'files' | 'editor' | 'terminal' | 'chat' | 'sentinel';
type SidebarTab = 'files' | 'search' | 'git' | 'outline' | 'problems' | 'sentinel';

// Monaco editor instance type — loaded from CDN at runtime, no static types available
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MonacoEditor = any;

interface Workspace {
  name: string;
  files: string[];
  activeFile: string | null;
}

function useIsMobile() {
  const [mobile, setMobile] = useState(window.innerWidth < 768);
  useEffect(() => {
    const handler = () => setMobile(window.innerWidth < 768);
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);
  return mobile;
}

function GoToLineDialog({ onGo, onClose }: { onGo: (line: number) => void; onClose: () => void }) {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 50);
  }, []);
  return (
    <div className="goto-line-overlay" onClick={onClose}>
      <div className="goto-line-dialog" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="goto-line-input"
          type="number"
          min={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Go to line..."
          onKeyDown={(e) => {
            if (e.key === 'Enter' && value) {
              onGo(parseInt(value, 10));
            }
            if (e.key === 'Escape') onClose();
          }}
        />
      </div>
    </div>
  );
}

function FileCompareOverlay({
  left,
  right,
  onClose,
  theme,
  fontSize,
}: {
  left: string;
  right: string;
  onClose: () => void;
  theme: string;
  fontSize: number;
}) {
  const [leftContent, setLeftContent] = useState('');
  const [rightContent, setRightContent] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading state for async fetch
    setLoading(true);
    Promise.all([
      fetch(`/api/files/read?path=${encodeURIComponent(left)}`).then((r) => (r.ok ? r.json() : { content: '' })),
      fetch(`/api/files/read?path=${encodeURIComponent(right)}`).then((r) => (r.ok ? r.json() : { content: '' })),
    ])
      .then(([l, r]) => {
        setLeftContent(l.content || '');
        setRightContent(r.content || '');
      })
      .catch((err) => console.warn('File compare fetch failed:', err))
      .finally(() => setLoading(false));
  }, [left, right]);

  return (
    <div className="diff-overlay" onClick={onClose}>
      <div className="diff-modal" onClick={(e) => e.stopPropagation()}>
        <div className="diff-header">
          <span className="diff-title">
            Compare: {left.split('/').pop()} ↔ {right.split('/').pop()}
          </span>
          <div className="diff-actions">
            <button className="diff-cancel-btn" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <div className="diff-content">
          {loading ? (
            <div className="diff-loading">Loading...</div>
          ) : (
            <Suspense fallback={<div className="diff-loading">Loading diff...</div>}>
              <LazyDiffEditor
                original={leftContent}
                modified={rightContent}
                language="plaintext"
                theme={theme === 'github-light' ? 'vs' : 'vs-dark'}
                options={{
                  readOnly: true,
                  minimap: { enabled: false },
                  fontSize,
                  fontFamily: "'SF Mono', 'Monaco', 'Menlo', monospace",
                  scrollBeyondLastLine: false,
                  renderSideBySide: true,
                  automaticLayout: true,
                }}
              />
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
}

function AppInner() {
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [openFiles, setOpenFiles] = useState<string[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<MobileTab>('terminal');
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('files');
  const [projectDir, setProjectDir] = useState<string | undefined>(undefined);
  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [keyboardHelpOpen, setKeyboardHelpOpen] = useState(false);
  const [diffView, setDiffView] = useState<{
    filePath: string;
    newContent: string;
    language: string;
  } | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const mobileContentRef = useRef<HTMLDivElement>(null);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [chatConnected, setChatConnected] = useState(false);
  const [disconnectedAt, setDisconnectedAt] = useState<number | null>(null);
  const [disconnectElapsed, setDisconnectElapsed] = useState(0);
  const forceReconnectRef = useRef<(() => void) | null>(null);
  const [sharedText, setSharedText] = useState('');
  const [theme, setTheme] = useState(() => localStorage.getItem('winston-theme') || 'tokyo-night');
  const [activeTerminalTab, setActiveTerminalTab] = useState('');
  const [terminalFullscreen, setTerminalFullscreen] = useState(false);
  const [gitBranch, setGitBranch] = useState('');
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [chatBadge, setChatBadge] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [splitFile, setSplitFile] = useState<string | null>(null);
  const [goToLineOpen, setGoToLineOpen] = useState(false);
  const [fontSize, setFontSize] = useState(() => parseInt(localStorage.getItem('winston-font-size') || '14', 10));
  const [recentFiles, setRecentFiles] = useState<string[]>([]);
  const [selectionInfo, setSelectionInfo] = useState<SelectionInfo | null>(null);
  const [pinnedTabs, setPinnedTabs] = useState<string[]>([]);
  const [notifySound, setNotifySound] = useState(() => localStorage.getItem('winston-notify-sound') !== 'false');
  const [snippets, setSnippets] = useState<Array<{ name: string; code: string; language: string }>>(() => {
    try {
      return JSON.parse(localStorage.getItem('winston-snippets') || '[]');
    } catch {
      return [];
    }
  });
  const [remoteFile, setRemoteFile] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('winston-workspaces') || '[]');
    } catch {
      return [];
    }
  });
  const [compareFiles, setCompareFiles] = useState<{ left: string; right: string } | null>(null);
  const { swUpdateWaiting, handleSwUpdate } = useSwUpdate();
  const [diagnostics, setDiagnostics] = useState<
    Array<{ file: string; line: number; message: string; severity: string }>
  >([]);
  const editorRef = useRef<MonacoEditor>(null);
  const runCommandRef = useRef<((cmd: string) => void) | null>(null);
  const [quickCommands, setQuickCommands] = useState<Array<{ name: string; cmd: string }>>([]);
  const isMobile = useIsMobile();
  const { toast } = useToast();
  const { alerts, dismissAlert } = useSentinel();
  const [sentinelBadge, setSentinelBadge] = useState(0);
  const prevAlertCountRef = useRef(alerts.length);
  const [mountedTabs, setMountedTabs] = useState<Set<string>>(() => new Set(['terminal']));

  // Track visited tabs so they stay mounted (display:none) after first visit
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync derived state from activeTab
    setMountedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  // Ref for sending UI state through the chat WS
  const sendUiSyncRef = useRef<((data: Record<string, unknown>) => void) | null>(null);
  const isRemoteUpdate = useRef(false); // prevents echo loops
  const syncTimer = useRef<ReturnType<typeof setTimeout>>();

  // Debounced UI state sync — sends changes through chat WS to other devices
  // Dynamic debounce based on event type for optimal cross-device UX
  const syncUiState = useCallback(
    (updates: Record<string, unknown>, priority: 'instant' | 'fast' | 'normal' | 'slow' = 'normal') => {
      if (isRemoteUpdate.current) return; // don't echo back remote changes
      clearTimeout(syncTimer.current);

      const delays = { instant: 0, fast: 100, normal: 300, slow: 1000 };
      const delay = delays[priority];

      syncTimer.current = setTimeout(() => {
        sendUiSyncRef.current?.(updates);
      }, delay);
    },
    [],
  );

  // Handle incoming UI sync from another device
  const handleUiSync = useCallback((data: Record<string, unknown>) => {
    isRemoteUpdate.current = true;
    if (data.selectedFile !== undefined) {
      const file = data.selectedFile as string | null;
      setSelectedFile(file);
      if (file) {
        setOpenFiles((prev) => (prev.includes(file) ? prev : [...prev, file]));
      }
    }
    if (data.openFiles !== undefined) setOpenFiles(data.openFiles as string[]);
    if (data.sidebarTab !== undefined) setSidebarTab(data.sidebarTab as SidebarTab);
    if (data.activeTab !== undefined) setActiveTab(data.activeTab as MobileTab);
    if (data.activeTerminalTab !== undefined) setActiveTerminalTab(data.activeTerminalTab as string);
    if (data.theme !== undefined) {
      const t = data.theme as string;
      setTheme(t);
      localStorage.setItem('winston-theme', t);
    }
    // Restore chat input draft if provided
    if (data.chatInputDraft !== undefined && chatInputRef.current) {
      const draft = data.chatInputDraft as string;
      chatInputRef.current.value = draft;
      // Trigger React's onChange
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      )?.set;
      nativeInputValueSetter?.call(chatInputRef.current, draft);
      chatInputRef.current.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (data.presenceFile !== undefined) {
      setRemoteFile(data.presenceFile as string | null);
    }
    requestAnimationFrame(() => {
      isRemoteUpdate.current = false;
    });
  }, []);

  // Resolve "system" theme to actual theme based on OS preference
  const resolvedTheme =
    theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'github-light'
        : 'tokyo-night'
      : theme;

  // Apply theme to document
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    localStorage.setItem('winston-theme', theme);
  }, [theme, resolvedTheme]);

  // Listen for OS theme changes when in system mode
  useEffect(() => {
    if (theme !== 'system') return;
    const mql = window.matchMedia('(prefers-color-scheme: light)');
    const handler = (e: MediaQueryListEvent) => {
      document.documentElement.setAttribute('data-theme', e.matches ? 'github-light' : 'tokyo-night');
    };
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, [theme]);

  const fetchProjectDir = useCallback(() => {
    fetch('/api/config', { signal: AbortSignal.timeout(10000) })
      .then((r) => r.json())
      .then((data) => {
        if (data.project?.directory) {
          setProjectDir(data.project.directory);
        }
        if (data.quickCommands) {
          setQuickCommands(data.quickCommands);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchProjectDir();
  }, [fetchProjectDir]);

  // Handle PWA share target
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('shared') || params.has('text') || params.has('url') || params.has('title')) {
      // GET-based share (query params)
      const parts = [params.get('title'), params.get('text'), params.get('url')].filter(Boolean);
      if (parts.length > 0) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- URL param initialization on mount
        setSharedText(parts.join('\n'));
        if (isMobile) setActiveTab('chat');
        window.history.replaceState({}, '', '/');
        return;
      }
      // POST-based share (cached by service worker)
      caches
        .open('winston-share')
        .then((cache) =>
          cache.match('share-data').then(async (resp) => {
            if (!resp) return;
            const data = await resp.json();
            const shareParts = [data.title, data.text, data.url].filter(Boolean);
            if (shareParts.length > 0) {
              setSharedText(shareParts.join('\n'));
              if (isMobile) setActiveTab('chat');
            }
            cache.delete('share-data');
          }),
        )
        .catch(() => {});
      window.history.replaceState({}, '', '/');
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch git branch periodically
  useEffect(() => {
    const fetchBranch = () => {
      fetch('/api/git/status', { signal: AbortSignal.timeout(10000) })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.branch) setGitBranch(d.branch);
        })
        .catch(() => {});
    };
    fetchBranch();
    const interval = setInterval(fetchBranch, 10000);
    return () => clearInterval(interval);
  }, [projectDir]);

  // Auto-exit terminal fullscreen when switching away from terminal tab
  useEffect(() => {
    if (activeTab !== 'terminal' && terminalFullscreen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- coordination: exit fullscreen on tab switch
      setTerminalFullscreen(false);
    }
  }, [activeTab, terminalFullscreen]);

  // Clear chat badge when viewing chat
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- coordination: clear badge on tab switch
    if (activeTab === 'chat') setChatBadge(false);
  }, [activeTab]);

  // Restore full UI state from server whenever project changes
  useEffect(() => {
    if (!projectDir) return;
    fetch('/api/state', { signal: AbortSignal.timeout(10000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.selectedFile) {
          setSelectedFile(data.selectedFile);
        }
        if (data.openFiles?.length > 0) {
          setOpenFiles(data.openFiles);
        } else if (data.selectedFile) {
          setOpenFiles((prev) => (prev.includes(data.selectedFile) ? prev : [...prev, data.selectedFile]));
        }
        if (data.sidebarTab) setSidebarTab(data.sidebarTab as SidebarTab);
        if (data.activeTab) setActiveTab(data.activeTab as MobileTab);
        if (data.activeTerminalTab) setActiveTerminalTab(data.activeTerminalTab);
        if (data.theme) {
          setTheme(data.theme);
          localStorage.setItem('winston-theme', data.theme);
        }
      })
      .catch(() => {});
  }, [projectDir]);

  // Sync UI state to other devices on change
  useEffect(() => {
    syncUiState({ sidebarTab }, 'instant'); // Tab switches - instant
  }, [sidebarTab, syncUiState]);
  useEffect(() => {
    syncUiState({ activeTab }, 'instant'); // Tab switches - instant
  }, [activeTab, syncUiState]);
  useEffect(() => {
    syncUiState({ theme }, 'instant'); // Theme changes - instant
  }, [theme, syncUiState]);
  useEffect(() => {
    syncUiState({ activeTerminalTab }, 'instant'); // Terminal tab switches - instant
  }, [activeTerminalTab, syncUiState]);
  useEffect(() => {
    syncUiState({ openFiles }, 'slow'); // Large arrays - slow (1s debounce)
  }, [openFiles, syncUiState]);
  useEffect(() => {
    syncUiState({ presenceFile: selectedFile }, 'fast'); // File selection - fast
  }, [selectedFile, syncUiState]);

  // Persist font size
  useEffect(() => {
    localStorage.setItem('winston-font-size', String(fontSize));
  }, [fontSize]);

  // Persist notification sound preference
  useEffect(() => {
    localStorage.setItem('winston-notify-sound', String(notifySound));
  }, [notifySound]);

  // Persist snippets
  useEffect(() => {
    localStorage.setItem('winston-snippets', JSON.stringify(snippets));
  }, [snippets]);

  // Persist workspaces
  useEffect(() => {
    localStorage.setItem('winston-workspaces', JSON.stringify(workspaces));
  }, [workspaces]);

  // Collect Monaco diagnostics via marker-change events (no polling loop)
  useEffect(() => {
    let disposed = false;
    let markerSub: { dispose: () => void } | null = null;

    const syncMarkers = (monaco: MonacoEditor) => {
      const markers = monaco.editor.getModelMarkers({});
      const problems = markers
        .filter((m: { severity: number }) => m.severity >= 4) // warning & error
        .map((m: { resource?: { path: string }; startLineNumber: number; message: string; severity: number }) => ({
          file: m.resource?.path || '',
          line: m.startLineNumber,
          message: m.message,
          severity: m.severity >= 8 ? 'error' : 'warning',
        }))
        .slice(0, 50);
      setDiagnostics(problems);
    };

    const tryAttach = () => {
      const monaco = (window as unknown as Record<string, MonacoEditor>).monaco;
      if (!monaco || markerSub || disposed) return;
      syncMarkers(monaco);
      markerSub = monaco.editor.onDidChangeMarkers(() => syncMarkers(monaco));
    };

    tryAttach();
    const waitForMonaco = setInterval(() => {
      tryAttach();
      if (markerSub) clearInterval(waitForMonaco);
    }, 500);

    return () => {
      disposed = true;
      clearInterval(waitForMonaco);
      markerSub?.dispose();
    };
  }, []);

  // Track elapsed time since disconnect for the banner
  useEffect(() => {
    if (!disconnectedAt) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset counter when reconnected
      setDisconnectElapsed(0);
      return;
    }
    setDisconnectElapsed(Math.floor((Date.now() - disconnectedAt) / 1000));
    const interval = setInterval(() => {
      setDisconnectElapsed(Math.floor((Date.now() - disconnectedAt) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [disconnectedAt]);

  // Desktop toast on disconnect/reconnect
  const prevConnected = useRef(chatConnected);
  useEffect(() => {
    if (prevConnected.current === chatConnected) return;
    const wasConnected = prevConnected.current;
    prevConnected.current = chatConnected;
    if (isMobile) return; // Mobile uses the banner instead
    if (!chatConnected && wasConnected) {
      toast('Connection lost — reconnecting...', 'error');
    } else if (chatConnected && !wasConnected) {
      toast('Reconnected', 'success');
    }
  }, [chatConnected, isMobile, toast]);

  // Listen for search events from editor floating toolbar
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.query) {
        setSidebarTab('search');
      }
    };
    window.addEventListener('winston-search', handler);
    return () => window.removeEventListener('winston-search', handler);
  }, []);

  // Play notification sound
  const playNotifySound = useCallback(() => {
    if (!notifySound) return;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.3);
    } catch {
      /* audio not available */
    }
  }, [notifySound]);

  // Play sentinel alert sound (descending 660->440Hz, distinct from chat's ascending 880->1100Hz)
  const playAlertSound = useCallback(() => {
    if (!notifySound) return;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.setValueAtTime(440, ctx.currentTime + 0.2);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.4);
    } catch {
      /* audio not available */
    }
  }, [notifySound]);

  // Track new sentinel alerts — badge, sound, and OS notification
  useEffect(() => {
    const count = alerts.length;
    const prev = prevAlertCountRef.current;
    prevAlertCountRef.current = count;
    if (count <= prev) return; // no new alerts

    const viewingSentinel = isMobile ? activeTab === 'sentinel' : sidebarTab === 'sentinel';
    if (!viewingSentinel) {
      setSentinelBadge((b) => b + (count - prev));
    }
    playAlertSound();

    // OS notification when tab is hidden
    if (document.hidden) {
      if (Notification.permission === 'granted') {
        const latest = alerts[0];
        if (latest) {
          new Notification(`Sentinel: ${latest.title}`, { body: latest.message, tag: 'sentinel-alert' });
        }
      } else if (Notification.permission === 'default') {
        void Notification.requestPermission();
      }
    }
  }, [alerts, isMobile, activeTab, sidebarTab, playAlertSound]);

  // Clear sentinel badge when viewing Sentinel tab
  useEffect(() => {
    const viewingSentinel = isMobile ? activeTab === 'sentinel' : sidebarTab === 'sentinel';
    // eslint-disable-next-line react-hooks/set-state-in-effect -- coordination: clear badge on tab switch
    if (viewingSentinel) setSentinelBadge(0);
  }, [activeTab, sidebarTab, isMobile]);

  // Send text to chat input
  const sendTextToChat = useCallback(
    (text: string) => {
      if (chatInputRef.current) {
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
        nativeSetter?.call(chatInputRef.current, text);
        chatInputRef.current.dispatchEvent(new Event('input', { bubbles: true }));
        chatInputRef.current.focus();
      }
      if (isMobile) setActiveTab('chat');
    },
    [isMobile],
  );

  // Reveal file in tree
  const revealInTree = useCallback((path: string) => {
    setSidebarTab('files');
    // The FileTree should auto-expand to show the file since selectedFile will match
    setSelectedFile(path);
  }, []);

  const runInTerminal = useCallback(
    (command: string, source: string) => {
      const normalized = command.trim();
      if (!normalized) {
        toast(`No command in ${source}`, 'error');
        return;
      }
      runCommandRef.current?.(normalized);
      if (isMobile) setActiveTab('terminal');
      toast(`Sent ${source} to terminal`, 'success');
    },
    [isMobile, toast],
  );

  const getSelectionText = useCallback(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const selection = editor?.getSelection();
    if (!editor || !model || !selection) return '';
    return model.getValueInRange(selection);
  }, []);

  const getCurrentLineText = useCallback(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const position = editor?.getPosition();
    if (!editor || !model || !position) return '';
    return model.getLineContent(position.lineNumber);
  }, []);

  const handleFileSelect = useCallback(
    (path: string) => {
      if (!path) {
        setSelectedFile(null);
        syncUiState({ selectedFile: null });
        return;
      }
      setSelectedFile(path);
      setOpenFiles((prev) => (prev.includes(path) ? prev : [...prev, path]));
      setRecentFiles((prev) => [path, ...prev.filter((f) => f !== path)].slice(0, 15));
      if (isMobile) setActiveTab('editor');
      syncUiState({ selectedFile: path }, 'fast'); // File selection - fast
      fetch('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selectedFile: path }),
      }).catch(() => {});
    },
    [isMobile, syncUiState],
  );

  const handleProjectSwitch = useCallback((dir: string) => {
    setProjectDir(dir);
    setOpenFiles([]);
    setSelectedFile(null);
  }, []);

  const handleApplyCode = useCallback(
    (code: string, language: string) => {
      if (!selectedFile) return;
      // Show diff view instead of applying directly
      setDiffView({ filePath: selectedFile, newContent: code, language });
    },
    [selectedFile],
  );

  const confirmApply = useCallback(() => {
    if (!diffView) return;
    fetch('/api/files/write', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: diffView.filePath, content: diffView.newContent }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data.success) {
          toast('Code applied', 'success');
          // Force editor reload
          const file = diffView.filePath;
          setSelectedFile(null);
          setTimeout(() => setSelectedFile(file), 0);
        } else {
          toast('Apply failed', 'error');
        }
      })
      .catch(() => toast('Apply failed', 'error'));
    setDiffView(null);
  }, [diffView, toast]);

  const handleSettingsClose = () => {
    setSettingsOpen(false);
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;

      // Cmd+P — Quick Open
      if (meta && e.key === 'p' && !e.shiftKey) {
        e.preventDefault();
        setQuickOpenOpen(true);
      }

      // Cmd+Shift+P — Command Palette
      if (meta && e.key === 'p' && e.shiftKey) {
        e.preventDefault();
        setCommandPaletteOpen(true);
      }

      // Cmd+K — Focus chat input
      if (meta && e.key === 'k') {
        e.preventDefault();
        chatInputRef.current?.focus();
      }

      // Cmd+B — Toggle sidebar tab
      if (meta && e.key === 'b') {
        e.preventDefault();
        setSidebarTab((prev) =>
          prev === 'files'
            ? 'search'
            : prev === 'search'
              ? 'git'
              : prev === 'git'
                ? 'outline'
                : prev === 'outline'
                  ? 'problems'
                  : 'files',
        );
      }

      // Cmd+, — Settings
      if (meta && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      }

      // Cmd+/ — Keyboard shortcuts help
      if (meta && e.key === '/') {
        e.preventDefault();
        setKeyboardHelpOpen((v) => !v);
      }

      // Cmd+Shift+Z — Zen mode (not on mobile)
      if (meta && e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        setZenMode((v) => !v);
      }

      // Cmd+G — Go to line
      if (meta && e.key === 'g' && !e.shiftKey) {
        e.preventDefault();
        setGoToLineOpen((v) => !v);
      }

      // Cmd+Enter — run current line in terminal
      if (meta && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        runInTerminal(getCurrentLineText(), 'current line');
      }

      // Cmd+Shift+Enter — run selection in terminal
      if (meta && e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        runInTerminal(getSelectionText(), 'selection');
      }

      // Cmd+= / Cmd+- — Font size
      if (meta && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setFontSize((s) => Math.min(s + 2, 32));
      }
      if (meta && e.key === '-') {
        e.preventDefault();
        setFontSize((s) => Math.max(s - 2, 8));
      }

      // Escape — exit zen mode
      if (e.key === 'Escape' && zenMode) {
        setZenMode(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [getCurrentLineText, getSelectionText, runInTerminal, zenMode]);

  // Close overflow menu on outside click
  useEffect(() => {
    if (!overflowOpen) return;
    const handler = () => setOverflowOpen(false);
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [overflowOpen]);

  // Command palette commands
  const commands: PaletteCommand[] = [
    { id: 'quick-open', label: 'Open File', shortcut: 'Cmd+P', action: () => setQuickOpenOpen(true) },
    { id: 'settings', label: 'Open Settings', shortcut: 'Cmd+,', action: () => setSettingsOpen(true) },
    { id: 'keyboard-help', label: 'Keyboard Shortcuts', shortcut: 'Cmd+/', action: () => setKeyboardHelpOpen(true) },
    { id: 'sidebar-files', label: 'Show Files', action: () => setSidebarTab('files') },
    { id: 'sidebar-search', label: 'Show Search', action: () => setSidebarTab('search') },
    { id: 'sidebar-git', label: 'Show Git', action: () => setSidebarTab('git') },
    { id: 'sidebar-outline', label: 'Show Outline', action: () => setSidebarTab('outline') },
    {
      id: 'toggle-notify',
      label: notifySound ? 'Disable Notification Sound' : 'Enable Notification Sound',
      action: () => setNotifySound((v) => !v),
    },
    { id: 'focus-chat', label: 'Focus Chat', shortcut: 'Cmd+K', action: () => chatInputRef.current?.focus() },
    {
      id: 'toggle-theme',
      label: 'Toggle Light/Dark',
      action: () => setTheme((t) => (t === 'github-light' ? 'tokyo-night' : 'github-light')),
    },
    {
      id: 'close-file',
      label: 'Close Current File',
      action: () => {
        if (selectedFile) {
          const newFiles = openFiles.filter((f) => f !== selectedFile);
          setOpenFiles(newFiles);
          setSelectedFile(newFiles.length > 0 ? newFiles[newFiles.length - 1]! : null);
        }
      },
    },
    {
      id: 'close-all',
      label: 'Close All Files',
      action: () => {
        setOpenFiles([]);
        setSelectedFile(null);
      },
    },
    {
      id: 'git-pull',
      label: 'Git: Pull',
      action: () => {
        fetch('/api/git/pull', { method: 'POST' })
          .then(() => toast('Pulled', 'success'))
          .catch(() => toast('Pull failed', 'error'));
      },
    },
    {
      id: 'git-push',
      label: 'Git: Push',
      action: () => {
        fetch('/api/git/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
          .then(() => toast('Pushed', 'success'))
          .catch(() => toast('Push failed', 'error'));
      },
    },
    {
      id: 'git-fetch',
      label: 'Git: Fetch',
      action: () => {
        fetch('/api/git/fetch', { method: 'POST' })
          .then(() => toast('Fetched', 'success'))
          .catch(() => toast('Fetch failed', 'error'));
      },
    },
    { id: 'zen-mode', label: 'Toggle Zen Mode', shortcut: 'Cmd+Shift+Z', action: () => setZenMode((v) => !v) },
    { id: 'go-to-line', label: 'Go to Line', shortcut: 'Cmd+G', action: () => setGoToLineOpen(true) },
    {
      id: 'font-increase',
      label: 'Increase Font Size',
      shortcut: 'Cmd+=',
      action: () => setFontSize((s) => Math.min(s + 2, 32)),
    },
    {
      id: 'font-decrease',
      label: 'Decrease Font Size',
      shortcut: 'Cmd+-',
      action: () => setFontSize((s) => Math.max(s - 2, 8)),
    },
    {
      id: 'split-editor',
      label: 'Split Editor Right',
      action: () => {
        if (selectedFile) setSplitFile(selectedFile);
      },
    },
    { id: 'close-split', label: 'Close Split Editor', action: () => setSplitFile(null) },
    {
      id: 'save-snippet',
      label: 'Save Selection as Snippet',
      action: () => {
        const editor = editorRef.current;
        if (!editor) {
          toast('No active editor', 'error');
          return;
        }
        const sel = editor.getSelection();
        const model = editor.getModel();
        if (!sel || !model) return;
        const code = model.getValueInRange(sel);
        if (!code.trim()) {
          toast('No selection', 'error');
          return;
        }
        const name = prompt('Snippet name:');
        if (!name) return;
        const lang = selectedFile ? selectedFile.split('.').pop() || '' : '';
        setSnippets((prev) => [...prev, { name, code, language: lang }]);
        toast(`Snippet "${name}" saved`, 'success');
      },
    },
    {
      id: 'run-selection-terminal',
      label: 'Run Selection in Terminal',
      shortcut: 'Cmd+Shift+Enter',
      action: () => runInTerminal(getSelectionText(), 'selection'),
    },
    {
      id: 'run-line-terminal',
      label: 'Run Current Line in Terminal',
      shortcut: 'Cmd+Enter',
      action: () => runInTerminal(getCurrentLineText(), 'current line'),
    },
    ...snippets.map((s, i) => ({
      id: `snippet-${i}`,
      label: `Insert Snippet: ${s.name}`,
      action: () => {
        const editor = editorRef.current;
        if (!editor) return;
        const sel = editor.getSelection();
        if (sel) {
          editor.executeEdits('snippet', [{ range: sel, text: s.code }]);
        }
      },
    })),
    {
      id: 'clear-snippets',
      label: 'Clear All Snippets',
      action: () => {
        setSnippets([]);
        toast('Snippets cleared', 'success');
      },
    },
    {
      id: 'save-workspace',
      label: 'Save Workspace',
      action: () => {
        const name = prompt('Workspace name:');
        if (!name) return;
        setWorkspaces((prev) => [
          ...prev.filter((w) => w.name !== name),
          { name, files: openFiles, activeFile: selectedFile },
        ]);
        toast(`Workspace "${name}" saved`, 'success');
      },
    },
    ...workspaces.map((w) => ({
      id: `workspace-${w.name}`,
      label: `Restore Workspace: ${w.name}`,
      action: () => {
        setOpenFiles(w.files);
        if (w.activeFile) setSelectedFile(w.activeFile);
        toast(`Workspace "${w.name}" restored`, 'success');
      },
    })),
    {
      id: 'clear-workspaces',
      label: 'Clear All Workspaces',
      action: () => {
        setWorkspaces([]);
        toast('Workspaces cleared', 'success');
      },
    },
    {
      id: 'compare-files',
      label: 'Compare Open Files',
      action: () => {
        if (openFiles.length < 2) {
          toast('Need at least 2 open files', 'error');
          return;
        }
        setCompareFiles({ left: openFiles[0]!, right: selectedFile || openFiles[1]! });
      },
    },
    { id: 'show-problems', label: 'Show Problems', action: () => setSidebarTab('problems') },
    ...quickCommands.map((qc) => ({
      id: `qc-${qc.name}`,
      label: `Run: ${qc.name}`,
      action: () => {
        runCommandRef.current?.(qc.cmd);
        if (isMobile) setActiveTab('terminal');
      },
    })),
  ];

  if (isMobile) {
    return (
      <div className={`app mobile ${terminalFullscreen ? 'terminal-fullscreen' : ''}`}>
        {swUpdateWaiting && <SwUpdateBanner onUpdate={handleSwUpdate} />}
        {!terminalFullscreen && !chatConnected && disconnectedAt && (
          <div className="disconnect-banner">
            <span className="disconnect-banner-text">
              Reconnecting...{disconnectElapsed > 0 && ` (${disconnectElapsed}s)`}
            </span>
            <button className="disconnect-banner-btn" onClick={() => forceReconnectRef.current?.()}>
              Retry Now
            </button>
          </div>
        )}
        {!terminalFullscreen && (
          <div className="mobile-header">
            <ProjectSwitcher currentDir={projectDir} onSwitch={handleProjectSwitch} />
            <div className="mobile-header-right">
              <span
                className={`connection-dot ${chatConnected ? 'connected' : ''}`}
                title={chatConnected ? 'Connected' : 'Disconnected'}
              />
              <div className="mobile-overflow-wrapper">
                <button
                  className="mobile-overflow-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOverflowOpen(!overflowOpen);
                  }}
                >
                  ...
                </button>
                {overflowOpen && (
                  <div className="mobile-overflow-menu">
                    <div
                      className="mobile-overflow-item"
                      onClick={() => {
                        setQuickOpenOpen(true);
                        setOverflowOpen(false);
                      }}
                    >
                      Quick Open
                    </div>
                    <div
                      className="mobile-overflow-item"
                      onClick={() => {
                        setActiveTab('files');
                        setOverflowOpen(false);
                      }}
                    >
                      Git Status
                    </div>
                    <div
                      className="mobile-overflow-item"
                      onClick={() => {
                        chatInputRef.current?.focus();
                        setActiveTab('chat');
                        setOverflowOpen(false);
                      }}
                    >
                      New Chat
                    </div>
                  </div>
                )}
              </div>
              <button className="settings-btn" onClick={() => setSettingsOpen(true)}>
                Settings
              </button>
            </div>
          </div>
        )}
        <div className="mobile-content" ref={mobileContentRef}>
          {mountedTabs.has('files') && (
            <div className="mobile-tab-pane" style={{ display: activeTab === 'files' ? 'flex' : 'none' }}>
              <FileTree
                rootPath={projectDir}
                onFileSelect={handleFileSelect}
                selectedFile={selectedFile ?? undefined}
                isMobile
                onUploadComplete={() => toast('File uploaded', 'success')}
              />
            </div>
          )}
          {mountedTabs.has('editor') && (
            <div className="mobile-tab-pane" style={{ display: activeTab === 'editor' ? 'flex' : 'none' }}>
              <Editor
                filePath={selectedFile}
                openFiles={openFiles}
                onOpenFilesChange={setOpenFiles}
                onFileSelect={handleFileSelect}
                theme={resolvedTheme}
                onRunInTerminal={(text) => runInTerminal(text, 'selection')}
                isMobile
              />
            </div>
          )}
          {mountedTabs.has('terminal') && (
            <div className="mobile-tab-pane" style={{ display: activeTab === 'terminal' ? 'flex' : 'none' }}>
              <TerminalTabs
                projectDir={projectDir}
                isMobile
                activeTerminalTab={activeTerminalTab}
                onActiveTabChange={setActiveTerminalTab}
                isFullscreen={terminalFullscreen}
                onToggleFullscreen={() => setTerminalFullscreen((f) => !f)}
                onToast={toast}
                runCommandRef={runCommandRef}
                onSendToChat={(text) => {
                  if (chatInputRef.current) {
                    const nativeSetter = Object.getOwnPropertyDescriptor(
                      window.HTMLTextAreaElement.prototype,
                      'value',
                    )?.set;
                    nativeSetter?.call(chatInputRef.current, text);
                    chatInputRef.current.dispatchEvent(new Event('input', { bubbles: true }));
                    chatInputRef.current.focus();
                  }
                  setActiveTab('chat');
                }}
              />
            </div>
          )}
          {mountedTabs.has('chat') && (
            <div className="mobile-tab-pane" style={{ display: activeTab === 'chat' ? 'flex' : 'none' }}>
              <Chat
                projectDir={projectDir}
                selectedFile={selectedFile}
                onApplyCode={selectedFile ? handleApplyCode : undefined}
                chatInputRef={chatInputRef}
                onConnectionChange={setChatConnected}
                onDisconnect={setDisconnectedAt}
                forceReconnectRef={forceReconnectRef}
                initialInput={sharedText}
                onUiSync={handleUiSync}
                sendUiSyncRef={sendUiSyncRef}
                onNewMessage={() => {
                  if (activeTab !== 'chat') setChatBadge(true);
                  playNotifySound();
                }}
              />
            </div>
          )}
          {mountedTabs.has('sentinel') && (
            <div className="mobile-tab-pane" style={{ display: activeTab === 'sentinel' ? 'flex' : 'none' }}>
              <SentinelDashboard />
            </div>
          )}
        </div>
        {!terminalFullscreen && (
          <div className="mobile-tabs">
            <button
              className={`mobile-tab ${activeTab === 'files' ? 'active' : ''}`}
              onClick={() => setActiveTab('files')}
            >
              Files
            </button>
            <button
              className={`mobile-tab ${activeTab === 'editor' ? 'active' : ''}`}
              onClick={() => setActiveTab('editor')}
            >
              Editor
            </button>
            <button
              className={`mobile-tab ${activeTab === 'terminal' ? 'active' : ''}`}
              onClick={() => setActiveTab('terminal')}
            >
              Terminal
            </button>
            <button
              className={`mobile-tab ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() => setActiveTab('chat')}
            >
              Chat{chatBadge && <span className="mobile-tab-badge" />}
            </button>
            <button
              className={`mobile-tab ${activeTab === 'sentinel' ? 'active' : ''}`}
              onClick={() => setActiveTab('sentinel')}
            >
              Sentinel{sentinelBadge > 0 && <span className="mobile-tab-badge" />}
            </button>
          </div>
        )}
        <AlertToast alerts={alerts} onDismiss={dismissAlert} />
        <Settings
          open={settingsOpen}
          onClose={handleSettingsClose}
          onProjectDirChange={fetchProjectDir}
          isMobile
          theme={theme}
          onThemeChange={setTheme}
        />
        <QuickOpen
          open={quickOpenOpen}
          onClose={() => setQuickOpenOpen(false)}
          onSelect={handleFileSelect}
          projectDir={projectDir}
          isMobile
          recentFiles={recentFiles}
        />
        <CommandPalette open={commandPaletteOpen} onClose={() => setCommandPaletteOpen(false)} commands={commands} />
        <KeyboardHelp open={keyboardHelpOpen} onClose={() => setKeyboardHelpOpen(false)} />
        {diffView && (
          <DiffView
            open={true}
            filePath={diffView.filePath}
            newContent={diffView.newContent}
            language={diffView.language}
            onApply={confirmApply}
            onClose={() => setDiffView(null)}
            isMobile
          />
        )}
      </div>
    );
  }

  // Zen mode — just the editor
  if (zenMode) {
    return (
      <div className="app zen-mode">
        <div className="zen-hint" onClick={() => setZenMode(false)}>
          Esc to exit zen mode
        </div>
        <Editor
          filePath={selectedFile}
          openFiles={openFiles}
          onOpenFilesChange={setOpenFiles}
          onFileSelect={handleFileSelect}
          onCursorChange={(line, col) => setCursorPos({ line, col })}
          onSelectionChange={setSelectionInfo}
          onRunInTerminal={(text) => runInTerminal(text, 'selection')}
          theme={resolvedTheme}
          fontSize={fontSize}
          editorInstanceRef={editorRef}
          pinnedTabs={pinnedTabs}
          onPinnedTabsChange={setPinnedTabs}
        />
        {goToLineOpen && (
          <GoToLineDialog
            onGo={(line) => {
              editorRef.current?.revealLineInCenter(line);
              editorRef.current?.setPosition({ lineNumber: line, column: 1 });
              editorRef.current?.focus();
              setGoToLineOpen(false);
            }}
            onClose={() => setGoToLineOpen(false)}
          />
        )}
        <QuickOpen
          open={quickOpenOpen}
          onClose={() => setQuickOpenOpen(false)}
          onSelect={handleFileSelect}
          projectDir={projectDir}
          recentFiles={recentFiles}
        />
        <CommandPalette open={commandPaletteOpen} onClose={() => setCommandPaletteOpen(false)} commands={commands} />
      </div>
    );
  }

  return (
    <div className="app">
      {swUpdateWaiting && <SwUpdateBanner onUpdate={handleSwUpdate} />}
      <div className="top-bar">
        <div className="top-bar-left">
          <span className="top-bar-title">Winston</span>
          <ProjectSwitcher currentDir={projectDir} onSwitch={handleProjectSwitch} />
        </div>
        <div className="top-bar-right">
          <button className="top-bar-shortcut" onClick={() => setQuickOpenOpen(true)} title="Quick Open (Cmd+P)">
            Open
          </button>
          <button className="settings-btn" onClick={() => setSettingsOpen(true)}>
            Settings
          </button>
        </div>
      </div>
      <div className="app-body">
        <Allotment>
          <Allotment.Pane preferredSize={220} minSize={150} maxSize={400}>
            <div className="sidebar">
              <div className="sidebar-tabs">
                <button
                  className={`sidebar-tab ${sidebarTab === 'files' ? 'active' : ''}`}
                  onClick={() => setSidebarTab('files')}
                >
                  Files
                </button>
                <button
                  className={`sidebar-tab ${sidebarTab === 'search' ? 'active' : ''}`}
                  onClick={() => setSidebarTab('search')}
                >
                  Search
                </button>
                <button
                  className={`sidebar-tab ${sidebarTab === 'git' ? 'active' : ''}`}
                  onClick={() => setSidebarTab('git')}
                >
                  Git
                </button>
                <button
                  className={`sidebar-tab ${sidebarTab === 'outline' ? 'active' : ''}`}
                  onClick={() => setSidebarTab('outline')}
                >
                  Outline
                </button>
                <button
                  className={`sidebar-tab ${sidebarTab === 'problems' ? 'active' : ''}`}
                  onClick={() => setSidebarTab('problems')}
                >
                  Problems{diagnostics.length > 0 && <span className="sidebar-tab-badge">{diagnostics.length}</span>}
                </button>
                <button
                  className={`sidebar-tab ${sidebarTab === 'sentinel' ? 'active' : ''}`}
                  onClick={() => setSidebarTab('sentinel')}
                >
                  Sentinel{sentinelBadge > 0 && <span className="sidebar-tab-badge">{sentinelBadge}</span>}
                </button>
              </div>
              {sidebarTab === 'files' && (
                <FileTree
                  rootPath={projectDir}
                  onFileSelect={handleFileSelect}
                  selectedFile={selectedFile ?? undefined}
                />
              )}
              {sidebarTab === 'search' && <SearchPanel projectDir={projectDir} onFileSelect={handleFileSelect} />}
              {sidebarTab === 'git' && <GitPanel projectDir={projectDir} />}
              {sidebarTab === 'outline' && <SymbolOutline filePath={selectedFile} editorRef={editorRef} />}
              {sidebarTab === 'problems' && (
                <div className="problems-panel">
                  <div className="problems-header">Problems ({diagnostics.length})</div>
                  {diagnostics.length === 0 && <div className="problems-empty">No problems detected</div>}
                  <div className="problems-list">
                    {diagnostics.map((d, i) => (
                      <div
                        key={i}
                        className={`problems-item problems-${d.severity}`}
                        onClick={() => {
                          handleFileSelect(d.file);
                          setTimeout(() => {
                            editorRef.current?.revealLineInCenter(d.line);
                            editorRef.current?.setPosition({ lineNumber: d.line, column: 1 });
                          }, 100);
                        }}
                      >
                        <span className="problems-icon">{d.severity === 'error' ? '\u2716' : '\u26A0'}</span>
                        <span className="problems-message">{d.message}</span>
                        <span className="problems-location">
                          {d.file.split('/').pop()}:{d.line}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {sidebarTab === 'sentinel' && <SentinelDashboard />}
            </div>
          </Allotment.Pane>
          <Allotment.Pane>
            <Allotment vertical>
              <Allotment.Pane preferredSize="60%">
                {splitFile ? (
                  <Allotment>
                    <Allotment.Pane>
                      <Editor
                        filePath={selectedFile}
                        openFiles={openFiles}
                        onOpenFilesChange={setOpenFiles}
                        onFileSelect={handleFileSelect}
                        onCursorChange={(line, col) => setCursorPos({ line, col })}
                        onSelectionChange={setSelectionInfo}
                        onSendToChat={sendTextToChat}
                        onRunInTerminal={(text) => runInTerminal(text, 'selection')}
                        onRevealInTree={revealInTree}
                        theme={resolvedTheme}
                        fontSize={fontSize}
                        editorInstanceRef={editorRef}
                        onSplit={() => {
                          if (selectedFile) setSplitFile(selectedFile);
                        }}
                        pinnedTabs={pinnedTabs}
                        onPinnedTabsChange={setPinnedTabs}
                      />
                    </Allotment.Pane>
                    <Allotment.Pane>
                      <Editor
                        filePath={splitFile}
                        onFileSelect={(path) => {
                          if (path) setSplitFile(path);
                          else setSplitFile(null);
                        }}
                        theme={resolvedTheme}
                        fontSize={fontSize}
                      />
                    </Allotment.Pane>
                  </Allotment>
                ) : (
                  <Editor
                    filePath={selectedFile}
                    openFiles={openFiles}
                    onOpenFilesChange={setOpenFiles}
                    onFileSelect={handleFileSelect}
                    onCursorChange={(line, col) => setCursorPos({ line, col })}
                    onSelectionChange={setSelectionInfo}
                    onSendToChat={sendTextToChat}
                    onRunInTerminal={(text) => runInTerminal(text, 'selection')}
                    onRevealInTree={revealInTree}
                    theme={resolvedTheme}
                    fontSize={fontSize}
                    editorInstanceRef={editorRef}
                    onSplit={() => {
                      if (selectedFile) setSplitFile(selectedFile);
                    }}
                    pinnedTabs={pinnedTabs}
                    onPinnedTabsChange={setPinnedTabs}
                  />
                )}
              </Allotment.Pane>
              <Allotment.Pane preferredSize="40%">
                <TerminalTabs
                  projectDir={projectDir}
                  activeTerminalTab={activeTerminalTab}
                  onActiveTabChange={setActiveTerminalTab}
                  runCommandRef={runCommandRef}
                  onSendToChat={(text) => {
                    if (chatInputRef.current) {
                      const nativeSetter = Object.getOwnPropertyDescriptor(
                        window.HTMLTextAreaElement.prototype,
                        'value',
                      )?.set;
                      nativeSetter?.call(chatInputRef.current, text);
                      chatInputRef.current.dispatchEvent(new Event('input', { bubbles: true }));
                      chatInputRef.current.focus();
                    }
                  }}
                  onToast={toast}
                />
              </Allotment.Pane>
            </Allotment>
          </Allotment.Pane>
          <Allotment.Pane preferredSize={350} minSize={250} maxSize={600}>
            <Chat
              projectDir={projectDir}
              selectedFile={selectedFile}
              onApplyCode={selectedFile ? handleApplyCode : undefined}
              chatInputRef={chatInputRef}
              onConnectionChange={setChatConnected}
              onDisconnect={setDisconnectedAt}
              forceReconnectRef={forceReconnectRef}
              initialInput={sharedText}
              onUiSync={handleUiSync}
              sendUiSyncRef={sendUiSyncRef}
              onNewMessage={playNotifySound}
            />
          </Allotment.Pane>
        </Allotment>
      </div>
      <Settings
        open={settingsOpen}
        onClose={handleSettingsClose}
        onProjectDirChange={fetchProjectDir}
        theme={theme}
        onThemeChange={setTheme}
      />
      <QuickOpen
        open={quickOpenOpen}
        onClose={() => setQuickOpenOpen(false)}
        onSelect={handleFileSelect}
        projectDir={projectDir}
        recentFiles={recentFiles}
      />
      <CommandPalette open={commandPaletteOpen} onClose={() => setCommandPaletteOpen(false)} commands={commands} />
      <KeyboardHelp open={keyboardHelpOpen} onClose={() => setKeyboardHelpOpen(false)} />
      <StatusBar
        filePath={selectedFile}
        gitBranch={gitBranch}
        connected={chatConnected}
        cursorLine={cursorPos.line}
        cursorCol={cursorPos.col}
        fontSize={fontSize}
        selectionInfo={selectionInfo}
        remoteFile={remoteFile}
      />
      {goToLineOpen && (
        <GoToLineDialog
          onGo={(line) => {
            editorRef.current?.revealLineInCenter(line);
            editorRef.current?.setPosition({ lineNumber: line, column: 1 });
            editorRef.current?.focus();
            setGoToLineOpen(false);
          }}
          onClose={() => setGoToLineOpen(false)}
        />
      )}
      {diffView && (
        <DiffView
          open={true}
          filePath={diffView.filePath}
          newContent={diffView.newContent}
          language={diffView.language}
          onApply={confirmApply}
          onClose={() => setDiffView(null)}
        />
      )}
      {compareFiles && (
        <FileCompareOverlay
          left={compareFiles.left}
          right={compareFiles.right}
          onClose={() => setCompareFiles(null)}
          theme={resolvedTheme}
          fontSize={fontSize}
        />
      )}
      <AlertToast alerts={alerts} onDismiss={dismissAlert} />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <SentinelProvider>
        <AppInner />
      </SentinelProvider>
    </ToastProvider>
  );
}
