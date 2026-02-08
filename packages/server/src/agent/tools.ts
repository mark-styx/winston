import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ToolDefinition } from '../llm/provider.js';

export const agentToolDefinitions: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'execute_command',
      description: 'Execute a shell command and return stdout/stderr. Use for running scripts, installing packages, running tests, etc.',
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
          pattern: { type: 'string', description: 'Glob pattern for file names (e.g., "**/*.ts") or text to search for' },
          searchContent: { type: 'boolean', description: 'If true, search file contents instead of names' },
          directory: { type: 'string', description: 'Directory to search in (defaults to current directory)' },
        },
        required: ['pattern'],
      },
    },
  },
];

export function executeTool(name: string, args: Record<string, any>): string {
  try {
    switch (name) {
      case 'execute_command': {
        const result = execSync(args.command, {
          cwd: args.cwd || process.cwd(),
          encoding: 'utf-8',
          timeout: 30000,
          maxBuffer: 1024 * 1024,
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
        fs.writeFileSync(filePath, args.content, 'utf-8');
        return `File written: ${filePath}`;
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
          // Search file contents using grep
          try {
            const dir = args.directory || '.';
            const result = execSync(
              `grep -rl --include='*' "${args.pattern}" "${dir}" 2>/dev/null | head -20`,
              { encoding: 'utf-8', timeout: 10000 }
            );
            return result || 'No matches found';
          } catch {
            return 'No matches found';
          }
        } else {
          // Search file names using find
          try {
            const dir = args.directory || '.';
            const result = execSync(
              `find "${dir}" -name "${args.pattern}" -not -path "*/node_modules/*" -not -path "*/.git/*" 2>/dev/null | head -30`,
              { encoding: 'utf-8', timeout: 10000 }
            );
            return result || 'No matches found';
          } catch {
            return 'No matches found';
          }
        }
      }

      default:
        return `Unknown tool: ${name}`;
    }
  } catch (err: any) {
    return `Error: ${err.message || err}`;
  }
}
