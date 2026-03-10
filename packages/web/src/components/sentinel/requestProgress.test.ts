import { describe, expect, it } from 'vitest';
import type { CampaignInfo, ProposalInfo, RequestInfo, SessionInfo } from './types.js';
import { getRequestProgress } from './requestProgress.js';

const baseRequest: RequestInfo = {
  id: 'r1',
  projectId: 'p1',
  type: 'feature',
  title: 'Improve terminal copy',
  description: 'Copy/paste should work everywhere.',
  status: 'new',
  priority: 'high',
  impactArea: 'terminal',
  reporter: 'user',
  createdAt: '2026-03-08T00:00:00.000Z',
  updatedAt: '2026-03-08T00:00:00.000Z',
};

describe('getRequestProgress', () => {
  it('marks done requests as shipped', () => {
    const summary = getRequestProgress({
      ...baseRequest,
      status: 'done',
      links: [
        {
          id: 'commit-1',
          requestId: 'r1',
          linkType: 'commit',
          externalId: 'abc123',
          createdAt: '2026-03-09T00:00:00.000Z',
        },
      ],
    });

    expect(summary.headline).toBe('Shipped');
    expect(summary.badges.map((badge) => badge.label)).toContain('Shipped');
    expect(summary.steps.find((step) => step.key === 'shipped')?.state).toBe('current');
  });

  it('promotes proposal-linked requests into planning', () => {
    const proposals: ProposalInfo[] = [
      {
        id: 'prop-1',
        title: 'Terminal copy plan',
        type: 'feature',
        status: 'approved',
        impact: 'high',
        author: 'pm',
        createdAt: '2026-03-08T01:00:00.000Z',
      },
    ];

    const summary = getRequestProgress(
      {
        ...baseRequest,
        status: 'triaged',
        links: [
          {
            id: 'proposal-1',
            requestId: 'r1',
            linkType: 'proposal',
            externalId: 'prop-1',
            createdAt: '2026-03-08T01:00:00.000Z',
          },
        ],
      },
      { proposals },
    );

    expect(summary.stage).toBe('planned');
    expect(summary.headline).toBe('Proposal ready');
    expect(summary.badges.map((badge) => badge.label)).toContain('Proposal linked');
  });

  it('uses live campaign state when a linked campaign is available', () => {
    const campaigns: CampaignInfo[] = [
      {
        id: 'camp-1',
        name: 'Terminal hardening',
        status: 'running',
        mode: 'iterative',
        totalFeatures: 4,
        completedCount: 1,
        failedCount: 0,
        totalCost: 12,
        budget: 100,
        createdAt: '2026-03-08T02:00:00.000Z',
        updatedAt: '2026-03-08T03:00:00.000Z',
      },
    ];

    const summary = getRequestProgress(
      {
        ...baseRequest,
        status: 'in_progress',
        links: [
          {
            id: 'campaign-1',
            requestId: 'r1',
            linkType: 'campaign',
            externalId: 'camp-1',
            createdAt: '2026-03-08T02:00:00.000Z',
          },
        ],
      },
      { campaigns },
    );

    expect(summary.headline).toBe('Campaign running');
    expect(summary.badges.map((badge) => badge.label)).toContain('Campaign running');
  });

  it('emits execution milestones from linked work', () => {
    const sessions: SessionInfo[] = [
      {
        id: 'sess-1',
        task: 'Fix copy path',
        status: 'running',
        startedAt: '2026-03-08T04:00:00.000Z',
        cost: 4.2,
        model: 'gpt-5',
      },
    ];

    const summary = getRequestProgress(
      {
        ...baseRequest,
        status: 'in_progress',
        links: [
          {
            id: 'link-pr',
            requestId: 'r1',
            linkType: 'pr',
            externalId: 'PR-42',
            createdAt: '2026-03-09T08:00:00.000Z',
          },
          {
            id: 'link-session',
            requestId: 'r1',
            linkType: 'session',
            externalId: 'sess-1',
            createdAt: '2026-03-09T06:00:00.000Z',
          },
        ],
      },
      { sessions },
    );

    expect(summary.milestones[0]?.title).toBe('PR linked');
    expect(summary.milestones[0]?.detail).toBe('PR-42');
    expect(summary.milestones[1]?.title).toBe('Session linked');
  });
});
