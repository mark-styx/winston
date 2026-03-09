import { describe, expect, it } from 'vitest';
import { buildBridgeTmuxArgs } from './manager.js';

describe('buildBridgeTmuxArgs', () => {
  it('builds race-safe tmux args that auto-attach or create', () => {
    expect(buildBridgeTmuxArgs('w_abcd1234_term-1', 120, 40, '/bin/zsh')).toEqual([
      'new-session',
      '-A',
      '-D',
      '-s',
      'w_abcd1234_term-1',
      '-x',
      '120',
      '-y',
      '40',
      '/bin/zsh',
    ]);
  });
});
