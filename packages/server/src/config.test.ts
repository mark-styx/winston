import { describe, it, expect } from 'vitest';
import { deepMerge } from './config.js';

describe('deepMerge', () => {
  it('merges flat objects', () => {
    const result = deepMerge({ a: 1, b: 2 }, { b: 3, c: 4 });
    expect(result).toEqual({ a: 1, b: 3, c: 4 });
  });

  it('deep merges nested objects', () => {
    const result = deepMerge({ server: { port: 3000, host: '0.0.0.0' } }, { server: { port: 8080 } });
    expect(result).toEqual({ server: { port: 8080, host: '0.0.0.0' } });
  });

  it('does not mutate the target', () => {
    const target = { a: 1 };
    deepMerge(target, { a: 2 });
    expect(target).toEqual({ a: 1 });
  });

  it('replaces arrays instead of merging them', () => {
    const result = deepMerge({ items: [1, 2] }, { items: [3] });
    expect(result).toEqual({ items: [3] });
  });

  it('ignores undefined source values', () => {
    const result = deepMerge({ a: 1 }, { a: undefined, b: 2 });
    expect(result).toEqual({ a: 1, b: 2 });
  });

  it('handles multiple nesting levels', () => {
    const result = deepMerge({ a: { b: { c: 1, d: 2 } } }, { a: { b: { c: 3 } } });
    expect(result).toEqual({ a: { b: { c: 3, d: 2 } } });
  });

  it('returns copy when source is empty', () => {
    const target = { a: 1 };
    const result = deepMerge(target, {});
    expect(result).toEqual({ a: 1 });
    expect(result).not.toBe(target);
  });

  it('overwrites primitive with object', () => {
    const result = deepMerge({ a: 'string' }, { a: { nested: true } });
    expect(result).toEqual({ a: { nested: true } });
  });

  it('overwrites object with primitive', () => {
    const result = deepMerge({ a: { nested: true } }, { a: 'string' });
    expect(result).toEqual({ a: 'string' });
  });
});
