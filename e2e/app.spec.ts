import { test, expect } from '@playwright/test';
import { gotoApp } from './navigation';

test.describe('App shell', () => {
  test('loads and shows the terminal tab bar', async ({ page }) => {
    await gotoApp(page);
    await expect(page.locator('.terminal-tab-bar')).toBeVisible({ timeout: 8000 });
  });

  test('shows the chat panel', async ({ page }) => {
    await gotoApp(page);
    await expect(page.locator('.chat-panel')).toBeVisible({ timeout: 8000 });
  });

  // Ctrl+K focuses chat input; command palette is Ctrl+Shift+P (or Cmd+Shift+P)
  test('command palette opens with Ctrl+Shift+P', async ({ page }) => {
    await gotoApp(page);
    await page.waitForSelector('.terminal-tab-bar', { timeout: 8000 });
    await page.keyboard.press('Control+Shift+p');
    await expect(page.locator('.quickopen-modal')).toBeVisible();
  });

  test('command palette closes with Escape', async ({ page }) => {
    await gotoApp(page);
    await page.waitForSelector('.terminal-tab-bar', { timeout: 8000 });
    await page.keyboard.press('Control+Shift+p');
    await expect(page.locator('.quickopen-modal')).toBeVisible();
    // Click the input to ensure focus before pressing Escape
    // (palette auto-focuses after 50ms; clicking is more reliable in headless)
    await page.locator('.quickopen-input').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.quickopen-modal')).not.toBeVisible();
  });

  test('command palette filters commands by typing', async ({ page }) => {
    await gotoApp(page);
    await page.waitForSelector('.terminal-tab-bar', { timeout: 8000 });
    await page.keyboard.press('Control+Shift+p');
    await expect(page.locator('.quickopen-modal')).toBeVisible();
    // "git" matches "Show Git" and possibly others
    await page.locator('.quickopen-input').fill('git');
    await expect(page.locator('.quickopen-item-name').first()).toBeVisible();
    await expect(page.locator('.quickopen-item-name').first()).toContainText(/git/i);
  });
});
