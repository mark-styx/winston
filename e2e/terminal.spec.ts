import { test, expect } from '@playwright/test';

test.describe('Terminal tabs', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    // Wait for at least one terminal tab to load
    await page.waitForSelector('.terminal-tab', { timeout: 8000 });
  });

  test('shows at least one terminal tab on load', async ({ page }) => {
    await expect(page.locator('.terminal-tab').first()).toBeVisible();
  });

  test('adds a new tab when + is clicked', async ({ page }) => {
    const initial = await page.locator('.terminal-tab').count();
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(initial + 1);
  });

  test('close button is hidden when only one tab exists', async ({ page }) => {
    // Ensure we're down to one tab (in case prior tests left extras)
    const count = await page.locator('.terminal-tab').count();
    if (count === 1) {
      await expect(page.locator('.terminal-tab-close')).not.toBeVisible();
    }
  });

  test('close button appears when multiple tabs exist', async ({ page }) => {
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab-close').first()).toBeVisible();
  });

  test('first close click shows confirmation (?)', async ({ page }) => {
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2);

    await page.locator('.terminal-tab-close').first().click();
    await expect(page.locator('.terminal-tab-close.confirming')).toBeVisible();
    await expect(page.locator('.terminal-tab-close.confirming')).toContainText('?');
  });

  test('second close click removes the tab', async ({ page }) => {
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2);

    await page.locator('.terminal-tab-close').first().click();
    await page.locator('.terminal-tab-close.confirming').click();
    await expect(page.locator('.terminal-tab')).toHaveCount(1);
  });

  test('clicking another tab cancels close confirmation', async ({ page }) => {
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2);

    // Start confirmation on first tab
    await page.locator('.terminal-tab-close').first().click();
    await expect(page.locator('.terminal-tab-close.confirming')).toBeVisible();

    // Click the second tab — should cancel confirmation
    await page.locator('.terminal-tab').nth(1).click();
    await expect(page.locator('.terminal-tab-close.confirming')).not.toBeVisible();
    // Both tabs still present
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
    // Confirm xterm rendered a canvas (canvas renderer active)
    await expect(page.locator('.xterm canvas').first()).toBeVisible({ timeout: 6000 });
  });
});
