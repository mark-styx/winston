import { test, expect } from '@playwright/test';
import { gotoApp } from './navigation';

test.describe('Chat panel', () => {
  test.beforeEach(async ({ page }) => {
    await gotoApp(page);
    await page.waitForSelector('.chat-panel', { timeout: 8000 });
  });

  test('shows the chat input', async ({ page }) => {
    await expect(page.locator('.chat-input')).toBeVisible();
  });

  test('slash command dropdown appears when typing /', async ({ page }) => {
    await page.locator('.chat-input').click();
    await page.locator('.chat-input').fill('/');
    await expect(page.locator('.slash-suggestions')).toBeVisible();
  });

  test('slash suggestions filter by partial command name', async ({ page }) => {
    await page.locator('.chat-input').click();
    await page.locator('.chat-input').fill('/cl');
    await expect(page.locator('.slash-cmd-name').filter({ hasText: '/clear' })).toBeVisible();
  });

  test('slash suggestions disappear on Escape', async ({ page }) => {
    await page.locator('.chat-input').click();
    await page.locator('.chat-input').fill('/');
    await expect(page.locator('.slash-suggestions')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.slash-suggestions')).not.toBeVisible();
  });

  test('Tab key completes a slash command', async ({ page }) => {
    await page.locator('.chat-input').click();
    await page.locator('.chat-input').fill('/he');
    await expect(page.locator('.slash-suggestions')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.locator('.chat-input')).toHaveValue('/help');
  });

  test('shows connection status indicator', async ({ page }) => {
    await expect(page.locator('.chat-status')).toBeVisible();
  });

  test('/clear command clears messages', async ({ page }) => {
    // First send a message via the WS or just test the local /clear command
    await page.locator('.chat-input').fill('/clear');
    await page.keyboard.press('Enter');
    // After /clear, the messages area should be empty (no chat messages)
    await expect(page.locator('.chat-message-wrapper')).toHaveCount(0);
  });
});
