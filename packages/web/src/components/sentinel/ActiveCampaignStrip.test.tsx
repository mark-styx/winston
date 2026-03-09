// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ActiveCampaignStrip from './ActiveCampaignStrip';
import type { CampaignInfo } from './types';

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

describe('ActiveCampaignStrip', () => {
  it('shows active campaigns ordered by attention and routes to needs-attention view', () => {
    const onOpenCampaigns = vi.fn();
    render(
      <ActiveCampaignStrip
        campaigns={[
          makeCampaign({ id: 'healthy', name: 'Healthy campaign', updatedAt: '2026-03-09T11:00:00.000Z' }),
          makeCampaign({ id: 'risk', name: 'Risk campaign', totalCost: 95, budget: 100 }),
          makeCampaign({ id: 'failed', name: 'Failing campaign', failedCount: 1 }),
        ]}
        onOpenCampaigns={onOpenCampaigns}
      />,
    );

    const failing = screen.getByText('Failing campaign');
    const risk = screen.getByText('Risk campaign');
    expect(failing.compareDocumentPosition(risk) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Needs Attention' }));
    expect(onOpenCampaigns).toHaveBeenCalledWith('needs_attention');
  });
});
