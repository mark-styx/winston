import { defineConfig, devices } from '@playwright/test';

/**
 * E2E tests run against the Winston server on localhost:3000.
 * The server is managed by launchd and should already be running.
 * To start it manually: node packages/server/dist/index.js
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1, // Tests share a real server — serialize to prevent cross-test tab creation races
  retries: 1,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // Re-use the running server (managed by launchd) — don't start a new one.
  // If you want to run against a fresh server: npm run build && node packages/server/dist/index.js
  webServer: {
    command: 'node packages/server/dist/index.js',
    url: 'http://localhost:3000/api/health',
    reuseExistingServer: true,
    timeout: 15000,
  },
});
