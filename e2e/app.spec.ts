import { test, expect } from '@playwright/test';

test.describe('App shell', () => {
  test('loads and shows the terminal tab bar', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.terminal-tab-bar')).toBeVisible({ timeout: 8000 });
  });

  test('shows the chat panel', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.chat-panel')).toBeVisible({ timeout: 8000 });
  });

  test('command palette opens with Ctrl+K', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.terminal-tab-bar', { timeout: 8000 });
    await page.keyboard.press('Control+k');
    await expect(page.locator('.quickopen-modal')).toBeVisible();
  });

  test('command palette closes with Escape', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.terminal-tab-bar', { timeout: 8000 });
    await page.keyboard.press('Control+k');
    await expect(page.locator('.quickopen-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.quickopen-modal')).not.toBeVisible();
  });

  test('command palette filters commands by typing', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.terminal-tab-bar', { timeout: 8000 });
    await page.keyboard.press('Control+k');
    await page.locator('.quickopen-modal input').fill('terminal');
    // At least one result should mention terminal
    await expect(page.locator('.quickopen-result-label').first()).toBeVisible();
  });
});
