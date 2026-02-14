import { describe, it, expect } from 'vitest';
import { executeTool } from './tools.js';

describe('executeTool – command allowlist enforcement', () => {
  const allowed = ['git', 'npm', 'ls'];

  // --- allowed commands pass ---
  it('permits a command whose binary is in the allowlist', () => {
    const out = executeTool('execute_command', { command: 'ls -la' }, allowed);
    // ls should succeed (may return file list or "(no output)")
    expect(out).not.toMatch(/^Error:/);
  });

  it('permits git when it is in the allowlist', () => {
    const out = executeTool('execute_command', { command: 'git --version' }, allowed);
    expect(out).not.toMatch(/^Error:/);
  });

  // --- disallowed binaries blocked ---
  it('blocks a command whose binary is not in the allowlist', () => {
    const out = executeTool('execute_command', { command: 'rm -rf /' }, allowed);
    expect(out).toBe("Error: command 'rm' is not in the allowed commands list");
  });

  it('blocks curl when not in allowlist', () => {
    const out = executeTool('execute_command', { command: 'curl https://example.com' }, allowed);
    expect(out).toBe("Error: command 'curl' is not in the allowed commands list");
  });

  // --- shell metacharacters rejected ---
  it('rejects semicolons', () => {
    const out = executeTool('execute_command', { command: 'ls; rm -rf /' }, allowed);
    expect(out).toBe('Error: shell metacharacters are not allowed when command allowlist is active');
  });

  it('rejects pipes', () => {
    const out = executeTool('execute_command', { command: 'ls | cat' }, allowed);
    expect(out).toBe('Error: shell metacharacters are not allowed when command allowlist is active');
  });

  it('rejects backticks', () => {
    const out = executeTool('execute_command', { command: 'ls `whoami`' }, allowed);
    expect(out).toBe('Error: shell metacharacters are not allowed when command allowlist is active');
  });

  it('rejects $() subshells', () => {
    const out = executeTool('execute_command', { command: 'ls $(whoami)' }, allowed);
    expect(out).toBe('Error: shell metacharacters are not allowed when command allowlist is active');
  });

  it('rejects ampersands', () => {
    const out = executeTool('execute_command', { command: 'ls && rm -rf /' }, allowed);
    expect(out).toBe('Error: shell metacharacters are not allowed when command allowlist is active');
  });

  it('rejects single quotes', () => {
    const out = executeTool('execute_command', { command: "ls 'foo'" }, allowed);
    expect(out).toBe('Error: shell metacharacters are not allowed when command allowlist is active');
  });

  it('rejects double quotes', () => {
    const out = executeTool('execute_command', { command: 'ls "foo"' }, allowed);
    expect(out).toBe('Error: shell metacharacters are not allowed when command allowlist is active');
  });

  it('rejects backslashes', () => {
    const out = executeTool('execute_command', { command: 'ls \\n' }, allowed);
    expect(out).toBe('Error: shell metacharacters are not allowed when command allowlist is active');
  });

  // --- absolute/relative path binaries ---
  it('extracts basename from absolute path binaries', () => {
    const out = executeTool('execute_command', { command: '/usr/bin/rm -rf /' }, allowed);
    expect(out).toBe("Error: command 'rm' is not in the allowed commands list");
  });

  it('allows absolute path when basename is in allowlist', () => {
    const out = executeTool('execute_command', { command: '/usr/bin/git --version' }, allowed);
    expect(out).not.toMatch(/^Error:/);
  });

  // --- wildcard allowlist ---
  it('allows any command when allowlist is ["*"]', () => {
    const out = executeTool('execute_command', { command: 'echo hello' }, ['*']);
    expect(out).not.toMatch(/^Error:/);
  });

  // --- default allowlist parameter ---
  it('defaults to wildcard allowlist when parameter is omitted', () => {
    const out = executeTool('execute_command', { command: 'echo hello' });
    expect(out).not.toMatch(/^Error:/);
  });

  // --- whitespace handling ---
  it('handles leading whitespace in commands', () => {
    const out = executeTool('execute_command', { command: '  rm -rf /' }, allowed);
    expect(out).toBe("Error: command 'rm' is not in the allowed commands list");
  });
});

describe('executeTool – search_files', () => {
  // --- content search (grep) ---
  it('returns "No matches found" when grep finds no matches', () => {
    // Use src/ws to avoid matching this test file's own content
    const out = executeTool('search_files', {
      pattern: 'xQ9zW4kL7mN2pR5',
      searchContent: true,
      directory: 'src/ws',
    });
    expect(out).toBe('No matches found');
  });

  it('returns matching files for a content search', () => {
    // Search for a string we know exists in this test file
    const out = executeTool('search_files', {
      pattern: 'executeTool',
      searchContent: true,
      directory: 'src/agent',
    });
    expect(out).toContain('tools.test');
  });

  it('returns an error when grep targets a non-existent directory', () => {
    const out = executeTool('search_files', {
      pattern: 'anything',
      searchContent: true,
      directory: '/non_existent_dir_xyz',
    });
    expect(out).toMatch(/^Error searching file contents:/);
  });

  // --- filename search (find) ---
  it('returns matching filenames for a name search', () => {
    const out = executeTool('search_files', {
      pattern: 'tools.test.ts',
      searchContent: false,
      directory: 'src',
    });
    expect(out).toContain('tools.test.ts');
  });

  it('returns "No matches found" when find matches nothing', () => {
    const out = executeTool('search_files', {
      pattern: 'zzz_no_such_file_zzz.xyz',
      searchContent: false,
      directory: 'src',
    });
    expect(out).toBe('No matches found');
  });

  it('returns an error when find targets a non-existent directory', () => {
    const out = executeTool('search_files', {
      pattern: '*.ts',
      searchContent: false,
      directory: '/non_existent_dir_xyz',
    });
    expect(out).toMatch(/^Error searching file names:/);
  });
});
