// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Dashboard from './Dashboard';
import type { RequestDigestInfo, RequestNotificationInfo } from './types';
import { useSentinel } from './useSentinel';

vi.mock('./useSentinel', () => ({
  useSentinel: vi.fn(),
}));

vi.mock('./NodeCard', () => ({ default: () => <div>Node card</div> }));
vi.mock('./JobQueue', () => ({ default: () => <div>Job queue</div> }));
vi.mock('./CostTracker', () => ({ default: () => <div>Cost tracker</div> }));
vi.mock('./FeatureForm', () => ({ default: () => null }));
vi.mock('./ProposalList', () => ({ default: () => <div>Proposal list</div> }));
vi.mock('./SessionList', () => ({ default: () => <div>Session list</div> }));
vi.mock('./MetricsCharts', () => ({ default: () => <div>Metrics charts</div> }));
vi.mock('./CampaignList', () => ({ default: () => <div>Campaign list</div> }));
vi.mock('./CampaignWizard', () => ({ default: () => null }));
vi.mock('./ElectionStatus', () => ({ default: () => <div>Election status</div> }));
vi.mock('./RequestList', () => ({ default: () => <div data-testid="request-list">Request list</div> }));
vi.mock('./ActiveCampaignStrip', () => ({ default: () => <div>Active campaigns</div> }));

const notifications: RequestNotificationInfo[] = [
  {
    id: 'n1',
    actor: 'local-user',
    requestId: 'r1',
    projectId: 'p1',
    requestTitle: 'Improve terminal split UX',
    kind: 'next_action',
    title: 'Need reporter reply on Improve terminal split UX',
    message: 'triager-1 set next action to need reporter reply.',
    eventType: 'request.updated',
    createdAt: '2026-03-09T06:00:00.000Z',
  },
  {
    id: 'n2',
    actor: 'local-user',
    requestId: 'r2',
    projectId: 'p2',
    requestTitle: 'Clipboard paste fails',
    kind: 'status_changed',
    title: 'Request blocked: Clipboard paste fails',
    message: 'triager-1 changed status to blocked.',
    eventType: 'request.transitioned',
    createdAt: '2026-03-09T08:00:00.000Z',
    readAt: '2026-03-09T09:00:00.000Z',
  },
];

const digest: RequestDigestInfo = {
  actor: 'local-user',
  cadence: 'daily',
  generatedAt: '2026-03-11T09:00:00.000Z',
  windowStartedAt: '2026-03-10T09:00:00.000Z',
  lastViewedAt: '2026-03-10T08:00:00.000Z',
  counts: {
    changedRequests: 2,
    unreadNotifications: 1,
    awaitingReporter: 1,
    blocked: 1,
    shipped: 0,
    highRisk: 1,
    newSinceLastViewed: 2,
  },
  entries: [
    {
      requestId: 'r1',
      projectId: 'p1',
      requestTitle: 'Improve terminal split UX',
      status: 'new',
      priority: 'high',
      nextActionOwner: 'reporter',
      updatedAt: '2026-03-09T06:00:00.000Z',
      lastNotificationAt: '2026-03-09T06:00:00.000Z',
      notificationCount: 1,
      unreadCount: 1,
      kinds: ['next_action'],
      title: 'Need reporter reply on Improve terminal split UX',
      message: 'triager-1 set next action to need reporter reply.',
    },
  ],
};

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  vi.mocked(useSentinel).mockReturnValue({
    cluster: {
      nodes: [],
      totalVram: 1024,
      availableVram: 512,
      onlineCount: 1,
      totalJobs: 1,
      strategy: 'balanced',
    },
    nodes: [
      {
        nodeId: 'node-1',
        hostname: 'winston-dev',
        platform: 'darwin',
        arch: 'arm64',
        hardware: {
          ramBytes: 1,
          ramAvailableBytes: 1,
          cpuCores: 8,
          cpuUsagePercent: 10,
          gpus: [],
          diskTotalBytes: 1,
          diskAvailableBytes: 1,
        },
        models: [],
        status: 'online',
      },
    ],
    jobs: [
      {
        id: 'job-1',
        type: 'task',
        status: 'running',
        model: 'gpt',
        nodeId: 'node-1',
        priority: 'high',
        createdAt: '2026-03-11T00:00:00.000Z',
      },
    ],
    sessions: [
      {
        id: 'sess-1',
        task: 'Fix terminal',
        status: 'active',
        startedAt: '2026-03-11T00:00:00.000Z',
        cost: 2.5,
        model: 'gpt',
      },
    ],
    proposals: [],
    campaigns: [],
    projects: [
      { id: 'p1', name: 'Winston', path: '/Users/mark/sentinel/winston', createdAt: '2026-03-10T00:00:00.000Z' },
      { id: 'p2', name: 'Rustmius', path: '/tmp/Rustmius', createdAt: '2026-03-10T00:00:00.000Z' },
    ],
    requests: [
      {
        id: 'r1',
        projectId: 'p1',
        type: 'feature',
        title: 'Improve terminal split UX',
        description: 'Add resize handles',
        status: 'new',
        priority: 'high',
        impactArea: 'terminal',
        reporter: 'user',
        createdAt: '2026-03-09T00:00:00.000Z',
        updatedAt: '2026-03-09T00:00:00.000Z',
      },
      {
        id: 'r2',
        projectId: 'p2',
        type: 'bug',
        title: 'Clipboard paste fails',
        description: 'Paste fails',
        status: 'blocked',
        priority: 'critical',
        impactArea: 'ux',
        reporter: 'user',
        createdAt: '2026-03-10T00:00:00.000Z',
        updatedAt: '2026-03-10T00:00:00.000Z',
      },
    ],
    metrics: null,
    election: null,
    alerts: [],
    sessionEvents: {},
    campaignEvents: [],
    requestEvents: [],
    loading: false,
    error: null,
    gatewayOnline: true,
    refresh: vi.fn(),
    dismissAlert: vi.fn(),
    clearAlerts: vi.fn(),
  });

  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      if (input === '/api/sentinel/digest') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(digest) });
      }
      if (input === '/api/sentinel/notifications/read') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(notifications.map((entry) => ({ ...entry, readAt: '2026-03-11T09:00:00.000Z' }))),
        });
      }
      if (input === '/api/sentinel/notifications') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(notifications) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, method: init?.method ?? 'GET' }) });
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
});

describe('Dashboard', () => {
  it('shows a dashboard-level request inbox with unread state', async () => {
    render(<Dashboard />);

    expect(await screen.findByText('Request inbox')).toBeInTheDocument();
    expect(await screen.findByText('Digest summary')).toBeInTheDocument();
    expect(screen.getAllByText('Need reporter reply on Improve terminal split UX').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Requests \(2\) · 1 unread/i })).toBeInTheDocument();
  });

  it('opens the requests workspace from an inbox notification and marks it read', async () => {
    render(<Dashboard />);

    fireEvent.click((await screen.findAllByText('Need reporter reply on Improve terminal split UX'))[0]!);

    await waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([input, init]) =>
              input === '/api/sentinel/notifications/read' &&
              (init as RequestInit | undefined)?.method === 'POST' &&
              (init as RequestInit | undefined)?.body === JSON.stringify({ ids: ['n1'] }),
          ),
      ).toBe(true),
    );
    expect(window.location.search).toContain('requestsProject=p1');
    expect(window.location.search).toContain('requestsId=r1');
    expect(await screen.findByTestId('request-list')).toBeInTheDocument();
  });
});
