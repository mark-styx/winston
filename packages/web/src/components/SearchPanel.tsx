import { useState, useCallback } from 'react';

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
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);

  const search = useCallback(async () => {
    if (!query.trim()) return;
    setSearching(true);
    setSearched(true);
    try {
      const params = new URLSearchParams({ q: query });
      if (projectDir) params.set('path', projectDir);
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
  }, [query, projectDir]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      search();
    }
  };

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
      <div className="search-results">
        {searched && results.length === 0 && !searching && (
          <div className="search-empty">No results found</div>
        )}
        {results.map((result) => {
          const shortPath = projectDir
            ? result.file.replace(projectDir + '/', '')
            : result.file;
          return (
            <div key={result.file} className="search-result-file">
              <div
                className="search-result-path"
                onClick={() => onFileSelect(result.file)}
              >
                {shortPath}
              </div>
              {result.matches.map((match, i) => (
                <div
                  key={i}
                  className="search-result-line"
                  onClick={() => onFileSelect(result.file)}
                >
                  <span className="search-line-num">{match.line}</span>
                  <span className="search-line-content">{match.content}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
