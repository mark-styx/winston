import { test, expect, type APIRequestContext } from '@playwright/test';

const SOAK_ENABLED = process.env.WINSTON_SOAK === '1';
const SOAK_CYCLES = Number(process.env.WINSTON_SOAK_CYCLES ?? '8');

async function resetTerminals(request: APIRequestContext) {
  try {
    const res = await request.get('/api/terminals');
    const tabs: { id: string }[] = await res.json();
    await Promise.all(tabs.map((t) => request.delete(`/api/terminals/${encodeURIComponent(t.id)}`)));
  } catch {
    // best-effort cleanup
  }
}

async function defaultProjectId(request: APIRequestContext): Promise<string> {
  const res = await request.get('/api/sentinel/projects');
  expect(res.ok()).toBe(true);
  const projects = (await res.json()) as Array<{ id: string }>;
  expect(projects.length).toBeGreaterThan(0);
  return projects[0]!.id;
}

test.describe('Terminal soak', () => {
  test.skip(!SOAK_ENABLED, 'Set WINSTON_SOAK=1 to run long-run terminal soak coverage');

  test('websocket survives repeated offline/online transitions', async ({ page, context, request }) => {
    await resetTerminals(request);
    await page.goto('/');
    await page.waitForSelector('.chat-status', { timeout: 8000 });
    await expect(page.locator('.chat-status')).toBeVisible();

    for (let i = 0; i < SOAK_CYCLES; i++) {
      await context.setOffline(true);
      await expect(page.locator('.chat-status')).toContainText('Disconnected');
      await context.setOffline(false);
      await expect(async () => {
        const health = await request.get('/api/health');
        expect(health.ok()).toBe(true);
      }).toPass({ timeout: 15000 });
      await expect(page.locator('.chat-status')).toBeVisible();
    }
  });

  test('terminal tab churn remains stable', async ({ page, request }) => {
    await resetTerminals(request);
    await page.goto('/');
    await page.waitForSelector('.terminal-tab', { timeout: 8000 });
    await expect(page.locator('.terminal-tab')).toHaveCount(1, { timeout: 5000 });

    for (let i = 0; i < SOAK_CYCLES; i++) {
      await page.click('.terminal-tab-add');
      await expect(page.locator('.terminal-tab')).toHaveCount(2, { timeout: 5000 });

      const closeButton = page.locator('.terminal-tab-close').first();
      await closeButton.click();
      await page.locator('.terminal-tab-close.confirming').click();
      await expect(page.locator('.terminal-tab')).toHaveCount(1, { timeout: 5000 });
      await expect(page.locator('.xterm canvas').first()).toBeVisible({ timeout: 8000 });
    }
  });

  test('sentinel request lifecycle churn remains stable', async ({ request }) => {
    const projectId = await defaultProjectId(request);

    for (let i = 0; i < SOAK_CYCLES; i++) {
      const title = `soak-${Date.now()}-${i}`;
      const create = await request.post('/api/sentinel/requests', {
        headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'soak-user' },
        data: { projectId, type: 'feature', title, description: 'soak lifecycle' },
      });
      expect(create.ok()).toBe(true);
      const created = (await create.json()) as { id: string };

      for (const toStatus of ['triaged', 'in_progress', 'done']) {
        const transitioned = await request.post(`/api/sentinel/requests/${created.id}/transition`, {
          headers: { 'x-sentinel-role': 'admin', 'x-sentinel-actor': 'soak-admin' },
          data: { toStatus },
        });
        expect(transitioned.ok()).toBe(true);
      }

      const reopened = await request.post(`/api/sentinel/requests/${created.id}/transition`, {
        headers: { 'x-sentinel-role': 'admin', 'x-sentinel-actor': 'soak-admin' },
        data: { toStatus: 'triaged', reopenReason: 'soak reopen check' },
      });
      expect(reopened.ok()).toBe(true);

      const audit = await request.get(`/api/sentinel/audit?requestId=${created.id}`, {
        headers: { 'x-sentinel-role': 'triager' },
      });
      expect(audit.ok()).toBe(true);
      const entries = (await audit.json()) as Array<{ action: string }>;
      expect(entries.some((entry) => entry.action === 'request.created')).toBe(true);
      expect(entries.some((entry) => entry.action === 'request.transitioned')).toBe(true);
    }
  });
});
