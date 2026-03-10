// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import CampaignList from './CampaignList';
import type { CampaignInfo } from './types';

function makeCampaign(overrides: Partial<CampaignInfo>): CampaignInfo {
  return {
    id: overrides.id ?? 'campaign-1',
    name: overrides.name ?? 'Campaign',
    status: overrides.status ?? 'running',
    mode: overrides.mode ?? 'iterative',
    totalFeatures: overrides.totalFeatures ?? 6,
    completedCount: overrides.completedCount ?? 2,
    failedCount: overrides.failedCount ?? 0,
    totalCost: overrides.totalCost ?? 12,
    budget: overrides.budget ?? 100,
    createdAt: overrides.createdAt ?? '2026-03-09T10:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-03-09T10:00:00.000Z',
    currentIteration: overrides.currentIteration,
    maxIterations: overrides.maxIterations,
    clusterTier: overrides.clusterTier,
    maxParallelism: overrides.maxParallelism,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CampaignList', () => {
  it('shows needs-attention items before healthy ones by default', () => {
    const campaigns = [
      makeCampaign({ id: 'healthy', name: 'Healthy campaign', updatedAt: '2026-03-09T11:00:00.000Z' }),
      makeCampaign({ id: 'paused', name: 'Paused campaign', status: 'paused', updatedAt: '2026-03-09T09:00:00.000Z' }),
      makeCampaign({ id: 'failing', name: 'Failing campaign', failedCount: 2, updatedAt: '2026-03-09T08:00:00.000Z' }),
    ];

    render(<CampaignList campaigns={campaigns} onNewCampaign={() => {}} />);

    const failing = screen.getByText('Failing campaign');
    const paused = screen.getByText('Paused campaign');
    const healthy = screen.getByText('Healthy campaign');

    expect(failing.compareDocumentPosition(paused) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(paused.compareDocumentPosition(healthy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('filters campaigns by query and saved view', () => {
    const campaigns = [
      makeCampaign({ id: 'a', name: 'Terminal polish', status: 'running' }),
      makeCampaign({ id: 'b', name: 'Cluster rollout', status: 'paused', mode: 'distributed' }),
    ];

    render(<CampaignList campaigns={campaigns} onNewCampaign={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Paused' }));
    fireEvent.change(screen.getByLabelText('Search campaigns'), { target: { value: 'cluster' } });

    expect(screen.getByText('Cluster rollout')).toBeInTheDocument();
    expect(screen.queryByText('Terminal polish')).toBeNull();
  });

  it('switches to history when completed-recently view is selected', () => {
    const campaigns = [
      makeCampaign({ id: 'active', name: 'Active campaign', status: 'running' }),
      makeCampaign({ id: 'done', name: 'Recently done', status: 'completed', updatedAt: '2026-03-09T12:00:00.000Z' }),
    ];

    render(<CampaignList campaigns={campaigns} onNewCampaign={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Completed recently' }));

    expect(screen.getByText('Recently done')).toBeInTheDocument();
    expect(screen.queryByText('Active campaign')).toBeNull();
  });

  it('optimistically updates pause and resume actions', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
      }),
    );

    const campaigns = [makeCampaign({ id: 'active', name: 'Healthy campaign', status: 'running', failedCount: 0 })];

    render(<CampaignList campaigns={campaigns} onNewCampaign={() => {}} />);
    const card = screen.getByTestId('campaign-card-active');

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(card).toHaveTextContent('paused'));
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(card).toHaveTextContent('running'));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('requires confirmation before stopping a campaign', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    const campaigns = [makeCampaign({ id: 'active', name: 'Healthy campaign', status: 'running', failedCount: 0 })];

    render(<CampaignList campaigns={campaigns} onNewCampaign={() => {}} />);
    const card = screen.getByTestId('campaign-card-active');

    fireEvent.click(within(card).getByRole('button', { name: 'Stop' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(within(card).getByRole('button', { name: 'Confirm stop' })).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: 'Confirm stop' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/sentinel/campaigns/active/stop', { method: 'POST' }),
    );
    await waitFor(() => expect(screen.queryByTestId('campaign-card-active')).toBeNull());
  });

  it('applies bulk pause to selected visible campaigns', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));

    const campaigns = [
      makeCampaign({ id: 'run-a', name: 'Run A', status: 'running' }),
      makeCampaign({ id: 'run-b', name: 'Run B', status: 'running' }),
      makeCampaign({ id: 'paused', name: 'Paused campaign', status: 'paused' }),
    ];

    render(<CampaignList campaigns={campaigns} onNewCampaign={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Select visible' }));
    expect(screen.getByText('3 campaigns selected')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Pause selected' }));

    await waitFor(() => expect(screen.getByTestId('campaign-card-run-a')).toHaveTextContent('paused'));
    await waitFor(() => expect(screen.getByTestId('campaign-card-run-b')).toHaveTextContent('paused'));
  });
});
