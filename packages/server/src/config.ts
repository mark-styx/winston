import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface WinstonConfig {
  server: {
    port: number;
    host: string;
    authToken?: string;
  };
  llm: {
    baseUrl: string;
    apiKey: string;
    model: string;
    systemPrompt: string;
    providers: Array<{
      id: string;
      name: string;
      baseUrl: string;
      apiKey: string;
      model: string;
    }>;
  };
  agent: {
    maxIterations: number;
    allowedCommands: string[];
  };
  terminal: {
    shell: string;
    cwd: string;
  };
  project: {
    directory: string;
  };
  cli: {
    claudePath: string;
    cursorPath: string;
  };
  chat: {
    maxMessages: number;
    maxDisplayItems: number;
    archiveThreshold: number;
    compressionEnabled: boolean;
    archiveDirectory: string;
  };
  editor: {
    formatOnSave: boolean;
    historyEnabled: boolean;
    historyMaxSnapshots: number;
  };
  sentinel: {
    enabled: boolean;
    chesterGatewayUrl: string;
    pollIntervalMs: number;
    /** Additional node URLs to probe when current Chester becomes unreachable. */
    fallbackUrls: string[];
    requestTriageRefinement?: {
      mode: 'off' | 'manual' | 'background';
    };
  };
  quickCommands: Array<{ name: string; cmd: string }>;
}

const defaults: WinstonConfig = {
  server: {
    port: 3000,
    host: '0.0.0.0',
    authToken: '',
  },
  llm: {
    baseUrl: 'http://localhost:11434/v1',
    apiKey: '',
    model: 'llama3.2',
    systemPrompt: 'You are a helpful coding assistant.',
    providers: [
      {
        id: 'glm-5',
        name: 'GLM-5',
        baseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4',
        apiKey: '',
        model: 'glm-5',
      },
    ],
  },
  agent: {
    maxIterations: 10,
    allowedCommands: ['*'],
  },
  terminal: {
    shell: process.env.SHELL || '/bin/zsh',
    cwd: os.homedir(),
  },
  project: {
    directory: process.cwd(),
  },
  cli: {
    claudePath: '',
    cursorPath: '',
  },
  chat: {
    maxMessages: 500,
    maxDisplayItems: 500,
    archiveThreshold: 1000,
    compressionEnabled: true,
    archiveDirectory: path.join(os.homedir(), '.winston', 'archives'),
  },
  editor: {
    formatOnSave: false,
    historyEnabled: true,
    historyMaxSnapshots: 20,
  },
  sentinel: {
    enabled: false,
    chesterGatewayUrl: 'http://localhost:50053',
    pollIntervalMs: 5000,
    fallbackUrls: [],
    requestTriageRefinement: {
      mode: 'off',
    },
  },
  quickCommands: [],
};

export function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...target };
  for (const key of Object.keys(source)) {
    const sourceVal = source[key];
    const targetVal = target[key];
    if (
      sourceVal &&
      typeof sourceVal === 'object' &&
      !Array.isArray(sourceVal) &&
      targetVal &&
      typeof targetVal === 'object'
    ) {
      result[key] = deepMerge(targetVal as Record<string, unknown>, sourceVal as Record<string, unknown>);
    } else if (sourceVal !== undefined) {
      result[key] = sourceVal;
    }
  }
  return result;
}

export function loadConfig(): WinstonConfig {
  let config: Record<string, unknown> = { ...defaults };

  // Try ~/.winston/config.yaml first
  const homeConfig = path.join(os.homedir(), '.winston', 'config.yaml');
  if (fs.existsSync(homeConfig)) {
    const parsed = parseYaml(fs.readFileSync(homeConfig, 'utf-8')) as Record<string, unknown> | null;
    if (parsed) config = deepMerge(config, parsed);
  }

  // Then try ./winston.config.yaml (overrides home config)
  const localConfig = path.resolve('winston.config.yaml');
  if (fs.existsSync(localConfig)) {
    const parsed = parseYaml(fs.readFileSync(localConfig, 'utf-8')) as Record<string, unknown> | null;
    if (parsed) config = deepMerge(config, parsed);
  }

  const typed = config as unknown as WinstonConfig;

  // Resolve leading ~ in cwd
  if (typed.terminal.cwd.startsWith('~/') || typed.terminal.cwd === '~') {
    typed.terminal.cwd = os.homedir() + typed.terminal.cwd.slice(1);
  }

  // Resolve leading ~ in project directory
  if (typed.project.directory.startsWith('~/') || typed.project.directory === '~') {
    typed.project.directory = os.homedir() + typed.project.directory.slice(1);
  }

  return typed;
}

export function saveConfig(config: WinstonConfig): void {
  const configPath = path.join(os.homedir(), '.winston', 'config.yaml');
  const dir = path.dirname(configPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // Only persist user-settable fields (not defaults like terminal.shell)
  const toSave: Record<string, unknown> = {
    ...(config.server.port !== 3000 || config.server.host !== '0.0.0.0' || config.server.authToken || ''
      ? {
          server: {
            port: config.server.port,
            host: config.server.host,
            ...(config.server.authToken ? { authToken: config.server.authToken } : {}),
          },
        }
      : {}),
    llm: {
      baseUrl: config.llm.baseUrl,
      model: config.llm.model,
      systemPrompt: config.llm.systemPrompt,
      ...(config.llm.apiKey ? { apiKey: config.llm.apiKey } : {}),
      ...(config.llm.providers.length > 0 ? { providers: config.llm.providers } : {}),
    },
    project: {
      directory: config.project.directory,
    },
    editor: {
      formatOnSave: config.editor.formatOnSave,
      historyEnabled: config.editor.historyEnabled,
      historyMaxSnapshots: config.editor.historyMaxSnapshots,
    },
    ...(config.cli.claudePath || config.cli.cursorPath
      ? {
          cli: {
            ...(config.cli.claudePath ? { claudePath: config.cli.claudePath } : {}),
            ...(config.cli.cursorPath ? { cursorPath: config.cli.cursorPath } : {}),
          },
        }
      : {}),
    ...(config.quickCommands.length > 0 ? { quickCommands: config.quickCommands } : {}),
  };

  const tmpPath = configPath + '.tmp';
  fs.writeFileSync(tmpPath, stringifyYaml(toSave));
  fs.renameSync(tmpPath, configPath);
}
