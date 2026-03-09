import fs from 'node:fs/promises';
import path from 'node:path';
import { request, type FullConfig } from '@playwright/test';
import { resolveWinstonE2EConfig } from './runtimeConfig';

const STORAGE_STATE_PATH = path.join(process.cwd(), 'e2e/.auth/user.json');

export default async function globalSetup(_config: FullConfig) {
  const runtime = resolveWinstonE2EConfig();

  await fs.mkdir(path.dirname(STORAGE_STATE_PATH), { recursive: true });

  const context = await request.newContext();
  try {
    const response = await context.get(runtime.bootstrapUrl);
    if (!response.ok()) {
      throw new Error(`Failed to bootstrap Playwright auth: HTTP ${response.status()}`);
    }
    await context.storageState({ path: STORAGE_STATE_PATH });
  } finally {
    await context.dispose();
  }
}
