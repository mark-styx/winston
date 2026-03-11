import { describe, expect, it } from 'vitest';
import type { WinstonConfig } from '../config.js';
import { RequestTriageRefinementQueue } from './request-triage-refinement-queue.js';
import { SentinelRequestStore } from './requests-store.js';

async function waitFor<T>(getValue: () => T, predicate: (value: T) => boolean, timeoutMs = 1000): Promise<T> {
  const startedAt = Date.now();
  let value = getValue();
  while (!predicate(value)) {
    if (Date.now() - startedAt > timeoutMs) throw new Error('Timed out waiting for queue condition');
    await new Promise((resolve) => setTimeout(resolve, 10));
    value = getValue();
  }
  return value;
}

function testConfig(): WinstonConfig {
  return {
    server: { port: 0, host: '127.0.0.1', authToken: '' },
    llm: { baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'llama3.2', systemPrompt: '', providers: [] },
    agent: { maxIterations: 1, allowedCommands: [] },
    terminal: { shell: '/bin/sh', cwd: '/tmp' },
    project: { directory: '/tmp/winston' },
    cli: { claudePath: '', cursorPath: '' },
    chat: {
      maxMessages: 500,
      maxDisplayItems: 500,
      archiveThreshold: 1000,
      compressionEnabled: true,
      archiveDirectory: '/tmp',
    },
    editor: { formatOnSave: false, historyEnabled: true, historyMaxSnapshots: 20 },
    sentinel: {
      enabled: true,
      chesterGatewayUrl: 'http://localhost:50053',
      pollIntervalMs: 5000,
      fallbackUrls: [],
      requestTriageRefinement: { mode: 'background' },
    },
    quickCommands: [],
  };
}

describe('RequestTriageRefinementQueue', () => {
  it('runs background refinement and reuses cached fingerprints', async () => {
    const store = new SentinelRequestStore('/tmp/winston', { config: testConfig() });
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feature',
      title: 'Saved SSH profiles',
      description: 'Operators want reusable terminal connection profiles.',
      reporter: 'reporter-1',
    });
    let calls = 0;

    const queue = new RequestTriageRefinementQueue(testConfig(), store, {
      refineWithLlm: async () => {
        calls += 1;
        return {
          summary: 'The request is terminal-focused workflow work.',
          suggestedPriority: 'high',
          suggestedImpactArea: 'terminal',
          missingInformation: ['Clarify whether secrets should be stored.'],
          themes: ['Terminal', 'Workflow'],
          duplicateHints: [],
          rationale: ['Saved profiles are a repeated terminal workflow ask.'],
          confidence: 'medium',
          warnings: [],
        };
      },
    });

    queue.schedule(request.id, 'triager-1');

    await waitFor(
      () => store.getRequestView(request.id)?.triage.llmRefinement?.status,
      (status) => status === 'complete',
    );

    expect(store.getRequestView(request.id)?.triage.llmRefinement?.suggestedImpactArea).toBe('terminal');
    expect(calls).toBe(1);

    queue.schedule(request.id, 'triager-1');

    expect(store.getRequestView(request.id)?.triage.llmRefinement?.status).toBe('complete');
    expect(store.getRequestView(request.id)?.triage.llmRefinement?.summary).toContain('terminal-focused');
    expect(calls).toBe(1);
  });

  it('ignores stale results after the request fingerprint changes', async () => {
    const store = new SentinelRequestStore('/tmp/winston', { config: testConfig() });
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'bug',
      title: 'Editor copy glitch',
      description: 'Copy breaks after selecting text across multiple wrapped lines.',
      reporter: 'reporter-1',
    });

    let releaseFirstRun: (() => void) | null = null;
    let calls = 0;
    const queue = new RequestTriageRefinementQueue(testConfig(), store, {
      refineWithLlm: async () => {
        calls += 1;
        if (calls === 1) {
          await new Promise<void>((resolve) => {
            releaseFirstRun = resolve;
          });
        }
        return {
          summary: calls === 1 ? 'Old result' : 'Updated result',
          suggestedPriority: calls === 1 ? 'medium' : 'high',
          suggestedImpactArea: 'editor',
          missingInformation: [],
          themes: ['Editor'],
          duplicateHints: [],
          rationale: calls === 1 ? ['Old rationale'] : ['Updated rationale'],
          confidence: 'medium',
          warnings: [],
        };
      },
    });

    queue.schedule(request.id, 'triager-1');
    await waitFor(
      () => store.getRequestView(request.id)?.triage.llmRefinement?.status,
      (status) => status === 'pending',
    );
    await waitFor(
      () => releaseFirstRun,
      (release) => typeof release === 'function',
    );

    store.updateRequest(
      request.id,
      { description: 'Copy breaks after selecting text across multiple wrapped lines in split editor mode.' },
      'triager-1',
    );
    queue.schedule(request.id, 'triager-1');

    const release = releaseFirstRun as (() => void) | null;
    if (release) release();

    await waitFor(
      () => store.getRequestView(request.id)?.triage.llmRefinement?.summary,
      (summary) => summary === 'Updated result',
    );

    expect(store.getRequestView(request.id)?.triage.llmRefinement?.summary).toBe('Updated result');
    expect(store.getRequestView(request.id)?.triage.llmRefinement?.suggestedPriority).toBe('high');
  });
});
