interface SelectionInfo {
  selections: number;
  selectedChars: number;
  selectedLines: number;
}

interface StatusBarProps {
  filePath?: string | null;
  gitBranch?: string;
  connected?: boolean;
  cursorLine?: number;
  cursorCol?: number;
  fontSize?: number;
  selectionInfo?: SelectionInfo | null;
  remoteFile?: string | null;
}

function getLang(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    ts: 'TypeScript',
    tsx: 'TypeScript React',
    js: 'JavaScript',
    jsx: 'JavaScript React',
    json: 'JSON',
    md: 'Markdown',
    css: 'CSS',
    html: 'HTML',
    yaml: 'YAML',
    yml: 'YAML',
    py: 'Python',
    rs: 'Rust',
    go: 'Go',
    sh: 'Shell',
    toml: 'TOML',
    sql: 'SQL',
    xml: 'XML',
    svg: 'SVG',
  };
  return map[ext] || ext.toUpperCase() || 'Plain Text';
}

export default function StatusBar({
  filePath,
  gitBranch,
  connected,
  cursorLine,
  cursorCol,
  fontSize,
  selectionInfo,
  remoteFile,
}: StatusBarProps) {
  return (
    <div className="status-bar">
      <div className="status-bar-left">
        {gitBranch && <span className="status-bar-item status-bar-branch">{gitBranch}</span>}
        <span className={`status-bar-item status-bar-connection ${connected ? 'connected' : ''}`}>
          {connected ? 'Connected' : 'Disconnected'}
        </span>
        {remoteFile && (
          <span className="status-bar-item status-bar-presence" title={`Another device is viewing: ${remoteFile}`}>
            &#128065; {remoteFile.split('/').pop()}
          </span>
        )}
      </div>
      <div className="status-bar-right">
        {filePath && cursorLine != null && (
          <span className="status-bar-item">
            Ln {cursorLine}, Col {cursorCol ?? 1}
          </span>
        )}
        {selectionInfo && selectionInfo.selectedChars > 0 && (
          <span className="status-bar-item status-bar-selection">
            {selectionInfo.selectedChars} selected
            {selectionInfo.selectedLines > 1 ? ` (${selectionInfo.selectedLines} lines)` : ''}
          </span>
        )}
        {selectionInfo && selectionInfo.selections > 1 && selectionInfo.selectedChars === 0 && (
          <span className="status-bar-item status-bar-selection">{selectionInfo.selections} cursors</span>
        )}
        {filePath && <span className="status-bar-item">{getLang(filePath)}</span>}
        {fontSize && <span className="status-bar-item">{fontSize}px</span>}
        <span className="status-bar-item">UTF-8</span>
      </div>
    </div>
  );
}
