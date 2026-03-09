import type { CampaignInfo } from './types';

export type CampaignSavedView = 'all' | 'needs_attention' | 'running_healthy' | 'paused' | 'completed_recently';

export type CampaignSort = 'attention' | 'updated' | 'cost' | 'budget_burn';

export interface CampaignFilterState {
  query: string;
  status: string;
  mode: string;
  sort: CampaignSort;
  savedView: CampaignSavedView;
  section: 'active' | 'history';
}

const ACTIVE_STATUSES = new Set(['running', 'planning', 'pending', 'paused']);
const HISTORY_STATUSES = new Set(['completed', 'failed']);

export function isCampaignActive(campaign: CampaignInfo): boolean {
  return ACTIVE_STATUSES.has(campaign.status);
}

export function isCampaignHistory(campaign: CampaignInfo): boolean {
  return HISTORY_STATUSES.has(campaign.status);
}

export function getCampaignTotal(campaign: CampaignInfo): number {
  if (campaign.mode === 'iterative') {
    return Math.max(campaign.completedCount + campaign.failedCount, 1);
  }
  return Math.max(campaign.totalFeatures, 1);
}

export function getCampaignBudgetBurn(campaign: CampaignInfo): number | null {
  if (campaign.budget <= 0) return null;
  return campaign.totalCost / campaign.budget;
}

export function getCampaignHealth(campaign: CampaignInfo): {
  label: string;
  tone: 'critical' | 'warning' | 'info' | 'success' | 'muted';
  priority: number;
} {
  const burn = getCampaignBudgetBurn(campaign);

  if (campaign.status === 'failed') {
    return { label: 'failed', tone: 'critical', priority: 0 };
  }
  if (campaign.failedCount > 0) {
    return { label: 'needs attention', tone: 'critical', priority: 1 };
  }
  if (campaign.status === 'paused') {
    return { label: 'paused', tone: 'warning', priority: 2 };
  }
  if (burn !== null && burn >= 1) {
    return { label: 'over budget', tone: 'critical', priority: 3 };
  }
  if (burn !== null && burn >= 0.85) {
    return { label: 'budget risk', tone: 'warning', priority: 4 };
  }
  if (campaign.status === 'planning' || campaign.status === 'pending') {
    return { label: campaign.status, tone: 'info', priority: 5 };
  }
  if (campaign.status === 'completed') {
    return { label: 'completed', tone: 'success', priority: 7 };
  }
  return { label: 'healthy', tone: 'success', priority: 6 };
}

export function getCampaignUpdatedAt(campaign: CampaignInfo): number {
  return Date.parse(campaign.updatedAt) || 0;
}

export function compareCampaignAttention(a: CampaignInfo, b: CampaignInfo): number {
  const healthDelta = getCampaignHealth(a).priority - getCampaignHealth(b).priority;
  if (healthDelta !== 0) return healthDelta;
  return getCampaignUpdatedAt(b) - getCampaignUpdatedAt(a);
}

export function compareCampaigns(sort: CampaignSort, a: CampaignInfo, b: CampaignInfo): number {
  if (sort === 'updated') {
    return getCampaignUpdatedAt(b) - getCampaignUpdatedAt(a);
  }
  if (sort === 'cost') {
    return b.totalCost - a.totalCost || compareCampaignAttention(a, b);
  }
  if (sort === 'budget_burn') {
    const aBurn = getCampaignBudgetBurn(a) ?? -1;
    const bBurn = getCampaignBudgetBurn(b) ?? -1;
    return bBurn - aBurn || compareCampaignAttention(a, b);
  }
  return compareCampaignAttention(a, b);
}

function matchesSavedView(campaign: CampaignInfo, savedView: CampaignSavedView): boolean {
  const health = getCampaignHealth(campaign);
  switch (savedView) {
    case 'needs_attention':
      return isCampaignActive(campaign) && health.priority <= 4;
    case 'running_healthy':
      return campaign.status === 'running' && health.label === 'healthy';
    case 'paused':
      return campaign.status === 'paused';
    case 'completed_recently':
      return campaign.status === 'completed';
    default:
      return true;
  }
}

function matchesQuery(campaign: CampaignInfo, query: string): boolean {
  if (!query.trim()) return true;
  const normalized = query.trim().toLowerCase();
  return (
    campaign.name.toLowerCase().includes(normalized) ||
    campaign.mode.toLowerCase().includes(normalized) ||
    campaign.status.toLowerCase().includes(normalized) ||
    getCampaignHealth(campaign).label.includes(normalized)
  );
}

export function buildCampaignView(campaigns: CampaignInfo[], filters: CampaignFilterState): CampaignInfo[] {
  return campaigns
    .filter((campaign) => {
      if (filters.section === 'active' && !isCampaignActive(campaign)) return false;
      if (filters.section === 'history' && !isCampaignHistory(campaign)) return false;
      if (filters.status !== 'all' && campaign.status !== filters.status) return false;
      if (filters.mode !== 'all' && campaign.mode !== filters.mode) return false;
      if (!matchesSavedView(campaign, filters.savedView)) return false;
      if (!matchesQuery(campaign, filters.query)) return false;
      return true;
    })
    .sort((a, b) => compareCampaigns(filters.sort, a, b));
}

export function formatRelativeTime(timestamp: string, now = Date.now()): string {
  const value = Date.parse(timestamp);
  if (!value) return 'unknown';
  const diffMs = value - now;
  const diffMinutes = Math.round(diffMs / 60000);
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

  if (Math.abs(diffMinutes) < 60) {
    return formatter.format(diffMinutes, 'minute');
  }

  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24) {
    return formatter.format(diffHours, 'hour');
  }

  const diffDays = Math.round(diffHours / 24);
  return formatter.format(diffDays, 'day');
}

export function getAttentionCampaigns(campaigns: CampaignInfo[], limit = 5): CampaignInfo[] {
  return campaigns.filter(isCampaignActive).sort(compareCampaignAttention).slice(0, limit);
}
