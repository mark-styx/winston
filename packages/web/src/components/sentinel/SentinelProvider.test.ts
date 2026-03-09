import { describe, it, expect } from 'vitest';
import { buildRequestTransitionAlert, extractCampaignRealtimeEvent } from './SentinelProvider';
import type { RequestRealtimeEvent, SentinelEvent } from './types';

function makeEvent(toStatus: string): RequestRealtimeEvent {
  return {
    type: 'request.transitioned',
    requestId: 'req-1',
    projectId: 'proj-1',
    at: '2026-03-09T03:00:00.000Z',
    actor: 'triager',
    payload: {
      toStatus,
      request: { title: 'Clipboard regression' },
    },
  };
}

describe('buildRequestTransitionAlert', () => {
  it('builds alert for terminal transitions', () => {
    const doneAlert = buildRequestTransitionAlert(makeEvent('done'));
    expect(doneAlert?.severity).toBe('info');
    expect(doneAlert?.title).toContain('done');

    const blockedAlert = buildRequestTransitionAlert(makeEvent('blocked'));
    expect(blockedAlert?.severity).toBe('warning');
    expect(blockedAlert?.title).toContain('blocked');

    const rejectedAlert = buildRequestTransitionAlert(makeEvent('rejected'));
    expect(rejectedAlert?.severity).toBe('error');
    expect(rejectedAlert?.title).toContain('rejected');
  });

  it('ignores non-terminal or non-transition events', () => {
    const planned = buildRequestTransitionAlert(makeEvent('planned'));
    expect(planned).toBeNull();

    const updated = buildRequestTransitionAlert({
      ...makeEvent('done'),
      type: 'request.updated',
    });
    expect(updated).toBeNull();
  });
});

describe('extractCampaignRealtimeEvent', () => {
  it('extracts campaign and feature signals from raw SSE payloads', () => {
    const payload: SentinelEvent & Record<string, unknown> = {
      eventId: 'ev-1',
      timestamp: '2026-03-09T12:00:00.000Z',
      type: 'EventFeatureComplete',
      campaign: {
        campaignId: 'camp-1',
        featureName: 'Clipboard flow',
        message: 'Merged after review',
      },
      feature: {
        name: 'Clipboard flow',
        sessionId: 'sess-1',
      },
    };

    const extracted = extractCampaignRealtimeEvent('EventFeatureComplete', payload);
    expect(extracted?.campaignId).toBe('camp-1');
    expect(extracted?.sessionId).toBe('sess-1');
    expect(extracted?.title).toBe('Feature completed');
    expect(extracted?.detail).toContain('Clipboard flow');
  });

  it('ignores unrelated non-campaign events', () => {
    const extracted = extractCampaignRealtimeEvent('session_phase', {
      eventId: 'ev-2',
      timestamp: '2026-03-09T12:00:00.000Z',
      type: 'session_phase',
      session: {
        sessionId: 'sess-1',
        phase: 'executor',
        agentRole: 'executor',
        message: 'Working',
        progress: 50,
      },
    });

    expect(extracted).toBeNull();
  });
});
