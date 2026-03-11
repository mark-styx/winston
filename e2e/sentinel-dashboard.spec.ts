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

type RequestRecord = {
  id: string;
  projectId: string;
  type: 'feature' | 'feedback' | 'bug';
  title: string;
  description: string;
  status: 'new' | 'triaged' | 'planned' | 'in_progress' | 'blocked' | 'done' | 'rejected';
  priority: 'low' | 'medium' | 'high' | 'critical';
  impactArea: string;
  reporter: string;
  watchers: string[];
  nextActionOwner: 'none' | 'reporter' | 'team';
  nextActionLabel?: string;
  lastActivityActor: string;
  lastActivitySummary: string;
  createdAt: string;
  updatedAt: string;
  triage: {
    suggestedPriority: 'low' | 'medium' | 'high' | 'critical';
    suggestedImpactArea: string;
    confidence: 'low' | 'medium' | 'high';
    summary: string;
    rationale: string[];
    missingInformation: string[];
    riskFlags: Array<{ code: string; label: string; severity: 'info' | 'warning' | 'danger' }>;
    themes: string[];
    llmRefinement?: {
      status: 'idle' | 'pending' | 'complete' | 'failed';
      mode: 'off' | 'manual' | 'background';
      generatedAt?: string;
      summary?: string;
      suggestedPriority?: 'low' | 'medium' | 'high' | 'critical';
      suggestedImpactArea?: string;
      missingInformation: string[];
      themes: string[];
      duplicateHints: Array<{ requestId: string; title: string; score: number; reasons: string[] }>;
      rationale: string[];
      confidence?: 'low' | 'medium' | 'high';
      warnings: string[];
      error?: string;
    };
  };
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

  let refinementStage: 'idle' | 'pending' | 'complete' = 'idle';
  let refinementPollCount = 0;
  let refinementApplied = false;
  let requestPriority: RequestRecord['priority'] = 'medium';
  let requestUpdatedAt = '2026-03-09T10:10:00.000Z';

  const buildRequests = (stageOverride?: typeof refinementStage): RequestRecord[] => {
    const stage = stageOverride ?? refinementStage;
    return [
      {
        id: 'req-refine',
        projectId: 'project-default',
        type: 'feature',
        title: 'Terminal shortcuts need clearer grouping',
        description: 'Group terminal shortcuts by workflow so non-technical users can discover them faster.',
        status: 'triaged',
        priority: requestPriority,
        impactArea: 'terminal',
        reporter: 'design-user',
        watchers: ['local-user'],
        nextActionOwner: 'team',
        nextActionLabel: 'Needs triage refinement review',
        lastActivityActor: 'triager-1',
        lastActivitySummary:
          stage === 'complete'
            ? 'AI refinement completed for the terminal shortcuts request.'
            : stage === 'pending'
              ? 'AI refinement queued for the terminal shortcuts request.'
              : 'Deterministic triage is ready; AI refinement is optional.',
        createdAt: '2026-03-09T09:00:00.000Z',
        updatedAt: requestUpdatedAt,
        triage: {
          suggestedPriority: 'high',
          suggestedImpactArea: 'terminal',
          confidence: 'medium',
          summary: 'Deterministic triage identifies terminal workflow usability work with missing screenshot context.',
          rationale: ['The request focuses on terminal shortcut discoverability and workflow friction.'],
          missingInformation: ['Attach a screenshot of the current shortcuts drawer.'],
          riskFlags: [{ code: 'needs_context', label: 'Needs screenshot context', severity: 'warning' }],
          themes: ['Terminal', 'Workflow'],
          llmRefinement:
            stage === 'idle'
              ? {
                  status: 'idle',
                  mode: 'background',
                  missingInformation: [],
                  themes: [],
                  duplicateHints: [],
                  rationale: [],
                  warnings: [],
                }
              : stage === 'pending'
                ? {
                    status: 'pending',
                    mode: 'background',
                    missingInformation: [],
                    themes: [],
                    duplicateHints: [],
                    rationale: [],
                    warnings: [],
                  }
                : {
                    status: 'complete',
                    mode: 'background',
                    generatedAt: '2026-03-09T10:18:00.000Z',
                    summary:
                      'The request is a terminal workflow issue. Shortcut grouping is likely high urgency because discoverability friction slows repeated operator actions.',
                    suggestedPriority: 'critical',
                    missingInformation: ['Confirm whether the friction exists in split terminals and standalone terminals.'],
                    themes: ['Terminal', 'Workflow', 'Discoverability'],
                    duplicateHints: [
                      {
                        requestId: 'req-archive',
                        title: 'Terminal command groups feel buried',
                        score: 0.79,
                        reasons: ['Related shortcut discoverability complaint'],
                      },
                    ],
                    rationale: ['Repeated operator tasks and workflow friction justify escalating the priority.'],
                    confidence: 'high',
                    warnings: [],
                  },
        },
      },
      {
        id: 'req-archive',
        projectId: 'project-default',
        type: 'feedback',
        title: 'Terminal command groups feel buried',
        description: 'Earlier reporter note about terminal command grouping.',
        status: 'done',
        priority: 'low',
        impactArea: 'terminal',
        reporter: 'operator-1',
        watchers: ['local-user'],
        nextActionOwner: 'none',
        lastActivityActor: 'admin-1',
        lastActivitySummary: 'Request shipped',
        createdAt: '2026-03-08T09:00:00.000Z',
        updatedAt: '2026-03-09T08:30:00.000Z',
        triage: {
          suggestedPriority: 'low',
          suggestedImpactArea: 'terminal',
          confidence: 'low',
          summary: 'Historical request kept for duplicate context.',
          rationale: [],
          missingInformation: [],
          riskFlags: [],
          themes: ['Terminal'],
        },
      },
    ];
  };

  const buildRefinementMetrics = () => ({
    generatedAt: '2026-03-11T09:10:00.000Z',
    projectId: 'project-default',
    counts: {
      pending: refinementStage === 'pending' ? 1 : 0,
      queued: refinementStage === 'idle' ? 0 : 1,
      manualRefreshes: refinementStage === 'idle' ? 0 : 1,
      succeeded: refinementStage === 'complete' ? 1 : 0,
      failed: 0,
      cacheHits: 0,
      applied: refinementApplied ? 1 : 0,
      disagreed: refinementStage === 'complete' ? 1 : 0,
    },
    rates: {
      applyRate: refinementApplied ? 1 : 0,
      disagreementRate: refinementStage === 'complete' ? 1 : 0,
    },
    latencyBuckets: {
      under1s: 0,
      under5s: refinementStage === 'complete' ? 1 : 0,
      under15s: 0,
      over15s: 0,
    },
    lastActivityAt: refinementStage === 'idle' ? undefined : '2026-03-11T09:10:00.000Z',
    lastSuccessAt: refinementStage === 'complete' ? '2026-03-11T09:09:00.000Z' : undefined,
    lastFailureAt: undefined,
  });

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
      if (refinementStage === 'pending') {
        refinementPollCount += 1;
        if (refinementPollCount >= 2) {
          refinementStage = 'complete';
          requestUpdatedAt = '2026-03-09T10:18:00.000Z';
          return fulfillJson(route, buildRequests('complete'));
        }
        return fulfillJson(route, buildRequests('pending'));
      }
      return fulfillJson(route, buildRequests());
    }

    if (path === '/api/sentinel/notifications') {
      return fulfillJson(route, [
        {
          id: 'notif-refine',
          actor: 'local-user',
          requestId: 'req-refine',
          projectId: 'project-default',
          requestTitle: 'Terminal shortcuts need clearer grouping',
          kind: 'next_action',
          title: 'Need review on Terminal shortcuts need clearer grouping',
          message: 'triager-1 queued AI refinement for the current request.',
          eventType: 'request.updated',
          createdAt: '2026-03-09T10:12:00.000Z',
          readAt: refinementApplied ? '2026-03-09T10:19:00.000Z' : undefined,
        },
      ]);
    }

    if (path === '/api/sentinel/notifications/read' && request.method() === 'POST') {
      return fulfillJson(route, { ok: true });
    }

    if (path === '/api/sentinel/digest') {
      return fulfillJson(route, {
        actor: 'local-user',
        cadence: 'daily',
        generatedAt: '2026-03-11T09:00:00.000Z',
        windowStartedAt: '2026-03-10T09:00:00.000Z',
        lastViewedAt: '2026-03-10T08:00:00.000Z',
        counts: {
          changedRequests: 1,
          unreadNotifications: refinementApplied ? 0 : 1,
          awaitingReporter: 0,
          blocked: 0,
          shipped: 0,
          highRisk: 1,
          newSinceLastViewed: 1,
        },
        entries: [
          {
            requestId: 'req-refine',
            projectId: 'project-default',
            requestTitle: 'Terminal shortcuts need clearer grouping',
            status: 'triaged',
            priority: requestPriority,
            nextActionOwner: 'team',
            updatedAt: requestUpdatedAt,
            lastNotificationAt: '2026-03-09T10:12:00.000Z',
            notificationCount: 1,
            unreadCount: refinementApplied ? 0 : 1,
            kinds: ['next_action'],
            title: 'Need review on Terminal shortcuts need clearer grouping',
            message: 'triager-1 queued AI refinement for the current request.',
          },
        ],
      });
    }

    if (path === '/api/sentinel/digest/preferences' && request.method() === 'POST') {
      return fulfillJson(route, { actor: 'local-user', cadence: 'weekly' });
    }

    if (path === '/api/sentinel/digest/viewed' && request.method() === 'POST') {
      return fulfillJson(route, { actor: 'local-user' });
    }

    if (path === '/api/sentinel/requests/triage-refinement/metrics') {
      return fulfillJson(route, buildRefinementMetrics());
    }

    const requestRefreshMatch = path.match(/^\/api\/sentinel\/requests\/([^/]+)\/triage-refinement\/refresh$/);
    if (requestRefreshMatch && request.method() === 'POST') {
      refinementStage = 'pending';
      refinementPollCount = 0;
      requestUpdatedAt = '2026-03-09T10:12:00.000Z';
      return fulfillJson(route, { queued: true });
    }

    const requestPatchMatch = path.match(/^\/api\/sentinel\/requests\/([^/]+)$/);
    if (requestPatchMatch && request.method() === 'PATCH') {
      const requestId = decodeURIComponent(requestPatchMatch[1]!);
      if (requestId === 'req-refine') {
        const body = request.postDataJSON() as {
          priority?: RequestRecord['priority'];
          impactArea?: string;
          triageSource?: 'deterministic' | 'llm_refinement';
        };
        if (body.priority) requestPriority = body.priority;
        if (body.triageSource === 'llm_refinement') {
          refinementApplied = true;
          requestUpdatedAt = '2026-03-09T10:19:00.000Z';
        }
      }
      return fulfillJson(route, { ok: true });
    }

    const requestDetailMatch = path.match(/^\/api\/sentinel\/requests\/([^/]+)\/(events|comments|links|attachments)$/);
    if (requestDetailMatch && request.method() === 'GET') {
      const requestId = decodeURIComponent(requestDetailMatch[1]!);
      const detailType = requestDetailMatch[2]!;
      if (requestId === 'req-refine') {
        if (detailType === 'events') {
          return fulfillJson(route, [
            {
              id: 'req-event-1',
              requestId,
              actor: 'triager-1',
              eventType: 'request.updated',
              payload: { detail: 'Refinement workflow active' },
              createdAt: requestUpdatedAt,
            },
          ]);
        }
        if (detailType === 'comments') {
          return fulfillJson(route, [
            {
              id: 'req-comment-1',
              requestId,
              author: 'triager-1',
              body: 'Grouping shortcuts by workflow should reduce operator scanning time.',
              visibility: 'public',
              kind: 'status_update',
              createdAt: '2026-03-09T10:05:00.000Z',
            },
          ]);
        }
        if (detailType === 'links') {
          return fulfillJson(route, []);
        }
        if (detailType === 'attachments') {
          return fulfillJson(route, [
            {
              id: 'attach-1',
              requestId,
              kind: 'screenshot',
              filename: 'shortcuts-drawer.png',
              contentType: 'image/png',
              sizeBytes: 4096,
              createdAt: '2026-03-09T10:03:00.000Z',
              analysisStatus: 'complete',
              analysisUpdatedAt: '2026-03-09T10:04:00.000Z',
            },
          ]);
        }
      }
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
      class MockWebSocket {
        static readonly OPEN = 1;
        static readonly CLOSED = 3;
        readyState = MockWebSocket.CLOSED;
        onopen: ((event: Event) => void) | null = null;
        onclose: ((event: CloseEvent) => void) | null = null;
        onerror: ((event: Event) => void) | null = null;
        onmessage: ((event: MessageEvent<string>) => void) | null = null;
        constructor() {
          window.setTimeout(() => this.onerror?.(new Event('error')), 0);
        }
        send() {}
        close() {}
        addEventListener() {}
        removeEventListener() {}
        dispatchEvent() {
          return true;
        }
      }
      Object.defineProperty(window, 'WebSocket', {
        configurable: true,
        writable: true,
        value: MockWebSocket,
      });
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

  test('refreshes request refinement, waits for completion, and applies the suggestion', async ({ page }) => {
    await openSentinelDashboard(page);

    await page.locator('nav').getByRole('button', { name: /Requests/ }).click();
    await expect(page.getByText('Triage incoming feedback fast')).toBeVisible();

    const requestRow = page.getByTestId('request-row-req-refine');
    await expect(requestRow).toBeVisible();
    await requestRow.click();

    const refinementPanel = page.getByTestId('request-llm-refinement');
    await expect(refinementPanel).toContainText('AI ready on refresh');
    await expect(refinementPanel).toContainText('Idle');

    await page.getByTestId('request-refinement-refresh').click();
    await expect(refinementPanel).toContainText('AI pending');
    await expect(refinementPanel).toContainText('Refreshing...');

    await expect(refinementPanel).toContainText('Differs from baseline', { timeout: 7000 });
    await expect(refinementPanel).toContainText('The request is a terminal workflow issue');
    await expect(page.getByTestId('request-refinement-metrics')).toContainText('0% apply rate');

    await refinementPanel.getByRole('button', { name: 'Use refinement' }).click();
    await expect(refinementPanel).toContainText('Priority aligned');
    await expect(page.getByTestId('request-refinement-metrics')).toContainText('100% apply rate');
    await expect(requestRow).toContainText('critical');
  });
});
