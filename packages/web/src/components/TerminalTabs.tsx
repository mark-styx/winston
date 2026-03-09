import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import Terminal, { type TerminalHandle } from './Terminal';
import TaskStatusBar from './TaskStatusBar';
import SnippetLibrary from './SnippetLibrary';
import CommandHistoryModal, { type CommandHistoryEntry } from './CommandHistoryModal';
import {
  createTaskRecipe,
  loadTaskRecipes,
  saveTaskRecipes,
  type TaskRecipe,
  type TaskRecipeCategory,
} from '../utils/taskRecipes';

interface TerminalTabsProps {
  projectDir?: string;
  isMobile?: boolean;
  activeTerminalTab?: string;
  onActiveTabChange?: (id: string) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onSendToChat?: (text: string) => void;
  onToast?: (msg: string, type: 'success' | 'error') => void;
  runCommandRef?: React.MutableRefObject<((cmd: string) => void) | null>;
}

interface TabInfo {
  id: string;
  name: string;
  alive?: boolean;
}

function getTabHostLabel(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'local';

  const atIdx = trimmed.lastIndexOf('@');
  if (atIdx >= 0 && atIdx < trimmed.length - 1) {
    const hostCandidate = trimmed.slice(atIdx + 1).split(/[/:\\\s]/)[0];
    if (hostCandidate) return hostCandidate.toLowerCase();
  }

  const hostTokenMatch = trimmed.match(/\b(localhost|(?:\d{1,3}\.){3}\d{1,3}|[a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/i);
  if (hostTokenMatch?.[1]) return hostTokenMatch[1].toLowerCase();
  return 'local';
}

type ModifierMode = 'off' | 'once' | 'locked';

const FONT_SIZE_KEY = 'winston-terminal-font-size';
const FONT_SIZE_MIN = 9;
const FONT_SIZE_MAX = 20;
const TAB_CACHE_KEY = 'winston-terminal-tabs';
const FAVORITE_TABS_KEY = 'winston-terminal-favorite-tabs';
const COMMAND_HISTORY_KEY = 'winston-terminal-command-history';
const COMMAND_HISTORY_MAX = 200;
const LONG_PRESS_DELAY = 500; // ms before showing shortcut panel
const RECIPE_CATEGORY_ORDER: TaskRecipeCategory[] = ['build', 'test', 'lint', 'deploy', 'custom'];

// Ctrl shortcut definitions (Phase 2.1)
const CTRL_SHORTCUTS = [
  { key: 'C', code: '\x03', label: 'Cancel' },
  { key: 'D', code: '\x04', label: 'EOF' },
  { key: 'Z', code: '\x1a', label: 'Suspend' },
  { key: 'L', code: '\x0c', label: 'Clear' },
  { key: 'A', code: '\x01', label: 'Start' },
  { key: 'E', code: '\x05', label: 'End' },
  { key: 'R', code: '\x12', label: 'Search' },
  { key: 'W', code: '\x17', label: 'Del Word' },
];

// Alt shortcut definitions (Phase 2.2)
const ALT_SHORTCUTS = [
  { key: 'B', code: '\x1bb', label: 'Back' },
  { key: 'F', code: '\x1bf', label: 'Forward' },
  { key: 'D', code: '\x1bd', label: 'Del Word' },
  { key: '⌫', code: '\x1b\x7f', label: 'Del Word' },
  { key: '.', code: '\x1b.', label: 'Last Arg' },
];

// tmux shortcut definitions (Phase 2.4)
const TMUX_SHORTCUTS = [
  { key: 'D', label: 'Detach' },
  { key: 'C', label: 'New Win' },
  { key: 'N', label: 'Next' },
  { key: 'P', label: 'Prev' },
  { key: '%', label: 'V Split' },
  { key: '"', label: 'H Split' },
  { key: '[', label: 'Copy Mode' },
];

export default function TerminalTabs({
  projectDir,
  isMobile,
  activeTerminalTab: controlledTab,
  onActiveTabChange,
  isFullscreen,
  onToggleFullscreen,
  onSendToChat,
  onToast,
  runCommandRef,
}: TerminalTabsProps) {
  const [tabs, setTabs] = useState<TabInfo[]>(() => {
    try {
      const cached = sessionStorage.getItem(TAB_CACHE_KEY);
      if (cached) return JSON.parse(cached) as TabInfo[];
    } catch {}
    return [];
  });
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const cached = sessionStorage.getItem(TAB_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as TabInfo[];
        // Prefer the first alive tab so its Terminal mounts in a visible container
        const alive = parsed.find((t) => t.alive !== false);
        if (alive) return alive.id;
        if (parsed.length > 0) return parsed[0]!.id;
      }
    } catch {}
    return '';
  });
  const [error, setError] = useState('');
  const [tabQuery, setTabQuery] = useState('');
  const [favoriteTabIds, setFavoriteTabIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITE_TABS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as string[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [splitMode, setSplitMode] = useState<'single' | 'vertical' | 'horizontal'>('single');
  const [secondaryTab, setSecondaryTab] = useState<string | null>(null);
  const [focusedPane, setFocusedPane] = useState<'primary' | 'secondary'>('primary');
  const [sessionSwitcherOpen, setSessionSwitcherOpen] = useState(false);
  const [sessionSwitcherQuery, setSessionSwitcherQuery] = useState('');
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastEnabled, setBroadcastEnabled] = useState(false);
  const [broadcastTargets, setBroadcastTargets] = useState<string[]>([]);
  const [broadcastConfirm, setBroadcastConfirm] = useState(false);
  const [activityTabIds, setActivityTabIds] = useState<string[]>([]);
  const termRefs = useRef<Record<string, TerminalHandle | null>>({});
  const loadedRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout>>();

  // Modifier key state
  const [ctrlMode, setCtrlMode] = useState<ModifierMode>('off');
  const [altMode, setAltMode] = useState<ModifierMode>('off');
  const [shiftMode, setShiftMode] = useState<ModifierMode>('off');
  const lastCtrlTapRef = useRef(0);
  const lastAltTapRef = useRef(0);
  const lastShiftTapRef = useRef(0);
  const lastInputTimeRef = useRef(Date.now());

  // Hardware keyboard detection (Phase 1.1)
  const [hasHardwareKeyboard, setHasHardwareKeyboard] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(pointer: fine)').matches;
  });

  // Shortcut panels (Phase 2.1, 2.2)
  const [ctrlPanelOpen, setCtrlPanelOpen] = useState(false);
  const [altPanelOpen, setAltPanelOpen] = useState(false);
  const ctrlTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const altTimerRef = useRef<ReturnType<typeof setTimeout>>();

  // tmux detection (Phase 2.3)
  const [isTmux, setIsTmux] = useState(false);
  const [tmuxPanelOpen, setTmuxPanelOpen] = useState(false);

  // Phase 3.5: Snippet library
  const [snippetLibraryOpen, setSnippetLibraryOpen] = useState(false);
  const [commandHistoryOpen, setCommandHistoryOpen] = useState(false);
  const [taskRecipesOpen, setTaskRecipesOpen] = useState(false);
  const [recipeDraftName, setRecipeDraftName] = useState('');
  const [recipeDraftCommand, setRecipeDraftCommand] = useState('');
  const [recipeDraftCategory, setRecipeDraftCategory] = useState<TaskRecipeCategory>('build');
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [taskRecipes, setTaskRecipes] = useState<TaskRecipe[]>([]);
  const [previewCommand, setPreviewCommand] = useState<{
    command: string;
    source: string;
    targetTabId: string;
  } | null>(null);
  const [lastApprovedCommand, setLastApprovedCommand] = useState<{
    command: string;
    source: string;
    targetTabId: string;
  } | null>(null);
  const [commandHistory, setCommandHistory] = useState<CommandHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(COMMAND_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CommandHistoryEntry[];
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((x) => x && typeof x.command === 'string' && x.command.trim() && Number.isFinite(x.lastUsed))
        .sort((a, b) => b.lastUsed - a.lastUsed)
        .slice(0, COMMAND_HISTORY_MAX);
    } catch {
      return [];
    }
  });

  // Phase 3.1: Active task tracking
  const [activeTask, setActiveTask] = useState<string | null>(null);
  const [notifyRequested, setNotifyRequested] = useState(false);
  const completedTaskRef = useRef<string | null>(null);

  const recordCommand = useCallback((command: string) => {
    const normalized = command.trim();
    if (!normalized) return;
    setCommandHistory((prev) => {
      const now = Date.now();
      const existing = prev.find((x) => x.command === normalized);
      let next: CommandHistoryEntry[];
      if (existing) {
        next = prev
          .map((x) =>
            x.command === normalized
              ? {
                  ...x,
                  count: x.count + 1,
                  lastUsed: now,
                }
              : x,
          )
          .sort((a, b) => b.lastUsed - a.lastUsed);
      } else {
        next = [{ command: normalized, count: 1, lastUsed: now }, ...prev].sort((a, b) => b.lastUsed - a.lastUsed);
      }
      return next.slice(0, COMMAND_HISTORY_MAX);
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(COMMAND_HISTORY_KEY, JSON.stringify(commandHistory.slice(0, COMMAND_HISTORY_MAX)));
    } catch {
      // best-effort only
    }
  }, [commandHistory]);

  useEffect(() => {
    setTaskRecipes(loadTaskRecipes(projectDir));
  }, [projectDir]);

  useEffect(() => {
    saveTaskRecipes(projectDir, taskRecipes);
  }, [projectDir, taskRecipes]);

  const hasHistory = useMemo(() => commandHistory.length > 0, [commandHistory.length]);
  const sortedRecipes = useMemo(() => {
    return [...taskRecipes].sort((a, b) => {
      const catDelta = RECIPE_CATEGORY_ORDER.indexOf(a.category) - RECIPE_CATEGORY_ORDER.indexOf(b.category);
      if (catDelta !== 0) return catDelta;
      return a.name.localeCompare(b.name);
    });
  }, [taskRecipes]);
  const isSplit = !isMobile && splitMode !== 'single';
  const filteredSessions = useMemo(() => {
    const q = sessionSwitcherQuery.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter((tab) => tab.name.toLowerCase().includes(q) || tab.id.toLowerCase().includes(q));
  }, [sessionSwitcherQuery, tabs]);
  const aliveTabIds = useMemo(() => tabs.filter((tab) => tab.alive !== false).map((tab) => tab.id), [tabs]);
  const tabList = useMemo(() => {
    const sorted = [...tabs].sort((a, b) => {
      const aFav = favoriteTabIds.includes(a.id);
      const bFav = favoriteTabIds.includes(b.id);
      if (aFav && !bFav) return -1;
      if (!aFav && bFav) return 1;
      return 0;
    });
    const q = tabQuery.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((tab) => tab.name.toLowerCase().includes(q) || tab.id.toLowerCase().includes(q));
  }, [favoriteTabIds, tabQuery, tabs]);
  const aliveCount = useMemo(() => tabs.filter((t) => t.alive !== false).length, [tabs]);

  // Phase 3.3: Request notification permission
  const requestNotificationPermission = useCallback(async () => {
    if (!('Notification' in window)) {
      onToast?.('Notifications not supported in this browser', 'error');
      return false;
    }

    if (Notification.permission === 'granted') {
      return true;
    }

    if (Notification.permission === 'denied') {
      onToast?.('Notifications blocked. Enable in browser settings.', 'error');
      return false;
    }

    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      return true;
    } else {
      onToast?.('Notification permission denied', 'error');
      return false;
    }
  }, [onToast]);

  // Phase 3.3: Show notification when task completes
  const showTaskCompleteNotification = useCallback((taskName: string) => {
    if (Notification.permission === 'granted') {
      const notification = new Notification('Task Complete', {
        body: taskName,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'winston-task-complete',
        requireInteraction: false,
      });

      // Auto-close after 5 seconds
      setTimeout(() => notification.close(), 5000);

      // Focus window when notification is clicked
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
    }
  }, []);

  // Clear notification request when task completes + show notification
  useEffect(() => {
    if (!activeTask && notifyRequested) {
      // Task completed and notification was requested
      const completedTask = completedTaskRef.current;
      if (completedTask) {
        showTaskCompleteNotification(completedTask);
      }
      setNotifyRequested(false);
      completedTaskRef.current = null;
    } else if (activeTask && notifyRequested) {
      // Store task name for notification when it completes
      completedTaskRef.current = activeTask;
    }
  }, [activeTask, notifyRequested, showTaskCompleteNotification]);

  // Font size state
  const [fontSize, setFontSize] = useState(() => {
    const saved = localStorage.getItem(FONT_SIZE_KEY);
    if (saved) {
      const n = Number(saved);
      if (n >= FONT_SIZE_MIN && n <= FONT_SIZE_MAX) return n;
    }
    return 13; // mobile default
  });

  const [renamingTab, setRenamingTab] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmingClose, setConfirmingClose] = useState<string | null>(null);
  const confirmingCloseTimer = useRef<ReturnType<typeof setTimeout>>();
  const [pasteMode, setPasteMode] = useState(false);
  const pasteModeRef = useRef<HTMLTextAreaElement>(null);

  // Stable ref for controlled tab (used in effects without adding as dep)
  const controlledTabRef = useRef(controlledTab);
  controlledTabRef.current = controlledTab;

  // Keep sessionStorage cache in sync with tab state
  useEffect(() => {
    try {
      if (tabs.length > 0) {
        sessionStorage.setItem(TAB_CACHE_KEY, JSON.stringify(tabs));
      } else {
        sessionStorage.removeItem(TAB_CACHE_KEY);
      }
    } catch {}
  }, [tabs]);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITE_TABS_KEY, JSON.stringify(favoriteTabIds));
    } catch {
      // best effort
    }
  }, [favoriteTabIds]);

  useEffect(() => {
    setBroadcastTargets((prev) => prev.filter((id) => aliveTabIds.includes(id)));
  }, [aliveTabIds]);

  useEffect(() => {
    if (broadcastEnabled && broadcastTargets.length < 2) {
      setBroadcastEnabled(false);
    }
  }, [broadcastEnabled, broadcastTargets.length]);

  // Hardware keyboard detection (Phase 1.1)
  useEffect(() => {
    if (!isMobile) return;

    const mq = window.matchMedia('(pointer: fine)');
    const handleChange = (e: MediaQueryListEvent) => {
      setHasHardwareKeyboard(e.matches);
    };

    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [isMobile]);

  // Auto-dismiss locked modifiers after 5s inactivity (Phase 1.2)
  useEffect(() => {
    if (ctrlMode !== 'locked' && altMode !== 'locked' && shiftMode !== 'locked') {
      return;
    }

    const LOCK_TIMEOUT = 5000;
    const interval = setInterval(() => {
      const elapsed = Date.now() - lastInputTimeRef.current;
      if (elapsed > LOCK_TIMEOUT) {
        setCtrlMode((prev) => (prev === 'locked' ? 'off' : prev));
        setAltMode((prev) => (prev === 'locked' ? 'off' : prev));
        setShiftMode((prev) => (prev === 'locked' ? 'off' : prev));
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [ctrlMode, altMode, shiftMode]);

  // Phase 2.3: Detect tmux session
  useEffect(() => {
    fetch('/api/terminal/env')
      .then((r) => r.json())
      .then((env) => {
        const inTmux = !!(env.TMUX || env.TERM_PROGRAM === 'tmux');
        setIsTmux(inTmux);
      })
      .catch(() => {
        // Ignore errors
      });
  }, []);

  const fanOutBroadcastCommand = useCallback(
    (command: string, sourceTabId: string) => {
      if (!broadcastEnabled || !broadcastTargets.includes(sourceTabId)) return;
      const targets = broadcastTargets.filter(
        (id) => id !== sourceTabId && tabs.some((tab) => tab.id === id && tab.alive !== false),
      );
      for (const targetId of targets) {
        termRefs.current[targetId]?.writeInput(command + '\r');
      }
    },
    [broadcastEnabled, broadcastTargets, tabs],
  );

  const executeTerminalCommand = useCallback(
    (command: string, sourceTabId: string) => {
      const normalized = command.trim();
      if (!normalized) return false;
      const targetTerminal = termRefs.current[sourceTabId];
      if (!targetTerminal) return false;
      targetTerminal.writeInput(normalized + '\r');
      recordCommand(normalized);
      fanOutBroadcastCommand(normalized, sourceTabId);
      return true;
    },
    [fanOutBroadcastCommand, recordCommand],
  );

  // Expose runCommand to parent
  useEffect(() => {
    if (runCommandRef) {
      runCommandRef.current = (cmd: string) => {
        executeTerminalCommand(cmd, activeTab);
      };
    }
    return () => {
      if (runCommandRef) runCommandRef.current = null;
    };
  }, [runCommandRef, activeTab, executeTerminalCommand]);

  // Swipe zone ref
  const swipeZoneRef = useRef<HTMLDivElement>(null);

  // Sync controlled active tab from parent (cross-device sync)
  useEffect(() => {
    if (controlledTab && controlledTab !== activeTab && tabs.some((t) => t.id === controlledTab)) {
      setActiveTab(controlledTab);
    }
  }, [controlledTab, tabs, activeTab]);

  // Notify parent when active tab changes
  const setActiveTabAndSync = useCallback(
    (id: string) => {
      setActiveTab(id);
      setActivityTabIds((prev) => prev.filter((x) => x !== id));
      onActiveTabChange?.(id);
    },
    [onActiveTabChange],
  );

  // Fetch existing sessions on mount and when project changes.
  // If we have a cached tab list in sessionStorage, Terminal components mount
  // immediately (same render) — no waiting for a network round-trip.
  useEffect(() => {
    loadedRef.current = false;
    setError('');

    // Check if we already initialized from cache (tabs set in useState initializer)
    const hadCache = tabs.length > 0;
    if (hadCache) {
      loadedRef.current = true;
    }

    let cancelled = false;

    async function loadTerminals(retryCount = 0) {
      if (cancelled) return;
      try {
        const r = await fetch('/api/terminals');
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        let sessions: TabInfo[] = await r.json();

        if (sessions.length === 0) {
          const resp = await fetch('/api/terminals', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          if (resp.ok) {
            const newTab = await resp.json();
            sessions = [newTab];
          }
        }

        if (!cancelled) {
          setTabs(sessions);
          const restoreId =
            controlledTabRef.current && sessions.some((s: TabInfo) => s.id === controlledTabRef.current)
              ? controlledTabRef.current
              : sessions.length > 0
                ? sessions[0]!.id
                : '';
          setActiveTabAndSync(restoreId);
          setError('');
          loadedRef.current = true;
        }
      } catch {
        if (cancelled) return;
        if (retryCount < 3) {
          retryTimerRef.current = setTimeout(() => loadTerminals(retryCount + 1), 2000);
        } else if (!hadCache) {
          // Only show error if we don't have a cached fallback
          setError('Failed to load terminals');
          onToast?.('Failed to load terminals', 'error');
        }
      }
    }

    loadTerminals();

    return () => {
      cancelled = true;
      clearTimeout(retryTimerRef.current);
    };
  }, [projectDir, setActiveTabAndSync]); // eslint-disable-line react-hooks/exhaustive-deps

  const addTab = useCallback(async () => {
    try {
      const resp = await fetch('/api/terminals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (resp.ok) {
        const newTab: TabInfo = await resp.json();
        setTabs((prev) => [...prev, newTab]);
        setActiveTabAndSync(newTab.id);
      } else {
        onToast?.('Failed to create terminal tab', 'error');
      }
    } catch {
      onToast?.('Failed to create terminal tab', 'error');
    }
  }, [setActiveTabAndSync, onToast]);

  const closeTab = useCallback(
    async (id: string) => {
      let deleteOk = true;
      try {
        const resp = await fetch(`/api/terminals/${encodeURIComponent(id)}`, { method: 'DELETE' });
        deleteOk = resp.ok;
      } catch {
        deleteOk = false;
      }

      if (!deleteOk) {
        onToast?.('Failed to close terminal tab', 'error');
        return;
      }
      delete termRefs.current[id];

      setTabs((prev) => {
        const filtered = prev.filter((t) => t.id !== id);
        if (secondaryTab === id) {
          setSecondaryTab(filtered.find((t) => t.id !== activeTab)?.id || null);
        }

        // Determine next active tab from the freshest state
        setActiveTab((prevActive) => {
          if (prevActive === id) {
            const next = filtered.length > 0 ? filtered[0]!.id : '';
            onActiveTabChange?.(next);
            return next;
          }
          return prevActive;
        });

        return filtered;
      });
    },
    [activeTab, onActiveTabChange, onToast, secondaryTab],
  );

  // Restart a dead terminal — destroy old, create new with same slot
  const restartTab = useCallback(
    async (id: string) => {
      // Read tab name from latest state via updater to avoid stale closure
      let tabName = 'Terminal';
      setTabs((prev) => {
        const found = prev.find((t) => t.id === id);
        if (found) tabName = found.name;
        return prev; // no mutation, just reading
      });

      try {
        await fetch(`/api/terminals/${encodeURIComponent(id)}`, { method: 'DELETE' });
      } catch {
        onToast?.('Failed to reset terminal', 'error');
      }

      try {
        const resp = await fetch('/api/terminals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: tabName }),
        });
        if (resp.ok) {
          const newTab: TabInfo = await resp.json();
          setTabs((prev) => prev.map((t) => (t.id === id ? newTab : t)));
          setActiveTab((prevActive) => {
            if (prevActive === id) {
              onActiveTabChange?.(newTab.id);
              return newTab.id;
            }
            return prevActive;
          });
        } else {
          onToast?.('Failed to restart terminal', 'error');
        }
      } catch {
        onToast?.('Failed to restart terminal', 'error');
      }
    },
    [onActiveTabChange, onToast],
  );

  // If all tabs were closed, create a fresh one
  useEffect(() => {
    if (loadedRef.current && tabs.length === 0) {
      fetch('/api/terminals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((newTab) => {
          if (newTab) {
            setTabs([newTab]);
            setActiveTabAndSync(newTab.id);
          }
        })
        .catch(() => {});
    }
  }, [tabs.length, setActiveTabAndSync]);

  const startRename = useCallback(
    (id: string) => {
      const tab = tabs.find((t) => t.id === id);
      if (!tab) return;
      setRenamingTab(id);
      setRenameValue(tab.name);
    },
    [tabs],
  );

  const commitRename = useCallback(
    (id: string) => {
      const name = renameValue.trim();
      if (name) {
        setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, name } : t)));
        // Persist to server
        fetch(`/api/terminals/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        }).catch(() => {
          onToast?.('Failed to rename terminal tab', 'error');
        });
      }
      setRenamingTab(null);
    },
    [renameValue, onToast],
  );

  // Two-click close confirmation
  const handleCloseClick = useCallback(
    (id: string) => {
      if (confirmingClose === id) {
        clearTimeout(confirmingCloseTimer.current);
        setConfirmingClose(null);
        closeTab(id);
      } else {
        setConfirmingClose(id);
        clearTimeout(confirmingCloseTimer.current);
        confirmingCloseTimer.current = setTimeout(() => setConfirmingClose(null), 2000);
      }
    },
    [confirmingClose, closeTab],
  );

  // Clean up confirm timer on unmount
  useEffect(() => {
    return () => clearTimeout(confirmingCloseTimer.current);
  }, []);

  // Handle terminal death callback
  const handleTerminalDied = useCallback((sessionId: string) => {
    setTabs((prev) => prev.map((t) => (t.id === sessionId ? { ...t, alive: false } : t)));
  }, []);

  const handleTabActivity = useCallback(
    (sessionId: string) => {
      const isVisible = sessionId === activeTab || (isSplit && sessionId === secondaryTab);
      if (isVisible) return;
      setActivityTabIds((prev) => (prev.includes(sessionId) ? prev : [...prev, sessionId]));
    },
    [activeTab, isSplit, secondaryTab],
  );

  const toggleFavoriteTab = useCallback((id: string) => {
    setFavoriteTabIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  // Haptic feedback helper
  const haptic = useCallback((ms = 10) => {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* no-op on iOS */
    }
  }, []);

  // Send key with modifier handling
  const sendKey = useCallback(
    (data: string) => {
      lastInputTimeRef.current = Date.now(); // Phase 1.2: Track input time

      let finalData = data;

      // Shift modifier - convert to uppercase or shifted character
      if (shiftMode !== 'off' && data.length === 1) {
        // Map common shifted characters
        const shiftMap: Record<string, string> = {
          '1': '!',
          '2': '@',
          '3': '#',
          '4': '$',
          '5': '%',
          '6': '^',
          '7': '&',
          '8': '*',
          '9': '(',
          '0': ')',
          '-': '_',
          '=': '+',
          '[': '{',
          ']': '}',
          ';': ':',
          "'": '"',
          ',': '<',
          '.': '>',
          '/': '?',
          '\\': '|',
          '`': '~',
        };
        finalData = shiftMap[data] || data.toUpperCase();
        if (shiftMode === 'once') setShiftMode('off');
      }

      if (ctrlMode !== 'off') {
        // Convert printable char to ctrl code
        if (data.length === 1) {
          const code = data.toLowerCase().charCodeAt(0);
          if (code >= 97 && code <= 122) {
            // a-z -> ctrl codes 1-26
            finalData = String.fromCharCode(code - 96);
          }
        }
        if (ctrlMode === 'once') setCtrlMode('off');
      }

      if (altMode !== 'off') {
        finalData = '\x1b' + finalData;
        if (altMode === 'once') setAltMode('off');
      }

      haptic();
      termRefs.current[activeTab]?.writeInput(finalData);
    },
    [activeTab, ctrlMode, altMode, shiftMode, haptic],
  );

  const clearTerminal = useCallback(() => {
    haptic();
    const primary = termRefs.current[activeTab];
    const secondary = secondaryTab ? termRefs.current[secondaryTab] : null;
    if (isSplit && secondary && focusedPane === 'secondary') {
      secondary.clear();
      return;
    }
    primary?.clear();
  }, [activeTab, focusedPane, isSplit, haptic, secondaryTab]);

  const cyclePrimaryTab = useCallback(
    (direction: 1 | -1) => {
      if (tabs.length < 2) return;
      const idx = tabs.findIndex((t) => t.id === activeTab);
      const next = tabs[(idx + direction + tabs.length) % tabs.length];
      if (next) setActiveTabAndSync(next.id);
    },
    [activeTab, setActiveTabAndSync, tabs],
  );

  const ensureSecondaryTab = useCallback(
    (preferred?: string | null) => {
      if (preferred && preferred !== activeTab && tabs.some((t) => t.id === preferred)) {
        return preferred;
      }
      return tabs.find((t) => t.id !== activeTab)?.id || null;
    },
    [activeTab, tabs],
  );

  const toggleSplit = useCallback(
    (mode: 'vertical' | 'horizontal') => {
      if (isMobile) return;
      const nextSecondary = ensureSecondaryTab(secondaryTab);
      if (!nextSecondary) {
        onToast?.('Open at least two terminal sessions to split', 'error');
        return;
      }
      setSplitMode((prev) => (prev === mode ? 'single' : mode));
      setSecondaryTab(nextSecondary);
      setFocusedPane('primary');
    },
    [ensureSecondaryTab, isMobile, onToast, secondaryTab],
  );

  const unsplit = useCallback(() => {
    setSplitMode('single');
    setFocusedPane('primary');
  }, []);

  // Modifier tap handlers with double-tap detection, long-press panels, and distinct haptic (Phase 1.3, 2.1, 2.2)
  const handleCtrlTap = useCallback(() => {
    const now = Date.now();
    if (ctrlMode === 'locked') {
      haptic(10);
      setCtrlMode('off');
      return;
    }
    if (ctrlMode === 'once' && now - lastCtrlTapRef.current < 300) {
      haptic(30); // Locked: stronger haptic
      setCtrlMode('locked');
      return;
    }
    haptic(10); // Once: light haptic
    setCtrlMode('once');
    lastCtrlTapRef.current = now;
  }, [ctrlMode, haptic]);

  // Phase 2.1: Long-press Ctrl shows shortcut panel
  const handleCtrlPointerDown = useCallback(() => {
    ctrlTimerRef.current = setTimeout(() => {
      setCtrlPanelOpen(true);
      haptic(20);
    }, LONG_PRESS_DELAY);
  }, [haptic]);

  const handleCtrlPointerUp = useCallback(() => {
    if (ctrlTimerRef.current) {
      clearTimeout(ctrlTimerRef.current);
    }
  }, []);

  const handleAltTap = useCallback(() => {
    const now = Date.now();
    if (altMode === 'locked') {
      haptic(10);
      setAltMode('off');
      return;
    }
    if (altMode === 'once' && now - lastAltTapRef.current < 300) {
      haptic(30); // Locked: stronger haptic
      setAltMode('locked');
      return;
    }
    haptic(10); // Once: light haptic
    setAltMode('once');
    lastAltTapRef.current = now;
  }, [altMode, haptic]);

  // Phase 2.2: Long-press Alt shows shortcut panel
  const handleAltPointerDown = useCallback(() => {
    altTimerRef.current = setTimeout(() => {
      setAltPanelOpen(true);
      haptic(20);
    }, LONG_PRESS_DELAY);
  }, [haptic]);

  const handleAltPointerUp = useCallback(() => {
    if (altTimerRef.current) {
      clearTimeout(altTimerRef.current);
    }
  }, []);

  const handleShiftTap = useCallback(() => {
    const now = Date.now();
    if (shiftMode === 'locked') {
      haptic(10);
      setShiftMode('off');
      return;
    }
    if (shiftMode === 'once' && now - lastShiftTapRef.current < 300) {
      haptic(30); // Locked: stronger haptic
      setShiftMode('locked');
      return;
    }
    haptic(10); // Once: light haptic
    setShiftMode('once');
    lastShiftTapRef.current = now;
  }, [shiftMode, haptic]);

  // Paste handler — tries clipboard API first (works on HTTPS/localhost),
  // falls back to a visible overlay textarea that iOS can serve its paste menu on.
  // The old hidden-input approach was broken: 0×0px + pointer-events:none +
  // aria-hidden meant iOS couldn't interact with it at all.
  const handlePaste = useCallback(async () => {
    haptic();
    try {
      const text = await navigator.clipboard.readText();
      if (text) termRefs.current[activeTab]?.writeInput(text);
    } catch {
      // Clipboard API unavailable (HTTP context, permission denied, etc.)
      // Show a visible, tappable textarea so iOS can offer its paste menu.
      setPasteMode(true);
      // Focus on next tick so the element has rendered
      setTimeout(() => pasteModeRef.current?.focus(), 50);
    }
  }, [activeTab, haptic]);

  const handlePasteFromOverlay = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const text = e.clipboardData.getData('text');
      if (text) termRefs.current[activeTab]?.writeInput(text);
      e.preventDefault();
      setPasteMode(false);
    },
    [activeTab],
  );

  // Phase 3.5: Insert snippet into terminal
  const handleInsertSnippet = useCallback(
    (command: string) => {
      executeTerminalCommand(command, activeTab);
    },
    [activeTab, executeTerminalCommand],
  );

  const runHistoryCommand = useCallback(
    (command: string) => {
      if (!executeTerminalCommand(command, activeTab)) {
        onToast?.('No active terminal', 'error');
        return;
      }
      setCommandHistoryOpen(false);
    },
    [activeTab, executeTerminalCommand, onToast],
  );

  const handleCommandSubmitted = useCallback(
    (sourceTabId: string, command: string) => {
      recordCommand(command);
      fanOutBroadcastCommand(command, sourceTabId);
    },
    [fanOutBroadcastCommand, recordCommand],
  );

  const openTaskRecipes = useCallback(() => {
    setEditingRecipeId(null);
    setRecipeDraftName('');
    setRecipeDraftCommand('');
    setRecipeDraftCategory('build');
    setTaskRecipesOpen(true);
  }, []);

  const startEditRecipe = useCallback((recipe: TaskRecipe) => {
    setEditingRecipeId(recipe.id);
    setRecipeDraftName(recipe.name);
    setRecipeDraftCommand(recipe.command);
    setRecipeDraftCategory(recipe.category);
  }, []);

  const resetRecipeDraft = useCallback(() => {
    setEditingRecipeId(null);
    setRecipeDraftName('');
    setRecipeDraftCommand('');
    setRecipeDraftCategory('build');
  }, []);

  const saveRecipeDraft = useCallback(() => {
    const name = recipeDraftName.trim();
    const command = recipeDraftCommand.trim();
    if (!name || !command) {
      onToast?.('Recipe name and command are required', 'error');
      return;
    }
    if (editingRecipeId) {
      setTaskRecipes((prev) =>
        prev.map((recipe) =>
          recipe.id === editingRecipeId ? { ...recipe, name, command, category: recipeDraftCategory } : recipe,
        ),
      );
      onToast?.(`Updated recipe "${name}"`, 'success');
    } else {
      const nextRecipe = createTaskRecipe(name, command, recipeDraftCategory);
      setTaskRecipes((prev) => {
        const deduped = prev.filter((recipe) => recipe.id !== nextRecipe.id);
        return [...deduped, nextRecipe];
      });
      onToast?.(`Added recipe "${name}"`, 'success');
    }
    resetRecipeDraft();
  }, [editingRecipeId, onToast, recipeDraftCategory, recipeDraftCommand, recipeDraftName, resetRecipeDraft]);

  const deleteRecipe = useCallback(
    (recipeId: string) => {
      setTaskRecipes((prev) => prev.filter((recipe) => recipe.id !== recipeId));
      if (editingRecipeId === recipeId) {
        resetRecipeDraft();
      }
      onToast?.('Recipe removed', 'success');
    },
    [editingRecipeId, onToast, resetRecipeDraft],
  );

  const openRecipePreview = useCallback(
    (recipe: TaskRecipe) => {
      setPreviewCommand({
        command: recipe.command,
        source: `Recipe: ${recipe.name}`,
        targetTabId: activeTab,
      });
    },
    [activeTab],
  );

  const approvePreviewCommand = useCallback(() => {
    if (!previewCommand) return;
    const { command, source, targetTabId } = previewCommand;
    const targetTabName = tabs.find((tab) => tab.id === targetTabId)?.name || 'Active terminal';
    if (!executeTerminalCommand(command, targetTabId)) {
      onToast?.('No active terminal', 'error');
      return;
    }
    setTaskRecipes((prev) =>
      prev.map((recipe) =>
        command === recipe.command && source === `Recipe: ${recipe.name}`
          ? { ...recipe, lastUsed: Date.now() }
          : recipe,
      ),
    );
    setLastApprovedCommand({ command, source, targetTabId });
    onToast?.(`Executed from ${source} in ${targetTabName}`, 'success');
    setPreviewCommand(null);
    setTaskRecipesOpen(false);
  }, [executeTerminalCommand, onToast, previewCommand, tabs]);

  const replayLastApprovedCommand = useCallback(() => {
    if (!lastApprovedCommand) return;
    const { command, source, targetTabId } = lastApprovedCommand;
    const liveTarget = tabs.some((tab) => tab.id === targetTabId) ? targetTabId : activeTab;
    if (!executeTerminalCommand(command, liveTarget)) {
      onToast?.('No active terminal', 'error');
      return;
    }
    setLastApprovedCommand({ command, source, targetTabId: liveTarget });
    onToast?.(`Replayed ${source}`, 'success');
  }, [activeTab, executeTerminalCommand, lastApprovedCommand, onToast, tabs]);

  const handleToggleBroadcastTarget = useCallback((tabId: string) => {
    setBroadcastTargets((prev) => (prev.includes(tabId) ? prev.filter((id) => id !== tabId) : [...prev, tabId]));
  }, []);

  const openBroadcastControls = useCallback(() => {
    setBroadcastConfirm(false);
    setBroadcastTargets((prev) => {
      if (prev.length > 0) return prev;
      return aliveTabIds.slice(0, 2);
    });
    setBroadcastOpen(true);
  }, [aliveTabIds]);

  const enableBroadcast = useCallback(() => {
    if (broadcastTargets.length < 2) {
      onToast?.('Select at least two live sessions for broadcast', 'error');
      return;
    }
    if (!broadcastConfirm) {
      onToast?.('Confirm broadcast mode before enabling', 'error');
      return;
    }
    setBroadcastEnabled(true);
    setBroadcastOpen(false);
    onToast?.(`Broadcast enabled for ${broadcastTargets.length} sessions`, 'success');
  }, [broadcastConfirm, broadcastTargets.length, onToast]);

  // Font size handlers
  const changeFontSize = useCallback(
    (delta: number) => {
      haptic();
      setFontSize((prev) => {
        const next = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, prev + delta));
        localStorage.setItem(FONT_SIZE_KEY, String(next));
        return next;
      });
    },
    [haptic],
  );

  const handleFontSizeChange = useCallback((size: number) => {
    const clamped = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, size));
    setFontSize(clamped);
    localStorage.setItem(FONT_SIZE_KEY, String(clamped));
  }, []);

  // Fullscreen toggle
  const handleFullscreen = useCallback(() => {
    haptic();
    onToggleFullscreen?.();
  }, [onToggleFullscreen, haptic]);

  // Shortcut panel handlers (Phase 2.1, 2.2)
  const sendCtrlShortcut = useCallback(
    (code: string) => {
      haptic();
      termRefs.current[activeTab]?.writeInput(code);
      setCtrlPanelOpen(false);
    },
    [activeTab, haptic],
  );

  const sendAltShortcut = useCallback(
    (code: string) => {
      haptic();
      termRefs.current[activeTab]?.writeInput(code);
      setAltPanelOpen(false);
    },
    [activeTab, haptic],
  );

  // Phase 2.4: tmux shortcut handler (sends Ctrl+B prefix + key)
  const sendTmuxShortcut = useCallback(
    (key: string) => {
      haptic();
      // Send Ctrl+B (tmux prefix), then the key
      termRefs.current[activeTab]?.writeInput('\x02' + key);
      setTmuxPanelOpen(false);
    },
    [activeTab, haptic],
  );

  // Swipe zone: horizontal swipe sends arrow keys
  useEffect(() => {
    const el = swipeZoneRef.current;
    if (!el || !isMobile) return;

    let startX = 0;
    let lastSentX = 0;
    let tracking = false;
    const SWIPE_STEP = 20;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0]!.clientX;
      lastSentX = startX;
      tracking = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1) return;
      const currentX = e.touches[0]!.clientX;
      const delta = currentX - lastSentX;

      if (Math.abs(delta) >= SWIPE_STEP) {
        const steps = Math.floor(Math.abs(delta) / SWIPE_STEP);
        const arrow = delta > 0 ? '\x1b[C' : '\x1b[D';
        for (let i = 0; i < steps; i++) {
          termRefs.current[activeTab]?.writeInput(arrow);
        }
        lastSentX += steps * SWIPE_STEP * (delta > 0 ? 1 : -1);
        try {
          navigator.vibrate?.(5);
        } catch {
          /* */
        }
      }
    };

    const onTouchEnd = () => {
      tracking = false;
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, [activeTab, isMobile]);

  useEffect(() => {
    if (splitMode === 'single') return;
    if (!secondaryTab || secondaryTab === activeTab || !tabs.some((t) => t.id === secondaryTab)) {
      const nextSecondary = ensureSecondaryTab(secondaryTab);
      if (!nextSecondary) {
        setSplitMode('single');
        setSecondaryTab(null);
      } else {
        setSecondaryTab(nextSecondary);
      }
    }
  }, [activeTab, ensureSecondaryTab, secondaryTab, splitMode, tabs]);

  useEffect(() => {
    setActivityTabIds((prev) =>
      prev.filter((id) => tabs.some((tab) => tab.id === id) && id !== activeTab && (!isSplit || id !== secondaryTab)),
    );
  }, [activeTab, isSplit, secondaryTab, tabs]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta || !e.shiftKey || isMobile) return;

      if (e.key === '\\') {
        e.preventDefault();
        toggleSplit('vertical');
      } else if (e.key === '-') {
        e.preventDefault();
        toggleSplit('horizontal');
      } else if (e.key === '0') {
        e.preventDefault();
        unsplit();
      } else if (e.key === 'o' || e.key === 'O') {
        e.preventDefault();
        setSessionSwitcherOpen(true);
      } else if (e.key === ']') {
        e.preventDefault();
        cyclePrimaryTab(1);
      } else if (e.key === '[') {
        e.preventDefault();
        cyclePrimaryTab(-1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cyclePrimaryTab, isMobile, toggleSplit, unsplit]);

  return (
    <div className="terminal-tabs-container">
      <div className="terminal-tab-bar">
        {tabList.map((tab) => (
          <div
            key={tab.id}
            className={`terminal-tab ${activeTab === tab.id ? 'active' : ''} ${tab.alive === false ? 'dead' : ''} ${
              activityTabIds.includes(tab.id) ? 'has-activity' : ''
            }`}
            role="button"
            tabIndex={0}
            aria-pressed={activeTab === tab.id}
            aria-label={`Terminal session ${tab.name}`}
            onClick={() => {
              setConfirmingClose(null);
              setActiveTabAndSync(tab.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setConfirmingClose(null);
                setActiveTabAndSync(tab.id);
              }
            }}
            onDoubleClick={() => startRename(tab.id)}
          >
            {renamingTab === tab.id ? (
              <input
                className="terminal-tab-rename-input"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onBlur={() => commitRename(tab.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename(tab.id);
                  if (e.key === 'Escape') setRenamingTab(null);
                }}
                onClick={(e) => e.stopPropagation()}
                autoFocus
              />
            ) : (
              <>
                <button
                  className={`terminal-favorite-btn ${favoriteTabIds.includes(tab.id) ? 'active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFavoriteTab(tab.id);
                  }}
                  title={favoriteTabIds.includes(tab.id) ? 'Remove favorite' : 'Favorite session'}
                >
                  ★
                </button>
                <span
                  className={`terminal-tab-status-dot ${tab.alive === false ? 'dead' : 'live'}`}
                  title={tab.alive === false ? 'Disconnected' : 'Connected'}
                />
                <div className="terminal-tab-labels">
                  <span className="terminal-tab-name">{tab.name}</span>
                  <div className="terminal-tab-meta-row">
                    <span className="terminal-tab-host-badge">{getTabHostLabel(tab.name)}</span>
                    <span className="terminal-tab-meta">{tab.id.slice(0, 8)}</span>
                  </div>
                </div>
                {activeTab === tab.id && <span className="terminal-tab-active-chip">active</span>}
                {activityTabIds.includes(tab.id) && (
                  <span className="terminal-tab-activity-cue" title="Unread activity" />
                )}
              </>
            )}
            {tabs.length > 1 && (
              <button
                className={`terminal-tab-close ${confirmingClose === tab.id ? 'confirming' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleCloseClick(tab.id);
                }}
              >
                {confirmingClose === tab.id ? '?' : 'x'}
              </button>
            )}
          </div>
        ))}
        {!isMobile && tabList.length === 0 && <div className="terminal-tab-empty">No sessions match filter</div>}
        <button className="terminal-tab-add" onClick={addTab} title="New terminal">
          +
        </button>
        {!isMobile && (
          <input
            className="terminal-tab-search"
            value={tabQuery}
            onChange={(e) => setTabQuery(e.target.value)}
            placeholder="Find session..."
            aria-label="Find session"
          />
        )}
        {!isMobile && (
          <div className="terminal-tab-status" title="Alive sessions">
            {aliveCount}/{tabs.length} alive
          </div>
        )}
        {!isMobile && (
          <>
            <button
              className={`terminal-layout-btn ${splitMode === 'vertical' ? 'active' : ''}`}
              onClick={() => toggleSplit('vertical')}
              title="Split Vertical (Cmd/Ctrl+Shift+\\)"
            >
              Split V
            </button>
            <button
              className={`terminal-layout-btn ${splitMode === 'horizontal' ? 'active' : ''}`}
              onClick={() => toggleSplit('horizontal')}
              title="Split Horizontal (Cmd/Ctrl+Shift+-)"
            >
              Split H
            </button>
            {isSplit && (
              <button className="terminal-layout-btn" onClick={unsplit} title="Unsplit (Cmd/Ctrl+Shift+0)">
                Unsplit
              </button>
            )}
            <button
              className="terminal-layout-btn"
              onClick={() => setSessionSwitcherOpen(true)}
              title="Session Switcher (Cmd/Ctrl+Shift+O)"
            >
              Sessions
            </button>
            <button
              className={`terminal-layout-btn ${broadcastEnabled ? 'active terminal-broadcast-active' : ''}`}
              onClick={openBroadcastControls}
              title="Configure broadcast mode"
            >
              {broadcastEnabled ? `Broadcast ${broadcastTargets.length}` : 'Broadcast'}
            </button>
          </>
        )}
        {onSendToChat && (
          <button
            className="terminal-send-to-chat"
            onClick={() => {
              const sel = termRefs.current[activeTab]?.getSelection();
              const text = sel?.trim() ? sel : termRefs.current[activeTab]?.getBufferContent(50);
              if (text) onSendToChat(`\`\`\`\n${text}\n\`\`\``);
            }}
            title="Send selection (or last 50 lines) to chat"
          >
            &rarr; Chat
          </button>
        )}
        <button className="terminal-toolbar-btn" onClick={openTaskRecipes} title="Task recipes">
          Tasks
        </button>
        {lastApprovedCommand && (
          <button
            className="terminal-toolbar-btn"
            onClick={replayLastApprovedCommand}
            title={`Replay ${lastApprovedCommand.source}`}
          >
            Replay
          </button>
        )}
        <button
          className="terminal-toolbar-btn"
          onClick={() => {
            if (!hasHistory) {
              onToast?.('No command history yet', 'error');
              return;
            }
            setCommandHistoryOpen(true);
          }}
          title="Command history"
        >
          History
        </button>
      </div>
      {broadcastEnabled && (
        <div className="terminal-broadcast-banner">
          <span>Broadcast ON: commands from selected sessions run in {broadcastTargets.length} sessions.</span>
          <button className="terminal-broadcast-link" onClick={openBroadcastControls}>
            Targets
          </button>
          <button
            className="terminal-broadcast-stop"
            onClick={() => {
              setBroadcastEnabled(false);
              setBroadcastConfirm(false);
            }}
          >
            Stop
          </button>
        </div>
      )}
      {/* Phase 1.1: Hide action bar when hardware keyboard detected */}
      {isMobile && !hasHardwareKeyboard && (
        <>
          <div className="terminal-action-bar">
            {/* Escape & Tab */}
            <button onClick={() => sendKey('\x1b')}>Esc</button>
            <button onClick={() => sendKey('\t')}>Tab</button>

            <div className="action-bar-separator" />

            {/* Modifier keys (Phase 1.4: Add badge for locked state, Phase 2.1/2.2: Long-press panels) */}
            <button
              className={`action-bar-modifier ${ctrlMode === 'once' ? 'active' : ''} ${ctrlMode === 'locked' ? 'locked' : ''}`}
              onClick={handleCtrlTap}
              onPointerDown={handleCtrlPointerDown}
              onPointerUp={handleCtrlPointerUp}
              onPointerLeave={handleCtrlPointerUp}
            >
              Ctrl{ctrlMode === 'locked' && <span className="modifier-badge">⌁</span>}
            </button>
            <button
              className={`action-bar-modifier ${altMode === 'once' ? 'active' : ''} ${altMode === 'locked' ? 'locked' : ''}`}
              onClick={handleAltTap}
              onPointerDown={handleAltPointerDown}
              onPointerUp={handleAltPointerUp}
              onPointerLeave={handleAltPointerUp}
            >
              Alt{altMode === 'locked' && <span className="modifier-badge">⌁</span>}
            </button>
            <button
              className={`action-bar-modifier ${shiftMode === 'once' ? 'active' : ''} ${shiftMode === 'locked' ? 'locked' : ''}`}
              onClick={handleShiftTap}
            >
              Shift{shiftMode === 'locked' && <span className="modifier-badge">⌁</span>}
            </button>

            {/* Ctrl+C / Ctrl+D shortcuts */}
            <button
              onClick={() => {
                haptic();
                termRefs.current[activeTab]?.writeInput('\x03');
              }}
            >
              ^C
            </button>
            <button
              onClick={() => {
                haptic();
                termRefs.current[activeTab]?.writeInput('\x04');
              }}
            >
              ^D
            </button>

            <div className="action-bar-separator" />

            {/* Arrow keys */}
            <button onClick={() => sendKey('\x1b[D')}>&#9664;</button>
            <button onClick={() => sendKey('\x1b[C')}>&#9654;</button>
            <button onClick={() => sendKey('\x1b[A')}>&#9650;</button>
            <button onClick={() => sendKey('\x1b[B')}>&#9660;</button>

            <div className="action-bar-separator" />

            {/* Special characters */}
            <button onClick={() => sendKey('`')}>{'`'}</button>
            <button onClick={() => sendKey('~')}>~</button>
            <button onClick={() => sendKey('-')}>-</button>
            <button onClick={() => sendKey('_')}>_</button>
            <button onClick={() => sendKey('=')}>=</button>
            <button onClick={() => sendKey('+')}> +</button>
            <button onClick={() => sendKey('/')}>/</button>
            <button onClick={() => sendKey('\\')}>\</button>
            <button onClick={() => sendKey('|')}>|</button>
            <button onClick={() => sendKey('(')}>(</button>
            <button onClick={() => sendKey(')')}>)</button>
            <button onClick={() => sendKey('[')}>[</button>
            <button onClick={() => sendKey(']')}>]</button>
            <button onClick={() => sendKey('{')}>
              {'{'}
              {'}'}
            </button>
            <button onClick={() => sendKey(';')}>;</button>
            <button onClick={() => sendKey(':')}> :</button>
            <button onClick={() => sendKey("'")}>'</button>
            <button onClick={() => sendKey('"')}>"</button>
            <button onClick={() => sendKey('<')}>&lt;</button>
            <button onClick={() => sendKey('>')}>&gt;</button>
            <button onClick={() => sendKey('$')}>$</button>
            <button onClick={() => sendKey('@')}>@</button>
            <button onClick={() => sendKey('%')}>%</button>
            <button onClick={() => sendKey('^')}>^</button>
            <button onClick={() => sendKey('&')}>&amp;</button>
            <button onClick={() => sendKey('*')}>*</button>

            <div className="action-bar-separator" />

            {/* Paste */}
            <button onClick={handlePaste}>Paste</button>

            <button
              onClick={() => {
                haptic();
                if (!hasHistory) {
                  onToast?.('No command history yet', 'error');
                  return;
                }
                setCommandHistoryOpen(true);
              }}
            >
              History
            </button>

            {/* Phase 3.5: Snippets button */}
            <button
              onClick={() => {
                haptic();
                setSnippetLibraryOpen(true);
              }}
            >
              Snippets
            </button>
            <button
              onClick={() => {
                haptic();
                openTaskRecipes();
              }}
            >
              Tasks
            </button>

            {/* Phase 2.4: tmux button (only visible when in tmux session) */}
            {isTmux && (
              <>
                <div className="action-bar-separator" />
                <button
                  onClick={() => {
                    haptic();
                    setTmuxPanelOpen(true);
                  }}
                  className="action-bar-tmux"
                >
                  tmux
                </button>
              </>
            )}

            {/* Font size */}
            <button onClick={() => changeFontSize(-1)}>A-</button>
            <button onClick={() => changeFontSize(1)}>A+</button>

            <div className="action-bar-separator" />

            {/* Fullscreen */}
            <button onClick={handleFullscreen} className={isFullscreen ? 'action-bar-active' : ''}>
              {isFullscreen ? '\u2716' : '\u26F6'}
            </button>

            {/* Clear */}
            <button onClick={clearTerminal}>Clear</button>
          </div>

          {/* Cursor swipe zone */}
          <div className="terminal-swipe-zone" ref={swipeZoneRef}>
            <span className="swipe-indicator">&#8592; swipe to move cursor &#8594;</span>
          </div>

          {/* Paste overlay — shown when clipboard API is unavailable (HTTP context).
              A visible, tappable textarea lets iOS show its native paste menu. */}
          {pasteMode && (
            <div className="paste-overlay" onClick={() => setPasteMode(false)}>
              <div className="paste-overlay-box" onClick={(e) => e.stopPropagation()}>
                <div className="paste-overlay-label">Tap below, then paste</div>
                <textarea
                  ref={pasteModeRef}
                  className="paste-overlay-input"
                  onPaste={handlePasteFromOverlay}
                  placeholder="Paste here…"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                />
                <button className="paste-overlay-cancel" onClick={() => setPasteMode(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {/* Phase 2.1: Ctrl shortcut panel */}
      {ctrlPanelOpen && (
        <div className="shortcut-panel-overlay" onClick={() => setCtrlPanelOpen(false)}>
          <div className="shortcut-panel" onClick={(e) => e.stopPropagation()}>
            <div className="shortcut-panel-header">Ctrl Shortcuts</div>
            <div className="shortcut-grid">
              {CTRL_SHORTCUTS.map((s) => (
                <button key={s.key} className="shortcut-btn" onClick={() => sendCtrlShortcut(s.code)}>
                  <span className="shortcut-key">^{s.key}</span>
                  <span className="shortcut-label">{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Phase 2.2: Alt shortcut panel */}
      {altPanelOpen && (
        <div className="shortcut-panel-overlay" onClick={() => setAltPanelOpen(false)}>
          <div className="shortcut-panel" onClick={(e) => e.stopPropagation()}>
            <div className="shortcut-panel-header">Alt Shortcuts</div>
            <div className="shortcut-grid">
              {ALT_SHORTCUTS.map((s) => (
                <button key={s.key} className="shortcut-btn" onClick={() => sendAltShortcut(s.code)}>
                  <span className="shortcut-key">M-{s.key}</span>
                  <span className="shortcut-label">{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Phase 2.4: tmux shortcut panel */}
      {tmuxPanelOpen && (
        <div className="shortcut-panel-overlay" onClick={() => setTmuxPanelOpen(false)}>
          <div className="shortcut-panel" onClick={(e) => e.stopPropagation()}>
            <div className="shortcut-panel-header">tmux Shortcuts</div>
            <div className="shortcut-grid">
              {TMUX_SHORTCUTS.map((s) => (
                <button key={s.key} className="shortcut-btn" onClick={() => sendTmuxShortcut(s.key)}>
                  <span className="shortcut-key">⌃B {s.key}</span>
                  <span className="shortcut-label">{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Phase 1.1: Hardware keyboard detected hint */}
      {isMobile && hasHardwareKeyboard && (
        <div className="terminal-hardware-kb-hint">
          💡 Hardware keyboard detected — extra keys hidden
          <button onClick={() => setHasHardwareKeyboard(false)}>Show Anyway</button>
        </div>
      )}
      {error && (
        <div className="terminal-error-bar">
          {error}
          <button onClick={() => window.location.reload()}>Retry</button>
        </div>
      )}
      {/* Phase 3.2: Task status bar */}
      {activeTask && isMobile && (
        <TaskStatusBar
          taskName={activeTask}
          onRequestNotification={async () => {
            const granted = await requestNotificationPermission();
            if (granted) {
              setNotifyRequested(true);
              completedTaskRef.current = activeTask;
            }
          }}
          notifyRequested={notifyRequested}
        />
      )}
      <div className={`terminal-tab-content ${isSplit ? `split split-${splitMode}` : ''}`}>
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`terminal-tab-pane ${(!isSplit && activeTab === tab.id) || (isSplit && (tab.id === activeTab || tab.id === secondaryTab)) ? 'active' : ''} ${
              isSplit && tab.id === activeTab ? 'split-primary' : ''
            } ${isSplit && tab.id === secondaryTab ? 'split-secondary' : ''} ${
              isSplit && tab.id === activeTab && focusedPane === 'primary' ? 'focused' : ''
            } ${isSplit && tab.id === secondaryTab && focusedPane === 'secondary' ? 'focused' : ''}`}
            onClick={() => {
              if (!isSplit) return;
              setFocusedPane(tab.id === secondaryTab ? 'secondary' : 'primary');
            }}
          >
            {isSplit && (tab.id === activeTab || tab.id === secondaryTab) && (
              <button
                className={`terminal-pane-header ${tab.id === activeTab ? 'primary' : 'secondary'} ${
                  (tab.id === activeTab && focusedPane === 'primary') ||
                  (tab.id === secondaryTab && focusedPane === 'secondary')
                    ? 'focused'
                    : ''
                }`}
                onClick={(e) => {
                  e.stopPropagation();
                  setFocusedPane(tab.id === secondaryTab ? 'secondary' : 'primary');
                }}
                title="Set active split pane"
              >
                <span className="terminal-pane-role">{tab.id === activeTab ? 'Primary' : 'Secondary'}</span>
                <span className="terminal-pane-name">{tab.name}</span>
                <span className="terminal-pane-id">{tab.id.slice(0, 8)}</span>
              </button>
            )}
            {tab.alive === false ? (
              <div className="terminal-dead-overlay">
                <div className="terminal-dead-message">Terminal process has exited</div>
                <button className="terminal-restart-btn" onClick={() => restartTab(tab.id)}>
                  Restart Terminal
                </button>
                <button className="terminal-close-dead-btn" onClick={() => closeTab(tab.id)}>
                  Close Tab
                </button>
              </div>
            ) : (
              <Terminal
                ref={(handle) => {
                  termRefs.current[tab.id] = handle;
                }}
                sessionId={tab.id}
                projectDir={projectDir}
                isMobile={isMobile}
                fontSize={isMobile ? fontSize : undefined}
                onDied={() => handleTerminalDied(tab.id)}
                onFontSizeChange={isMobile ? handleFontSizeChange : undefined}
                onToast={onToast}
                onSendToChat={onSendToChat}
                onActiveTask={
                  tab.id === activeTab || (isSplit && tab.id === secondaryTab && focusedPane === 'secondary')
                    ? setActiveTask
                    : undefined
                }
                onCommandSubmitted={(command) => handleCommandSubmitted(tab.id, command)}
                onActivity={() => handleTabActivity(tab.id)}
              />
            )}
          </div>
        ))}
      </div>
      {sessionSwitcherOpen && (
        <div className="quickopen-overlay" onClick={() => setSessionSwitcherOpen(false)}>
          <div className="quickopen-modal" onClick={(e) => e.stopPropagation()}>
            <input
              className="quickopen-input"
              value={sessionSwitcherQuery}
              onChange={(e) => setSessionSwitcherQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setSessionSwitcherOpen(false);
                }
              }}
              placeholder="Jump to terminal session..."
              autoFocus
            />
            <div className="quickopen-results">
              {filteredSessions.map((tab) => (
                <div key={tab.id} className="quickopen-item">
                  <button
                    className="terminal-session-action"
                    onClick={() => {
                      setActiveTabAndSync(tab.id);
                      setFocusedPane('primary');
                      setSessionSwitcherOpen(false);
                    }}
                  >
                    {tab.name}
                  </button>
                  {isSplit && (
                    <button
                      className="terminal-session-secondary"
                      onClick={() => {
                        if (tab.id === activeTab) return;
                        setSecondaryTab(tab.id);
                        setFocusedPane('secondary');
                        setSessionSwitcherOpen(false);
                      }}
                      disabled={tab.id === activeTab}
                      title={tab.id === activeTab ? 'Primary pane already uses this tab' : 'Use in secondary pane'}
                    >
                      Secondary
                    </button>
                  )}
                </div>
              ))}
              {filteredSessions.length === 0 && <div className="quickopen-empty">No sessions match</div>}
            </div>
          </div>
        </div>
      )}
      {broadcastOpen && (
        <div className="quickopen-overlay" onClick={() => setBroadcastOpen(false)}>
          <div className="quickopen-modal terminal-broadcast-modal" onClick={(e) => e.stopPropagation()}>
            <div className="terminal-broadcast-title">Broadcast Commands</div>
            <div className="terminal-broadcast-subtitle">
              Commands from a selected source session will run across every selected target.
            </div>
            <div className="terminal-broadcast-list">
              {tabs.map((tab) => {
                const disabled = tab.alive === false;
                return (
                  <label
                    key={tab.id}
                    className={`terminal-broadcast-item ${disabled ? 'disabled' : ''}`}
                    title={disabled ? 'Terminal is not running' : undefined}
                  >
                    <input
                      type="checkbox"
                      checked={broadcastTargets.includes(tab.id)}
                      onChange={() => handleToggleBroadcastTarget(tab.id)}
                      disabled={disabled}
                    />
                    <span>{tab.name}</span>
                    {tab.id === activeTab && <span className="terminal-broadcast-chip">active</span>}
                  </label>
                );
              })}
            </div>
            {!broadcastEnabled && (
              <label className="terminal-broadcast-confirm">
                <input
                  type="checkbox"
                  checked={broadcastConfirm}
                  onChange={(e) => setBroadcastConfirm(e.target.checked)}
                />
                I understand this can execute commands in multiple terminals at once.
              </label>
            )}
            <div className="terminal-broadcast-actions">
              {broadcastEnabled ? (
                <>
                  <button
                    className="terminal-layout-btn"
                    onClick={() => {
                      if (broadcastTargets.length < 2) {
                        onToast?.('Broadcast needs at least two live sessions', 'error');
                        return;
                      }
                      setBroadcastOpen(false);
                      onToast?.(`Broadcast targets updated (${broadcastTargets.length})`, 'success');
                    }}
                  >
                    Update Targets
                  </button>
                  <button
                    className="terminal-layout-btn terminal-broadcast-danger"
                    onClick={() => {
                      setBroadcastEnabled(false);
                      setBroadcastConfirm(false);
                      setBroadcastOpen(false);
                    }}
                  >
                    Disable Broadcast
                  </button>
                </>
              ) : (
                <button
                  className="terminal-layout-btn terminal-broadcast-danger"
                  onClick={enableBroadcast}
                  disabled={!broadcastConfirm || broadcastTargets.length < 2}
                >
                  Enable Broadcast
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {taskRecipesOpen && (
        <div className="quickopen-overlay" onClick={() => setTaskRecipesOpen(false)}>
          <div className="quickopen-modal task-recipe-modal" onClick={(e) => e.stopPropagation()}>
            <div className="task-recipe-title">Task Recipes</div>
            <div className="task-recipe-subtitle">Saved per project. Run with preview and explicit confirmation.</div>
            <div className="task-recipe-list">
              {sortedRecipes.map((recipe) => (
                <div key={recipe.id} className="task-recipe-item">
                  <div className="task-recipe-main">
                    <div className="task-recipe-name">{recipe.name}</div>
                    <div className="task-recipe-command">{recipe.command}</div>
                  </div>
                  <div className="task-recipe-meta">
                    <span className={`task-recipe-category cat-${recipe.category}`}>{recipe.category}</span>
                    <button className="terminal-layout-btn" onClick={() => openRecipePreview(recipe)}>
                      Run
                    </button>
                    <button className="terminal-layout-btn" onClick={() => startEditRecipe(recipe)}>
                      Edit
                    </button>
                    <button
                      className="terminal-layout-btn terminal-broadcast-danger"
                      onClick={() => deleteRecipe(recipe.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="task-recipe-form">
              <input
                className="quickopen-input"
                value={recipeDraftName}
                onChange={(e) => setRecipeDraftName(e.target.value)}
                placeholder="Recipe name"
              />
              <input
                className="quickopen-input"
                value={recipeDraftCommand}
                onChange={(e) => setRecipeDraftCommand(e.target.value)}
                placeholder="Command"
              />
              <select
                className="quickopen-input task-recipe-select"
                value={recipeDraftCategory}
                onChange={(e) => setRecipeDraftCategory(e.target.value as TaskRecipeCategory)}
              >
                <option value="build">build</option>
                <option value="test">test</option>
                <option value="lint">lint</option>
                <option value="deploy">deploy</option>
                <option value="custom">custom</option>
              </select>
            </div>
            <div className="task-recipe-actions">
              {editingRecipeId && (
                <button className="terminal-layout-btn" onClick={resetRecipeDraft}>
                  Cancel Edit
                </button>
              )}
              <button className="terminal-layout-btn" onClick={saveRecipeDraft}>
                {editingRecipeId ? 'Update Recipe' : 'Add Recipe'}
              </button>
              <button className="terminal-layout-btn" onClick={() => setTaskRecipesOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {previewCommand && (
        <div className="quickopen-overlay" onClick={() => setPreviewCommand(null)}>
          <div className="quickopen-modal task-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="task-recipe-title">Command Preview</div>
            <div className="task-preview-meta">
              <span>Source: {previewCommand.source}</span>
              <span>
                Target: {tabs.find((tab) => tab.id === previewCommand.targetTabId)?.name || 'Active terminal'}
              </span>
            </div>
            <pre className="task-preview-command">{previewCommand.command}</pre>
            <div className="task-recipe-actions">
              <button className="terminal-layout-btn" onClick={() => setPreviewCommand(null)}>
                Cancel
              </button>
              <button className="terminal-layout-btn terminal-broadcast-danger" onClick={approvePreviewCommand}>
                Run Command
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Phase 3.5: Snippet library modal */}
      <SnippetLibrary
        open={snippetLibraryOpen}
        onClose={() => setSnippetLibraryOpen(false)}
        onInsert={handleInsertSnippet}
      />

      <CommandHistoryModal
        open={commandHistoryOpen}
        history={commandHistory}
        onRun={runHistoryCommand}
        onClose={() => setCommandHistoryOpen(false)}
      />
    </div>
  );
}
