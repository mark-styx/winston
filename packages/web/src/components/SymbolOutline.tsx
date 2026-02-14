import { useState, useEffect, useCallback } from 'react';
import type { editor } from 'monaco-editor';

interface Symbol {
  name: string;
  kind: string;
  line: number;
  children?: Symbol[];
}

interface SymbolOutlineProps {
  filePath?: string | null;
  editorRef?: React.MutableRefObject<editor.IStandaloneCodeEditor | null>;
}

function parseSymbols(content: string, language: string): Symbol[] {
  const symbols: Symbol[] = [];
  const lines = content.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line!.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;

    // TypeScript/JavaScript patterns
    if (['typescript', 'javascript'].includes(language)) {
      // Functions
      let m = trimmed.match(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'function', line: i + 1 });
        continue;
      }

      // Arrow functions / const functions
      m = trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[^=])\s*=>/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'function', line: i + 1 });
        continue;
      }

      // Classes
      m = trimmed.match(/^(?:export\s+)?(?:abstract\s+)?class\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'class', line: i + 1 });
        continue;
      }

      // Interfaces / Types
      m = trimmed.match(/^(?:export\s+)?interface\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'interface', line: i + 1 });
        continue;
      }

      m = trimmed.match(/^(?:export\s+)?type\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'type', line: i + 1 });
        continue;
      }

      // React components (function Component)
      m = trimmed.match(/^(?:export\s+)?(?:default\s+)?function\s+([A-Z]\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'component', line: i + 1 });
        continue;
      }
    }

    // Python patterns
    if (language === 'python') {
      let m = trimmed.match(/^(?:async\s+)?def\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'function', line: i + 1 });
        continue;
      }
      m = trimmed.match(/^class\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'class', line: i + 1 });
        continue;
      }
    }

    // Rust patterns
    if (language === 'rust') {
      let m = trimmed.match(/^(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'function', line: i + 1 });
        continue;
      }
      m = trimmed.match(/^(?:pub\s+)?struct\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'struct', line: i + 1 });
        continue;
      }
      m = trimmed.match(/^(?:pub\s+)?enum\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'enum', line: i + 1 });
        continue;
      }
      m = trimmed.match(/^(?:pub\s+)?trait\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'trait', line: i + 1 });
        continue;
      }
      m = trimmed.match(/^impl(?:<[^>]*>)?\s+(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'impl', line: i + 1 });
        continue;
      }
    }

    // Go patterns
    if (language === 'go') {
      let m = trimmed.match(/^func\s+(?:\([^)]+\)\s+)?(\w+)/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'function', line: i + 1 });
        continue;
      }
      m = trimmed.match(/^type\s+(\w+)\s+struct/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'struct', line: i + 1 });
        continue;
      }
      m = trimmed.match(/^type\s+(\w+)\s+interface/);
      if (m) {
        symbols.push({ name: m[1] ?? '', kind: 'interface', line: i + 1 });
        continue;
      }
    }
  }

  return symbols;
}

const SYMBOL_ICONS: Record<string, string> = {
  function: 'f',
  class: 'C',
  interface: 'I',
  type: 'T',
  component: 'R',
  struct: 'S',
  enum: 'E',
  trait: 'Tr',
  impl: 'Im',
};

const SYMBOL_COLORS: Record<string, string> = {
  function: 'var(--accent)',
  class: 'var(--yellow)',
  interface: 'var(--cyan)',
  type: 'var(--cyan)',
  component: 'var(--green)',
  struct: 'var(--yellow)',
  enum: 'var(--purple)',
  trait: 'var(--purple)',
  impl: 'var(--yellow)',
};

function getLanguageFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    py: 'python',
    rs: 'rust',
    go: 'go',
  };
  return map[ext] || '';
}

export default function SymbolOutline({ filePath, editorRef }: SymbolOutlineProps) {
  const [symbols, setSymbols] = useState<Symbol[]>([]);

  const loadSymbols = useCallback(async () => {
    if (!filePath) {
      setSymbols([]);
      return;
    }
    const lang = getLanguageFromPath(filePath);
    if (!lang) {
      setSymbols([]);
      return;
    }
    try {
      const resp = await fetch(`/api/files/read?path=${encodeURIComponent(filePath)}`);
      if (!resp.ok) return;
      const data = await resp.json();
      setSymbols(parseSymbols(data.content || '', lang));
    } catch {
      setSymbols([]);
    }
  }, [filePath]);

  useEffect(() => {
    loadSymbols(); // eslint-disable-line react-hooks/set-state-in-effect -- data fetching trigger
  }, [loadSymbols]);

  const goToLine = useCallback(
    (line: number) => {
      const editor = editorRef?.current;
      if (!editor) return;
      editor.revealLineInCenter(line);
      editor.setPosition({ lineNumber: line, column: 1 });
      editor.focus();
    },
    [editorRef],
  );

  if (!filePath) {
    return (
      <div className="symbol-outline">
        <div className="symbol-outline-header">OUTLINE</div>
        <div className="symbol-outline-empty">No file open</div>
      </div>
    );
  }

  return (
    <div className="symbol-outline">
      <div className="symbol-outline-header">OUTLINE</div>
      <div className="symbol-outline-list">
        {symbols.length === 0 && <div className="symbol-outline-empty">No symbols found</div>}
        {symbols.map((sym, i) => (
          <div key={`${sym.name}-${sym.line}-${i}`} className="symbol-outline-item" onClick={() => goToLine(sym.line)}>
            <span className="symbol-outline-icon" style={{ color: SYMBOL_COLORS[sym.kind] || 'var(--text-muted)' }}>
              {SYMBOL_ICONS[sym.kind] || '?'}
            </span>
            <span className="symbol-outline-name">{sym.name}</span>
            <span className="symbol-outline-line">{sym.line}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
