interface StatusBarProps {
  filePath?: string | null;
  gitBranch?: string;
  connected?: boolean;
  cursorLine?: number;
  cursorCol?: number;
  fontSize?: number;
}

function getLang(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    ts: 'TypeScript', tsx: 'TypeScript React', js: 'JavaScript', jsx: 'JavaScript React',
    json: 'JSON', md: 'Markdown', css: 'CSS', html: 'HTML', yaml: 'YAML', yml: 'YAML',
    py: 'Python', rs: 'Rust', go: 'Go', sh: 'Shell', toml: 'TOML', sql: 'SQL', xml: 'XML', svg: 'SVG',
  };
  return map[ext] || ext.toUpperCase() || 'Plain Text';
}

export default function StatusBar({ filePath, gitBranch, connected, cursorLine, cursorCol, fontSize }: StatusBarProps) {
  return (
    <div className="status-bar">
      <div className="status-bar-left">
        {gitBranch && (
          <span className="status-bar-item status-bar-branch">{gitBranch}</span>
        )}
        <span className={`status-bar-item status-bar-connection ${connected ? 'connected' : ''}`}>
          {connected ? 'Connected' : 'Disconnected'}
        </span>
      </div>
      <div className="status-bar-right">
        {filePath && cursorLine != null && (
          <span className="status-bar-item">Ln {cursorLine}, Col {cursorCol ?? 1}</span>
        )}
        {filePath && (
          <span className="status-bar-item">{getLang(filePath)}</span>
        )}
        {fontSize && <span className="status-bar-item">{fontSize}px</span>}
        <span className="status-bar-item">UTF-8</span>
      </div>
    </div>
  );
}
