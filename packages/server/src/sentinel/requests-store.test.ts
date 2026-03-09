import { describe, it, expect } from 'vitest';
import { SentinelRequestStore } from './requests-store.js';

describe('SentinelRequestStore realtime events', () => {
  it('emits lifecycle events for create/update/transition/comment/link', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const events: string[] = [];
    const unsubscribe = store.subscribe((event) => {
      events.push(event.type);
    });

    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feature',
      title: 'Request websocket events',
      reporter: 'user-1',
    });
    const transitioned = store.updateRequest(request.id, { status: 'triaged' }, 'triager-1');
    const updated = store.updateRequest(request.id, { title: 'Updated title' }, 'triager-1');
    store.addComment(request.id, 'Need this in next milestone', 'user-2');
    store.addLink(request.id, 'session', 'sess-123', '/session/sess-123');

    unsubscribe();

    expect(transitioned?.status).toBe('triaged');
    expect(updated?.title).toBe('Updated title');
    expect(events).toEqual([
      'request.created',
      'request.transitioned',
      'request.updated',
      'request.comment_added',
      'request.linked',
    ]);
  });
});
