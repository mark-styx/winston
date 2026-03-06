import { describe, it, expect } from 'vitest';

// Test the command pattern matching logic directly
const LONG_RUNNING_PATTERNS = [
  { pattern: /^(npm run build|yarn build|pnpm build|make|cargo build|gradle build)/i, name: 'Building project' },
  { pattern: /^(npm test|yarn test|pnpm test|pytest|cargo test)/i, name: 'Running tests' },
  { pattern: /^(npm run dev|yarn dev|pnpm dev|npm start|yarn start)/i, name: 'Starting dev server' },
  { pattern: /^(npm run|yarn run|pnpm run)/i, name: 'Running script' },
  { pattern: /^(npm install|npm i|yarn install|pnpm install)/i, name: 'Installing dependencies' },
  { pattern: /^yarn$/i, name: 'Installing dependencies' },
  { pattern: /^(pip install|poetry install)/i, name: 'Installing Python dependencies' },
  { pattern: /^(docker build|docker compose up)/i, name: 'Running Docker' },
  { pattern: /^(git clone|git fetch|git pull)/i, name: 'Git operation' },
];

function detectTask(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) return null;

  for (const { pattern, name } of LONG_RUNNING_PATTERNS) {
    if (pattern.test(trimmed)) {
      return name;
    }
  }
  return null;
}

describe('Terminal - Phase 3.1: Task Detection Logic', () => {
  it('detects npm install as Installing dependencies', () => {
    expect(detectTask('npm install')).toBe('Installing dependencies');
    expect(detectTask('npm i')).toBe('Installing dependencies');
    expect(detectTask('npm install --verbose')).toBe('Installing dependencies');
  });

  it('detects yarn as Installing dependencies', () => {
    expect(detectTask('yarn')).toBe('Installing dependencies');
    expect(detectTask('yarn install')).toBe('Installing dependencies');
  });

  it('detects npm run build as Building project', () => {
    expect(detectTask('npm run build')).toBe('Building project');
    expect(detectTask('yarn build')).toBe('Building project');
    expect(detectTask('cargo build')).toBe('Building project');
    expect(detectTask('make')).toBe('Building project');
  });

  it('detects npm test as Running tests', () => {
    expect(detectTask('npm test')).toBe('Running tests');
    expect(detectTask('yarn test')).toBe('Running tests');
    expect(detectTask('pytest')).toBe('Running tests');
    expect(detectTask('cargo test')).toBe('Running tests');
  });

  it('detects dev server commands', () => {
    expect(detectTask('npm run dev')).toBe('Starting dev server');
    expect(detectTask('yarn dev')).toBe('Starting dev server');
    expect(detectTask('npm start')).toBe('Starting dev server');
  });

  it('detects Python dependency installation', () => {
    expect(detectTask('pip install')).toBe('Installing Python dependencies');
    expect(detectTask('poetry install')).toBe('Installing Python dependencies');
  });

  it('detects Docker commands', () => {
    expect(detectTask('docker build .')).toBe('Running Docker');
    expect(detectTask('docker compose up')).toBe('Running Docker');
  });

  it('detects git operations', () => {
    expect(detectTask('git clone https://github.com/user/repo')).toBe('Git operation');
    expect(detectTask('git fetch')).toBe('Git operation');
    expect(detectTask('git pull')).toBe('Git operation');
  });

  it('detects generic npm/yarn/pnpm run scripts', () => {
    expect(detectTask('npm run lint')).toBe('Running script');
    expect(detectTask('yarn run test:e2e')).toBe('Running script');
    expect(detectTask('pnpm run deploy')).toBe('Running script');
  });

  it('does not detect short commands', () => {
    expect(detectTask('ls')).toBe(null);
    expect(detectTask('pwd')).toBe(null);
    expect(detectTask('echo hello')).toBe(null);
    expect(detectTask('cat file.txt')).toBe(null);
  });

  it('handles whitespace and trimming', () => {
    expect(detectTask('  npm install  ')).toBe('Installing dependencies');
    expect(detectTask('\tyarn\t')).toBe('Installing dependencies');
  });

  it('handles empty strings', () => {
    expect(detectTask('')).toBe(null);
    expect(detectTask('   ')).toBe(null);
  });
});
