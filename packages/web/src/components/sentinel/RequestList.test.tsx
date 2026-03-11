// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import RequestList from './RequestList';
import type {
  ProjectInfo,
  RequestDigestInfo,
  RequestInfo,
  RequestNotificationInfo,
  RequestRefinementMetricsInfo,
} from './types';

const projects: ProjectInfo[] = [
  { id: 'p1', name: 'Winston', path: '/Users/mark/sentinel/winston', createdAt: '2026-03-08T00:00:00.000Z' },
  { id: 'p2', name: 'Rustmius', path: '/tmp/Rustmius', createdAt: '2026-03-08T00:00:00.000Z' },
];

const requests: RequestInfo[] = [
  {
    id: 'r1',
    projectId: 'p1',
    type: 'feature',
    title: 'Improve terminal split UX',
    description: 'Add resize handles and quick presets',
    status: 'new',
    priority: 'high',
    impactArea: 'terminal',
    affectedUsers: 3,
    isBlocking: true,
    affectedScope: 'Support team',
    duplicateCount: 1,
    aggregateAffectedUsers: 5,
    aggregateBlockingCount: 2,
    reporter: 'user',
    watchers: ['local-user'],
    nextActionOwner: 'reporter',
    nextActionLabel: 'Need reporter reply',
    lastActivityActor: 'triager-1',
    lastActivitySummary: 'Waiting on reporter follow-up',
    triage: {
      suggestedPriority: 'critical',
      suggestedImpactArea: 'terminal',
      confidence: 'high',
      summary: 'Awaiting first triage. 2 missing detail item(s). Themes: Terminal, Layout.',
      rationale: ['A reporter marked this as blocking work.', '5 affected users suggests elevated impact.'],
      missingInformation: [
        'Add reproducibility details or clear steps to reproduce the bug.',
        'Attach a screenshot so triage can see the failure mode quickly.',
      ],
      riskFlags: [
        { code: 'awaiting_first_triage', label: 'Awaiting first triage', severity: 'danger' },
        { code: 'waiting_on_reporter', label: 'Waiting on reporter reply', severity: 'warning' },
      ],
      themes: ['Terminal', 'Layout'],
      llmRefinement: {
        status: 'complete',
        mode: 'background',
        generatedAt: '2026-03-08T01:05:00.000Z',
        summary: 'The request is terminal layout work and likely overlaps with related split usability asks.',
        suggestedPriority: 'critical',
        suggestedImpactArea: 'terminal',
        missingInformation: ['Clarify whether the issue affects only split panes or all terminal layouts.'],
        themes: ['Terminal', 'Workflow'],
        duplicateHints: [
          {
            requestId: 'r4',
            title: 'Terminal resize layout regression',
            score: 0.84,
            reasons: ['Resize-related terminal layout issue'],
          },
        ],
        rationale: ['Blocking impact plus duplicate reports suggest a high-priority terminal workflow issue.'],
        confidence: 'medium',
        warnings: [],
      },
    },
    createdAt: '2026-03-08T01:00:00.000Z',
    updatedAt: '2026-03-08T01:00:00.000Z',
  },
  {
    id: 'r2',
    projectId: 'p2',
    type: 'bug',
    title: 'Clipboard paste fails',
    description: 'Paste fails in command prompt mode',
    status: 'triaged',
    priority: 'critical',
    impactArea: 'ux',
    reporter: 'user',
    watchers: ['triager-1'],
    nextActionOwner: 'team',
    nextActionLabel: 'Needs implementation review',
    lastActivityActor: 'triager-1',
    lastActivitySummary: 'triager-1 added a comment',
    triage: {
      suggestedPriority: 'critical',
      suggestedImpactArea: 'ux',
      confidence: 'medium',
      summary: 'Triage aging without execution. Themes: Clipboard, User experience.',
      rationale: ['Open bugs should be triaged at least as high priority.'],
      missingInformation: [],
      riskFlags: [{ code: 'triage_aging', label: 'Triage aging without execution', severity: 'warning' }],
      themes: ['Clipboard'],
    },
    createdAt: '2026-03-08T02:00:00.000Z',
    updatedAt: '2026-03-08T02:00:00.000Z',
  },
  {
    id: 'r3',
    projectId: 'p1',
    type: 'feedback',
    title: 'Shipped compact mode',
    description: 'Reporter confirmed the fix is live',
    status: 'done',
    priority: 'low',
    impactArea: 'ux',
    reporter: 'user',
    watchers: ['local-user', 'triager-1'],
    nextActionOwner: 'none',
    lastActivityActor: 'admin-1',
    lastActivitySummary: 'Changed status to done',
    triage: {
      suggestedPriority: 'low',
      suggestedImpactArea: 'ux',
      confidence: 'low',
      summary: 'Awaiting closure confirmation.',
      rationale: [],
      missingInformation: [],
      riskFlags: [{ code: 'awaiting_confirmation', label: 'Awaiting closure confirmation', severity: 'info' }],
      themes: ['User experience'],
    },
    createdAt: '2026-03-08T04:00:00.000Z',
    updatedAt: '2026-03-09T04:00:00.000Z',
  },
  {
    id: 'r4',
    projectId: 'p1',
    type: 'bug',
    title: 'Terminal resize layout regression',
    description: 'Another report about the terminal layout after resizing.',
    status: 'triaged',
    priority: 'high',
    impactArea: 'terminal',
    reporter: 'other-user',
    duplicateCount: 2,
    aggregateAffectedUsers: 9,
    watchers: ['triager-1'],
    nextActionOwner: 'team',
    nextActionLabel: 'Needs implementation review',
    triage: {
      suggestedPriority: 'critical',
      suggestedImpactArea: 'terminal',
      confidence: 'high',
      summary: 'Multiple blocking reports. Themes: Terminal, Layout.',
      rationale: ['9 affected users suggests elevated impact.'],
      missingInformation: ['Attach a screenshot so triage can see the failure mode quickly.'],
      riskFlags: [{ code: 'multi_blocking_reports', label: 'Multiple blocking reports', severity: 'danger' }],
      themes: ['Terminal', 'Layout'],
    },
    createdAt: '2026-03-08T05:00:00.000Z',
    updatedAt: '2026-03-09T05:00:00.000Z',
  },
  {
    id: 'r5',
    projectId: 'p2',
    type: 'bug',
    title: 'Blocked deployment follow-up',
    description: 'The issue is blocked on an external dependency and has been idle too long.',
    status: 'blocked',
    priority: 'high',
    impactArea: 'infra',
    reporter: 'ops-user',
    watchers: ['triager-1'],
    nextActionOwner: 'team',
    nextActionLabel: 'Need vendor response',
    triage: {
      suggestedPriority: 'critical',
      suggestedImpactArea: 'infra',
      confidence: 'high',
      summary: 'Blocked and stale.',
      rationale: ['Blocked work has gone stale and needs intervention.'],
      missingInformation: [],
      riskFlags: [{ code: 'blocked_stale', label: 'Blocked and stale', severity: 'danger' }],
      themes: ['Automation'],
    },
    createdAt: '2026-03-07T05:00:00.000Z',
    updatedAt: '2026-03-10T05:00:00.000Z',
  },
];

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
    requestId: 'r3',
    projectId: 'p1',
    requestTitle: 'Shipped compact mode',
    kind: 'status_changed',
    title: 'Request shipped: Shipped compact mode',
    message: 'admin-1 changed status to done.',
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
    blocked: 0,
    shipped: 1,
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
    {
      requestId: 'r3',
      projectId: 'p1',
      requestTitle: 'Shipped compact mode',
      status: 'done',
      priority: 'low',
      nextActionOwner: 'none',
      updatedAt: '2026-03-09T08:00:00.000Z',
      lastNotificationAt: '2026-03-09T08:00:00.000Z',
      notificationCount: 1,
      unreadCount: 0,
      kinds: ['status_changed'],
      title: 'Request shipped: Shipped compact mode',
      message: 'admin-1 changed status to done.',
    },
  ],
};

const refinementMetrics: RequestRefinementMetricsInfo = {
  generatedAt: '2026-03-11T09:10:00.000Z',
  projectId: 'p1',
  counts: {
    pending: 1,
    queued: 3,
    manualRefreshes: 1,
    succeeded: 2,
    failed: 1,
    cacheHits: 1,
    applied: 1,
    disagreed: 1,
  },
  rates: {
    applyRate: 0.5,
    disagreementRate: 0.5,
  },
  latencyBuckets: {
    under1s: 0,
    under5s: 2,
    under15s: 1,
    over15s: 0,
  },
  lastActivityAt: '2026-03-11T09:10:00.000Z',
  lastSuccessAt: '2026-03-11T09:05:00.000Z',
  lastFailureAt: '2026-03-11T09:02:00.000Z',
};

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: vi.fn().mockResolvedValue(undefined),
    },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/triage-refinement/refresh')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
      }
      if (url.includes('/triage-refinement/metrics')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(refinementMetrics) });
      }
      if (url.includes('/digest/preferences')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ actor: 'local-user', cadence: 'weekly' }) });
      }
      if (url.includes('/digest/viewed')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ actor: 'local-user' }) });
      }
      if (url.includes('/digest')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(digest) });
      }
      if (url.includes('/notifications/read')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(notifications.map((entry) => ({ ...entry, readAt: new Date().toISOString() }))),
        });
      }
      if (url.includes('/notifications')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(notifications) });
      }
      if (url.includes('/watch')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
      }
      if (url.includes('/duplicate')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
      }
      if (url.includes('/closure-feedback')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, reopened: true }) });
      }
      if (url.includes('/api/sentinel/requests/r1') && init?.method === 'PATCH') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
      }
      if (url.includes('/next-action')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
      }
      if (url.includes('/requests/bulk')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              action: 'transition',
              total: 1,
              succeeded: 1,
              failed: 0,
              results: [{ id: 'r1', ok: true }],
            }),
        });
      }
      if (url.includes('/events')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve([
              {
                id: 'e1',
                requestId: 'r1',
                actor: 'user',
                eventType: 'created',
                payload: {},
                createdAt: new Date().toISOString(),
              },
            ]),
        });
      }
      if (url.includes('/comments')) {
        if (init?.method === 'POST') {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ id: 'c-new' }) });
        }
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve([
              {
                id: 'c-public',
                requestId: 'r1',
                author: 'triager-1',
                body: 'A fix is in review.',
                visibility: 'public',
                kind: 'status_update',
                createdAt: '2026-03-09T07:00:00.000Z',
              },
              {
                id: 'c-internal',
                requestId: 'r1',
                author: 'triager-1',
                body: 'Need to validate on the customer workspace.',
                visibility: 'internal',
                kind: 'note',
                createdAt: '2026-03-09T07:30:00.000Z',
              },
            ]),
        });
      }
      if (url.includes('/links')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      }
      if (url.includes('/attachments')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve([
              {
                id: 'a1',
                requestId: 'r1',
                kind: 'screenshot',
                filename: 'terminal.png',
                contentType: 'image/png',
                sizeBytes: 2048,
                createdAt: new Date().toISOString(),
                analysisStatus: 'complete',
                analysisUpdatedAt: new Date().toISOString(),
                analysisCached: true,
                url: '/api/sentinel/requests/r1/attachments/a1/content',
                analysis: {
                  summary: 'Prompt is clipped at the bottom edge.',
                  mode: 'ocr_summary',
                  observations: ['Prompt overlaps border'],
                  extractedText: 'npm run dev',
                },
              },
            ]),
        });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'not found' }) });
    }),
  );
});

afterEach(() => {
  window.history.replaceState({}, '', '/');
  vi.restoreAllMocks();
});

describe('RequestList', () => {
  it('renders request rows and filters by project', async () => {
    const { container } = render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Clipboard paste fails').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Shipped compact mode').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Need reporter reply').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Watching').length).toBeGreaterThan(0);
    expect(screen.getByText('Matches baseline')).toBeInTheDocument();
    expect(screen.getByText('Reporter visibility')).toBeInTheDocument();
    expect(screen.getByText('Refinement health')).toBeInTheDocument();
    expect(screen.getAllByText('Need reporter reply on Improve terminal split UX').length).toBeGreaterThan(0);

    const selects = container.querySelectorAll('select');
    fireEvent.change(selects[0]!, { target: { value: 'p1' } });

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    expect(screen.queryAllByText('Clipboard paste fails')).toHaveLength(0);
  });

  it('filters by text query', async () => {
    const { container } = render(<RequestList projects={projects} requests={requests} />);
    await waitFor(() => expect(screen.getAllByText('Clipboard paste fails').length).toBeGreaterThan(0));

    const input = container.querySelector(
      'input[placeholder="Search title, description, or reporter"]',
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'clipboard' } });

    await waitFor(() => expect(screen.queryAllByText('Improve terminal split UX')).toHaveLength(0));
    expect(screen.getAllByText('Clipboard paste fails').length).toBeGreaterThan(0);
  });

  it('shows reopen controls for terminal-status requests', async () => {
    const terminalRequests: RequestInfo[] = [
      { ...requests[0]!, status: 'done', id: 'r-done', updatedAt: '2026-03-08T03:00:00.000Z' },
    ];
    render(<RequestList projects={projects} requests={terminalRequests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    expect(screen.getByPlaceholderText('Reason for reopening')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeDisabled();
  });

  it('renders screenshot evidence in request detail', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getByText('Prompt is clipped at the bottom edge.')).toBeInTheDocument());
    expect(screen.getByText('Reporter updates')).toBeInTheDocument();
    expect(screen.getByText('Internal notes')).toBeInTheDocument();
    expect(screen.getByText('A fix is in review.')).toBeInTheDocument();
    expect(screen.getByText('Need to validate on the customer workspace.')).toBeInTheDocument();
    expect(screen.getByText('Prompt overlaps border')).toBeInTheDocument();
    expect(screen.getByText('terminal.png')).toBeInTheDocument();
    expect(screen.getByText('Analysis ready')).toBeInTheDocument();
    expect(screen.getByText('OCR summary')).toBeInTheDocument();
    expect(screen.getByText('Cached analysis')).toBeInTheDocument();
    expect(
      screen.getByText('Direct image parsing was unavailable. This summary was derived from OCR text.'),
    ).toBeInTheDocument();
  });

  it('shows pending screenshot analysis state in request detail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/events') || url.includes('/comments') || url.includes('/links')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
        }
        if (url.includes('/attachments')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve([
                {
                  id: 'a-pending',
                  requestId: 'r1',
                  kind: 'screenshot',
                  filename: 'queued-terminal.png',
                  contentType: 'image/png',
                  sizeBytes: 1024,
                  createdAt: new Date().toISOString(),
                  analysisStatus: 'pending',
                  url: '/api/sentinel/requests/r1/attachments/a-pending/content',
                },
              ]),
          });
        }
        return Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'not found' }) });
      }),
    );

    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getByText('Queued for analysis')).toBeInTheDocument());
    expect(screen.getByText('Screenshot analysis will run in the background after upload.')).toBeInTheDocument();
  });

  it('applies saved views for needs triage and recently shipped', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole('button', { name: /Needs triage/i }));
    await waitFor(() => expect(screen.queryAllByText('Clipboard paste fails')).toHaveLength(0));
    expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Shipped compact mode')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /Recently shipped/i }));
    await waitFor(() => expect(screen.getAllByText('Shipped compact mode').length).toBeGreaterThan(0));
    expect(screen.queryAllByText('Improve terminal split UX')).toHaveLength(0);
  });

  it('applies risk-focused saved views for aging triage, blocked work, and danger items', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole('button', { name: /Aging triage/i }));
    await waitFor(() => expect(screen.getAllByText('Clipboard paste fails').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Blocked deployment follow-up/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Blocked too long/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Blocked deployment follow-up/i })).toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: /Clipboard paste fails/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /High risk/i }));
    await waitFor(() => expect(screen.getAllByText('Blocked deployment follow-up').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Terminal resize layout regression').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Shipped compact mode')).toHaveLength(0);
  });

  it('renders board mode grouped by status', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: 'View board' }));

    expect(screen.getByTestId('request-board-column-new')).toBeInTheDocument();
    expect(screen.getByTestId('request-board-column-triaged')).toBeInTheDocument();
    expect(screen.getByTestId('request-board-column-done')).toBeInTheDocument();
    expect(screen.getAllByText('Clipboard paste fails').length).toBeGreaterThan(0);
  });

  it('promotes linked work into list and detail progress UI', async () => {
    const progressRequests: RequestInfo[] = [
      {
        ...requests[0]!,
        status: 'in_progress',
        links: [
          {
            id: 'link-campaign-1',
            requestId: 'r1',
            linkType: 'campaign',
            externalId: 'camp-1',
            createdAt: '2026-03-09T10:00:00.000Z',
          },
          {
            id: 'link-pr-1',
            requestId: 'r1',
            linkType: 'pr',
            externalId: 'PR-22',
            createdAt: '2026-03-09T11:00:00.000Z',
          },
        ],
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/notifications')) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
        if (url.includes('/events') || url.includes('/comments') || url.includes('/attachments')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
        }
        if (url.includes('/links')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve([
                {
                  id: 'link-campaign-1',
                  requestId: 'r1',
                  linkType: 'campaign',
                  externalId: 'camp-1',
                  createdAt: '2026-03-09T10:00:00.000Z',
                },
                {
                  id: 'link-pr-1',
                  requestId: 'r1',
                  linkType: 'pr',
                  externalId: 'PR-22',
                  createdAt: '2026-03-09T11:00:00.000Z',
                },
              ]),
          });
        }
        return Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'not found' }) });
      }),
    );

    render(<RequestList projects={projects} requests={progressRequests} />);

    await waitFor(() => expect(screen.getAllByText('Campaign linked').length).toBeGreaterThan(0));
    expect(screen.getByText('Execution milestones')).toBeInTheDocument();
    expect(screen.getAllByText('PR linked').length).toBeGreaterThan(0);
    expect(screen.getAllByText('PR-22').length).toBeGreaterThan(0);
  });

  it('restores workspace state from the URL and responds to history navigation', async () => {
    window.history.replaceState(
      {},
      '',
      '/?requestsProject=p1&requestsView=aging_triage&requestsLayout=board&requestsQ=terminal&requestsId=r1',
    );

    const { container } = render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getByTestId('request-board-column-new')).toBeInTheDocument());
    const selects = container.querySelectorAll('select');
    const searchInput = container.querySelector(
      'input[placeholder="Search title, description, or reporter"]',
    ) as HTMLInputElement;
    expect((selects[0] as HTMLSelectElement).value).toBe('p1');
    expect(searchInput.value).toBe('terminal');
    expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0);

    act(() => {
      window.history.replaceState({}, '', '/?requestsProject=p2&requestsQ=clipboard&requestsId=r2');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    await waitFor(() => expect(searchInput.value).toBe('clipboard'));
    expect((selects[0] as HTMLSelectElement).value).toBe('p2');
    expect(screen.getAllByText('Clipboard paste fails').length).toBeGreaterThan(0);
  });

  it('copies a shareable workspace link', async () => {
    const { container } = render(<RequestList projects={projects} requests={requests} />);
    const writeText = vi.mocked(window.navigator.clipboard.writeText);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    const selects = container.querySelectorAll('select');
    fireEvent.change(selects[0]!, { target: { value: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: /Needs triage/i }));
    fireEvent.click(screen.getByRole('button', { name: 'View board' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy view link' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('requestsProject=p1'));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('requestsView=needs_triage'));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('requestsLayout=board'));
    expect(screen.getByText('Workspace link copied to clipboard.')).toBeInTheDocument();
  });

  it('renders triage signals and applies suggested priority from the triage assistant', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    expect(screen.getByText('Triage signals')).toBeInTheDocument();
    expect(screen.getByText('Terminal • 2')).toBeInTheDocument();
    expect(screen.getAllByText('Awaiting first triage').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText('Improve terminal split UX')[0]!);
    expect(await screen.findByText('Triage assistant')).toBeInTheDocument();
    expect(screen.getByText('Attach a screenshot so triage can see the failure mode quickly.')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Use suggestion' })[0]!);

    await waitFor(() => {
      const patchCall = vi
        .mocked(fetch)
        .mock.calls.find(([input, init]) => input === '/api/sentinel/requests/r1' && init?.method === 'PATCH');
      expect(patchCall).toBeDefined();
      expect(JSON.parse(String(patchCall?.[1]?.body ?? '{}'))).toMatchObject({ priority: 'critical' });
    });
  });

  it('renders llm refinement details and applies refined priority suggestions', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    fireEvent.click(screen.getAllByText('Improve terminal split UX')[0]!);
    expect(await screen.findByText('LLM refinement')).toBeInTheDocument();
    expect(
      screen.getByText('The request is terminal layout work and likely overlaps with related split usability asks.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Terminal resize layout regression').length).toBeGreaterThan(0);
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getAllByText('Matches baseline').length).toBeGreaterThan(0);
    expect(screen.getByText('50% disagreement')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Use refinement' }));

    await waitFor(() => {
      const patchCall = vi
        .mocked(fetch)
        .mock.calls.find(([input, init]) => input === '/api/sentinel/requests/r1' && init?.method === 'PATCH');
      expect(patchCall).toBeDefined();
      expect(JSON.parse(String(patchCall?.[1]?.body ?? '{}'))).toMatchObject({
        priority: 'critical',
        triageSource: 'llm_refinement',
        triageSourceField: 'priority',
      });
    });
  });

  it('refreshes llm refinement from the detail view', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    fireEvent.click(screen.getAllByText('Improve terminal split UX')[0]!);
    expect(await screen.findByText('Refresh refinement')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Refresh refinement' }));

    await waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([input, init]) =>
              input === '/api/sentinel/requests/r1/triage-refinement/refresh' &&
              (init as RequestInit | undefined)?.method === 'POST',
          ),
      ).toBe(true),
    );
  });

  it('posts follow-up and watch actions from the detail view', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('Improve terminal split UX')[0]!);
    await waitFor(() => expect(screen.getByText('Unfollow updates')).toBeInTheDocument());

    fireEvent.click(screen.getAllByRole('button', { name: 'Need reporter reply' })[1]!);
    await waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([input, init]) =>
              input === '/api/sentinel/requests/r1/next-action' &&
              (init as RequestInit | undefined)?.method === 'POST' &&
              (init as RequestInit | undefined)?.body ===
                JSON.stringify({ owner: 'reporter', label: 'Need reporter reply' }),
          ),
      ).toBe(true),
    );

    fireEvent.change(screen.getByDisplayValue('Leave follow-up unchanged'), { target: { value: 'team' } });
    fireEvent.change(screen.getByPlaceholderText('Optional follow-up note'), { target: { value: 'Need logs' } });
    fireEvent.change(screen.getByDisplayValue('Internal note'), { target: { value: 'public' } });
    fireEvent.change(screen.getByPlaceholderText('Add a reporter-visible status update'), {
      target: { value: 'Please send logs.' },
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Post update' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Post update' }));

    await waitFor(() =>
      expect(
        vi.mocked(fetch).mock.calls.some(
          ([input, init]) =>
            input === '/api/sentinel/requests/r1/comments' &&
            (init as RequestInit | undefined)?.method === 'POST' &&
            (init as RequestInit | undefined)?.body ===
              JSON.stringify({
                body: 'Please send logs.',
                visibility: 'public',
                kind: 'status_update',
                nextActionOwner: 'team',
                nextActionLabel: 'Need logs',
              }),
        ),
      ).toBe(true),
    );

    await waitFor(() => expect(screen.getByRole('button', { name: 'Unfollow updates' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Unfollow updates' }));
    await waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([input, init]) =>
              input === '/api/sentinel/requests/r1/watch' &&
              (init as RequestInit | undefined)?.method === 'POST' &&
              (init as RequestInit | undefined)?.body === JSON.stringify({ watching: false }),
          ),
      ).toBe(true),
    );
  });

  it('records closure feedback from a closed request', async () => {
    const closedRequests: RequestInfo[] = [
      {
        ...requests[2]!,
        id: 'r-closed',
        status: 'done',
        lastClosedAt: '2026-03-09T04:00:00.000Z',
        lastClosedBy: 'admin-1',
        lastClosedStatus: 'done',
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/notifications')) return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
        if (url.includes('/closure-feedback')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ ok: true, reopened: true }),
          });
        }
        if (url.includes('/events') || url.includes('/links') || url.includes('/attachments')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
        }
        if (url.includes('/comments')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
        }
        return Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'not found' }) });
      }),
    );

    render(<RequestList projects={projects} requests={closedRequests} />);

    await waitFor(() => expect(screen.getByText('Closure check')).toBeInTheDocument());
    expect(screen.getByText(/Closed as done on/)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Optional reporter-visible closure note'), {
      target: { value: 'Copy still fails in one path.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Partially solved' }));

    await waitFor(() =>
      expect(
        vi.mocked(fetch).mock.calls.some(
          ([input, init]) =>
            input === '/api/sentinel/requests/r-closed/closure-feedback' &&
            (init as RequestInit | undefined)?.method === 'POST' &&
            (init as RequestInit | undefined)?.body ===
              JSON.stringify({
                outcome: 'partially_solved',
                body: 'Copy still fails in one path.',
              }),
        ),
      ).toBe(true),
    );
  });

  it('applies bulk queue actions from the workspace toolbar', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: /Aging triage/i }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Select visible requests' })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select visible requests' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move to planned' }));

    await waitFor(() => {
      const bulkCall = vi.mocked(fetch).mock.calls.find(([input]) => input === '/api/sentinel/requests/bulk');
      expect(bulkCall).toBeDefined();
      expect((bulkCall?.[1] as RequestInit | undefined)?.method).toBe('POST');
      const payload = JSON.parse(String((bulkCall?.[1] as RequestInit | undefined)?.body ?? '{}')) as {
        action: string;
        ids: string[];
        toStatus: string;
      };
      expect(payload.action).toBe('transition');
      expect(payload.toStatus).toBe('planned');
      expect(payload.ids).toEqual(['r2', 'r1']);
    });
  });

  it('saves impact metadata and links a duplicate request', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    expect(screen.getByText('5 affected • 2 blocking reports • 1 duplicate • Support team')).toBeInTheDocument();
    fireEvent.click(screen.getAllByText('Improve terminal split UX')[0]!);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Blocking' })).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText('Affected users'), { target: { value: '12' } });
    fireEvent.change(screen.getByPlaceholderText('Affected team, account, or workflow'), {
      target: { value: 'Customer success' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Blocking' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save impact' }));

    await waitFor(() =>
      expect(
        vi.mocked(fetch).mock.calls.some(
          ([input, init]) =>
            input === '/api/sentinel/requests/r1' &&
            (init as RequestInit | undefined)?.method === 'PATCH' &&
            (init as RequestInit | undefined)?.body ===
              JSON.stringify({
                affectedUsers: 12,
                isBlocking: false,
                affectedScope: 'Customer success',
              }),
        ),
      ).toBe(true),
    );

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[4] as HTMLSelectElement, { target: { value: 'r4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mark duplicate' }));

    await waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([input, init]) =>
              input === '/api/sentinel/requests/r1/duplicate' &&
              (init as RequestInit | undefined)?.method === 'POST' &&
              (init as RequestInit | undefined)?.body === JSON.stringify({ canonicalId: 'r4' }),
          ),
      ).toBe(true),
    );
  });

  it('marks notifications read and selects the linked request', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() =>
      expect(screen.getAllByText('Need reporter reply on Improve terminal split UX').length).toBeGreaterThan(0),
    );
    fireEvent.click(screen.getAllByText('Need reporter reply on Improve terminal split UX')[0]!);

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
    expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0);
  });

  it('renders digest summary and updates cadence', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    expect(await screen.findByText('Digest summary')).toBeInTheDocument();
    expect(screen.getByText('2 changed')).toBeInTheDocument();
    expect(screen.getByText('2 new since review')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'weekly' }));

    await waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([input, init]) =>
              input === '/api/sentinel/digest/preferences' &&
              (init as RequestInit | undefined)?.method === 'POST' &&
              (init as RequestInit | undefined)?.body === JSON.stringify({ cadence: 'weekly' }),
          ),
      ).toBe(true),
    );
  });
});
