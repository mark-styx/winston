import { test, expect } from '@playwright/test';
import { gotoApp } from './navigation';

/**
 * Clean slate: delete all terminal sessions via the API before each test,
 * then load the page so we start with exactly one fresh tab.
 * This prevents tab accumulation across tests sharing the same server.
 */
async function resetTerminals(request: Parameters<Parameters<typeof test.beforeEach>[0]>[0]['request']) {
  try {
    const res = await request.get('/api/terminals');
    const tabs: { id: string }[] = await res.json();
    await Promise.all(tabs.map((t) => request.delete(`/api/terminals/${encodeURIComponent(t.id)}`)));
  } catch {
    // Server may not have any sessions — that's fine
  }
}

test.describe('Terminal tabs', () => {
  test.beforeEach(async ({ page, request }) => {
    await resetTerminals(request);
    await gotoApp(page);
    await page.waitForSelector('.terminal-tab', { timeout: 8000 });
    // Ensure exactly one tab after page load (server creates one if empty)
    await expect(page.locator('.terminal-tab')).toHaveCount(1, { timeout: 5000 });
  });

  test('shows exactly one terminal tab on load', async ({ page }) => {
    await expect(page.locator('.terminal-tab').first()).toBeVisible();
  });

  test('adds a new tab when + is clicked', async ({ page }) => {
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2, { timeout: 5000 });
  });

  test('close button is hidden when only one tab exists', async ({ page }) => {
    await expect(page.locator('.terminal-tab-close')).not.toBeVisible();
  });

  test('close button appears when multiple tabs exist', async ({ page }) => {
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2, { timeout: 5000 });
    await expect(page.locator('.terminal-tab-close').first()).toBeVisible();
  });

  test('first close click shows confirmation (?)', async ({ page }) => {
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2, { timeout: 5000 });

    await page.locator('.terminal-tab-close').first().click();
    await expect(page.locator('.terminal-tab-close.confirming')).toBeVisible();
    await expect(page.locator('.terminal-tab-close.confirming')).toContainText('?');
  });

  test('second close click removes the tab', async ({ page }) => {
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2, { timeout: 5000 });

    await page.locator('.terminal-tab-close').first().click();
    await page.locator('.terminal-tab-close.confirming').click();
    await expect(page.locator('.terminal-tab')).toHaveCount(1, { timeout: 5000 });
  });

  test('clicking another tab cancels close confirmation', async ({ page }) => {
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2, { timeout: 5000 });

    await page.locator('.terminal-tab-close').first().click();
    await expect(page.locator('.terminal-tab-close.confirming')).toBeVisible();

    await page.locator('.terminal-tab').nth(1).click();
    await expect(page.locator('.terminal-tab-close.confirming')).not.toBeVisible();
    await expect(page.locator('.terminal-tab')).toHaveCount(2);
  });

  test('rename tab with double-click', async ({ page }) => {
    await page.locator('.terminal-tab').first().dblclick();
    await expect(page.locator('.terminal-tab-rename-input')).toBeVisible();

    await page.locator('.terminal-tab-rename-input').fill('my-shell');
    await page.keyboard.press('Enter');

    await expect(page.locator('.terminal-tab-name').first()).toHaveText('my-shell');
    await expect(page.locator('.terminal-tab-rename-input')).not.toBeVisible();
  });

  test('Escape cancels rename without saving', async ({ page }) => {
    const original = await page.locator('.terminal-tab-name').first().textContent();
    await page.locator('.terminal-tab').first().dblclick();
    await page.locator('.terminal-tab-rename-input').fill('should-not-save');
    await page.keyboard.press('Escape');

    await expect(page.locator('.terminal-tab-rename-input')).not.toBeVisible();
    await expect(page.locator('.terminal-tab-name').first()).toHaveText(original!);
  });

  test('terminal xterm canvas renders', async ({ page }) => {
    await expect(page.locator('.xterm canvas').first()).toBeVisible({ timeout: 6000 });
  });
});
