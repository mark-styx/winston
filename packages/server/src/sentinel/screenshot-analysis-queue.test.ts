import { describe, it, expect } from 'vitest';
import { SentinelRequestStore } from './requests-store.js';
import { ScreenshotAnalysisQueue } from './screenshot-analysis-queue.js';

async function waitFor<T>(getValue: () => T, predicate: (value: T) => boolean, timeoutMs = 1000): Promise<T> {
  const startedAt = Date.now();
  let value = getValue();
  while (!predicate(value)) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Timed out waiting for queue condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    value = getValue();
  }
  return value;
}

describe('ScreenshotAnalysisQueue', () => {
  it('reuses cached analysis for identical attachments', async () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const requestA = store.createRequest({ projectId, type: 'feedback', title: 'A' });
    const requestB = store.createRequest({ projectId, type: 'feedback', title: 'B' });
    let analyzeCalls = 0;

    const queue = new ScreenshotAnalysisQueue(store, {
      analyzeScreenshot: async () => {
        analyzeCalls += 1;
        return {
          summary: 'Screenshot shows a clipped prompt.',
          mode: 'vision',
          observations: ['Prompt overlaps border'],
        };
      },
    });

    const first = store.addAttachment(
      requestA.id,
      {
        kind: 'screenshot',
        filename: 'first.png',
        contentType: 'image/png',
        sizeBytes: 4,
        storedPath: '/tmp/first.png',
        analysisStatus: 'pending',
      },
      'user-1',
    );

    queue.enqueue({
      requestId: requestA.id,
      attachmentId: first.id,
      actor: 'user-1',
      input: {
        buffer: Buffer.from('same-image'),
        contentType: 'image/png',
        filename: 'first.png',
        requestType: 'feedback',
        context: 'terminal clipping',
      },
    });

    await waitFor(
      () => store.getAttachment(requestA.id, first.id)?.analysisStatus,
      (status) => status === 'complete',
    );

    const second = store.addAttachment(
      requestB.id,
      {
        kind: 'screenshot',
        filename: 'renamed.png',
        contentType: 'image/png',
        sizeBytes: 4,
        storedPath: '/tmp/renamed.png',
        analysisStatus: 'pending',
      },
      'user-2',
    );

    queue.enqueue({
      requestId: requestB.id,
      attachmentId: second.id,
      actor: 'user-2',
      input: {
        buffer: Buffer.from('same-image'),
        contentType: 'image/png',
        filename: 'renamed.png',
        requestType: 'feedback',
        context: 'terminal clipping',
      },
    });

    expect(store.getAttachment(requestB.id, second.id)?.analysisStatus).toBe('complete');
    expect(store.getAttachment(requestB.id, second.id)?.analysis?.summary).toBe('Screenshot shows a clipped prompt.');
    expect(store.getAttachment(requestA.id, first.id)?.analysisCached).toBe(false);
    expect(store.getAttachment(requestB.id, second.id)?.analysisCached).toBe(true);
    expect(analyzeCalls).toBe(1);
  });

  it('dedupes in-flight work for matching analysis inputs', async () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const requestA = store.createRequest({ projectId, type: 'bug', title: 'A' });
    const requestB = store.createRequest({ projectId, type: 'bug', title: 'B' });
    let analyzeCalls = 0;

    const queue = new ScreenshotAnalysisQueue(store, {
      analyzeScreenshot: async () => {
        analyzeCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return {
          summary: 'Screenshot shows a broken command bar.',
          mode: 'vision',
          observations: ['Input field is misaligned'],
        };
      },
    });

    const first = store.addAttachment(
      requestA.id,
      {
        kind: 'screenshot',
        filename: 'a.png',
        contentType: 'image/png',
        sizeBytes: 4,
        storedPath: '/tmp/a.png',
        analysisStatus: 'pending',
      },
      'user-1',
    );
    const second = store.addAttachment(
      requestB.id,
      {
        kind: 'screenshot',
        filename: 'b.png',
        contentType: 'image/png',
        sizeBytes: 4,
        storedPath: '/tmp/b.png',
        analysisStatus: 'pending',
      },
      'user-2',
    );

    const sharedInput = {
      buffer: Buffer.from('same-image'),
      contentType: 'image/png',
      requestType: 'bug' as const,
      context: 'command bar glitch',
    };

    queue.enqueue({
      requestId: requestA.id,
      attachmentId: first.id,
      actor: 'user-1',
      input: { ...sharedInput, filename: 'a.png' },
    });
    queue.enqueue({
      requestId: requestB.id,
      attachmentId: second.id,
      actor: 'user-2',
      input: { ...sharedInput, filename: 'b.png' },
    });

    await waitFor(
      () => [
        store.getAttachment(requestA.id, first.id)?.analysisStatus,
        store.getAttachment(requestB.id, second.id)?.analysisStatus,
      ],
      (statuses) => statuses.every((status) => status === 'complete'),
    );

    expect(store.getAttachment(requestA.id, first.id)?.analysis?.summary).toBe(
      'Screenshot shows a broken command bar.',
    );
    expect(store.getAttachment(requestB.id, second.id)?.analysis?.summary).toBe(
      'Screenshot shows a broken command bar.',
    );
    expect(store.getAttachment(requestA.id, first.id)?.analysisCached).toBe(false);
    expect(store.getAttachment(requestB.id, second.id)?.analysisCached).toBe(false);
    expect(analyzeCalls).toBe(1);
  });
});
