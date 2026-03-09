import { describe, expect, it } from 'vitest';
import {
  createTaskRecipe,
  getTaskRecipeProjectKey,
  loadTaskRecipes,
  saveTaskRecipes,
  type TaskRecipe,
} from './taskRecipes';

function makeStorageMock(): Storage {
  const store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      Object.keys(store).forEach((key) => delete store[key]);
    },
    key: (index: number) => Object.keys(store)[index] ?? null,
    get length() {
      return Object.keys(store).length;
    },
  };
}

describe('taskRecipes', () => {
  it('uses stable default project key when project dir is missing', () => {
    expect(getTaskRecipeProjectKey()).toBe('__default__');
    expect(getTaskRecipeProjectKey('   ')).toBe('__default__');
  });

  it('loads defaults when no recipes are stored', () => {
    const storage = makeStorageMock();
    const recipes = loadTaskRecipes('/repo/a', storage);
    expect(recipes.length).toBeGreaterThanOrEqual(4);
    expect(recipes.some((r) => r.name === 'Build')).toBe(true);
  });

  it('persists recipes per project key', () => {
    const storage = makeStorageMock();
    const repoARecipes: TaskRecipe[] = [createTaskRecipe('CI Test', 'npm run test:ci', 'test')];
    const repoBRecipes: TaskRecipe[] = [createTaskRecipe('Release', 'npm run release', 'deploy')];

    saveTaskRecipes('/repo/a', repoARecipes, storage);
    saveTaskRecipes('/repo/b', repoBRecipes, storage);

    const loadedA = loadTaskRecipes('/repo/a', storage);
    const loadedB = loadTaskRecipes('/repo/b', storage);

    expect(loadedA).toHaveLength(1);
    expect(loadedA[0]?.command).toBe('npm run test:ci');
    expect(loadedB).toHaveLength(1);
    expect(loadedB[0]?.command).toBe('npm run release');
  });

  it('ignores invalid entries on save', () => {
    const storage = makeStorageMock();
    const dirty = [
      createTaskRecipe('Lint', 'npm run lint', 'lint'),
      { id: 'x', name: '', command: '', category: 'lint' as const },
    ] as TaskRecipe[];
    saveTaskRecipes('/repo/a', dirty, storage);
    const loaded = loadTaskRecipes('/repo/a', storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.name).toBe('Lint');
  });
});
