import { useState, useMemo } from 'react';
import type { Snippet, SnippetCategory } from '../utils/snippets';
import {
  loadSnippets,
  saveSnippets,
  deleteSnippet,
  searchSnippets,
  DEFAULT_CATEGORIES,
  exportSnippets,
  importSnippets,
} from '../utils/snippets';

interface SnippetLibraryProps {
  open: boolean;
  onClose: () => void;
  onInsert: (command: string) => void;
}

export default function SnippetLibrary({ open, onClose, onInsert }: SnippetLibraryProps) {
  // Key the content by open state to reset when modal opens
  if (!open) return null;

  return <SnippetLibraryContent key="open" onClose={onClose} onInsert={onInsert} />;
}

function SnippetLibraryContent({ onClose, onInsert }: Omit<SnippetLibraryProps, 'open'>) {
  const [snippets, setSnippets] = useState<Snippet[]>(() => loadSnippets());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [editingSnippet, setEditingSnippet] = useState<Snippet | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [importExportMode, setImportExportMode] = useState<'none' | 'import' | 'export'>('none');

  // Filter snippets by search and category
  const filteredSnippets = useMemo(() => {
    let result = snippets;
    if (selectedCategory) {
      result = result.filter((s) => s.category === selectedCategory);
    }
    if (searchQuery.trim()) {
      result = searchSnippets(result, searchQuery);
    }
    return result;
  }, [snippets, selectedCategory, searchQuery]);

  // Group snippets by category
  const snippetsByCategory = useMemo(() => {
    const grouped = new Map<string, Snippet[]>();
    filteredSnippets.forEach((s) => {
      const existing = grouped.get(s.category) || [];
      grouped.set(s.category, [...existing, s]);
    });
    return grouped;
  }, [filteredSnippets]);

  const handleInsert = (command: string) => {
    onInsert(command);
    onClose();
  };

  const handleDelete = (id: string) => {
    if (confirm('Delete this snippet?')) {
      const updated = deleteSnippet(snippets, id);
      setSnippets(updated);
      saveSnippets(updated);
    }
  };

  const handleSaveSnippet = (snippet: Snippet) => {
    let updated: Snippet[];
    if (editingSnippet) {
      // Update existing
      updated = snippets.map((s) => (s.id === editingSnippet.id ? snippet : s));
    } else {
      // Create new
      updated = [...snippets, snippet];
    }
    setSnippets(updated);
    saveSnippets(updated);
    setEditingSnippet(null);
    setIsCreating(false);
  };

  const handleExport = () => {
    const json = exportSnippets(snippets);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'winston-snippets.json';
    a.click();
    URL.revokeObjectURL(url);
    setImportExportMode('none');
  };

  const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const json = e.target?.result as string;
        const imported = importSnippets(json);
        const updated = [...snippets, ...imported].slice(0, 100);
        setSnippets(updated);
        saveSnippets(updated);
        alert(`Imported ${imported.length} snippets`);
        setImportExportMode('none');
      } catch (error) {
        alert(`Failed to import: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  if (!open) return null;

  return (
    <div className="snippet-library-overlay" onClick={onClose}>
      <div className="snippet-library" onClick={(e) => e.stopPropagation()}>
        <div className="snippet-library-header">
          <h2 className="snippet-library-title">Snippet Library</h2>
          <button className="snippet-library-close" onClick={onClose}>
            ×
          </button>
        </div>

        {isCreating || editingSnippet ? (
          <SnippetEditor
            snippet={editingSnippet}
            categories={DEFAULT_CATEGORIES}
            onSave={handleSaveSnippet}
            onCancel={() => {
              setEditingSnippet(null);
              setIsCreating(false);
            }}
          />
        ) : importExportMode === 'export' ? (
          <div className="snippet-import-export">
            <p>Export {snippets.length} snippets as JSON file</p>
            <div className="snippet-import-export-actions">
              <button className="snippet-btn" onClick={handleExport}>
                Download
              </button>
              <button className="snippet-btn snippet-btn-secondary" onClick={() => setImportExportMode('none')}>
                Cancel
              </button>
            </div>
          </div>
        ) : importExportMode === 'import' ? (
          <div className="snippet-import-export">
            <p>Import snippets from JSON file</p>
            <input type="file" accept=".json" onChange={handleImport} />
            <button className="snippet-btn-secondary" onClick={() => setImportExportMode('none')}>
              Cancel
            </button>
          </div>
        ) : (
          <>
            <div className="snippet-library-toolbar">
              <input
                type="text"
                className="snippet-search"
                placeholder="Search snippets..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button className="snippet-btn" onClick={() => setIsCreating(true)}>
                + New
              </button>
              <button className="snippet-btn snippet-btn-secondary" onClick={() => setImportExportMode('import')}>
                Import
              </button>
              <button className="snippet-btn snippet-btn-secondary" onClick={() => setImportExportMode('export')}>
                Export
              </button>
            </div>

            <div className="snippet-library-content">
              <div className="snippet-categories">
                <button
                  className={`snippet-category ${selectedCategory === null ? 'active' : ''}`}
                  onClick={() => setSelectedCategory(null)}
                >
                  All ({snippets.length})
                </button>
                {DEFAULT_CATEGORIES.map((cat) => {
                  const count = snippets.filter((s) => s.category === cat.id).length;
                  return (
                    <button
                      key={cat.id}
                      className={`snippet-category ${selectedCategory === cat.id ? 'active' : ''}`}
                      onClick={() => setSelectedCategory(cat.id)}
                    >
                      {cat.name} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="snippet-list">
                {filteredSnippets.length === 0 ? (
                  <div className="snippet-empty">No snippets found</div>
                ) : (
                  Array.from(snippetsByCategory.entries()).map(([categoryId, categorySnippets]) => {
                    const category = DEFAULT_CATEGORIES.find((c) => c.id === categoryId);
                    return (
                      <div key={categoryId} className="snippet-category-group">
                        {!selectedCategory && (
                          <div className="snippet-category-header">
                            <span className="snippet-category-dot" style={{ backgroundColor: category?.color }} />
                            {category?.name || categoryId}
                          </div>
                        )}
                        {categorySnippets.map((snippet) => (
                          <div key={snippet.id} className="snippet-item">
                            <div className="snippet-item-content" onClick={() => handleInsert(snippet.command)}>
                              <div className="snippet-item-name">{snippet.name}</div>
                              <div className="snippet-item-command">{snippet.command}</div>
                            </div>
                            <div className="snippet-item-actions">
                              <button
                                className="snippet-item-btn"
                                onClick={() => setEditingSnippet(snippet)}
                                title="Edit"
                              >
                                ✏️
                              </button>
                              <button
                                className="snippet-item-btn"
                                onClick={() => handleDelete(snippet.id)}
                                title="Delete"
                              >
                                🗑️
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Snippet Editor Component
function SnippetEditor({
  snippet,
  categories,
  onSave,
  onCancel,
}: {
  snippet: Snippet | null;
  categories: SnippetCategory[];
  onSave: (snippet: Snippet) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(snippet?.name || '');
  const [command, setCommand] = useState(snippet?.command || '');
  const [category, setCategory] = useState(snippet?.category || 'other');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !command.trim()) return;

    const now = Date.now();
    const updatedSnippet: Snippet = {
      id: snippet?.id || `snippet_${now}_${Math.random().toString(36).substr(2, 9)}`,
      name: name.trim(),
      command: command.trim(),
      category,
      createdAt: snippet?.createdAt || now,
      updatedAt: now,
    };
    onSave(updatedSnippet);
  };

  return (
    <form className="snippet-editor" onSubmit={handleSubmit}>
      <div className="snippet-editor-field">
        <label>Name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Git Status"
          required
          autoFocus
        />
      </div>

      <div className="snippet-editor-field">
        <label>Command</label>
        <textarea
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder="git status"
          rows={3}
          required
        />
      </div>

      <div className="snippet-editor-field">
        <label>Category</label>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
      </div>

      <div className="snippet-editor-actions">
        <button type="button" className="snippet-btn snippet-btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="snippet-btn">
          {snippet ? 'Update' : 'Create'}
        </button>
      </div>
    </form>
  );
}
