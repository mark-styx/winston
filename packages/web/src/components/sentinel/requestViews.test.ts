import { describe, expect, it } from 'vitest';
import type { RequestInfo } from './types.js';
import { buildBoardColumns, getFilteredRequests, matchesSavedView, type RequestFilterState } from './requestViews.js';

const requests: RequestInfo[] = [
  {
    id: 'r-new',
    projectId: 'p1',
    type: 'feedback',
    title: 'Needs triage item',
    description: 'Reporter needs help',
    status: 'new',
    priority: 'medium',
    impactArea: 'ux',
    reporter: 'ava',
    nextActionOwner: 'reporter',
    triage: {
      suggestedPriority: 'high',
      suggestedImpactArea: 'ux',
      confidence: 'medium',
      summary: 'Awaiting first triage.',
      rationale: [],
      missingInformation: ['Add a screenshot'],
      riskFlags: [
        { code: 'awaiting_first_triage', label: 'Awaiting first triage', severity: 'danger' },
        { code: 'waiting_on_reporter', label: 'Waiting on reporter reply', severity: 'warning' },
      ],
      themes: ['User experience'],
    },
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-08T10:00:00.000Z',
  },
  {
    id: 'r-blocked',
    projectId: 'p1',
    type: 'bug',
    title: 'Waiting on screenshot',
    description: 'Blocked pending more detail',
    status: 'blocked',
    priority: 'high',
    impactArea: 'terminal',
    reporter: 'ava',
    triage: {
      suggestedPriority: 'critical',
      suggestedImpactArea: 'terminal',
      confidence: 'high',
      summary: 'Blocked and stale.',
      rationale: [],
      missingInformation: [],
      riskFlags: [{ code: 'blocked_stale', label: 'Blocked and stale', severity: 'danger' }],
      themes: ['Terminal'],
    },
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-08T11:00:00.000Z',
  },
  {
    id: 'r-done',
    projectId: 'p2',
    type: 'feature',
    title: 'Recently shipped request',
    description: 'Feature landed',
    status: 'done',
    priority: 'low',
    impactArea: 'editor',
    reporter: 'noah',
    triage: {
      suggestedPriority: 'low',
      suggestedImpactArea: 'editor',
      confidence: 'low',
      summary: 'Awaiting closure confirmation.',
      rationale: [],
      missingInformation: [],
      riskFlags: [{ code: 'awaiting_confirmation', label: 'Awaiting closure confirmation', severity: 'info' }],
      themes: ['Editor'],
    },
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-09T11:00:00.000Z',
  },
];

const baseFilters: RequestFilterState = {
  projectId: 'all',
  type: 'all',
  status: 'all',
  priority: 'all',
  query: '',
  savedView: 'all',
};

describe('requestViews', () => {
  it('matches reporter-friendly saved views', () => {
    const now = Date.parse('2026-03-10T00:00:00.000Z');
    expect(matchesSavedView(requests[0]!, 'needs_triage', now)).toBe(true);
    expect(matchesSavedView(requests[0]!, 'waiting_on_reply', now)).toBe(true);
    expect(matchesSavedView(requests[0]!, 'aging_triage', now)).toBe(true);
    expect(matchesSavedView(requests[1]!, 'blocked_too_long', now)).toBe(true);
    expect(matchesSavedView(requests[0]!, 'high_risk', now)).toBe(true);
    expect(matchesSavedView(requests[2]!, 'recently_shipped', now)).toBe(true);
    expect(matchesSavedView({ ...requests[2]!, updatedAt: '2026-01-01T00:00:00.000Z' }, 'recently_shipped', now)).toBe(
      false,
    );
  });

  it('filters and sorts requests by updated time descending', () => {
    const filtered = getFilteredRequests(
      requests,
      {
        ...baseFilters,
        projectId: 'p1',
      },
      Date.parse('2026-03-10T00:00:00.000Z'),
    );
    expect(filtered.map((request) => request.id)).toEqual(['r-blocked', 'r-new']);
  });

  it('builds board columns only for statuses with visible requests', () => {
    const columns = buildBoardColumns(requests);
    expect(columns.map((column) => column.status)).toEqual(['new', 'blocked', 'done']);
    expect(columns[0]?.title).toBe('New');
    expect(columns[2]?.requests[0]?.id).toBe('r-done');
  });
});
