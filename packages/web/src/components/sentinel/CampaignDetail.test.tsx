// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CampaignDetail from './CampaignDetail';
import type { CampaignDetail as CampaignDetailType, CampaignInfo, SessionEventData, SessionInfo } from './types';

const sentinelState: {
  sessions: SessionInfo[];
  sessionEvents: Record<string, SessionEventData[]>;
  campaignEvents: Array<{
    id: string;
    campaignId?: string;
    sessionId?: string;
    featureName?: string;
    nodeId?: string;
    batchId?: string;
    title: string;
    detail?: string;
    timestamp: string;
    eventType: string;
    raw: Record<string, unknown>;
  }>;
} = {
  sessions: [],
  sessionEvents: {},
  campaignEvents: [],
};

vi.mock('./useSentinel', () => ({
  useSentinel: () => sentinelState,
}));

function makeCampaign(overrides: Partial<CampaignInfo>): CampaignInfo {
  return {
    id: overrides.id ?? 'campaign-1',
    name: overrides.name ?? 'Campaign',
    status: overrides.status ?? 'running',
    mode: overrides.mode ?? 'iterative',
    totalFeatures: overrides.totalFeatures ?? 4,
    completedCount: overrides.completedCount ?? 1,
    failedCount: overrides.failedCount ?? 1,
    totalCost: overrides.totalCost ?? 20,
    budget: overrides.budget ?? 100,
    createdAt: overrides.createdAt ?? '2026-03-09T10:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-03-09T11:00:00.000Z',
    currentIteration: overrides.currentIteration ?? 2,
    maxIterations: overrides.maxIterations ?? 8,
    clusterTier: overrides.clusterTier,
    maxParallelism: overrides.maxParallelism,
  };
}

function makeDetail(overrides: Partial<CampaignDetailType>): CampaignDetailType {
  return {
    ...makeCampaign(overrides),
    northStarPath: overrides.northStarPath ?? '/tmp/north-star.yaml',
    features: overrides.features ?? [],
    completedWork: overrides.completedWork ?? [],
    failedWork: overrides.failedWork ?? [],
  };
}

beforeEach(() => {
  sentinelState.sessions = [
    {
      id: 'sess-1',
      task: 'Implement shell UX polish',
      status: 'active',
      phase: 'executor',
      startedAt: '2026-03-09T10:20:00.000Z',
      cost: 4.2,
      model: 'gpt-5-codex',
    },
  ];
  sentinelState.sessionEvents = {
    'sess-1': [
      {
        phase: 'executor',
        agentRole: 'executor',
        message: 'Applying terminal split improvements',
        progress: 60,
        timestamp: '2026-03-09T10:30:00.000Z',
        eventType: 'session_phase',
      },
    ],
  };
  sentinelState.campaignEvents = [
    {
      id: 'camp-live-1',
      campaignId: 'campaign-1',
      sessionId: 'sess-1',
      featureName: 'Terminal shell UX',
      title: 'Node assigned',
      detail: 'Terminal shell UX · node node-a',
      timestamp: '2026-03-09T10:31:00.000Z',
      eventType: 'EventNodeAssigned',
      raw: {},
    },
  ];
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CampaignDetail', () => {
  it('renders mission panel, inferred timeline, and linked session actions', async () => {
    const detail = makeDetail({
      features: [
        {
          name: 'Terminal shell UX',
          description: 'Improve shell quick actions',
          status: 'running',
          sessionId: 'sess-1',
          branch: 'feat/shell-ux',
          cost: 3.2,
          score: 0,
          startedAt: '2026-03-09T10:22:00.000Z',
          dependsOn: [],
        },
        {
          name: 'Clipboard flow',
          description: 'Fix clipboard regressions',
          status: 'failed',
          sessionId: 'sess-2',
          branch: 'fix/clipboard',
          prNumber: 17,
          prUrl: 'https://example.com/pr/17',
          cost: 2.1,
          score: 4.4,
          completedAt: '2026-03-09T10:40:00.000Z',
          dependsOn: [],
        },
      ],
      failedWork: [
        { id: 'w1', title: 'Retry clipboard edge case', description: 'Handle alternate paste path', cost: 1.1 },
      ],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => detail,
      }),
    );

    const onOpenSession = vi.fn();
    render(
      <CampaignDetail
        campaignId="campaign-1"
        campaign={makeCampaign({ id: 'campaign-1' })}
        onOpenSession={onOpenSession}
      />,
    );

    await waitFor(() => expect(screen.getByText('Campaign summary')).toBeInTheDocument());
    expect(screen.getByText('Current activity')).toBeInTheDocument();
    expect(screen.getByText('Recent activity')).toBeInTheDocument();
    expect(screen.getByText('Linked assets')).toBeInTheDocument();
    expect(screen.getByText('Implement shell UX polish')).toBeInTheDocument();
    expect(screen.getByText('Feature started')).toBeInTheDocument();
    expect(screen.getByText('Node assigned')).toBeInTheDocument();
    expect(screen.getByText('Clipboard flow · PR #17')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /open session/i })[0]!);
    expect(onOpenSession).toHaveBeenCalledWith('sess-1');
  });

  it('renders an error state when detail loading fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
      }),
    );

    render(
      <CampaignDetail campaignId="campaign-1" campaign={makeCampaign({ id: 'campaign-1', status: 'completed' })} />,
    );

    await waitFor(() => expect(screen.getByText('Error: HTTP 502')).toBeInTheDocument());
  });
});
