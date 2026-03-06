import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  type Snippet,
  generateSnippetId,
  getDefaultSnippets,
  loadSnippets,
  saveSnippets,
  createSnippet,
  updateSnippet,
  deleteSnippet,
  importSnippets,
  exportSnippets,
  searchSnippets,
  getSnippetsByCategory,
} from './snippets';

describe('Snippet Utilities', () => {
  // Mock localStorage
  const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
      getItem: (key: string) => store[key] || null,
      setItem: (key: string, value: string) => {
        store[key] = value;
      },
      removeItem: (key: string) => {
        delete store[key];
      },
      clear: () => {
        store = {};
      },
    };
  })();

  beforeEach(() => {
    Object.defineProperty(global, 'localStorage', {
      value: localStorageMock,
      writable: true,
    });
    localStorageMock.clear();
  });

  afterEach(() => {
    localStorageMock.clear();
  });

  describe('generateSnippetId', () => {
    it('generates unique IDs', () => {
      const id1 = generateSnippetId();
      const id2 = generateSnippetId();
      expect(id1).not.toBe(id2);
    });

    it('starts with "snippet_"', () => {
      const id = generateSnippetId();
      expect(id.startsWith('snippet_')).toBe(true);
    });
  });

  describe('getDefaultSnippets', () => {
    it('returns array of snippets', () => {
      const defaults = getDefaultSnippets();
      expect(Array.isArray(defaults)).toBe(true);
      expect(defaults.length).toBeGreaterThan(0);
    });

    it('includes common commands', () => {
      const defaults = getDefaultSnippets();
      const commands = defaults.map((s) => s.command);
      expect(commands).toContain('git status');
      expect(commands).toContain('npm install');
    });

    it('has valid structure', () => {
      const defaults = getDefaultSnippets();
      defaults.forEach((s) => {
        expect(s).toHaveProperty('id');
        expect(s).toHaveProperty('name');
        expect(s).toHaveProperty('command');
        expect(s).toHaveProperty('category');
        expect(s).toHaveProperty('createdAt');
        expect(s).toHaveProperty('updatedAt');
      });
    });
  });

  describe('loadSnippets', () => {
    it('returns default snippets when localStorage is empty', () => {
      const snippets = loadSnippets();
      expect(snippets.length).toBeGreaterThan(0);
      expect(snippets[0]?.command).toBeDefined();
    });

    it('loads snippets from localStorage', () => {
      const testSnippets: Snippet[] = [
        {
          id: 'test-1',
          name: 'Test',
          command: 'echo test',
          category: 'other',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ];
      localStorage.setItem('winston_snippets', JSON.stringify(testSnippets));

      const loaded = loadSnippets();
      expect(loaded).toEqual(testSnippets);
    });

    it('handles corrupted localStorage', () => {
      localStorage.setItem('winston_snippets', 'invalid json');

      const loaded = loadSnippets();
      expect(Array.isArray(loaded)).toBe(true);
      expect(loaded.length).toBeGreaterThan(0);
    });
  });

  describe('saveSnippets', () => {
    it('saves snippets to localStorage', () => {
      const testSnippets: Snippet[] = [
        {
          id: 'test-1',
          name: 'Test',
          command: 'echo test',
          category: 'other',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ];

      saveSnippets(testSnippets);

      const stored = localStorage.getItem('winston_snippets');
      expect(stored).toBeDefined();
      expect(JSON.parse(stored!)).toEqual(testSnippets);
    });

    it('limits to MAX_SNIPPETS', () => {
      const manySnippets = Array.from({ length: 150 }, (_, i) => ({
        id: `test-${i}`,
        name: `Test ${i}`,
        command: `echo ${i}`,
        category: 'other',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }));

      saveSnippets(manySnippets);

      const stored = JSON.parse(localStorage.getItem('winston_snippets') || '[]');
      expect(stored.length).toBeLessThanOrEqual(100);
    });
  });

  describe('createSnippet', () => {
    it('creates snippet with valid data', () => {
      const snippet = createSnippet('Test', 'echo test', 'other');

      expect(snippet.name).toBe('Test');
      expect(snippet.command).toBe('echo test');
      expect(snippet.category).toBe('other');
      expect(snippet.id).toBeDefined();
      expect(snippet.createdAt).toBeGreaterThan(0);
      expect(snippet.updatedAt).toBeGreaterThan(0);
    });
  });

  describe('updateSnippet', () => {
    it('updates snippet fields', () => {
      const original: Snippet = {
        id: 'test-1',
        name: 'Original',
        command: 'original command',
        category: 'other',
        createdAt: Date.now() - 1000,
        updatedAt: Date.now() - 1000,
      };

      const updated = updateSnippet(original, { name: 'Updated', command: 'new command' });

      expect(updated.name).toBe('Updated');
      expect(updated.command).toBe('new command');
      expect(updated.id).toBe(original.id);
      expect(updated.createdAt).toBe(original.createdAt);
      expect(updated.updatedAt).toBeGreaterThan(original.updatedAt);
    });
  });

  describe('deleteSnippet', () => {
    it('removes snippet by ID', () => {
      const snippets: Snippet[] = [
        {
          id: 'test-1',
          name: 'Test 1',
          command: 'echo 1',
          category: 'other',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        {
          id: 'test-2',
          name: 'Test 2',
          command: 'echo 2',
          category: 'other',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ];

      const remaining = deleteSnippet(snippets, 'test-1');

      expect(remaining.length).toBe(1);
      expect(remaining[0]?.id).toBe('test-2');
    });
  });

  describe('importSnippets', () => {
    it('imports valid JSON array', () => {
      const json = JSON.stringify([
        { name: 'Test 1', command: 'echo 1', category: 'other' },
        { name: 'Test 2', command: 'echo 2', category: 'git' },
      ]);

      const imported = importSnippets(json);

      expect(imported.length).toBe(2);
      expect(imported[0]?.name).toBe('Test 1');
      expect(imported[1]?.name).toBe('Test 2');
    });

    it('throws on invalid JSON', () => {
      expect(() => importSnippets('not json')).toThrow();
    });

    it('throws on non-array JSON', () => {
      expect(() => importSnippets('{"name": "test"}')).toThrow();
    });

    it('throws on invalid snippet structure', () => {
      const json = JSON.stringify([{ name: 'Test' }]); // missing command
      expect(() => importSnippets(json)).toThrow();
    });
  });

  describe('exportSnippets', () => {
    it('exports snippets as JSON', () => {
      const snippets: Snippet[] = [
        {
          id: 'test-1',
          name: 'Test',
          command: 'echo test',
          category: 'other',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ];

      const json = exportSnippets(snippets);
      const parsed = JSON.parse(json);

      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed[0]?.name).toBe('Test');
      expect(parsed[0]?.command).toBe('echo test');
      expect(parsed[0]?.category).toBe('other');
      // ID and timestamps should not be exported
      expect(parsed[0]?.id).toBeUndefined();
      expect(parsed[0]?.createdAt).toBeUndefined();
    });
  });

  describe('searchSnippets', () => {
    const testSnippets: Snippet[] = [
      {
        id: '1',
        name: 'Git Status',
        command: 'git status',
        category: 'git',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      {
        id: '2',
        name: 'NPM Install',
        command: 'npm install',
        category: 'npm',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      {
        id: '3',
        name: 'List Files',
        command: 'ls -la',
        category: 'system',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    it('returns all snippets when query is empty', () => {
      const results = searchSnippets(testSnippets, '');
      expect(results).toEqual(testSnippets);
    });

    it('searches by name', () => {
      const results = searchSnippets(testSnippets, 'git');
      expect(results.length).toBe(1);
      expect(results[0]?.name).toBe('Git Status');
    });

    it('searches by command', () => {
      const results = searchSnippets(testSnippets, 'npm');
      expect(results.length).toBe(1);
      expect(results[0]?.command).toBe('npm install');
    });

    it('is case-insensitive', () => {
      const results = searchSnippets(testSnippets, 'GIT');
      expect(results.length).toBe(1);
    });
  });

  describe('getSnippetsByCategory', () => {
    const testSnippets: Snippet[] = [
      {
        id: '1',
        name: 'Git Status',
        command: 'git status',
        category: 'git',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      {
        id: '2',
        name: 'Git Pull',
        command: 'git pull',
        category: 'git',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      {
        id: '3',
        name: 'NPM Install',
        command: 'npm install',
        category: 'npm',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    it('filters by category', () => {
      const gitSnippets = getSnippetsByCategory(testSnippets, 'git');
      expect(gitSnippets.length).toBe(2);
      expect(gitSnippets.every((s) => s.category === 'git')).toBe(true);
    });

    it('returns empty array when no matches', () => {
      const dockerSnippets = getSnippetsByCategory(testSnippets, 'docker');
      expect(dockerSnippets.length).toBe(0);
    });
  });
});
