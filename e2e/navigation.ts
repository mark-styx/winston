import { expect, type Page } from '@playwright/test';

export async function gotoApp(page: Page, path = '/', retries = 5) {
  let lastError: unknown;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await expect
        .poll(
          async () => {
            const response = await page.request.get('/api/health');
            return response.ok();
          },
          {
            timeout: 1000 * attempt,
            intervals: [200, 400],
          },
        )
        .toBe(true);
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      return;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const connectionRefused = /ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(message);
      if (!connectionRefused || attempt === retries) {
        throw error;
      }
      await page.waitForTimeout(1000 * attempt);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
