import { test, expect, type APIRequestContext } from '@playwright/test';

async function getDefaultProjectId(request: APIRequestContext): Promise<string> {
  const res = await request.get('/api/sentinel/projects');
  expect(res.ok()).toBeTruthy();
  const projects = (await res.json()) as Array<{ id: string }>;
  expect(projects.length).toBeGreaterThan(0);
  return projects[0]!.id;
}

test.describe('Sentinel requests API E2E', () => {
  test('create, filter, and fetch request detail', async ({ request }) => {
    const projectId = await getDefaultProjectId(request);
    const title = `PW api request ${Date.now()}`;

    const createRes = await request.post('/api/sentinel/requests', {
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'pw-contrib' },
      data: {
        projectId,
        type: 'feature',
        title,
        description: 'Playwright API request coverage',
        priority: 'high',
        impactArea: 'ux',
      },
    });
    expect(createRes.ok()).toBeTruthy();
    const created = (await createRes.json()) as { id: string; title: string };
    expect(created.title).toBe(title);

    const listRes = await request.get(
      `/api/sentinel/requests?projectId=${encodeURIComponent(projectId)}&type=feature&status=new&q=${encodeURIComponent(title)}`,
    );
    expect(listRes.ok()).toBeTruthy();
    const listed = (await listRes.json()) as Array<{ id: string }>;
    expect(listed.some((entry) => entry.id === created.id)).toBe(true);

    const detailRes = await request.get(`/api/sentinel/requests/${created.id}`);
    expect(detailRes.ok()).toBeTruthy();
    const detail = (await detailRes.json()) as { status: string; projectId: string };
    expect(detail.status).toBe('new');
    expect(detail.projectId).toBe(projectId);
  });

  test('reopen flow requires reason and is captured in audit export', async ({ request }) => {
    const projectId = await getDefaultProjectId(request);
    const title = `PW reopen ${Date.now()}`;

    const createRes = await request.post('/api/sentinel/requests', {
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'pw-contrib' },
      data: { projectId, type: 'bug', title, description: 'Reopen flow coverage' },
    });
    expect(createRes.ok()).toBeTruthy();
    const created = (await createRes.json()) as { id: string };

    for (const toStatus of ['triaged', 'in_progress', 'done']) {
      const transitionRes = await request.post(`/api/sentinel/requests/${created.id}/transition`, {
        headers: { 'x-sentinel-role': 'admin', 'x-sentinel-actor': 'pw-admin' },
        data: { toStatus },
      });
      expect(transitionRes.ok()).toBeTruthy();
    }

    const reopenWithoutReason = await request.post(`/api/sentinel/requests/${created.id}/transition`, {
      headers: { 'x-sentinel-role': 'admin', 'x-sentinel-actor': 'pw-admin' },
      data: { toStatus: 'triaged' },
    });
    expect(reopenWithoutReason.status()).toBe(400);

    const reopenWithReason = await request.post(`/api/sentinel/requests/${created.id}/transition`, {
      headers: { 'x-sentinel-role': 'admin', 'x-sentinel-actor': 'pw-admin' },
      data: { toStatus: 'triaged', reopenReason: 'Reporter still reproduces issue' },
    });
    expect(reopenWithReason.ok()).toBeTruthy();

    const auditCsv = await request.get(`/api/sentinel/audit?requestId=${created.id}&format=csv`, {
      headers: { 'x-sentinel-role': 'admin' },
    });
    expect(auditCsv.ok()).toBeTruthy();
    const body = await auditCsv.text();
    expect(body).toContain('request.transitioned');
    expect(body).toContain('Reporter still reproduces issue');
  });
});
