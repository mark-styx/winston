import { describe, expect, it } from 'vitest';
import { findScrollbackMatches } from './terminalSearch';

describe('findScrollbackMatches', () => {
  const lines = ['Build started', 'build done', 'ERROR: failed', 'warn: retry in 5s'];

  it('matches case-insensitive plain text by default', () => {
    const result = findScrollbackMatches(lines, 'build');
    expect(result.invalidRegex).toBe(false);
    expect(result.matches).toEqual([0, 1]);
  });

  it('supports case-sensitive plain text search', () => {
    const result = findScrollbackMatches(lines, 'build', { caseSensitive: true });
    expect(result.invalidRegex).toBe(false);
    expect(result.matches).toEqual([1]);
  });

  it('supports regex mode', () => {
    const result = findScrollbackMatches(lines, '^warn:.*\\ds$', { regex: true });
    expect(result.invalidRegex).toBe(false);
    expect(result.matches).toEqual([3]);
  });

  it('returns invalidRegex when regex pattern is malformed', () => {
    const result = findScrollbackMatches(lines, '[unclosed', { regex: true });
    expect(result.invalidRegex).toBe(true);
    expect(result.matches).toEqual([]);
  });
});
