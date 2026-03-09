export type TaskRecipeCategory = 'build' | 'test' | 'lint' | 'deploy' | 'custom';

export interface TaskRecipe {
  id: string;
  name: string;
  command: string;
  category: TaskRecipeCategory;
  lastUsed?: number;
}

const TASK_RECIPES_KEY = 'winston-task-recipes-v1';
const DEFAULT_PROJECT_KEY = '__default__';

function toId(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function recipeId(name: string, command: string): string {
  const base = toId(name) || toId(command) || 'task';
  return `recipe-${base}`;
}

export function getTaskRecipeProjectKey(projectDir?: string): string {
  const normalized = (projectDir || '').trim();
  return normalized || DEFAULT_PROJECT_KEY;
}

export function getDefaultTaskRecipes(): TaskRecipe[] {
  return [
    { id: recipeId('Build', 'npm run build'), name: 'Build', command: 'npm run build', category: 'build' },
    { id: recipeId('Test', 'npm test'), name: 'Test', command: 'npm test', category: 'test' },
    { id: recipeId('Lint', 'npm run lint'), name: 'Lint', command: 'npm run lint', category: 'lint' },
    { id: recipeId('Deploy', 'npm run deploy'), name: 'Deploy', command: 'npm run deploy', category: 'deploy' },
  ];
}

function isValidCategory(value: unknown): value is TaskRecipeCategory {
  return value === 'build' || value === 'test' || value === 'lint' || value === 'deploy' || value === 'custom';
}

function sanitizeRecipe(value: unknown): TaskRecipe | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<TaskRecipe>;
  const name = (candidate.name || '').trim();
  const command = (candidate.command || '').trim();
  const category = candidate.category;
  if (!name || !command || !isValidCategory(category)) return null;
  return {
    id: typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id : recipeId(name, command),
    name,
    command,
    category,
    lastUsed: typeof candidate.lastUsed === 'number' ? candidate.lastUsed : undefined,
  };
}

function toStoreMap(storage: Storage): Record<string, TaskRecipe[]> {
  try {
    const raw = storage.getItem(TASK_RECIPES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, TaskRecipe[]> = {};
    for (const [projectKey, recipes] of Object.entries(parsed)) {
      if (!Array.isArray(recipes)) continue;
      const sanitized = recipes.map(sanitizeRecipe).filter((r): r is TaskRecipe => !!r);
      if (sanitized.length > 0) result[projectKey] = sanitized;
    }
    return result;
  } catch {
    return {};
  }
}

function saveStoreMap(storage: Storage, value: Record<string, TaskRecipe[]>): void {
  storage.setItem(TASK_RECIPES_KEY, JSON.stringify(value));
}

export function loadTaskRecipes(projectDir?: string, storage: Storage = localStorage): TaskRecipe[] {
  const store = toStoreMap(storage);
  const projectKey = getTaskRecipeProjectKey(projectDir);
  const saved = store[projectKey];
  if (saved && saved.length > 0) return saved;
  return getDefaultTaskRecipes();
}

export function saveTaskRecipes(
  projectDir: string | undefined,
  recipes: TaskRecipe[],
  storage: Storage = localStorage,
): void {
  const projectKey = getTaskRecipeProjectKey(projectDir);
  const cleaned = recipes.map(sanitizeRecipe).filter((r): r is TaskRecipe => !!r);
  const store = toStoreMap(storage);
  store[projectKey] = cleaned;
  saveStoreMap(storage, store);
}

export function createTaskRecipe(name: string, command: string, category: TaskRecipeCategory): TaskRecipe {
  const cleanName = name.trim();
  const cleanCommand = command.trim();
  return {
    id: recipeId(cleanName, cleanCommand),
    name: cleanName,
    command: cleanCommand,
    category,
  };
}
