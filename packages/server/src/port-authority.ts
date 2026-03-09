import path from 'node:path';
import type { WinstonConfig } from './config.js';

interface PortAuthorityResponse {
  port?: number;
}

const DEFAULT_ASSIGN_URL = 'http://127.0.0.1:7600/assign';

export async function assignPortFromAuthority(config: WinstonConfig): Promise<number | null> {
  if (process.env.WINSTON_PORT_AUTHORITY === '0') return null;

  const project =
    process.env.WINSTON_PORT_PROJECT?.trim() ||
    path.basename(process.cwd()) ||
    path.basename(config.project.directory || '') ||
    'winston';

  try {
    const response = await fetch(DEFAULT_ASSIGN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project }),
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as PortAuthorityResponse;
    const port = Number(data.port);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
    config.server.port = port;
    return port;
  } catch {
    return null;
  }
}
