import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parse as parseYaml } from 'yaml';

type RuntimeServerConfig = {
  baseOrigin: string;
  bootstrapUrl: string;
  healthUrl: string;
  port: number;
  authToken: string;
};

function readAuthToken(): string {
  const configPath = path.join(os.homedir(), '.winston', 'config.yaml');
  if (!fs.existsSync(configPath)) return '';

  try {
    const parsed = parseYaml(fs.readFileSync(configPath, 'utf8')) as { server?: { authToken?: string } } | null;
    return parsed?.server?.authToken?.trim() ?? '';
  } catch {
    return '';
  }
}

function readAssignedPort(defaultPort: number): number {
  try {
    const raw = execFileSync(
      'curl',
      [
        '-s',
        '-X',
        'POST',
        'http://127.0.0.1:7600/assign',
        '-H',
        'Content-Type: application/json',
        '-d',
        JSON.stringify({ project: path.basename(process.cwd()) || 'winston' }),
      ],
      { encoding: 'utf8' },
    );
    const parsed = JSON.parse(raw) as { port?: number };
    if (Number.isInteger(parsed.port) && parsed.port! > 0 && parsed.port! <= 65535) {
      return parsed.port!;
    }
  } catch {
    // Fall back to the default port when the local authority is unavailable.
  }

  return defaultPort;
}

export function resolveWinstonE2EConfig(): RuntimeServerConfig {
  const authToken = readAuthToken();
  const port = readAssignedPort(3000);
  const baseOrigin = `http://127.0.0.1:${port}`;

  return {
    baseOrigin,
    bootstrapUrl: authToken ? `${baseOrigin}/?token=${authToken}` : `${baseOrigin}/`,
    healthUrl: authToken ? `${baseOrigin}/api/health?token=${authToken}` : `${baseOrigin}/api/health`,
    port,
    authToken,
  };
}
