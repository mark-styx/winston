import { useEffect, useState, useRef, useCallback } from 'react';
import MonacoEditor from '@monaco-editor/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useFiles } from '../hooks/useFiles';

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
  theme?: string;
  fontSize?: number;
  editorInstanceRef?: React.MutableRefObject<any>;
  onSplit?: () => void;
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

export default function Editor({ filePath, openFiles = [], onOpenFilesChange, onFileSelect, onCursorChange, theme, fontSize = 14, editorInstanceRef, onSplit }: EditorProps) {
  const [content, setContent] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [wordWrap, setWordWrap] = useState(true);
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; tab: string } | null>(null);
  const [mdPreview, setMdPreview] = useState(false);
  const contentRef = useRef<string>('');
  const savedContentRef = useRef<string>('');
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const editorRef = useRef<any>(null);
  const { readFile, writeFile } = useFiles();

  // Load file content when path changes
  useEffect(() => {
    if (!filePath) return;
    setDirty(false);
    readFile(filePath).then((text) => {
      setContent(text);
      contentRef.current = text;
      savedContentRef.current = text;
    });
  }, [filePath, readFile]);

  // Save handler
  const save = useCallback(async () => {
    if (!filePath || !dirty) return;
    setSaving(true);
    try {
      await writeFile(filePath, contentRef.current);
      savedContentRef.current = contentRef.current;
      setDirty(false);
    } finally {
      setSaving(false);
    }
  }, [filePath, dirty, writeFile]);

  // Auto-save after 1.5s of inactivity
  const scheduleAutoSave = useCallback(() => {
    clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      if (filePath && contentRef.current !== savedContentRef.current) {
        writeFile(filePath, contentRef.current).then(() => {
          savedContentRef.current = contentRef.current;
          setDirty(false);
        }).catch(() => {});
      }
    }, 1500);
  }, [filePath, writeFile]);

  // Cleanup auto-save timer
  useEffect(() => {
    return () => clearTimeout(autoSaveTimerRef.current);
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

  const handleChange = useCallback((value: string | undefined) => {
    contentRef.current = value || '';
    const isDirty = contentRef.current !== savedContentRef.current;
    setDirty(isDirty);
    if (isDirty) scheduleAutoSave();
  }, [scheduleAutoSave]);

  const closeTab = useCallback((path: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!onOpenFilesChange) return;
    const newFiles = openFiles.filter((f) => f !== path);
    onOpenFilesChange(newFiles);
    // If closing the active tab, switch to the last remaining tab
    if (path === filePath && newFiles.length > 0 && onFileSelect) {
      onFileSelect(newFiles[newFiles.length - 1]);
    } else if (newFiles.length === 0 && onFileSelect) {
      onFileSelect('');
    }
  }, [openFiles, onOpenFilesChange, onFileSelect, filePath]);

  const closeOtherTabs = useCallback((path: string) => {
    if (!onOpenFilesChange) return;
    onOpenFilesChange([path]);
    onFileSelect?.(path);
  }, [onOpenFilesChange, onFileSelect]);

  const closeAllTabs = useCallback(() => {
    if (!onOpenFilesChange) return;
    onOpenFilesChange([]);
    onFileSelect?.('');
  }, [onOpenFilesChange, onFileSelect]);

  // Close tab context menu on click outside
  useEffect(() => {
    if (!tabMenu) return;
    const handler = () => setTabMenu(null);
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [tabMenu]);

  const monacoTheme = theme === 'github-light' ? 'vs' : 'vs-dark';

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
                  <button className="editor-tab-close" onClick={(e) => closeTab(tab, e)}>x</button>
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

  const handleEditorMount = useCallback((editor: any) => {
    editorRef.current = editor;
    if (editorInstanceRef) editorInstanceRef.current = editor;
    editor.onDidChangeCursorPosition((e: any) => {
      onCursorChange?.(e.position.lineNumber, e.position.column);
    });
  }, [onCursorChange, editorInstanceRef]);

  // Update word wrap and font size in existing editor instance
  useEffect(() => {
    editorRef.current?.updateOptions({ wordWrap: wordWrap ? 'on' : 'off', fontSize });
  }, [wordWrap, fontSize]);

  const tabs = openFiles.length > 0 ? openFiles : [filePath];

  // Breadcrumb segments from file path
  const segments = filePath.split('/').filter(Boolean);

  return (
    <div className="editor-container">
      <div className="editor-tab-bar">
        {tabs.map((tab) => {
          const name = tab.split('/').pop() || tab;
          const isActive = tab === filePath;
          return (
            <div
              key={tab}
              className={`editor-tab ${isActive ? 'active' : ''}`}
              onClick={() => onFileSelect?.(tab)}
              onContextMenu={(e) => { e.preventDefault(); setTabMenu({ x: e.clientX, y: e.clientY, tab }); }}
            >
              {name}
              {isActive && dirty && <span className="editor-dirty-dot" />}
              {tabs.length > 1 && (
                <button
                  className="editor-tab-close"
                  onClick={(e) => closeTab(tab, e)}
                >
                  x
                </button>
              )}
            </div>
          );
        })}
        {saving && <span className="editor-saving">Saving...</span>}
        <div className="editor-toolbar-right">
          {filePath.endsWith('.md') && (
            <button
              className={`editor-wrap-btn ${mdPreview ? 'active' : ''}`}
              onClick={() => setMdPreview((v) => !v)}
              title={mdPreview ? 'Hide preview' : 'Show preview'}
            >
              Preview
            </button>
          )}
          <button
            className={`editor-wrap-btn ${wordWrap ? 'active' : ''}`}
            onClick={() => setWordWrap((v) => !v)}
            title={wordWrap ? 'Word wrap ON' : 'Word wrap OFF'}
          >
            Wrap
          </button>
          {onSplit && (
            <button className="editor-wrap-btn" onClick={onSplit} title="Split editor right">
              Split
            </button>
          )}
        </div>
      </div>
      <div className="editor-breadcrumb">
        {segments.map((seg, i) => (
          <span key={i}>
            {i > 0 && <span className="editor-breadcrumb-sep">/</span>}
            <span className={`editor-breadcrumb-seg ${i === segments.length - 1 ? 'current' : ''}`}>{seg}</span>
          </span>
        ))}
      </div>
      <div className={`editor-content ${mdPreview ? 'with-preview' : ''}`}>
        {(!mdPreview || !filePath.endsWith('.md')) && (
          <MonacoEditor
            language={getLanguage(filePath)}
            value={content}
            theme={monacoTheme}
            onChange={handleChange}
            onMount={handleEditorMount}
            options={{
              minimap: { enabled: false },
              fontSize,
              fontFamily: "'SF Mono', 'Monaco', 'Menlo', monospace",
              lineNumbers: 'on',
              scrollBeyondLastLine: false,
              wordWrap: wordWrap ? 'on' : 'off',
              tabSize: 2,
              automaticLayout: true,
            }}
          />
        )}
        {mdPreview && filePath.endsWith('.md') && (
          <div className="editor-md-preview markdown-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
          </div>
        )}
      </div>
      {tabMenu && (
        <div className="editor-tab-menu" style={{ top: tabMenu.y, left: tabMenu.x }}>
          <div className="editor-tab-menu-item" onClick={() => { closeTab(tabMenu.tab); setTabMenu(null); }}>Close</div>
          <div className="editor-tab-menu-item" onClick={() => { closeOtherTabs(tabMenu.tab); setTabMenu(null); }}>Close Others</div>
          <div className="editor-tab-menu-item" onClick={() => { closeAllTabs(); setTabMenu(null); }}>Close All</div>
          <div className="editor-tab-menu-sep" />
          <div className="editor-tab-menu-item" onClick={() => { navigator.clipboard.writeText(tabMenu.tab); setTabMenu(null); }}>Copy Path</div>
          {onSplit && (
            <div className="editor-tab-menu-item" onClick={() => { onSplit(); setTabMenu(null); }}>Split Right</div>
          )}
        </div>
      )}
    </div>
  );
}
