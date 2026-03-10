import { describe, expect, it } from 'vitest';
import { buildRequestThemeClusters, getPrimaryRiskFlag } from './requestTriage.js';
import type { RequestInfo } from './types.js';

function makeRequest(id: string, themes: string[], riskLabel?: string): RequestInfo {
  return {
    id,
    projectId: 'p1',
    type: 'bug',
    title: `${themes[0] ?? 'General'} issue`,
    description: 'A request used for triage helper tests.',
    status: 'new',
    priority: 'medium',
    impactArea: 'other',
    reporter: 'reporter-1',
    createdAt: '2026-03-08T00:00:00.000Z',
    updatedAt: '2026-03-08T00:00:00.000Z',
    triage: {
      suggestedPriority: 'high',
      suggestedImpactArea: 'terminal',
      confidence: 'medium',
      summary: 'Helper summary',
      rationale: [],
      missingInformation: [],
      riskFlags: riskLabel ? [{ code: 'risk', label: riskLabel, severity: 'warning' }] : [],
      themes,
    },
  };
}

describe('requestTriage helpers', () => {
  it('builds sorted theme clusters across requests', () => {
    const clusters = buildRequestThemeClusters([
      makeRequest('r1', ['Terminal', 'Layout']),
      makeRequest('r2', ['Terminal']),
      makeRequest('r3', ['Clipboard']),
    ]);

    expect(clusters).toEqual([
      { theme: 'Terminal', count: 2 },
      { theme: 'Clipboard', count: 1 },
      { theme: 'Layout', count: 1 },
    ]);
  });

  it('returns the primary risk flag when present', () => {
    expect(getPrimaryRiskFlag(makeRequest('r1', ['Terminal'], 'Awaiting first triage'))?.label).toBe(
      'Awaiting first triage',
    );
    expect(getPrimaryRiskFlag(makeRequest('r2', ['Terminal']))).toBeNull();
  });
});
