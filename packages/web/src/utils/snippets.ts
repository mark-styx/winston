/**
 * Phase 3.5: Snippet Library
 *
 * Store and manage reusable terminal command snippets.
 */

export interface Snippet {
  id: string;
  name: string;
  command: string;
  category: string;
  createdAt: number;
  updatedAt: number;
}

export interface SnippetCategory {
  id: string;
  name: string;
  color: string;
}

export const DEFAULT_CATEGORIES: SnippetCategory[] = [
  { id: 'git', name: 'Git', color: '#f97316' },
  { id: 'npm', name: 'NPM', color: '#ef4444' },
  { id: 'docker', name: 'Docker', color: '#3b82f6' },
  { id: 'system', name: 'System', color: '#10b981' },
  { id: 'other', name: 'Other', color: '#6b7280' },
];

const STORAGE_KEY = 'winston_snippets';
const MAX_SNIPPETS = 100;

/**
 * Generate a unique snippet ID
 */
export function generateSnippetId(): string {
  return `snippet_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Get default snippets for first-time users
 */
export function getDefaultSnippets(): Snippet[] {
  return [
    {
      id: generateSnippetId(),
      name: 'Git Status',
      command: 'git status',
      category: 'git',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    {
      id: generateSnippetId(),
      name: 'Git Pull',
      command: 'git pull',
      category: 'git',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    {
      id: generateSnippetId(),
      name: 'NPM Install',
      command: 'npm install',
      category: 'npm',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    {
      id: generateSnippetId(),
      name: 'NPM Test',
      command: 'npm test',
      category: 'npm',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    {
      id: generateSnippetId(),
      name: 'Docker PS',
      command: 'docker ps',
      category: 'docker',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    {
      id: generateSnippetId(),
      name: 'List Files',
      command: 'ls -la',
      category: 'system',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  ];
}

/**
 * Load snippets from localStorage
 */
export function loadSnippets(): Snippet[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      // First time user - initialize with defaults
      const defaults = getDefaultSnippets();
      saveSnippets(defaults);
      return defaults;
    }
    const snippets: Snippet[] = JSON.parse(stored);
    return snippets.slice(0, MAX_SNIPPETS);
  } catch (error) {
    console.error('Failed to load snippets:', error);
    return getDefaultSnippets();
  }
}

/**
 * Save snippets to localStorage
 */
export function saveSnippets(snippets: Snippet[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snippets.slice(0, MAX_SNIPPETS)));
  } catch (error) {
    console.error('Failed to save snippets:', error);
  }
}

/**
 * Create a new snippet
 */
export function createSnippet(name: string, command: string, category: string): Snippet {
  const now = Date.now();
  return {
    id: generateSnippetId(),
    name,
    command,
    category,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Update an existing snippet
 */
export function updateSnippet(snippet: Snippet, updates: Partial<Omit<Snippet, 'id' | 'createdAt'>>): Snippet {
  return {
    ...snippet,
    ...updates,
    updatedAt: Date.now(),
  };
}

/**
 * Delete a snippet by ID
 */
export function deleteSnippet(snippets: Snippet[], id: string): Snippet[] {
  return snippets.filter((s) => s.id !== id);
}

/**
 * Import snippets from JSON string
 */
export function importSnippets(json: string): Snippet[] {
  try {
    const data = JSON.parse(json);
    if (!Array.isArray(data)) {
      throw new Error('Invalid format: expected array');
    }
    // Validate each snippet
    const snippets: Snippet[] = data.map((item: unknown) => {
      if (typeof item === 'object' && item !== null && 'name' in item && 'command' in item && 'category' in item) {
        const obj = item as Record<string, unknown>;
        return {
          id: generateSnippetId(),
          name: String(obj.name),
          command: String(obj.command),
          category: String(obj.category),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
      }
      throw new Error('Invalid snippet format');
    });
    return snippets;
  } catch (error) {
    console.error('Failed to import snippets:', error);
    throw error;
  }
}

/**
 * Export snippets to JSON string
 */
export function exportSnippets(snippets: Snippet[]): string {
  return JSON.stringify(
    snippets.map((s) => ({
      name: s.name,
      command: s.command,
      category: s.category,
    })),
    null,
    2,
  );
}

/**
 * Search snippets by query (fuzzy match on name and command)
 */
export function searchSnippets(snippets: Snippet[], query: string): Snippet[] {
  if (!query.trim()) return snippets;

  const lowerQuery = query.toLowerCase();
  return snippets.filter(
    (s) => s.name.toLowerCase().includes(lowerQuery) || s.command.toLowerCase().includes(lowerQuery),
  );
}

/**
 * Get snippets by category
 */
export function getSnippetsByCategory(snippets: Snippet[], categoryId: string): Snippet[] {
  return snippets.filter((s) => s.category === categoryId);
}
