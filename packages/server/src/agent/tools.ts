import { execSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ToolDefinition } from '../llm/provider.js';

const COMMAND_TIMEOUT_MS = 30000;
const COMMAND_MAX_BUFFER = 1024 * 1024;
const SEARCH_TIMEOUT_MS = 10000;
const SEARCH_MAX_BUFFER = 1024 * 1024;
const SEARCH_MAX_RESULTS = 20;
const FIND_MAX_RESULTS = 30;

export const agentToolDefinitions: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'execute_command',
      description:
        'Execute a shell command and return stdout/stderr. Use for running scripts, installing packages, running tests, etc.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'The shell command to execute' },
          cwd: { type: 'string', description: 'Working directory (optional, defaults to current directory)' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read the contents of a file',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute or relative path to the file' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Write content to a file, creating it if it does not exist',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute or relative path to the file' },
          content: { type: 'string', description: 'The content to write to the file' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_directory',
      description: 'List files and directories in a given path',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory path to list (defaults to current directory)' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_files',
      description: 'Search for files matching a pattern or containing specific text',
      parameters: {
        type: 'object',
        properties: {
          pattern: {
            type: 'string',
            description: 'Glob pattern for file names (e.g., "**/*.ts") or text to search for',
          },
          searchContent: { type: 'boolean', description: 'If true, search file contents instead of names' },
          directory: { type: 'string', description: 'Directory to search in (defaults to current directory)' },
        },
        required: ['pattern'],
      },
    },
  },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- args are parsed from JSON with dynamic shape
export function executeTool(name: string, args: Record<string, any>, allowedCommands: string[] = ['*']): string {
  try {
    switch (name) {
      case 'execute_command': {
        // Enforce command allowlist
        if (!allowedCommands.includes('*')) {
          const cmd = args.command.trim();
          // Reject shell metacharacters that could chain additional commands.
          // This also prevents bypassing the shell-wrapper check below via
          // creative quoting (e.g. bash -c '"rm -rf /"'), since quotes are
          // rejected before we ever reach the wrapper inspection.
          //
          // Limitation: this blocks quotes and backslashes, which prevents
          // legitimate uses like `git log --format="%s"`. This is a deliberate
          // trade-off — allowing quotes would open escape-based bypasses that
          // are hard to validate safely. If you need such commands, either use
          // wildcard ('*') mode or invoke the binary directly without quoting.
          if (/[;&|`$(){}'"\\]/.test(cmd)) {
            return `Error: shell metacharacters are not allowed when command allowlist is active`;
          }
          const tokens = cmd.split(/\s+/);
          const binary = path.basename(tokens[0]);
          if (!allowedCommands.includes(binary)) {
            return `Error: command '${binary}' is not in the allowed commands list`;
          }
          // Block shell wrappers attempting to run disallowed commands.
          // The metacharacter gate above already prevents compound shell
          // expressions, so tokens[flagIdx + 1] is always a single word.
          const shellWrappers = ['bash', 'sh', 'zsh', 'dash', 'fish'];
          if (shellWrappers.includes(binary)) {
            const flagIdx = tokens.indexOf('-c');
            if (flagIdx !== -1 && flagIdx + 1 < tokens.length) {
              const innerBinary = path.basename(tokens[flagIdx + 1]);
              if (!allowedCommands.includes(innerBinary)) {
                return `Error: command '${innerBinary}' (via ${binary} -c) is not in the allowed commands list`;
              }
            }
          }
        }
        // Note: execSync (shell mode) is intentional here. When allowlist is '*'
        // (unrestricted), users need shell features like pipes, redirects, and
        // globbing. When the allowlist is active, the metacharacter check above
        // neutralises shell injection, so shell mode is safe in both cases.
        const result = execSync(args.command, {
          cwd: args.cwd || process.cwd(),
          encoding: 'utf-8',
          timeout: COMMAND_TIMEOUT_MS,
          maxBuffer: COMMAND_MAX_BUFFER,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        return result || '(no output)';
      }

      case 'read_file': {
        const filePath = path.resolve(args.path);
        return fs.readFileSync(filePath, 'utf-8');
      }

      case 'write_file': {
        const filePath = path.resolve(args.path);
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        let oldContent = '';
        try {
          oldContent = fs.readFileSync(filePath, 'utf-8');
        } catch {
          // New file — no old content
        }
        fs.writeFileSync(filePath, args.content, 'utf-8');
        return JSON.stringify({ success: true, path: filePath, oldContent, newContent: args.content });
      }

      case 'list_directory': {
        const dirPath = path.resolve(args.path || '.');
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        return entries
          .filter((e) => !e.name.startsWith('.'))
          .map((e) => `${e.isDirectory() ? '[DIR]' : '[FILE]'} ${e.name}`)
          .join('\n');
      }

      case 'search_files': {
        if (args.searchContent) {
          // Search file contents using grep — use execFileSync to avoid shell injection
          try {
            const dir = args.directory || '.';
            const result = execFileSync('grep', ['-rl', '--', args.pattern, dir], {
              encoding: 'utf-8',
              timeout: SEARCH_TIMEOUT_MS,
              maxBuffer: SEARCH_MAX_BUFFER,
            });
            const lines = result.trim().split('\n').filter(Boolean).slice(0, SEARCH_MAX_RESULTS);
            return lines.join('\n') || 'No matches found';
          } catch (err: unknown) {
            // grep exits with code 1 for "no matches" — only suppress that case
            if (err && typeof err === 'object' && 'status' in err && err.status === 1) return 'No matches found';
            return `Error searching file contents: ${err instanceof Error ? err.message : String(err)}`;
          }
        } else {
          // Search file names using find — use execFileSync to avoid shell injection
          try {
            const dir = args.directory || '.';
            const result = execFileSync(
              'find',
              [dir, '-name', args.pattern, '-not', '-path', '*/node_modules/*', '-not', '-path', '*/.git/*'],
              { encoding: 'utf-8', timeout: SEARCH_TIMEOUT_MS, maxBuffer: SEARCH_MAX_BUFFER },
            );
            const lines = result.trim().split('\n').filter(Boolean).slice(0, FIND_MAX_RESULTS);
            return lines.join('\n') || 'No matches found';
          } catch (err: unknown) {
            // find exits with 0 even when no files match — a non-zero exit
            // likely indicates a real error (missing binary, bad path, etc.)
            return `Error searching file names: ${err instanceof Error ? err.message : String(err)}`;
          }
        }
      }

      default:
        return `Unknown tool: ${name}`;
    }
  } catch (err: unknown) {
    return `Error: ${err instanceof Error ? err.message : String(err)}`;
  }
}
