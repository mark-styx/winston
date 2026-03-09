import { defineConfig, devices } from '@playwright/test';
import { resolveWinstonE2EConfig } from './e2e/runtimeConfig';

const runtime = resolveWinstonE2EConfig();

/**
 * E2E tests run against the Winston server using the locally assigned port.
 * The harness bootstraps the auth cookie from ~/.winston/config.yaml before tests run.
 * To start it manually: node packages/server/dist/index.js dev
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1, // Tests share a real server — serialize to prevent cross-test tab creation races
  retries: 1,
  reporter: [['html', { open: 'never' }], ['list']],
  globalSetup: './e2e/global.setup.ts',
  use: {
    baseURL: runtime.baseOrigin,
    storageState: 'e2e/.auth/user.json',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // Re-use the running server if it already exists, otherwise boot Winston in foreground dev mode.
  // If you want to run against a fresh server manually: node packages/server/dist/index.js dev
  webServer: {
    command: 'node packages/server/dist/index.js dev',
    url: runtime.healthUrl,
    reuseExistingServer: true,
    timeout: 15000,
  },
});
