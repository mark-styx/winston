import { test, expect, type Page, type Route } from '@playwright/test';
import { gotoApp } from './navigation';

type CampaignInfo = {
  id: string;
  name: string;
  status: string;
  mode: string;
  totalFeatures: number;
  completedCount: number;
  failedCount: number;
  totalCost: number;
  budget: number;
  createdAt: string;
  updatedAt: string;
  currentIteration?: number;
  maxIterations?: number;
  clusterTier?: string;
  maxParallelism?: number;
};

type CampaignDetail = CampaignInfo & {
  northStarPath: string;
  features: Array<{
    name: string;
    description: string;
    status: string;
    sessionId: string;
    branch: string;
    prNumber?: number;
    prUrl?: string;
    cost: number;
    score: number;
    nodeId?: string;
    dependsOn?: string[];
    startedAt?: string;
    completedAt?: string;
  }>;
  completedWork?: Array<{ id: string; title: string; description: string; cost: number }>;
  failedWork?: Array<{ id: string; title: string; description: string; cost: number; error?: string }>;
};

async function fulfillJson(route: Route, data: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(data),
  });
}

async function installSentinelDashboardMocks(page: Page) {
  let campaigns: CampaignInfo[] = [
    {
      id: 'camp-risk',
      name: 'Clipboard stabilization',
      status: 'running',
      mode: 'iterative',
      totalFeatures: 6,
      completedCount: 2,
      failedCount: 2,
      totalCost: 92,
      budget: 100,
      createdAt: '2026-03-09T10:00:00.000Z',
      updatedAt: '2026-03-09T11:58:00.000Z',
      currentIteration: 3,
      maxIterations: 6,
    },
    {
      id: 'camp-healthy',
      name: 'Healthy build-out',
      status: 'running',
      mode: 'distributed',
      totalFeatures: 8,
      completedCount: 5,
      failedCount: 0,
      totalCost: 24,
      budget: 160,
      createdAt: '2026-03-09T09:15:00.000Z',
      updatedAt: '2026-03-09T11:56:00.000Z',
      clusterTier: 'balanced',
      maxParallelism: 3,
    },
    {
      id: 'camp-paused',
      name: 'Cluster rollout',
      status: 'paused',
      mode: 'distributed',
      totalFeatures: 4,
      completedCount: 1,
      failedCount: 0,
      totalCost: 34,
      budget: 80,
      createdAt: '2026-03-09T08:30:00.000Z',
      updatedAt: '2026-03-09T11:30:00.000Z',
      clusterTier: 'priority',
      maxParallelism: 2,
    },
    {
      id: 'camp-history',
      name: 'Completed archive',
      status: 'completed',
      mode: 'iterative',
      totalFeatures: 3,
      completedCount: 3,
      failedCount: 0,
      totalCost: 18,
      budget: 40,
      createdAt: '2026-03-08T12:00:00.000Z',
      updatedAt: '2026-03-09T07:45:00.000Z',
      currentIteration: 3,
      maxIterations: 3,
    },
  ];

  const detailMap = new Map<string, CampaignDetail>([
    [
      'camp-risk',
      {
        ...campaigns[0]!,
        northStarPath: '/tmp/campaigns/clipboard.yaml',
        features: [
          {
            name: 'Clipboard fallback',
            description: 'Repair clipboard copying in shell and editor fallbacks',
            status: 'running',
            sessionId: 'sess-risk-1',
            branch: 'feat/clipboard-fallback',
            cost: 8.2,
            score: 0,
            nodeId: 'node-a',
            dependsOn: [],
            startedAt: '2026-03-09T11:40:00.000Z',
          },
          {
            name: 'Selection parity',
            description: 'Align editor and terminal selection semantics',
            status: 'failed',
            sessionId: 'sess-risk-2',
            branch: 'fix/selection-parity',
            prNumber: 17,
            prUrl: 'https://example.com/pr/17',
            cost: 5.4,
            score: 4.1,
            completedAt: '2026-03-09T11:50:00.000Z',
            dependsOn: [],
          },
        ],
        failedWork: [
          {
            id: 'work-risk-1',
            title: 'Retry selection parity patch',
            description: 'Re-run selection parity with the reduced editor event path',
            cost: 1.2,
          },
        ],
      },
    ],
    [
      'camp-healthy',
      {
        ...campaigns[1]!,
        northStarPath: '/tmp/campaigns/healthy.yaml',
        features: [
          {
            name: 'Session tiles',
            description: 'Improve operator visibility for active sessions',
            status: 'running',
            sessionId: 'sess-healthy-1',
            branch: 'feat/session-tiles',
            cost: 3.6,
            score: 0,
            nodeId: 'node-a',
            dependsOn: [],
            startedAt: '2026-03-09T11:30:00.000Z',
          },
        ],
      },
    ],
    [
      'camp-paused',
      {
        ...campaigns[2]!,
        northStarPath: '/tmp/campaigns/cluster-rollout.yaml',
        features: [],
      },
    ],
  ]);

  const sessions = [
    {
      id: 'sess-risk-1',
      task: 'Implement clipboard stabilization',
      status: 'active',
      phase: 'executing',
      startedAt: '2026-03-09T11:40:00.000Z',
      cost: 12.4,
      model: 'gpt-5-codex',
    },
    {
      id: 'sess-risk-2',
      task: 'Investigate selection parity',
      status: 'failed',
      phase: 'reviewing',
      startedAt: '2026-03-09T11:20:00.000Z',
      cost: 5.4,
      model: 'gpt-5-codex',
    },
    {
      id: 'sess-healthy-1',
      task: 'Refine session tiles',
      status: 'active',
      phase: 'executing',
      startedAt: '2026-03-09T11:30:00.000Z',
      cost: 3.6,
      model: 'gpt-5-codex',
    },
  ];

  await page.route('**/api/sentinel/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;

    if (path === '/api/sentinel/cluster') {
      return fulfillJson(route, {
        nodes: [
          {
            nodeId: 'node-a',
            hostname: 'winston-local',
            platform: 'darwin',
            arch: 'arm64',
            status: 'online',
            hardware: {
              ramBytes: 68719476736,
              ramAvailableBytes: 34359738368,
              cpuCores: 12,
              cpuUsagePercent: 22,
              gpus: [],
              diskTotalBytes: 1000000000000,
              diskAvailableBytes: 500000000000,
            },
            models: [],
          },
        ],
        totalVram: 0,
        availableVram: 0,
        onlineCount: 1,
        totalJobs: 1,
        strategy: 'balanced',
      });
    }

    if (path === '/api/sentinel/jobs') {
      return fulfillJson(route, [
        {
          id: 'job-1',
          type: 'campaign',
          status: 'running',
          model: 'gpt-5-codex',
          nodeId: 'node-a',
          priority: 'high',
          createdAt: '2026-03-09T11:40:00.000Z',
        },
      ]);
    }

    if (path === '/api/sentinel/sessions') {
      return fulfillJson(route, sessions);
    }

    if (path === '/api/sentinel/proposals') {
      return fulfillJson(route, []);
    }

    if (path === '/api/sentinel/metrics') {
      return fulfillJson(route, {
        lastHour: null,
        last24h: null,
        recentSnapshots: [],
        recentJobs: [],
      });
    }

    if (path === '/api/sentinel/campaigns' && request.method() === 'GET') {
      return fulfillJson(route, campaigns);
    }

    if (path === '/api/sentinel/projects') {
      return fulfillJson(route, [
        {
          id: 'project-default',
          name: 'Winston',
          path: '/Users/mark/sentinel/winston',
          createdAt: '2026-03-01T00:00:00.000Z',
        },
      ]);
    }

    if (path === '/api/sentinel/requests') {
      return fulfillJson(route, []);
    }

    const detailMatch = path.match(/^\/api\/sentinel\/campaigns\/([^/]+)$/);
    if (detailMatch && request.method() === 'GET') {
      const campaignId = decodeURIComponent(detailMatch[1]!);
      const detail = detailMap.get(campaignId);
      if (!detail) return fulfillJson(route, { error: 'not found' }, 404);
      const latest = campaigns.find((campaign) => campaign.id === campaignId);
      return fulfillJson(route, {
        ...detail,
        ...(latest ?? {}),
      });
    }

    const actionMatch = path.match(/^\/api\/sentinel\/campaigns\/([^/]+)\/(pause|resume|stop)$/);
    if (actionMatch && request.method() === 'POST') {
      const campaignId = decodeURIComponent(actionMatch[1]!);
      const action = actionMatch[2]!;

      campaigns = campaigns.map((campaign) => {
        if (campaign.id !== campaignId) return campaign;
        const nextStatus =
          action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'completed';
        return {
          ...campaign,
          status: nextStatus,
          updatedAt: '2026-03-09T12:00:00.000Z',
        };
      });

      const detail = detailMap.get(campaignId);
      if (detail) {
        detailMap.set(campaignId, {
          ...detail,
          status: action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'completed',
          updatedAt: '2026-03-09T12:00:00.000Z',
        });
      }

      return fulfillJson(route, { success: true });
    }

    return fulfillJson(route, { error: `Unhandled sentinel route: ${path}` }, 404);
  });
}

async function openSentinelDashboard(page: Page) {
  await gotoApp(page);
  await page.getByRole('button', { name: /^Sentinel/ }).click();
  await expect(page.getByRole('heading', { name: 'Sentinel' })).toBeVisible();
}

test.describe('Sentinel active campaign dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await installSentinelDashboardMocks(page);
  });

  test('opens needs-attention campaigns from the overview strip', async ({ page }) => {
    await openSentinelDashboard(page);

    const strip = page.getByTestId('sentinel-active-campaign-strip');
    await expect(strip).toBeVisible();
    await expect(strip.getByTestId('campaign-strip-card-camp-risk')).toBeVisible();
    await expect(strip.getByTestId('campaign-strip-card-camp-healthy')).toBeVisible();

    await strip.getByRole('button', { name: 'Needs Attention', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();
    await expect(page.getByTestId('campaign-card-camp-risk')).toBeVisible();
    await expect(page.getByTestId('campaign-card-camp-paused')).toBeVisible();
    await expect(page.getByTestId('campaign-card-camp-healthy')).toHaveCount(0);
  });

  test('filters campaigns and applies optimistic pause and resume states', async ({ page }) => {
    await openSentinelDashboard(page);

    await page.locator('nav').getByRole('button', { name: /Campaigns/ }).click();
    await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();

    await page.getByLabel('Search campaigns').fill('healthy');
    const healthyCard = page.getByTestId('campaign-card-camp-healthy');
    await expect(healthyCard).toBeVisible();
    await expect(page.getByTestId('campaign-card-camp-risk')).toHaveCount(0);

    await healthyCard.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(healthyCard.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
    await expect(healthyCard.getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0);

    await healthyCard.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect(healthyCard.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await expect(healthyCard.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0);
  });

  test('supports guarded bulk stop actions for selected campaigns', async ({ page }) => {
    await openSentinelDashboard(page);

    await page.locator('nav').getByRole('button', { name: /Campaigns/ }).click();
    await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();

    await page.getByLabel('Select Clipboard stabilization').check();
    await page.getByLabel('Select Healthy build-out').check();
    await expect(page.getByTestId('campaign-bulk-toolbar')).toContainText('2 campaigns selected');

    await page.getByRole('button', { name: 'Stop selected' }).click();
    await expect(page.getByRole('button', { name: 'Confirm stop (2)' })).toBeVisible();

    await page.getByRole('button', { name: 'Confirm stop (2)' }).click();
    await expect(page.getByTestId('campaign-card-camp-risk')).toHaveCount(0);
    await expect(page.getByTestId('campaign-card-camp-healthy')).toHaveCount(0);

    await page.getByRole('button', { name: /History \(3\)/ }).click();
    await expect(page.getByTestId('campaign-card-camp-risk')).toBeVisible();
    await expect(page.getByTestId('campaign-card-camp-healthy')).toBeVisible();
  });

  test('renders the mission panel and jumps from campaign detail to sessions', async ({ page }) => {
    await openSentinelDashboard(page);

    await page.locator('nav').getByRole('button', { name: /Campaigns/ }).click();
    const riskCard = page.getByTestId('campaign-card-camp-risk');
    await expect(riskCard).toBeVisible();

    await riskCard.click();
    await expect(page.getByText('Campaign summary')).toBeVisible();
    await expect(page.getByText('Current activity')).toBeVisible();
    await expect(page.getByText('Recent activity')).toBeVisible();
    await expect(page.getByText('Feature started')).toBeVisible();
    await expect(page.getByText('Clipboard fallback').first()).toBeVisible();

    await page.getByRole('button', { name: 'Implement clipboard stabilization' }).click();
    await expect(page.getByRole('heading', { name: 'Chester Sessions' })).toBeVisible();
    await expect(page.getByText('Campaign summary')).toHaveCount(0);
  });
});
