import { useState, useCallback, type ReactNode } from 'react';

function highlightMatch(text: string, query: string, isRegex: boolean, isCaseSensitive: boolean): ReactNode {
  if (!query) return text;
  try {
    const flags = isCaseSensitive ? 'g' : 'gi';
    const pattern = isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${pattern})`, flags);
    const parts = text.split(re);
    if (parts.length <= 1) return text;
    return parts.map((part, i) =>
      re.test(part) ? (
        <mark key={i} className="search-highlight">
          {part}
        </mark>
      ) : (
        part
      ),
    );
  } catch {
    return text;
  }
}

interface SearchResult {
  file: string;
  matches: Array<{ line: number; content: string }>;
}

interface SearchPanelProps {
  projectDir?: string;
  onFileSelect: (path: string) => void;
}

export default function SearchPanel({ projectDir, onFileSelect }: SearchPanelProps) {
  const [query, setQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [replaceStatus, setReplaceStatus] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(true);

  const search = useCallback(async () => {
    if (!query.trim()) return;
    setSearching(true);
    setSearched(true);
    setReplaceStatus('');
    try {
      const params = new URLSearchParams({ q: query });
      if (projectDir) params.set('path', projectDir);
      if (useRegex) params.set('regex', '1');
      if (!caseSensitive) params.set('ignoreCase', '1');
      const resp = await fetch(`/api/files/search?${params}`);
      if (resp.ok) {
        const data = await resp.json();
        setResults(data.results || []);
      }
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  }, [query, projectDir, useRegex, caseSensitive]);

  const replaceAll = useCallback(async () => {
    if (!query.trim() || results.length === 0) return;
    const files = results.map((r) => r.file);
    const count = files.length;
    if (!window.confirm(`Replace in ${count} file${count > 1 ? 's' : ''}?`)) return;
    try {
      const resp = await fetch('/api/files/replace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          search: query,
          replace: replaceText,
          files,
          regex: useRegex,
          ignoreCase: !caseSensitive,
        }),
      });
      const data = await resp.json();
      if (data.replaced > 0) {
        setReplaceStatus(`Replaced in ${data.replaced} file${data.replaced > 1 ? 's' : ''}`);
        setTimeout(() => setReplaceStatus(''), 3000);
        search(); // refresh results
      } else {
        setReplaceStatus('No replacements made');
        setTimeout(() => setReplaceStatus(''), 3000);
      }
    } catch {
      setReplaceStatus('Replace failed');
      setTimeout(() => setReplaceStatus(''), 3000);
    }
  }, [query, replaceText, results, search, useRegex, caseSensitive]);

  const replaceInFile = useCallback(
    async (filePath: string) => {
      try {
        const resp = await fetch('/api/files/replace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            search: query,
            replace: replaceText,
            files: [filePath],
            regex: useRegex,
            ignoreCase: !caseSensitive,
          }),
        });
        const data = await resp.json();
        if (data.replaced > 0) {
          setResults((prev) => prev.filter((r) => r.file !== filePath));
        }
      } catch {
        /* ignore */
      }
    },
    [query, replaceText, useRegex, caseSensitive],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      search();
    }
  };

  const totalMatches = results.reduce((sum, r) => sum + r.matches.length, 0);

  return (
    <div className="search-panel">
      <div className="search-input-row">
        <input
          className="search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search in files..."
        />
        <button className="search-btn" onClick={search} disabled={searching || !query.trim()}>
          {searching ? '...' : 'Search'}
        </button>
      </div>
      <div className="search-toggles">
        <button
          className={`search-toggle ${showReplace ? 'active' : ''}`}
          onClick={() => setShowReplace((v) => !v)}
          title="Toggle replace"
        >
          Replace
        </button>
        <button
          className={`search-toggle ${caseSensitive ? 'active' : ''}`}
          onClick={() => setCaseSensitive((v) => !v)}
          title="Case sensitive"
        >
          Aa
        </button>
        <button
          className={`search-toggle ${useRegex ? 'active' : ''}`}
          onClick={() => setUseRegex((v) => !v)}
          title="Use regex"
        >
          .*
        </button>
        {searched && results.length > 0 && (
          <span className="search-count">
            {totalMatches} matches in {results.length} files
          </span>
        )}
      </div>
      {showReplace && (
        <div className="search-replace-row">
          <input
            className="search-input search-replace-input"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with..."
            onKeyDown={(e) => {
              if (e.key === 'Enter') replaceAll();
            }}
          />
          <button
            className="search-btn search-replace-btn"
            onClick={replaceAll}
            disabled={results.length === 0}
            title="Replace all"
          >
            All
          </button>
        </div>
      )}
      {replaceStatus && <div className="search-replace-status">{replaceStatus}</div>}
      <div className="search-results">
        {searched && results.length === 0 && !searching && <div className="search-empty">No results found</div>}
        {results.map((result) => {
          const shortPath = projectDir ? result.file.replace(projectDir + '/', '') : result.file;
          return (
            <div key={result.file} className="search-result-file">
              <div className="search-result-header">
                <div className="search-result-path" onClick={() => onFileSelect(result.file)}>
                  {shortPath}
                </div>
                {showReplace && (
                  <button
                    className="search-file-replace-btn"
                    onClick={() => replaceInFile(result.file)}
                    title="Replace in this file"
                  >
                    Replace
                  </button>
                )}
              </div>
              {result.matches.map((match, i) => (
                <div key={i} className="search-result-line" onClick={() => onFileSelect(result.file)}>
                  <span className="search-line-num">{match.line}</span>
                  <span className="search-line-content">
                    {highlightMatch(match.content, query, useRegex, caseSensitive)}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
