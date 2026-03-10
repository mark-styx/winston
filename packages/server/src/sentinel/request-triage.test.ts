import { describe, expect, it } from 'vitest';
import { buildRequestTriageAnalysis } from './request-triage.js';
import type { SentinelRequestAttachment, SentinelRequestWithDerivedFields } from './requests-store.js';

function makeRequest(
  overrides: Partial<Omit<SentinelRequestWithDerivedFields, 'triage'>> = {},
): Omit<SentinelRequestWithDerivedFields, 'triage'> {
  return {
    id: 'r1',
    projectId: 'p1',
    type: 'bug',
    title: 'Terminal paste fails after resize',
    description: 'Pasting into the terminal fails after resizing the split pane.',
    status: 'new',
    priority: 'medium',
    impactArea: 'other',
    reporter: 'reporter-1',
    watchers: ['reporter-1'],
    nextActionOwner: 'reporter',
    nextActionLabel: 'Need reporter reply',
    nextActionUpdatedAt: '2026-03-04T00:00:00.000Z',
    createdAt: '2026-03-04T00:00:00.000Z',
    updatedAt: '2026-03-04T00:00:00.000Z',
    duplicateCount: 0,
    duplicateRequestIds: [],
    aggregateAffectedUsers: 6,
    aggregateBlockingCount: 1,
    ...overrides,
  };
}

function makeAttachment(overrides: Partial<SentinelRequestAttachment> = {}): SentinelRequestAttachment {
  return {
    id: 'a1',
    requestId: 'r1',
    kind: 'screenshot',
    filename: 'terminal.png',
    contentType: 'image/png',
    sizeBytes: 2048,
    createdAt: '2026-03-04T00:00:00.000Z',
    storedPath: '/tmp/terminal.png',
    analysisStatus: 'complete',
    analysis: {
      summary: 'Terminal prompt fails to accept pasted text after pane resize.',
      mode: 'vision',
      observations: ['Clipboard action fails after resize'],
      extractedText: 'Paste failed',
    },
    ...overrides,
  };
}

describe('buildRequestTriageAnalysis', () => {
  it('derives priority, impact area, risks, and themes from current request data', () => {
    const analysis = buildRequestTriageAnalysis({
      request: makeRequest({ isBlocking: true }),
      attachments: [makeAttachment()],
      now: new Date('2026-03-10T00:00:00.000Z'),
    });

    expect(analysis.suggestedPriority).toBe('high');
    expect(analysis.suggestedImpactArea).toBe('terminal');
    expect(analysis.confidence).toBe('high');
    expect(analysis.riskFlags.map((risk) => risk.code)).toEqual(
      expect.arrayContaining(['awaiting_first_triage', 'waiting_on_reporter']),
    );
    expect(analysis.themes).toEqual(expect.arrayContaining(['Terminal', 'Clipboard', 'Layout']));
    expect(analysis.missingInformation).toContain('Add reproducibility details or clear steps to reproduce the bug.');
  });

  it('flags closure confirmation risk and missing screenshot evidence when context is thin', () => {
    const analysis = buildRequestTriageAnalysis({
      request: makeRequest({
        status: 'done',
        priority: 'low',
        impactArea: 'ux',
        type: 'feature',
        title: 'Compact mode',
        description: 'Compact mode.',
        nextActionOwner: 'none',
        aggregateAffectedUsers: 0,
        aggregateBlockingCount: 0,
        lastClosedAt: '2026-03-05T00:00:00.000Z',
      }),
      attachments: [],
      now: new Date('2026-03-10T00:00:00.000Z'),
    });

    expect(analysis.riskFlags.map((risk) => risk.code)).toContain('awaiting_confirmation');
    expect(analysis.missingInformation).toEqual(
      expect.arrayContaining([
        'Expand the description with expected behavior, actual behavior, and user impact.',
        'Estimate affected users or mark whether this blocks work.',
      ]),
    );
  });
});
