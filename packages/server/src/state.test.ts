import { describe, it, expect } from 'vitest';
import { projectKey } from './state.js';

describe('projectKey', () => {
  it('strips leading slash and replaces slashes with dashes', () => {
    expect(projectKey('/Users/mark/winston')).toBe('Users-mark-winston');
  });

  it('handles root path', () => {
    expect(projectKey('/')).toBe('');
  });

  it('handles path without leading slash', () => {
    expect(projectKey('foo/bar')).toBe('foo-bar');
  });

  it('handles single directory', () => {
    expect(projectKey('/project')).toBe('project');
  });

  it('handles deeply nested paths', () => {
    expect(projectKey('/a/b/c/d/e')).toBe('a-b-c-d-e');
  });
});
