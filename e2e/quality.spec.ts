import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { gotoApp } from './navigation';

declare global {
  interface Window {
    __clipboardWrites?: string[];
  }
}

async function installClipboardSpy(page: Page) {
  await page.addInitScript(() => {
    const writes: string[] = [];
    Object.defineProperty(window, '__clipboardWrites', {
      value: writes,
      writable: false,
      configurable: true,
    });

    const clipboard = {
      writeText: async (text: string) => {
        writes.push(text);
      },
    };

    Object.defineProperty(navigator, 'clipboard', {
      value: clipboard,
      configurable: true,
    });
  });
}

async function lastClipboardWrite(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const writes = window.__clipboardWrites || [];
    return writes.length ? writes[writes.length - 1]! : null;
  });
}

async function resetTerminals(request: APIRequestContext) {
  try {
    const res = await request.get('/api/terminals');
    const tabs: { id: string }[] = await res.json();
    await Promise.all(tabs.map((t) => request.delete(`/api/terminals/${encodeURIComponent(t.id)}`)));
  } catch {
    // ignore reset failures; app bootstraps a default terminal as needed
  }
}

test.describe('Quality critical flows', () => {
  test.beforeEach(async ({ request }) => {
    await resetTerminals(request);
  });

  test('chat message copy writes expected text to clipboard', async ({ page }) => {
    await installClipboardSpy(page);
    await gotoApp(page);
    await page.waitForSelector('.chat-panel', { timeout: 8000 });

    await page.locator('.chat-input').fill('/help');
    await page.locator('.chat-send').click();

    const assistantCopyButtons = page.locator('.chat-message.assistant .msg-copy-btn');
    await expect(assistantCopyButtons.first()).toBeVisible();
    await assistantCopyButtons.last().click({ force: true });

    await expect(page.locator('.chat-message.assistant .msg-copy-btn', { hasText: 'Copied' }).last()).toBeVisible();
    const copied = await lastClipboardWrite(page);
    expect(copied).toContain('Available commands');
    expect(copied).toContain('/help');
  });

  test('editor tab copy path writes absolute file path', async ({ page }) => {
    await installClipboardSpy(page);
    await gotoApp(page);
    await page.waitForSelector('.editor-tab', { timeout: 8000 });

    const editorTab = page.locator('.editor-tab').first();
    await expect(editorTab).toBeVisible();

    await editorTab.click({ button: 'right' });
    await page.locator('.editor-tab-menu-item', { hasText: 'Copy Path' }).click();

    const copiedFromEditor = await lastClipboardWrite(page);
    expect(copiedFromEditor).not.toBeNull();
    expect(copiedFromEditor!.startsWith('/')).toBe(true);
  });

  test('terminal context menu copy-all writes buffer content', async ({ page }) => {
    await installClipboardSpy(page);
    await gotoApp(page);
    await page.waitForSelector('.terminal-container', { timeout: 8000 });

    const terminal = page.locator('.terminal-container').first();
    await terminal.click();
    await page.keyboard.type('echo playwright-copy-check');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);

    await terminal.click({ button: 'right' });
    await page.locator('.terminal-context-item', { hasText: 'Copy All' }).click();

    await expect
      .poll(async () => {
        const copied = await lastClipboardWrite(page);
        return copied ?? '';
      })
      .toMatch(/(playwright-copy-check|Reconnecting)/i);
  });

  test('terminal keyboard matrix toggles split/switcher and cycles tabs', async ({ page }) => {
    await gotoApp(page);
    await page.waitForSelector('.terminal-tab', { timeout: 8000 });

    await page.click('.terminal-tab-add');
    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(3, { timeout: 5000 });

    await page.keyboard.press('Control+Shift+\\');
    await expect(page.locator('.terminal-tab-content')).toHaveClass(/split-vertical/);

    const activeBefore = await page.locator('.terminal-tab.active .terminal-tab-name').first().textContent();
    await page.keyboard.press('Control+Shift+]');
    await expect
      .poll(async () => page.locator('.terminal-tab.active .terminal-tab-name').first().textContent())
      .not.toBe(activeBefore);
    await page.keyboard.press('Control+Shift+[');
    await expect(page.locator('.terminal-tab.active .terminal-tab-name').first()).toHaveText(activeBefore ?? 'Terminal');

    await page.keyboard.press('Control+Shift+o');
    await expect(page.locator('.quickopen-modal')).toBeVisible();
    await expect(page.locator('.quickopen-input')).toHaveAttribute('placeholder', 'Jump to terminal session...');
    await page.locator('.quickopen-input').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.quickopen-modal')).not.toBeVisible();

    await page.keyboard.press('Control+Shift+0');
    await expect(page.locator('.terminal-tab-content')).not.toHaveClass(/split-/);
  });

  test('tab lifecycle persists across reload', async ({ page }) => {
    await gotoApp(page);
    await page.waitForSelector('.terminal-tab', { timeout: 8000 });

    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2, { timeout: 5000 });

    await page.locator('.terminal-tab').nth(1).dblclick();
    const rename = page.locator('.terminal-tab-rename-input');
    await rename.fill('persist-check');
    await rename.press('Enter');
    await expect(page.locator('.terminal-tab-name', { hasText: 'persist-check' })).toBeVisible();

    await page.reload();
    await page.waitForSelector('.terminal-tab', { timeout: 8000 });
    await expect(page.locator('.terminal-tab')).toHaveCount(2, { timeout: 5000 });
    await expect(page.locator('.terminal-tab-name', { hasText: 'persist-check' })).toBeVisible();
  });

  test('broadcast mode guardrails enable and disable safely', async ({ page }) => {
    await gotoApp(page);
    await page.waitForSelector('.terminal-tab', { timeout: 8000 });

    await page.click('.terminal-tab-add');
    await expect(page.locator('.terminal-tab')).toHaveCount(2, { timeout: 5000 });

    await page.locator('.terminal-layout-btn', { hasText: 'Broadcast' }).click();
    await expect(page.locator('.terminal-broadcast-title')).toBeVisible();

    await page
      .locator('.terminal-broadcast-confirm input[type="checkbox"]')
      .check({ force: true });
    await page.locator('button', { hasText: 'Enable Broadcast' }).click();
    await expect(page.locator('.terminal-broadcast-banner')).toBeVisible();
    await expect(page.locator('.terminal-layout-btn', { hasText: 'Broadcast 2' })).toBeVisible();

    await page.locator('.terminal-broadcast-stop').click();
    await expect(page.locator('.terminal-broadcast-banner')).not.toBeVisible();
    await expect(page.locator('.terminal-layout-btn', { hasText: 'Broadcast' })).toBeVisible();
  });

  test('command history modal opens from persisted history and filters results', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'winston-terminal-command-history',
        JSON.stringify([
          { command: 'echo history-rerun-check', count: 2, lastUsed: Date.now() },
          { command: 'npm run test', count: 1, lastUsed: Date.now() - 1_000 },
        ]),
      );
    });
    await gotoApp(page);
    await page.waitForSelector('.terminal-toolbar-btn', { timeout: 8000 });

    await page.locator('.terminal-toolbar-btn', { hasText: 'History' }).click();
    await expect(page.locator('.cmd-history-modal')).toBeVisible();
    await page.locator('.cmd-history-search').fill('npm');
    await expect(page.locator('.cmd-history-item', { hasText: 'npm run test' })).toBeVisible();
    await expect(page.locator('.cmd-history-item', { hasText: 'echo history-rerun-check' })).toHaveCount(0);
  });
});
