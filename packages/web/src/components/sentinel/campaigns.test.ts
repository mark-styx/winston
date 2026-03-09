import { describe, expect, it } from 'vitest';
import type { CampaignInfo } from './types';
import {
  buildCampaignView,
  compareCampaignAttention,
  getAttentionCampaigns,
  getCampaignHealth,
  getCampaignBudgetBurn,
} from './campaigns';

function makeCampaign(overrides: Partial<CampaignInfo>): CampaignInfo {
  return {
    id: overrides.id ?? 'campaign-1',
    name: overrides.name ?? 'Campaign',
    status: overrides.status ?? 'running',
    mode: overrides.mode ?? 'iterative',
    totalFeatures: overrides.totalFeatures ?? 5,
    completedCount: overrides.completedCount ?? 1,
    failedCount: overrides.failedCount ?? 0,
    totalCost: overrides.totalCost ?? 10,
    budget: overrides.budget ?? 100,
    createdAt: overrides.createdAt ?? '2026-03-09T10:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-03-09T10:00:00.000Z',
    currentIteration: overrides.currentIteration,
    maxIterations: overrides.maxIterations,
    clusterTier: overrides.clusterTier,
    maxParallelism: overrides.maxParallelism,
  };
}

describe('campaigns view model', () => {
  it('prioritizes failed work, paused work, and budget risk in attention order', () => {
    const failed = makeCampaign({
      id: 'failed',
      name: 'Failed work',
      failedCount: 2,
      updatedAt: '2026-03-09T08:00:00.000Z',
    });
    const paused = makeCampaign({
      id: 'paused',
      name: 'Paused work',
      status: 'paused',
      updatedAt: '2026-03-09T09:00:00.000Z',
    });
    const budgetRisk = makeCampaign({
      id: 'budget',
      name: 'Budget risk',
      totalCost: 95,
      budget: 100,
      updatedAt: '2026-03-09T07:00:00.000Z',
    });
    const healthy = makeCampaign({ id: 'healthy', name: 'Healthy', updatedAt: '2026-03-09T11:00:00.000Z' });

    expect([failed, paused, budgetRisk, healthy].sort(compareCampaignAttention).map((c) => c.id)).toEqual([
      'failed',
      'paused',
      'budget',
      'healthy',
    ]);
  });

  it('filters the active view by saved view, status, mode, and query', () => {
    const campaigns = [
      makeCampaign({ id: 'a', name: 'Terminal polish', status: 'running', mode: 'iterative' }),
      makeCampaign({ id: 'b', name: 'Cluster rollout', status: 'paused', mode: 'distributed' }),
      makeCampaign({ id: 'c', name: 'Done', status: 'completed', mode: 'legacy' }),
    ];

    const filtered = buildCampaignView(campaigns, {
      query: 'cluster',
      status: 'paused',
      mode: 'distributed',
      sort: 'attention',
      savedView: 'paused',
      section: 'active',
    });

    expect(filtered.map((campaign) => campaign.id)).toEqual(['b']);
  });

  it('returns recent completed items in history view', () => {
    const older = makeCampaign({ id: 'older', status: 'completed', updatedAt: '2026-03-07T10:00:00.000Z' });
    const newer = makeCampaign({ id: 'newer', status: 'completed', updatedAt: '2026-03-09T10:00:00.000Z' });
    const failed = makeCampaign({ id: 'failed', status: 'failed', updatedAt: '2026-03-08T10:00:00.000Z' });

    const filtered = buildCampaignView([older, newer, failed], {
      query: '',
      status: 'all',
      mode: 'all',
      sort: 'updated',
      savedView: 'completed_recently',
      section: 'history',
    });

    expect(filtered.map((campaign) => campaign.id)).toEqual(['newer', 'older']);
  });

  it('derives health and budget burn labels consistently', () => {
    const atRisk = makeCampaign({ totalCost: 90, budget: 100 });
    expect(getCampaignBudgetBurn(atRisk)).toBe(0.9);
    expect(getCampaignHealth(atRisk).label).toBe('budget risk');
  });

  it('returns top attention campaigns only from active work', () => {
    const campaigns = [
      makeCampaign({ id: 'healthy', name: 'Healthy' }),
      makeCampaign({ id: 'failed', name: 'Failed work', failedCount: 1 }),
      makeCampaign({ id: 'done', name: 'Done', status: 'completed' }),
    ];

    expect(getAttentionCampaigns(campaigns, 2).map((campaign) => campaign.id)).toEqual(['failed', 'healthy']);
  });
});
