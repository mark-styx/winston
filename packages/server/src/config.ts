import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface WinstonConfig {
  server: {
    port: number;
    host: string;
  };
  llm: {
    baseUrl: string;
    apiKey: string;
    model: string;
    systemPrompt: string;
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
}

const defaults: WinstonConfig = {
  server: {
    port: 3000,
    host: 'localhost',
  },
  llm: {
    baseUrl: 'http://localhost:11434/v1',
    apiKey: '',
    model: 'llama3.2',
    systemPrompt: 'You are a helpful coding assistant.',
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
};

function deepMerge(target: any, source: any): any {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (
      source[key] &&
      typeof source[key] === 'object' &&
      !Array.isArray(source[key]) &&
      target[key] &&
      typeof target[key] === 'object'
    ) {
      result[key] = deepMerge(target[key], source[key]);
    } else if (source[key] !== undefined) {
      result[key] = source[key];
    }
  }
  return result;
}

export function loadConfig(): WinstonConfig {
  let config = { ...defaults };

  // Try ~/.winston/config.yaml first
  const homeConfig = path.join(os.homedir(), '.winston', 'config.yaml');
  if (fs.existsSync(homeConfig)) {
    const parsed = parseYaml(fs.readFileSync(homeConfig, 'utf-8'));
    if (parsed) config = deepMerge(config, parsed);
  }

  // Then try ./winston.config.yaml (overrides home config)
  const localConfig = path.resolve('winston.config.yaml');
  if (fs.existsSync(localConfig)) {
    const parsed = parseYaml(fs.readFileSync(localConfig, 'utf-8'));
    if (parsed) config = deepMerge(config, parsed);
  }

  // Resolve leading ~ in cwd
  if (config.terminal.cwd.startsWith('~/') || config.terminal.cwd === '~') {
    config.terminal.cwd = os.homedir() + config.terminal.cwd.slice(1);
  }

  // Resolve leading ~ in project directory
  if (config.project.directory.startsWith('~/') || config.project.directory === '~') {
    config.project.directory = os.homedir() + config.project.directory.slice(1);
  }

  return config;
}

export function saveConfig(config: WinstonConfig): void {
  const configPath = path.join(os.homedir(), '.winston', 'config.yaml');
  const dir = path.dirname(configPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // Only persist user-settable fields (not defaults like terminal.shell)
  const toSave: Record<string, any> = {
    llm: {
      baseUrl: config.llm.baseUrl,
      model: config.llm.model,
      systemPrompt: config.llm.systemPrompt,
      ...(config.llm.apiKey ? { apiKey: config.llm.apiKey } : {}),
    },
    project: {
      directory: config.project.directory,
    },
  };

  const tmpPath = configPath + '.tmp';
  fs.writeFileSync(tmpPath, stringifyYaml(toSave));
  fs.renameSync(tmpPath, configPath);
}
