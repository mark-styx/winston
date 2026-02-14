import { useState, useEffect, useCallback, useRef, type DragEvent } from 'react';
import type { FileEntry } from '../hooks/useFiles';
import { useFiles } from '../hooks/useFiles';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { useLongPress } from '../hooks/useLongPress';

const FILE_TYPE_COLORS: Record<string, string> = {
  ts: '#3178c6',
  tsx: '#3178c6',
  js: '#f7df1e',
  jsx: '#f7df1e',
  py: '#3776ab',
  css: '#1572b6',
  scss: '#cf649a',
  html: '#e34f26',
  json: '#a8a8a8',
  md: '#ffffff',
  rs: '#dea584',
  go: '#00add8',
  yaml: '#cb171e',
  yml: '#cb171e',
  sh: '#89e051',
  sql: '#e38c00',
  svg: '#ffb13b',
};

function getFileTypeColor(name: string): string | null {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return FILE_TYPE_COLORS[ext] || null;
}

interface FileTreeProps {
  rootPath?: string;
  onFileSelect: (path: string) => void;
  selectedFile?: string;
  isMobile?: boolean;
  onUploadComplete?: () => void;
}

interface ContextMenu {
  x: number;
  y: number;
  entry: FileEntry | null; // null = root level
  parentPath: string;
}

interface TreeNodeProps {
  entry: FileEntry;
  onFileSelect: (path: string) => void;
  selectedFile?: string;
  level: number;
  onContextMenu: (e: React.MouseEvent, entry: FileEntry) => void;
}

function TreeNode({ entry, onFileSelect, selectedFile, level, onContextMenu }: TreeNodeProps) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<FileEntry[]>([]);
  const { listDirectory } = useFiles();

  const isSelected = selectedFile === entry.path;

  const toggle = useCallback(async () => {
    if (entry.type === 'directory') {
      if (!expanded) {
        const listing = await listDirectory(entry.path);
        setChildren(listing.entries);
      }
      setExpanded(!expanded);
    } else {
      onFileSelect(entry.path);
    }
  }, [entry, expanded, listDirectory, onFileSelect]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onContextMenu(e, entry);
    },
    [entry, onContextMenu],
  );

  const handleLongPress = useCallback(
    (x: number, y: number) => {
      const syntheticEvent = {
        clientX: x,
        clientY: y,
        preventDefault: () => {},
        stopPropagation: () => {},
      } as React.MouseEvent;
      onContextMenu(syntheticEvent, entry);
    },
    [entry, onContextMenu],
  );

  const longPressHandlers = useLongPress(handleLongPress);

  const icon = entry.type === 'directory' ? (expanded ? '\u25BE ' : '\u25B8 ') : '  ';

  return (
    <div>
      <div
        className={`tree-node ${isSelected ? 'selected' : ''}`}
        style={{ paddingLeft: `${level * 16 + 8}px` }}
        onClick={toggle}
        onContextMenu={handleContextMenu}
        onTouchStart={longPressHandlers.onTouchStart}
        onTouchEnd={longPressHandlers.onTouchEnd}
        onTouchMove={longPressHandlers.onTouchMove}
      >
        <span className="tree-icon">{icon}</span>
        {entry.type === 'file' &&
          (() => {
            const color = getFileTypeColor(entry.name);
            return color ? <span className="tree-type-dot" style={{ background: color }} /> : null;
          })()}
        <span className="tree-name">{entry.name}</span>
      </div>
      {expanded &&
        children.map((child) => (
          <TreeNode
            key={child.path}
            entry={child}
            onFileSelect={onFileSelect}
            selectedFile={selectedFile}
            level={level + 1}
            onContextMenu={onContextMenu}
          />
        ))}
    </div>
  );
}

export default function FileTree({ rootPath, onFileSelect, selectedFile, isMobile, onUploadComplete }: FileTreeProps) {
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [contextMenu, setContextMenu] = useState<ContextMenu | null>(null);
  const [inputState, setInputState] = useState<{
    type: 'new_file' | 'new_folder' | 'rename';
    parentPath: string;
    oldName?: string;
    oldPath?: string;
  } | null>(null);
  const [inputValue, setInputValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const fileUploadRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const { listDirectory, writeFile, deleteFile, mkdir, renameFile } = useFiles();

  const refresh = useCallback(() => {
    listDirectory(rootPath).then((listing) => {
      setEntries(listing.entries);
      setCurrentPath(listing.path);
    });
  }, [rootPath, listDirectory]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Auto-refresh root listing every 5 seconds + on visibility change
  useEffect(() => {
    const interval = setInterval(refresh, 5000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refresh]);

  const { refreshing } = usePullToRefresh(contentRef, refresh);
  const [dragOver, setDragOver] = useState(false);

  const handleDrop = useCallback(
    async (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setDragOver(false);
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('path', currentPath || rootPath || '');
        try {
          await fetch('/api/files/upload', { method: 'POST', body: formData });
        } catch {
          /* ignore */
        }
      }
      refresh();
      onUploadComplete?.();
    },
    [currentPath, rootPath, refresh, onUploadComplete],
  );

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    // Only trigger if leaving the container itself
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDragOver(false);
  }, []);

  // Focus input when shown
  useEffect(() => {
    if (inputState) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [inputState]);

  // Close context menu on click outside
  useEffect(() => {
    if (!contextMenu) return;
    const handler = () => setContextMenu(null);
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [contextMenu]);

  const handleContextMenu = useCallback((e: React.MouseEvent, entry: FileEntry) => {
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      entry,
      parentPath: entry.type === 'directory' ? entry.path : entry.path.substring(0, entry.path.lastIndexOf('/')),
    });
  }, []);

  const handleRootContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        entry: null,
        parentPath: currentPath,
      });
    },
    [currentPath],
  );

  const startNewFile = useCallback(() => {
    if (!contextMenu) return;
    setInputState({ type: 'new_file', parentPath: contextMenu.parentPath });
    setInputValue('');
    setContextMenu(null);
  }, [contextMenu]);

  const startNewFolder = useCallback(() => {
    if (!contextMenu) return;
    setInputState({ type: 'new_folder', parentPath: contextMenu.parentPath });
    setInputValue('');
    setContextMenu(null);
  }, [contextMenu]);

  const startRename = useCallback(() => {
    if (!contextMenu?.entry) return;
    setInputState({
      type: 'rename',
      parentPath: contextMenu.parentPath,
      oldName: contextMenu.entry.name,
      oldPath: contextMenu.entry.path,
    });
    setInputValue(contextMenu.entry.name);
    setContextMenu(null);
  }, [contextMenu]);

  const handleDelete = useCallback(async () => {
    if (!contextMenu?.entry) return;
    const name = contextMenu.entry.name;
    setContextMenu(null);
    if (!window.confirm(`Delete "${name}"?`)) return;
    try {
      await deleteFile(contextMenu.entry.path);
      refresh();
    } catch (err: unknown) {
      alert(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [contextMenu, deleteFile, refresh]);

  const submitInput = useCallback(async () => {
    if (!inputState || !inputValue.trim()) {
      setInputState(null);
      return;
    }
    const name = inputValue.trim();
    try {
      if (inputState.type === 'new_file') {
        const newPath = `${inputState.parentPath}/${name}`;
        await writeFile(newPath, '');
        refresh();
        onFileSelect(newPath);
      } else if (inputState.type === 'new_folder') {
        await mkdir(`${inputState.parentPath}/${name}`);
        refresh();
      } else if (inputState.type === 'rename' && inputState.oldPath) {
        const newPath = `${inputState.parentPath}/${name}`;
        await renameFile(inputState.oldPath, newPath);
        refresh();
      }
    } catch (err: unknown) {
      alert(`Operation failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    setInputState(null);
  }, [inputState, inputValue, writeFile, mkdir, renameFile, refresh, onFileSelect]);

  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        submitInput();
      } else if (e.key === 'Escape') {
        setInputState(null);
      }
    },
    [submitInput],
  );

  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files || files.length === 0) return;
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('path', currentPath || rootPath || '');
        try {
          const resp = await fetch('/api/files/upload', { method: 'POST', body: formData });
          if (!resp.ok) throw new Error('Upload failed');
        } catch {
          // handled below
        }
      }
      refresh();
      onUploadComplete?.();
      // Reset input so same file can be re-selected
      if (fileUploadRef.current) fileUploadRef.current.value = '';
    },
    [currentPath, rootPath, refresh, onUploadComplete],
  );

  return (
    <div
      className={`file-tree ${dragOver ? 'drag-over' : ''}`}
      onContextMenu={handleRootContextMenu}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <div className="file-tree-header">
        <span className="file-tree-title">FILES</span>
        {isMobile && (
          <>
            <button
              className="file-tree-upload-btn"
              onClick={() => fileUploadRef.current?.click()}
              title="Upload files"
            >
              Upload
            </button>
            <input ref={fileUploadRef} type="file" multiple style={{ display: 'none' }} onChange={handleFileUpload} />
          </>
        )}
      </div>
      <div className="file-tree-content" ref={contentRef}>
        {refreshing && <div className="pull-refresh-indicator">Refreshing...</div>}
        {entries.map((entry) => (
          <TreeNode
            key={entry.path}
            entry={entry}
            onFileSelect={onFileSelect}
            selectedFile={selectedFile}
            level={0}
            onContextMenu={handleContextMenu}
          />
        ))}
      </div>

      {/* Inline input for new file / new folder / rename */}
      {inputState && (
        <div className="tree-inline-input">
          <span className="tree-inline-label">
            {inputState.type === 'new_file'
              ? 'New file:'
              : inputState.type === 'new_folder'
                ? 'New folder:'
                : 'Rename:'}
          </span>
          <input
            ref={inputRef}
            className="tree-inline-field"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleInputKeyDown}
            onBlur={submitInput}
          />
        </div>
      )}

      {/* Context menu */}
      {contextMenu && (
        <div className="tree-context-menu" style={{ top: contextMenu.y, left: contextMenu.x }}>
          <div className="tree-context-item" onClick={startNewFile}>
            New File
          </div>
          <div className="tree-context-item" onClick={startNewFolder}>
            New Folder
          </div>
          {contextMenu.entry && (
            <>
              <div className="tree-context-separator" />
              <div className="tree-context-item" onClick={startRename}>
                Rename
              </div>
              <div
                className="tree-context-item"
                onClick={() => {
                  if (contextMenu.entry) {
                    navigator.clipboard.writeText(contextMenu.entry.path);
                  }
                  setContextMenu(null);
                }}
              >
                Copy Path
              </div>
              <div className="tree-context-item tree-context-danger" onClick={handleDelete}>
                Delete
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
