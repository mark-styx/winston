import { describe, it, expect } from 'vitest';
import { buildRequestTransitionAlert } from './SentinelProvider';
import type { RequestRealtimeEvent } from './types';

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
