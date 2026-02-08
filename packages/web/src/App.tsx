import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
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
import { ToastProvider, useToast } from './components/Toast';
import { useSwipe } from './hooks/useSwipe';

type MobileTab = 'files' | 'editor' | 'terminal' | 'chat';
type SidebarTab = 'files' | 'search' | 'git';

function useIsMobile() {
  const [mobile, setMobile] = useState(window.innerWidth < 768);
  useEffect(() => {
    const handler = () => setMobile(window.innerWidth < 768);
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);
  return mobile;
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
  const [diffView, setDiffView] = useState<{
    filePath: string;
    newContent: string;
    language: string;
  } | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const mobileContentRef = useRef<HTMLDivElement>(null);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [chatConnected, setChatConnected] = useState(false);
  const [sharedText, setSharedText] = useState('');
  const [theme, setTheme] = useState(() => localStorage.getItem('winston-theme') || 'tokyo-night');
  const isMobile = useIsMobile();
  const { toast } = useToast();

  // Apply theme to document
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('winston-theme', theme);
  }, [theme]);

  const fetchProjectDir = useCallback(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((data) => {
        if (data.project?.directory) {
          setProjectDir(data.project.directory);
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
        setSharedText(parts.join('\n'));
        if (isMobile) setActiveTab('chat');
        window.history.replaceState({}, '', '/');
        return;
      }
      // POST-based share (cached by service worker)
      caches.open('winston-share').then((cache) =>
        cache.match('share-data').then(async (resp) => {
          if (!resp) return;
          const data = await resp.json();
          const shareParts = [data.title, data.text, data.url].filter(Boolean);
          if (shareParts.length > 0) {
            setSharedText(shareParts.join('\n'));
            if (isMobile) setActiveTab('chat');
          }
          cache.delete('share-data');
        })
      ).catch(() => {});
      window.history.replaceState({}, '', '/');
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Restore selectedFile from persisted state whenever project changes
  useEffect(() => {
    if (!projectDir) return;
    fetch('/api/state')
      .then((r) => r.ok ? r.json() : null)
      .then((data) => {
        if (data?.selectedFile) {
          setSelectedFile(data.selectedFile);
          setOpenFiles((prev) => prev.includes(data.selectedFile) ? prev : [...prev, data.selectedFile]);
        }
      })
      .catch(() => {});
  }, [projectDir]);

  const handleFileSelect = useCallback((path: string) => {
    if (!path) {
      setSelectedFile(null);
      return;
    }
    setSelectedFile(path);
    setOpenFiles((prev) => prev.includes(path) ? prev : [...prev, path]);
    if (isMobile) setActiveTab('editor');
    fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedFile: path }),
    }).catch(() => {});
  }, [isMobile]);

  const handleProjectSwitch = useCallback((dir: string) => {
    setProjectDir(dir);
    setOpenFiles([]);
    setSelectedFile(null);
  }, []);

  const handleApplyCode = useCallback((code: string, language: string) => {
    if (!selectedFile) return;
    // Show diff view instead of applying directly
    setDiffView({ filePath: selectedFile, newContent: code, language });
  }, [selectedFile]);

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
        setSidebarTab((prev) => prev === 'files' ? 'search' : prev === 'search' ? 'git' : 'files');
      }

      // Cmd+, — Settings
      if (meta && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Mobile swipe navigation
  const MOBILE_TABS: MobileTab[] = ['files', 'editor', 'terminal', 'chat'];

  const swipeHandlers = useMemo(() => ({
    onSwipeLeft: () => {
      setActiveTab((prev) => {
        const idx = MOBILE_TABS.indexOf(prev);
        return MOBILE_TABS[Math.min(idx + 1, MOBILE_TABS.length - 1)];
      });
    },
    onSwipeRight: () => {
      setActiveTab((prev) => {
        const idx = MOBILE_TABS.indexOf(prev);
        return MOBILE_TABS[Math.max(idx - 1, 0)];
      });
    },
  }), []);

  useSwipe(mobileContentRef, swipeHandlers);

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
    { id: 'new-chat', label: 'New Chat', action: () => {} },
    { id: 'sidebar-files', label: 'Show Files', action: () => setSidebarTab('files') },
    { id: 'sidebar-search', label: 'Show Search', action: () => setSidebarTab('search') },
    { id: 'sidebar-git', label: 'Show Git', action: () => setSidebarTab('git') },
    { id: 'focus-chat', label: 'Focus Chat', shortcut: 'Cmd+K', action: () => chatInputRef.current?.focus() },
  ];

  if (isMobile) {
    return (
      <div className="app mobile">
        <div className="mobile-header">
          <ProjectSwitcher currentDir={projectDir} onSwitch={handleProjectSwitch} />
          <div className="mobile-header-right">
            <span className={`connection-dot ${chatConnected ? 'connected' : ''}`} title={chatConnected ? 'Connected' : 'Disconnected'} />
            <div className="mobile-overflow-wrapper">
              <button
                className="mobile-overflow-btn"
                onClick={(e) => { e.stopPropagation(); setOverflowOpen(!overflowOpen); }}
              >
                ...
              </button>
              {overflowOpen && (
                <div className="mobile-overflow-menu">
                  <div className="mobile-overflow-item" onClick={() => { setQuickOpenOpen(true); setOverflowOpen(false); }}>Quick Open</div>
                  <div className="mobile-overflow-item" onClick={() => { setActiveTab('files'); setOverflowOpen(false); }}>Git Status</div>
                  <div className="mobile-overflow-item" onClick={() => { chatInputRef.current?.focus(); setActiveTab('chat'); setOverflowOpen(false); }}>New Chat</div>
                </div>
              )}
            </div>
            <button className="settings-btn" onClick={() => setSettingsOpen(true)}>Settings</button>
          </div>
        </div>
        <div className="mobile-content" ref={mobileContentRef}>
          <div className="mobile-tab-pane" style={{ display: activeTab === 'files' ? 'flex' : 'none' }}>
            <FileTree rootPath={projectDir} onFileSelect={handleFileSelect} selectedFile={selectedFile ?? undefined} isMobile onUploadComplete={() => toast('File uploaded', 'success')} />
          </div>
          <div className="mobile-tab-pane" style={{ display: activeTab === 'editor' ? 'flex' : 'none' }}>
            <Editor
              filePath={selectedFile}
              openFiles={openFiles}
              onOpenFilesChange={setOpenFiles}
              onFileSelect={handleFileSelect}
            />
          </div>
          <div className="mobile-tab-pane" style={{ display: activeTab === 'terminal' ? 'flex' : 'none' }}>
            <TerminalTabs projectDir={projectDir} isMobile />
          </div>
          <div className="mobile-tab-pane" style={{ display: activeTab === 'chat' ? 'flex' : 'none' }}>
            <Chat
              projectDir={projectDir}
              selectedFile={selectedFile}
              onApplyCode={selectedFile ? handleApplyCode : undefined}
              chatInputRef={chatInputRef}
              onConnectionChange={setChatConnected}
              initialInput={sharedText}
            />
          </div>
        </div>
        <div className="mobile-tabs">
          <button className={`mobile-tab ${activeTab === 'files' ? 'active' : ''}`} onClick={() => setActiveTab('files')}>Files</button>
          <button className={`mobile-tab ${activeTab === 'editor' ? 'active' : ''}`} onClick={() => setActiveTab('editor')}>Editor</button>
          <button className={`mobile-tab ${activeTab === 'terminal' ? 'active' : ''}`} onClick={() => setActiveTab('terminal')}>Terminal</button>
          <button className={`mobile-tab ${activeTab === 'chat' ? 'active' : ''}`} onClick={() => setActiveTab('chat')}>Chat</button>
        </div>
        <Settings open={settingsOpen} onClose={handleSettingsClose} onProjectDirChange={fetchProjectDir} isMobile theme={theme} onThemeChange={setTheme} />
        <QuickOpen open={quickOpenOpen} onClose={() => setQuickOpenOpen(false)} onSelect={handleFileSelect} projectDir={projectDir} isMobile />
        <CommandPalette open={commandPaletteOpen} onClose={() => setCommandPaletteOpen(false)} commands={commands} />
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

  return (
    <div className="app">
      <div className="top-bar">
        <div className="top-bar-left">
          <span className="top-bar-title">Winston</span>
          <ProjectSwitcher currentDir={projectDir} onSwitch={handleProjectSwitch} />
        </div>
        <div className="top-bar-right">
          <button className="top-bar-shortcut" onClick={() => setQuickOpenOpen(true)} title="Quick Open (Cmd+P)">Open</button>
          <button className="settings-btn" onClick={() => setSettingsOpen(true)}>Settings</button>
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
              </div>
              {sidebarTab === 'files' && (
                <FileTree rootPath={projectDir} onFileSelect={handleFileSelect} selectedFile={selectedFile ?? undefined} />
              )}
              {sidebarTab === 'search' && (
                <SearchPanel projectDir={projectDir} onFileSelect={handleFileSelect} />
              )}
              {sidebarTab === 'git' && (
                <GitPanel projectDir={projectDir} />
              )}
            </div>
          </Allotment.Pane>
          <Allotment.Pane>
            <Allotment vertical>
              <Allotment.Pane preferredSize="60%">
                <Editor
                  filePath={selectedFile}
                  openFiles={openFiles}
                  onOpenFilesChange={setOpenFiles}
                  onFileSelect={handleFileSelect}
                />
              </Allotment.Pane>
              <Allotment.Pane preferredSize="40%">
                <TerminalTabs projectDir={projectDir} />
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
              initialInput={sharedText}
            />
          </Allotment.Pane>
        </Allotment>
      </div>
      <Settings open={settingsOpen} onClose={handleSettingsClose} onProjectDirChange={fetchProjectDir} theme={theme} onThemeChange={setTheme} />
      <QuickOpen open={quickOpenOpen} onClose={() => setQuickOpenOpen(false)} onSelect={handleFileSelect} projectDir={projectDir} />
      <CommandPalette open={commandPaletteOpen} onClose={() => setCommandPaletteOpen(false)} commands={commands} />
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
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppInner />
    </ToastProvider>
  );
}
