import { useEffect, useState, useRef, useCallback, lazy, Suspense } from 'react';
import ReactMarkdown from 'react-markdown';
import type { editor } from 'monaco-editor';

const MonacoEditor = lazy(() => import('@monaco-editor/react'));
import remarkGfm from 'remark-gfm';
import { useFiles } from '../hooks/useFiles';
import { copyTextToClipboard } from '../utils/clipboard';
import { useToast } from './Toast';

type IStandaloneCodeEditor = editor.IStandaloneCodeEditor;
type IEditorDecorationsCollection = ReturnType<IStandaloneCodeEditor['createDecorationsCollection']>;

declare global {
  interface Window {
    monaco?: typeof import('monaco-editor');
  }
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'bmp', 'avif']);

function isImageFile(filePath: string): boolean {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  return IMAGE_EXTS.has(ext);
}

interface EditorProps {
  filePath: string | null;
  openFiles?: string[];
  onOpenFilesChange?: (files: string[]) => void;
  onFileSelect?: (path: string) => void;
  onCursorChange?: (line: number, col: number) => void;
  onSelectionChange?: (info: SelectionInfo | null) => void;
  onSendToChat?: (text: string) => void;
  onRunInTerminal?: (text: string) => void;
  onRevealInTree?: (path: string) => void;
  theme?: string;
  fontSize?: number;
  editorInstanceRef?: React.MutableRefObject<IStandaloneCodeEditor | null>;
  onSplit?: () => void;
  pinnedTabs?: string[];
  onPinnedTabsChange?: (tabs: string[]) => void;
  isMobile?: boolean;
}

export interface SelectionInfo {
  selections: number;
  selectedChars: number;
  selectedLines: number;
}

function getLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase();
  const langMap: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    json: 'json',
    md: 'markdown',
    css: 'css',
    html: 'html',
    yaml: 'yaml',
    yml: 'yaml',
    py: 'python',
    rs: 'rust',
    go: 'go',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    toml: 'toml',
    sql: 'sql',
    xml: 'xml',
    svg: 'xml',
  };
  return langMap[ext || ''] || 'plaintext';
}

export interface Bookmark {
  file: string;
  line: number;
}

export default function Editor({
  filePath,
  openFiles = [],
  onOpenFilesChange,
  onFileSelect,
  onCursorChange,
  onSelectionChange,
  onSendToChat,
  onRunInTerminal,
  onRevealInTree,
  theme,
  fontSize = 14,
  editorInstanceRef,
  onSplit,
  pinnedTabs = [],
  onPinnedTabsChange,
  isMobile,
}: EditorProps) {
  const [content, setContent] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [textareaFocused, setTextareaFocused] = useState(false);
  const mobileTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [wordWrap, setWordWrap] = useState(true);
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; tab: string } | null>(null);
  const [mdPreview, setMdPreview] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [blameVisible, setBlameVisible] = useState(false);
  const [dragOverTab, setDragOverTab] = useState<string | null>(null);
  const [breadcrumbDropdown, setBreadcrumbDropdown] = useState<{
    segIdx: number;
    items: Array<{ name: string; path: string; type: string }>;
  } | null>(null);
  const [tabScrollable, setTabScrollable] = useState(false);
  const [floatingToolbar, setFloatingToolbar] = useState<{ x: number; y: number; text: string } | null>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const [editorSettings, setEditorSettings] = useState(() => {
    const saved = localStorage.getItem('winston-editor-settings');
    return saved
      ? JSON.parse(saved)
      : {
          minimap: false,
          bracketPairColorization: true,
          renderWhitespace: 'none' as string,
          guides: true,
          stickyScroll: false,
        };
  });
  const contentRef = useRef<string>('');
  const savedContentRef = useRef<string>('');
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const autoSaveRetryTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const saveQueueRef = useRef<{ content: string; attempts: number } | null>(null);
  const saveInFlightRef = useRef(false);
  const loadRequestSeqRef = useRef(0);
  const editorRef = useRef<IStandaloneCodeEditor | null>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const { readFile, writeFile } = useFiles();
  const { toast } = useToast();
  const [saveError, setSaveError] = useState<string | null>(null);

  // Editor config (format on save, history)
  const [formatOnSave, setFormatOnSave] = useState(false);
  const [historyEnabled, setHistoryEnabled] = useState(true);
  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((data) => {
        setFormatOnSave(data.editor?.formatOnSave ?? false);
        setHistoryEnabled(data.editor?.historyEnabled ?? true);
      })
      .catch(() => {});
  }, []);

  // History panel state
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySnapshots, setHistorySnapshots] = useState<
    Array<{ timestamp: string; size: number; filename: string }>
  >([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const openHistory = useCallback(async () => {
    if (!filePath) return;
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/files/history?path=${encodeURIComponent(filePath)}`);
      if (res.ok) {
        const data = await res.json();
        setHistorySnapshots(data.snapshots || []);
      }
    } catch {
      setHistorySnapshots([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [filePath]);

  const restoreSnapshot = useCallback(
    async (snapshot: string) => {
      if (!filePath) return;
      const res = await fetch('/api/files/history/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: filePath, snapshot }),
      });
      if (res.ok) {
        const content = await fetch(`/api/files/read?path=${encodeURIComponent(filePath)}`)
          .then((r) => r.json())
          .then((d) => d.content);
        contentRef.current = content;
        savedContentRef.current = content;
        setContent(content);
        setDirty(false);
        editorRef.current?.getModel()?.setValue(content);
        setHistoryOpen(false);
      }
    },
    [filePath],
  );

  // Persist editor settings
  useEffect(() => {
    localStorage.setItem('winston-editor-settings', JSON.stringify(editorSettings));
    editorRef.current?.updateOptions({
      minimap: { enabled: editorSettings.minimap },
      bracketPairColorization: { enabled: editorSettings.bracketPairColorization },
      renderWhitespace: editorSettings.renderWhitespace,
      guides: { indentation: editorSettings.guides, bracketPairs: editorSettings.guides },
      stickyScroll: { enabled: editorSettings.stickyScroll },
    });
  }, [editorSettings]);

  // Close settings popover on outside click
  useEffect(() => {
    if (!settingsOpen) return;
    const handler = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    setTimeout(() => window.addEventListener('click', handler), 0);
    return () => window.removeEventListener('click', handler);
  }, [settingsOpen]);

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const blameDecorationsRef = useRef<IEditorDecorationsCollection | null>(null);
  const gitChangeDecorationsRef = useRef<IEditorDecorationsCollection | null>(null);
  const bookmarkDecorationsRef = useRef<IEditorDecorationsCollection | null>(null);

  // Fetch and render git blame decorations
  useEffect(() => {
    if (!blameVisible || !filePath || !editorRef.current) {
      if (blameDecorationsRef.current) {
        blameDecorationsRef.current.clear();
        blameDecorationsRef.current = null;
      }
      return;
    }
    const editor = editorRef.current;
    fetch(`/api/git/blame?path=${encodeURIComponent(filePath)}`)
      .then((r) => (r.ok ? r.json() : { lines: [] }))
      .then((data) => {
        if (!data.lines || data.lines.length === 0) return;
        const monaco = window.monaco;
        if (!monaco) return;
        const decorations = data.lines.map((b: { line: number; author: string; date: string }) => ({
          range: new monaco.Range(b.line, 1, b.line, 1),
          options: {
            after: {
              content: `  ${b.author} \u2022 ${b.date}  `,
              inlineClassName: 'blame-decoration',
            },
          },
        }));
        if (blameDecorationsRef.current) blameDecorationsRef.current.clear();
        blameDecorationsRef.current = editor.createDecorationsCollection(decorations);
      })
      .catch(() => {});
  }, [blameVisible, filePath]);

  // Fetch and render git change indicators in gutter
  useEffect(() => {
    if (!filePath || !editorRef.current) return;
    const editor = editorRef.current;
    fetch(`/api/git/diff?path=${encodeURIComponent(filePath)}`)
      .then((r) => (r.ok ? r.json() : { diff: '' }))
      .then((data) => {
        if (!data.diff) {
          if (gitChangeDecorationsRef.current) gitChangeDecorationsRef.current.clear();
          return;
        }
        const monaco = window.monaco;
        if (!monaco) return;
        const decorations: editor.IModelDeltaDecoration[] = [];
        const lines = data.diff.split('\n');
        let currentLine = 0;
        for (const line of lines) {
          const hunkMatch = line.match(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)/);
          if (hunkMatch) {
            currentLine = parseInt(hunkMatch[1], 10);
            continue;
          }
          if (currentLine === 0) continue;
          if (line.startsWith('+') && !line.startsWith('+++')) {
            decorations.push({
              range: new monaco.Range(currentLine, 1, currentLine, 1),
              options: { linesDecorationsClassName: 'git-gutter-add' },
            });
            currentLine++;
          } else if (line.startsWith('-') && !line.startsWith('---')) {
            // Deleted line — mark at the line before
            decorations.push({
              range: new monaco.Range(Math.max(1, currentLine), 1, Math.max(1, currentLine), 1),
              options: { linesDecorationsClassName: 'git-gutter-delete' },
            });
          } else {
            currentLine++;
          }
        }
        if (gitChangeDecorationsRef.current) gitChangeDecorationsRef.current.clear();
        gitChangeDecorationsRef.current = editor.createDecorationsCollection(decorations);
      })
      .catch(() => {});
  }, [filePath, saving]);

  // Render bookmark decorations
  useEffect(() => {
    if (!editorRef.current || !filePath) return;
    const editor = editorRef.current;
    const monaco = window.monaco;
    if (!monaco) return;
    const fileBookmarks = bookmarks.filter((b) => b.file === filePath);
    const decorations = fileBookmarks.map((b) => ({
      range: new monaco.Range(b.line, 1, b.line, 1),
      options: { linesDecorationsClassName: 'bookmark-gutter', isWholeLine: true, className: 'bookmark-line' },
    }));
    if (bookmarkDecorationsRef.current) bookmarkDecorationsRef.current.clear();
    bookmarkDecorationsRef.current = editor.createDecorationsCollection(decorations);
  }, [bookmarks, filePath]);

  const toggleBookmark = useCallback(() => {
    if (!filePath || !editorRef.current) return;
    const line = editorRef.current.getPosition()?.lineNumber;
    if (!line) return;
    setBookmarks((prev) => {
      const exists = prev.find((b) => b.file === filePath && b.line === line);
      if (exists) return prev.filter((b) => !(b.file === filePath && b.line === line));
      return [...prev, { file: filePath, line }];
    });
  }, [filePath]);

  const nextBookmark = useCallback(() => {
    if (!filePath || !editorRef.current || bookmarks.length === 0) return;
    const curLine = editorRef.current.getPosition()?.lineNumber || 1;
    const fileBookmarks = bookmarks.filter((b) => b.file === filePath).sort((a, b) => a.line - b.line);
    if (fileBookmarks.length === 0) return;
    const next = fileBookmarks.find((b) => b.line > curLine) ?? fileBookmarks[0]!;
    editorRef.current.revealLineInCenter(next.line);
    editorRef.current.setPosition({ lineNumber: next.line, column: 1 });
  }, [filePath, bookmarks]);

  // Bookmark keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'F2' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        nextBookmark();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'F2') {
        e.preventDefault();
        toggleBookmark();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [toggleBookmark, nextBookmark]);

  const flushSaveQueue = useCallback(async () => {
    if (saveInFlightRef.current || !filePath) return;
    const queued = saveQueueRef.current;
    if (!queued) return;

    saveInFlightRef.current = true;
    setSaving(true);
    clearTimeout(autoSaveRetryTimerRef.current);

    let scheduledRetry = false;
    try {
      await writeFile(filePath, queued.content);
      if (saveQueueRef.current === queued) {
        saveQueueRef.current = null;
      }
      savedContentRef.current = queued.content;
      if (contentRef.current === queued.content) {
        setDirty(false);
      }
      setSaveError(null);
    } catch {
      queued.attempts += 1;
      const retryDelayMs = Math.min(1000 * 2 ** (queued.attempts - 1), 10000);
      setSaveError('Failed to save changes. Retrying...');
      scheduledRetry = true;
      autoSaveRetryTimerRef.current = setTimeout(() => {
        saveInFlightRef.current = false;
        void flushSaveQueue();
      }, retryDelayMs);
    } finally {
      if (!scheduledRetry) {
        saveInFlightRef.current = false;
        setSaving(false);
        if (saveQueueRef.current) {
          void flushSaveQueue();
        }
      } else {
        setSaving(false);
      }
    }
  }, [filePath, writeFile]);

  const enqueueSave = useCallback(
    (nextContent: string) => {
      saveQueueRef.current = { content: nextContent, attempts: 0 };
      void flushSaveQueue();
    },
    [flushSaveQueue],
  );

  // Load file content when path changes
  useEffect(() => {
    if (!filePath) return;
    const seq = ++loadRequestSeqRef.current;
    setDirty(false);
    setSaveError(null);
    readFile(filePath)
      .then((text) => {
        if (seq !== loadRequestSeqRef.current) return;
        setContent(text);
        contentRef.current = text;
        savedContentRef.current = text;
      })
      .catch(() => {
        if (seq !== loadRequestSeqRef.current) return;
        toast(`Failed to load ${filePath.split('/').pop() || 'file'}`, 'error');
      });
  }, [filePath, readFile, toast]);

  const applyFormattedContent = useCallback((formatted: string) => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) {
      contentRef.current = formatted;
      setContent(formatted);
      return;
    }

    const fullRange = model.getFullModelRange();
    const selection = editor.getSelection();
    editor.pushUndoStop();
    editor.executeEdits('winston-format', [{ range: fullRange, text: formatted, forceMoveMarkers: true }]);
    editor.pushUndoStop();
    if (selection) {
      editor.setSelection(model.validateRange(selection));
      editor.revealPositionInCenter(editor.getPosition() || selection.getEndPosition());
    }
    contentRef.current = formatted;
    setContent(formatted);
  }, []);

  // Save handler
  const save = useCallback(async () => {
    if (!filePath || !dirty) return;
    let contentToSave = contentRef.current;
    if (formatOnSave) {
      try {
        const res = await fetch('/api/files/format', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: filePath, content: contentToSave }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.changed) {
            contentToSave = data.formatted;
            applyFormattedContent(contentToSave);
          }
        }
      } catch {
        // Format failed — continue with raw content
      }
    }
    enqueueSave(contentToSave);
  }, [filePath, dirty, formatOnSave, applyFormattedContent, enqueueSave]);

  // Auto-save after 1.5s of inactivity
  const scheduleAutoSave = useCallback(() => {
    clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      if (filePath && contentRef.current !== savedContentRef.current) {
        enqueueSave(contentRef.current);
      }
    }, 1500);
  }, [filePath, enqueueSave]);

  // Cleanup auto-save timer
  useEffect(() => {
    return () => {
      clearTimeout(autoSaveTimerRef.current);
      clearTimeout(autoSaveRetryTimerRef.current);
    };
  }, []);

  // Keyboard shortcut: Cmd+S / Ctrl+S
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [save]);

  const handleChange = useCallback(
    (value: string | undefined) => {
      contentRef.current = value || '';
      const isDirty = contentRef.current !== savedContentRef.current;
      setDirty(isDirty);
      if (isDirty) scheduleAutoSave();
    },
    [scheduleAutoSave],
  );

  const isPinned = useCallback((path: string) => pinnedTabs.includes(path), [pinnedTabs]);

  const togglePin = useCallback(
    (path: string) => {
      if (!onPinnedTabsChange) return;
      if (pinnedTabs.includes(path)) {
        onPinnedTabsChange(pinnedTabs.filter((t) => t !== path));
      } else {
        onPinnedTabsChange([...pinnedTabs, path]);
      }
    },
    [pinnedTabs, onPinnedTabsChange],
  );

  const closeTab = useCallback(
    (path: string, e?: React.MouseEvent) => {
      e?.stopPropagation();
      if (!onOpenFilesChange) return;
      if (isPinned(path)) return; // Don't close pinned tabs
      const newFiles = openFiles.filter((f) => f !== path);
      onOpenFilesChange(newFiles);
      if (path === filePath && newFiles.length > 0 && onFileSelect) {
        onFileSelect(newFiles[newFiles.length - 1]!);
      } else if (newFiles.length === 0 && onFileSelect) {
        onFileSelect('');
      }
    },
    [openFiles, onOpenFilesChange, onFileSelect, filePath, isPinned],
  );

  const closeOtherTabs = useCallback(
    (path: string) => {
      if (!onOpenFilesChange) return;
      // Keep pinned tabs + the specified tab
      const keep = openFiles.filter((f) => f === path || isPinned(f));
      onOpenFilesChange(keep);
      onFileSelect?.(path);
    },
    [onOpenFilesChange, onFileSelect, openFiles, isPinned],
  );

  const closeAllTabs = useCallback(() => {
    if (!onOpenFilesChange) return;
    // Keep only pinned tabs
    const keep = openFiles.filter((f) => isPinned(f));
    onOpenFilesChange(keep);
    if (keep.length > 0) {
      onFileSelect?.(keep[0]!);
    } else {
      onFileSelect?.('');
    }
  }, [onOpenFilesChange, onFileSelect, openFiles, isPinned]);

  // Close tab context menu on click outside
  useEffect(() => {
    if (!tabMenu) return;
    const handler = () => setTabMenu(null);
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [tabMenu]);

  const monacoTheme = theme === 'github-light' ? 'vs' : 'vs-dark';

  const handleEditorMount = useCallback(
    (editor: IStandaloneCodeEditor) => {
      editorRef.current = editor;
      if (editorInstanceRef) editorInstanceRef.current = editor;
      editor.onDidChangeCursorPosition((e) => {
        onCursorChange?.(e.position.lineNumber, e.position.column);
      });
      editor.onDidChangeCursorSelection(() => {
        const selections = editor.getSelections();
        if (!selections || selections.length === 0) {
          onSelectionChange?.(null);
          return;
        }
        const model = editor.getModel();
        if (!model) return;
        let selectedChars = 0;
        let selectedLines = 0;
        for (const sel of selections) {
          const text = model.getValueInRange(sel);
          if (text.length > 0) {
            selectedChars += text.length;
            selectedLines +=
              sel.endLineNumber -
              sel.startLineNumber +
              (sel.endColumn > 1 || sel.endLineNumber > sel.startLineNumber ? 1 : 0);
          }
        }
        if (selectedChars === 0) {
          onSelectionChange?.(
            selections.length > 1 ? { selections: selections.length, selectedChars: 0, selectedLines: 0 } : null,
          );
        } else {
          onSelectionChange?.({ selections: selections.length, selectedChars, selectedLines });
        }
      });
      // Floating toolbar on selection
      editor.onMouseUp(() => {
        const sel = editor.getSelection();
        const model = editor.getModel();
        if (!sel || !model || sel.isEmpty()) {
          setFloatingToolbar(null);
          return;
        }
        const text = model.getValueInRange(sel);
        if (text.length < 2 || text.length > 5000) {
          setFloatingToolbar(null);
          return;
        }
        // Get pixel coordinates of the selection end
        const pos = sel.getEndPosition();
        const coords = editor.getScrolledVisiblePosition(pos);
        const domNode = editor.getDomNode();
        if (coords && domNode) {
          const rect = domNode.getBoundingClientRect();
          setFloatingToolbar({ x: rect.left + coords.left, y: rect.top + coords.top - 40, text });
        }
      });
      editor.onDidChangeCursorSelection((e) => {
        if (e.reason === 3) return; // explicit selection, keep toolbar
        const sel = editor.getSelection();
        if (!sel || sel.isEmpty()) setFloatingToolbar(null);
      });

      // Color preview decorations for CSS colors
      const colorDecRef = { current: null as IEditorDecorationsCollection | null };
      const updateColorDecorations = () => {
        const model = editor.getModel();
        const monaco = window.monaco;
        if (!model || !monaco) return;
        const text = model.getValue();
        const colorRegex =
          /#([0-9a-fA-F]{3,8})\b|rgba?\(\s*\d+[\s,]+\d+[\s,]+\d+(?:[\s,/]+[\d.]+%?)?\s*\)|hsl\([^)]+\)/g;
        const decorations: editor.IModelDeltaDecoration[] = [];
        let match;
        while ((match = colorRegex.exec(text)) !== null) {
          const pos = model.getPositionAt(match.index);
          const endPos = model.getPositionAt(match.index + match[0].length);
          decorations.push({
            range: new monaco.Range(pos.lineNumber, pos.column, endPos.lineNumber, endPos.column),
            options: {
              before: {
                content: '\u00A0\u00A0',
                inlineClassName: 'color-preview-swatch',
                inlineClassNameAffectsLetterSpacing: true,
              },
              beforeContentClassName: `color-preview-swatch-bg`,
            },
          });
        }
        if (colorDecRef.current) colorDecRef.current.clear();
        colorDecRef.current = editor.createDecorationsCollection(decorations);
        // Inject inline color styles via CSS custom properties on decoration elements
        requestAnimationFrame(() => {
          const elements = document.querySelectorAll('.color-preview-swatch');
          const colorMatches = text.matchAll(
            /#([0-9a-fA-F]{3,8})\b|rgba?\(\s*\d+[\s,]+\d+[\s,]+\d+(?:[\s,/]+[\d.]+%?)?\s*\)|hsl\([^)]+\)/g,
          );
          const colors = [...colorMatches].map((m) => m[0]);
          elements.forEach((el, idx) => {
            if (colors[idx]) {
              (el as HTMLElement).style.backgroundColor = colors[idx];
            }
          });
        });
      };
      editor.onDidChangeModelContent(updateColorDecorations);
      setTimeout(updateColorDecorations, 500);

      // Apply saved editor settings on mount
      editor.updateOptions({
        minimap: { enabled: editorSettings.minimap },
        bracketPairColorization: { enabled: editorSettings.bracketPairColorization },
        renderWhitespace: editorSettings.renderWhitespace,
        guides: { indentation: editorSettings.guides, bracketPairs: editorSettings.guides },
        stickyScroll: { enabled: editorSettings.stickyScroll },
      });
    },
    [onCursorChange, onSelectionChange, editorInstanceRef, editorSettings],
  );

  // Update word wrap and font size in existing editor instance
  useEffect(() => {
    editorRef.current?.updateOptions({ wordWrap: wordWrap ? 'on' : 'off', fontSize });
  }, [wordWrap, fontSize]);

  // Sort tabs: pinned first, then unpinned
  const rawTabs = openFiles.length > 0 ? openFiles : filePath ? [filePath] : [];
  const tabs = [...rawTabs].sort((a, b) => {
    const ap = isPinned(a) ? 0 : 1;
    const bp = isPinned(b) ? 0 : 1;
    return ap - bp;
  });

  // Tab overflow scroll detection
  useEffect(() => {
    const el = tabBarRef.current;
    if (!el) return;
    const check = () => setTabScrollable(el.scrollWidth > el.clientWidth);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tabs.length]);

  const scrollTabs = useCallback((dir: 'left' | 'right') => {
    tabBarRef.current?.scrollBy({ left: dir === 'left' ? -120 : 120, behavior: 'smooth' });
  }, []);

  // Breadcrumb click to show sibling files
  const handleBreadcrumbClick = useCallback(
    (segIdx: number) => {
      if (!filePath) return;
      const parts = filePath.split('/').filter(Boolean);
      const dirPath = '/' + parts.slice(0, segIdx + 1).join('/');
      // If clicking the file segment itself, do nothing
      if (segIdx === parts.length - 1) return;
      fetch(`/api/files?path=${encodeURIComponent(dirPath)}`)
        .then((r) => (r.ok ? r.json() : { entries: [] }))
        .then((data: { entries: Array<{ name: string; path: string; type: string }> }) => {
          setBreadcrumbDropdown({ segIdx, items: (data.entries || []).filter((f) => f.type === 'file').slice(0, 20) });
        })
        .catch(() => {});
    },
    [filePath],
  );

  // Close breadcrumb dropdown on outside click
  useEffect(() => {
    if (!breadcrumbDropdown) return;
    const handler = () => setBreadcrumbDropdown(null);
    setTimeout(() => window.addEventListener('click', handler), 0);
    return () => window.removeEventListener('click', handler);
  }, [breadcrumbDropdown]);

  // Insert character at cursor position in mobile textarea
  const insertAtCursor = useCallback(
    (char: string) => {
      const ta = mobileTextareaRef.current;
      if (!ta) return;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const val = contentRef.current;
      const newContent = val.slice(0, start) + char + val.slice(end);
      contentRef.current = newContent;
      setContent(newContent);
      setDirty(newContent !== savedContentRef.current);
      if (newContent !== savedContentRef.current) scheduleAutoSave();
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + char.length;
      });
    },
    [scheduleAutoSave],
  );

  // Breadcrumb segments from file path
  const segments = filePath ? filePath.split('/').filter(Boolean) : [];

  if (!filePath) {
    return (
      <div className="editor-empty">
        <p>Select a file to edit</p>
      </div>
    );
  }

  // Image preview
  if (isImageFile(filePath)) {
    return (
      <div className="editor-container">
        <div className="editor-tab-bar">
          {(openFiles.length > 0 ? openFiles : [filePath]).map((tab) => {
            const name = tab.split('/').pop() || tab;
            const isActive = tab === filePath;
            return (
              <div key={tab} className={`editor-tab ${isActive ? 'active' : ''}`} onClick={() => onFileSelect?.(tab)}>
                {name}
                {(openFiles.length > 0 ? openFiles : [filePath]).length > 1 && (
                  <button className="editor-tab-close" onClick={(e) => closeTab(tab, e)}>
                    x
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="editor-image-preview">
          <img src={`/api/files/raw?path=${encodeURIComponent(filePath)}`} alt={filePath.split('/').pop() || ''} />
          <div className="editor-image-name">{filePath.split('/').pop()}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="editor-container">
      <div className="editor-tab-bar-wrapper">
        {tabScrollable && (
          <button className="editor-tab-scroll-btn left" onClick={() => scrollTabs('left')}>
            &lsaquo;
          </button>
        )}
        <div className="editor-tab-bar" ref={tabBarRef}>
          {tabs.map((tab) => {
            const name = tab.split('/').pop() || tab;
            const isActive = tab === filePath;
            const pinned = isPinned(tab);
            return (
              <div
                key={tab}
                className={`editor-tab ${isActive ? 'active' : ''} ${pinned ? 'pinned' : ''} ${dragOverTab === tab ? 'drag-over' : ''}`}
                onClick={() => onFileSelect?.(tab)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setTabMenu({ x: e.clientX, y: e.clientY, tab });
                }}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', tab);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverTab(tab);
                }}
                onDragLeave={() => setDragOverTab(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverTab(null);
                  const fromTab = e.dataTransfer.getData('text/plain');
                  if (fromTab && fromTab !== tab && onOpenFilesChange) {
                    const newFiles = [...openFiles];
                    const fromIdx = newFiles.indexOf(fromTab);
                    const toIdx = newFiles.indexOf(tab);
                    if (fromIdx >= 0 && toIdx >= 0) {
                      newFiles.splice(fromIdx, 1);
                      newFiles.splice(toIdx, 0, fromTab);
                      onOpenFilesChange(newFiles);
                    }
                  }
                }}
              >
                {pinned && <span className="editor-tab-pin">*</span>}
                {name}
                {isActive && dirty && <span className="editor-dirty-dot" />}
                {!pinned && tabs.length > 1 && (
                  <button className="editor-tab-close" onClick={(e) => closeTab(tab, e)}>
                    x
                  </button>
                )}
              </div>
            );
          })}
          {saving && <span className="editor-saving">Saving...</span>}
          {saveError && (
            <button
              className="editor-save-error"
              onClick={() => {
                if (contentRef.current !== savedContentRef.current) {
                  enqueueSave(contentRef.current);
                }
              }}
              title="Retry save now"
            >
              {saveError}
            </button>
          )}
          <div className="editor-toolbar-right">
            {isMobile && dirty && (
              <button
                className="editor-save-btn"
                onMouseDown={(e) => {
                  e.preventDefault();
                  save();
                }}
              >
                Save
              </button>
            )}
            {filePath.endsWith('.md') && (
              <button
                className={`editor-wrap-btn ${mdPreview ? 'active' : ''}`}
                onClick={() => setMdPreview((v) => !v)}
                title={mdPreview ? 'Hide preview' : 'Show preview'}
              >
                Preview
              </button>
            )}
            {!isMobile && (
              <button
                className={`editor-wrap-btn ${wordWrap ? 'active' : ''}`}
                onClick={() => setWordWrap((v) => !v)}
                title={wordWrap ? 'Word wrap ON' : 'Word wrap OFF'}
              >
                Wrap
              </button>
            )}
            {!isMobile && (
              <>
                <button
                  className={`editor-wrap-btn ${blameVisible ? 'active' : ''}`}
                  onClick={() => setBlameVisible((v) => !v)}
                  title={blameVisible ? 'Hide blame' : 'Show blame'}
                >
                  Blame
                </button>
                <button className="editor-wrap-btn" onClick={toggleBookmark} title="Toggle bookmark (Cmd+F2)">
                  Bookmark
                </button>
                {historyEnabled && (
                  <button
                    className={`editor-wrap-btn ${historyOpen ? 'active' : ''}`}
                    onClick={historyOpen ? () => setHistoryOpen(false) : openHistory}
                    title="File history"
                  >
                    History
                  </button>
                )}
                {onSplit && (
                  <button className="editor-wrap-btn" onClick={onSplit} title="Split editor right">
                    Split
                  </button>
                )}
                <div style={{ position: 'relative' }}>
                  <button
                    className={`editor-wrap-btn ${settingsOpen ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSettingsOpen((v) => !v);
                    }}
                    title="Editor settings"
                  >
                    Settings
                  </button>
                  {settingsOpen && (
                    <div className="editor-settings-popover" ref={settingsRef}>
                      <div className="editor-settings-title">Editor Settings</div>
                      <label className="editor-settings-toggle">
                        <input
                          type="checkbox"
                          checked={editorSettings.minimap}
                          onChange={(e) =>
                            setEditorSettings((s: typeof editorSettings) => ({ ...s, minimap: e.target.checked }))
                          }
                        />
                        Minimap
                      </label>
                      <label className="editor-settings-toggle">
                        <input
                          type="checkbox"
                          checked={editorSettings.bracketPairColorization}
                          onChange={(e) =>
                            setEditorSettings((s: typeof editorSettings) => ({
                              ...s,
                              bracketPairColorization: e.target.checked,
                            }))
                          }
                        />
                        Bracket Pair Colors
                      </label>
                      <label className="editor-settings-toggle">
                        <input
                          type="checkbox"
                          checked={editorSettings.guides}
                          onChange={(e) =>
                            setEditorSettings((s: typeof editorSettings) => ({ ...s, guides: e.target.checked }))
                          }
                        />
                        Indent Guides
                      </label>
                      <label className="editor-settings-toggle">
                        <input
                          type="checkbox"
                          checked={editorSettings.stickyScroll}
                          onChange={(e) =>
                            setEditorSettings((s: typeof editorSettings) => ({ ...s, stickyScroll: e.target.checked }))
                          }
                        />
                        Sticky Scroll
                      </label>
                      <label className="editor-settings-toggle">
                        <span>Whitespace</span>
                        <select
                          value={editorSettings.renderWhitespace}
                          onChange={(e) =>
                            setEditorSettings((s: typeof editorSettings) => ({
                              ...s,
                              renderWhitespace: e.target.value,
                            }))
                          }
                        >
                          <option value="none">None</option>
                          <option value="boundary">Boundary</option>
                          <option value="all">All</option>
                        </select>
                      </label>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
        {tabScrollable && (
          <button className="editor-tab-scroll-btn right" onClick={() => scrollTabs('right')}>
            &rsaquo;
          </button>
        )}
      </div>
      <div className="editor-breadcrumb">
        {segments.map((seg, i) => (
          <span key={i} style={{ position: 'relative' }}>
            {i > 0 && <span className="editor-breadcrumb-sep">/</span>}
            <span
              className={`editor-breadcrumb-seg ${i === segments.length - 1 ? 'current' : ''}`}
              onClick={() => handleBreadcrumbClick(i)}
            >
              {seg}
            </span>
            {breadcrumbDropdown && breadcrumbDropdown.segIdx === i && (
              <div className="breadcrumb-dropdown" onClick={(e) => e.stopPropagation()}>
                {breadcrumbDropdown.items.length === 0 && <div className="breadcrumb-dropdown-empty">No files</div>}
                {breadcrumbDropdown.items.map((item) => (
                  <div
                    key={item.path}
                    className={`breadcrumb-dropdown-item ${item.path === filePath ? 'active' : ''}`}
                    onClick={() => {
                      onFileSelect?.(item.path);
                      setBreadcrumbDropdown(null);
                    }}
                  >
                    {item.name}
                  </div>
                ))}
              </div>
            )}
          </span>
        ))}
      </div>
      {isMobile && textareaFocused && (
        <div className="editor-keyboard-toolbar">
          {['Undo', 'Tab', '{', '}', '(', ')', '[', ']', ';', ':', '=', '"', "'", '/', '<', '>'].map((char) => (
            <button
              key={char}
              onMouseDown={(e) => {
                e.preventDefault();
                if (char === 'Undo') {
                  document.execCommand('undo');
                  return;
                }
                insertAtCursor(char === 'Tab' ? '\t' : char);
              }}
            >
              {char}
            </button>
          ))}
        </div>
      )}
      <div className={`editor-content ${mdPreview ? 'with-preview' : ''}`}>
        {(!mdPreview || !filePath.endsWith('.md')) &&
          (isMobile ? (
            <textarea
              ref={mobileTextareaRef}
              className="editor-mobile-textarea"
              value={content}
              onChange={(e) => {
                handleChange(e.target.value);
                setContent(e.target.value);
              }}
              onFocus={() => setTextareaFocused(true)}
              onBlur={() => setTextareaFocused(false)}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              style={{ fontSize }}
            />
          ) : (
            <Suspense fallback={<div className="editor-loading">Loading editor...</div>}>
              <MonacoEditor
                language={getLanguage(filePath)}
                value={content}
                theme={monacoTheme}
                onChange={handleChange}
                onMount={handleEditorMount}
                options={{
                  minimap: { enabled: editorSettings.minimap },
                  fontSize,
                  fontFamily: "'SF Mono', 'Monaco', 'Menlo', monospace",
                  lineNumbers: 'on',
                  scrollBeyondLastLine: false,
                  wordWrap: wordWrap ? 'on' : 'off',
                  tabSize: 2,
                  automaticLayout: true,
                  renderWhitespace: editorSettings.renderWhitespace,
                  guides: { indentation: editorSettings.guides, bracketPairs: editorSettings.guides },
                  stickyScroll: { enabled: editorSettings.stickyScroll },
                }}
              />
            </Suspense>
          ))}
        {mdPreview && filePath.endsWith('.md') && (
          <div className="editor-md-preview markdown-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
          </div>
        )}
      </div>
      {tabMenu && (
        <div className="editor-tab-menu" style={{ top: tabMenu.y, left: tabMenu.x }}>
          {onPinnedTabsChange && (
            <div
              className="editor-tab-menu-item"
              onClick={() => {
                togglePin(tabMenu.tab);
                setTabMenu(null);
              }}
            >
              {isPinned(tabMenu.tab) ? 'Unpin Tab' : 'Pin Tab'}
            </div>
          )}
          <div
            className="editor-tab-menu-item"
            onClick={() => {
              closeTab(tabMenu.tab);
              setTabMenu(null);
            }}
          >
            Close
          </div>
          <div
            className="editor-tab-menu-item"
            onClick={() => {
              closeOtherTabs(tabMenu.tab);
              setTabMenu(null);
            }}
          >
            Close Others
          </div>
          <div
            className="editor-tab-menu-item"
            onClick={() => {
              if (!onOpenFilesChange) return;
              const idx = openFiles.indexOf(tabMenu.tab);
              const keep = openFiles.filter((f, i) => i <= idx || isPinned(f));
              onOpenFilesChange(keep);
              setTabMenu(null);
            }}
          >
            Close to the Right
          </div>
          <div
            className="editor-tab-menu-item"
            onClick={() => {
              closeAllTabs();
              setTabMenu(null);
            }}
          >
            Close All
          </div>
          <div className="editor-tab-menu-sep" />
          <div
            className="editor-tab-menu-item"
            onClick={() => {
              void copyTextToClipboard(tabMenu.tab).then((copied) => {
                if (!copied) toast('Failed to copy', 'error');
              });
              setTabMenu(null);
            }}
          >
            Copy Path
          </div>
          {onRevealInTree && (
            <div
              className="editor-tab-menu-item"
              onClick={() => {
                onRevealInTree(tabMenu.tab);
                setTabMenu(null);
              }}
            >
              Reveal in File Tree
            </div>
          )}
          {onSplit && (
            <div
              className="editor-tab-menu-item"
              onClick={() => {
                onSplit();
                setTabMenu(null);
              }}
            >
              Split Right
            </div>
          )}
        </div>
      )}
      {historyOpen && (
        <div className="file-history-panel">
          <div className="file-history-header">
            <span>File History</span>
            <button className="file-history-close" onClick={() => setHistoryOpen(false)}>
              &times;
            </button>
          </div>
          {historyLoading ? (
            <div className="file-history-loading">Loading...</div>
          ) : historySnapshots.length === 0 ? (
            <div className="file-history-empty">No history yet. Snapshots are saved on each write.</div>
          ) : (
            <div className="file-history-list">
              {historySnapshots.map((snap) => {
                const date = new Date(snap.timestamp);
                const now = Date.now();
                const diffMs = now - date.getTime();
                const diffMin = Math.floor(diffMs / 60000);
                const diffH = Math.floor(diffMin / 60);
                let label: string;
                if (diffMin < 1) label = 'Just now';
                else if (diffMin < 60) label = `${diffMin}m ago`;
                else if (diffH < 24) label = `${diffH}h ago`;
                else
                  label = date.toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                return (
                  <div key={snap.filename} className="file-history-item">
                    <span className="file-history-time">{label}</span>
                    <span className="file-history-size">{Math.ceil(snap.size / 1024)}KB</span>
                    <button className="file-history-restore" onClick={() => restoreSnapshot(snap.filename)}>
                      Restore
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {floatingToolbar && (
        <div className="editor-floating-toolbar" style={{ top: floatingToolbar.y, left: floatingToolbar.x }}>
          <button
            onClick={() => {
              void copyTextToClipboard(floatingToolbar.text).then((copied) => {
                if (!copied) toast('Failed to copy', 'error');
              });
              setFloatingToolbar(null);
            }}
          >
            Copy
          </button>
          {onSendToChat && (
            <>
              <button
                onClick={() => {
                  onSendToChat(`Explain this code:\n\`\`\`\n${floatingToolbar.text}\n\`\`\``);
                  setFloatingToolbar(null);
                }}
              >
                Ask AI
              </button>
              <button
                onClick={() => {
                  onSendToChat(`Refactor this code:\n\`\`\`\n${floatingToolbar.text}\n\`\`\``);
                  setFloatingToolbar(null);
                }}
              >
                Refactor
              </button>
              <button
                onClick={() => {
                  onSendToChat(`Fix the following code:\n\`\`\`\n${floatingToolbar.text}\n\`\`\``);
                  setFloatingToolbar(null);
                }}
              >
                Fix
              </button>
              <button
                onClick={() => {
                  onSendToChat(`Write a test for the following code:\n\`\`\`\n${floatingToolbar.text}\n\`\`\``);
                  setFloatingToolbar(null);
                }}
              >
                Test
              </button>
            </>
          )}
          {onRunInTerminal && (
            <button
              onClick={() => {
                onRunInTerminal(floatingToolbar.text);
                setFloatingToolbar(null);
              }}
            >
              Run
            </button>
          )}
          <button
            onClick={() => {
              // Search for selected text in project
              window.dispatchEvent(
                new CustomEvent('winston-search', { detail: { query: floatingToolbar.text.slice(0, 100) } }),
              );
              setFloatingToolbar(null);
            }}
          >
            Search
          </button>
        </div>
      )}
    </div>
  );
}
