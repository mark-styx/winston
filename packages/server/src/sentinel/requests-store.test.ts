import { describe, it, expect } from 'vitest';
import type { WinstonConfig } from '../config.js';
import { buildRequestTriageRefinementFingerprint } from './request-triage-refinement.js';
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

  it('records audit entries and exports csv', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feedback',
      title: 'Audit this',
      reporter: 'auditor-1',
    });
    store.addComment(request.id, 'Follow-up', 'auditor-2');

    const auditEntries = store.listAuditEntries(request.id);
    expect(auditEntries.length).toBeGreaterThanOrEqual(2);
    expect(auditEntries.some((entry) => entry.action === 'request.created')).toBe(true);
    expect(auditEntries.some((entry) => entry.action === 'request.comment_added')).toBe(true);

    const csv = store.exportAuditCsv(request.id);
    expect(csv).toContain('request.created');
    expect(csv).toContain('request.comment_added');
  });

  it('stores attachments and emits attachment events', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const events: string[] = [];
    store.subscribe((event) => {
      events.push(event.type);
    });

    const request = store.createRequest({
      projectId,
      type: 'feedback',
      title: 'Screenshot evidence',
      reporter: 'user-1',
    });

    const attachment = store.addAttachment(
      request.id,
      {
        kind: 'screenshot',
        filename: 'terminal-glitch.png',
        contentType: 'image/png',
        sizeBytes: 2048,
        storedPath: '/tmp/winston/.winston/sentinel-attachments/example.png',
        analysisStatus: 'complete',
        analysisUpdatedAt: '2026-03-10T00:00:00.000Z',
        analysis: {
          summary: 'Terminal prompt is visually clipped.',
          mode: 'vision',
          observations: ['Prompt overlaps the bottom border'],
          extractedText: 'npm run dev',
        },
      },
      'user-1',
    );

    expect(store.listAttachments(request.id)).toHaveLength(1);
    expect(store.getAttachment(request.id, attachment.id)?.analysis?.summary).toContain('clipped');
    expect(store.getAttachment(request.id, attachment.id)?.analysis?.mode).toBe('vision');
    expect(store.getAttachment(request.id, attachment.id)?.analysisCached).toBeFalsy();
    expect(events).toContain('request.attachment_added');
    expect(store.listAuditEntries(request.id).some((entry) => entry.action === 'request.attachment_added')).toBe(true);
  });

  it('updates attachment analysis state asynchronously', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const events: string[] = [];
    store.subscribe((event) => {
      events.push(event.type);
    });

    const request = store.createRequest({
      projectId,
      type: 'feedback',
      title: 'Deferred screenshot analysis',
      reporter: 'user-1',
    });

    const attachment = store.addAttachment(
      request.id,
      {
        kind: 'screenshot',
        filename: 'queued-terminal.png',
        contentType: 'image/png',
        sizeBytes: 1024,
        storedPath: '/tmp/winston/.winston/sentinel-attachments/queued-terminal.png',
        analysisStatus: 'pending',
      },
      'user-1',
    );

    const updated = store.updateAttachmentAnalysis(
      request.id,
      attachment.id,
      {
        analysisStatus: 'complete',
        analysis: {
          summary: 'The command prompt is clipped.',
          mode: 'ocr_summary',
          observations: ['Prompt overlaps border'],
        },
        analysisCached: true,
      },
      'system',
    );

    expect(updated?.analysisStatus).toBe('complete');
    expect(updated?.analysis?.summary).toContain('clipped');
    expect(updated?.analysis?.mode).toBe('ocr_summary');
    expect(updated?.analysisCached).toBe(true);
    expect(events).toContain('request.attachment_analysis_updated');
    expect(
      store.listAuditEntries(request.id).some((entry) => entry.action === 'request.attachment_analysis_updated'),
    ).toBe(true);
  });

  it('tracks watchers and next actions for lightweight follow-up', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feedback',
      title: 'Need follow-up tracking',
      reporter: 'reporter-1',
    });

    const watched = store.setWatching(request.id, 'triager-1', true, 'triager-1');
    const nextAction = store.setNextAction(
      request.id,
      { owner: 'reporter', label: 'Need steps to reproduce' },
      'triager-1',
    );
    const replied = store.addComment(
      request.id,
      {
        body: 'Here are the steps to reproduce.',
        author: 'reporter-1',
        visibility: 'public',
        kind: 'status_update',
      },
      'reporter-1',
    );

    expect(watched?.watchers).toContain('triager-1');
    expect(nextAction?.nextActionOwner).toBe('reporter');
    expect(nextAction?.nextActionLabel).toBe('Need steps to reproduce');
    expect(replied.author).toBe('reporter-1');
    expect(store.getRequest(request.id)?.nextActionOwner).toBe('team');
    expect(store.getRequest(request.id)?.lastActivitySummary).toBe('Reporter replied');
    expect(store.listAuditEntries(request.id).some((entry) => entry.action === 'request.watch_updated')).toBe(true);
    expect(store.listAuditEntries(request.id).some((entry) => entry.action === 'request.next_action_updated')).toBe(
      true,
    );
  });

  it('separates internal notes from reporter updates and preserves closure context on reopen', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feedback',
      title: 'Need public updates',
      reporter: 'reporter-1',
    });

    store.setWatching(request.id, 'triager-1', true, 'triager-1');
    store.addComment(
      request.id,
      { body: 'Investigating root cause.', author: 'triager-1', visibility: 'internal', kind: 'note' },
      'triager-1',
    );
    store.addComment(
      request.id,
      { body: 'A fix is in review.', author: 'triager-1', visibility: 'public', kind: 'status_update' },
      'triager-1',
    );
    store.updateRequest(request.id, { status: 'done' }, 'admin-1');

    const closure = store.recordClosureFeedback(request.id, {
      outcome: 'not_solved',
      body: 'Still failing in my workspace.',
      actor: 'reporter-1',
    });

    const comments = store.listComments(request.id);
    expect(comments.filter((entry) => entry.visibility === 'public')).toHaveLength(2);
    expect(comments.filter((entry) => entry.visibility === 'internal')).toHaveLength(1);
    expect(comments.find((entry) => entry.kind === 'closure_feedback')?.outcome).toBe('not_solved');
    expect(closure.reopened).toBe(true);
    expect(closure.request.status).toBe('triaged');
    expect(closure.request.lastClosedStatus).toBe('done');
    expect(closure.request.lastClosedBy).toBe('admin-1');
    expect(closure.request.lastReopenedBy).toBe('reporter-1');
    expect(closure.request.lastReopenReason).toBe('Still failing in my workspace.');

    const reporterNotifications = store.listNotifications('reporter-1');
    expect(reporterNotifications.some((entry) => entry.title.includes('internal note'))).toBe(false);
    expect(reporterNotifications.some((entry) => entry.title.includes('reporter update'))).toBe(true);
  });

  it('creates persistent watcher notifications and tracks read state', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feedback',
      title: 'Need reporter notifications',
      reporter: 'reporter-1',
    });

    store.setWatching(request.id, 'triager-1', true, 'triager-1');
    store.setNextAction(request.id, { owner: 'reporter', label: 'Need logs' }, 'triager-1');
    store.addComment(
      request.id,
      {
        body: 'Please attach logs from the failure.',
        author: 'triager-1',
        visibility: 'public',
        kind: 'status_update',
      },
      'triager-1',
    );
    store.updateRequest(request.id, { status: 'blocked' }, 'triager-1');
    store.addLink(request.id, 'campaign', 'camp-42');

    const reporterNotifications = store.listNotifications('reporter-1');
    expect(reporterNotifications).toHaveLength(4);
    expect(reporterNotifications.map((entry) => entry.kind)).toEqual([
      'linked_work',
      'status_changed',
      'comment_added',
      'next_action',
    ]);
    expect(reporterNotifications.every((entry) => !entry.readAt)).toBe(true);
    expect(reporterNotifications[0]?.title).toContain('Linked campaign');
    expect(reporterNotifications[1]?.title).toContain('Request blocked');

    const triagerNotifications = store.listNotifications('triager-1');
    expect(triagerNotifications).toHaveLength(1);
    expect(triagerNotifications[0]?.kind).toBe('linked_work');

    const markedOne = store.markNotificationsRead('reporter-1', { ids: [reporterNotifications[0]!.id] });
    expect(markedOne.find((entry) => entry.id === reporterNotifications[0]!.id)?.readAt).toBeTruthy();
    expect(markedOne.filter((entry) => !entry.readAt)).toHaveLength(3);

    const markedAll = store.markNotificationsRead('reporter-1', { all: true, projectId });
    expect(markedAll.every((entry) => entry.readAt)).toBe(true);
    expect(store.listNotifications('reporter-1', { unreadOnly: true })).toHaveLength(0);
  });

  it('builds digest summaries and tracks reviewed checkpoints', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feedback',
      title: 'Need digest summaries',
      reporter: 'reporter-1',
    });

    store.setWatching(request.id, 'triager-1', true, 'triager-1');
    store.setNextAction(request.id, { owner: 'reporter', label: 'Need logs' }, 'triager-1');
    store.updateRequest(request.id, { status: 'blocked' }, 'triager-1');

    const initialDigest = store.buildDigest('reporter-1');
    expect(initialDigest.cadence).toBe('daily');
    expect(initialDigest.counts.changedRequests).toBe(1);
    expect(initialDigest.counts.awaitingReporter).toBe(1);
    expect(initialDigest.counts.blocked).toBe(1);
    expect(initialDigest.counts.newSinceLastViewed).toBe(1);

    const preference = store.setDigestPreference('reporter-1', { cadence: 'weekly' });
    expect(preference.cadence).toBe('weekly');

    const reviewed = store.markDigestViewed('reporter-1');
    expect(reviewed.lastViewedAt).toBeTruthy();

    const reviewedDigest = store.buildDigest('reporter-1');
    expect(reviewedDigest.cadence).toBe('weekly');
    expect(reviewedDigest.lastViewedAt).toBe(reviewed.lastViewedAt);
    expect(reviewedDigest.counts.newSinceLastViewed).toBe(0);
  });

  it('keeps triage deterministic only when llm refinement is disabled', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;

    const request = store.createRequest({
      projectId,
      type: 'bug',
      title: 'Terminal clipboard bug',
      description: 'Copying text from the terminal intermittently fails for users.',
      reporter: 'reporter-1',
    });

    const view = store.getRequestView(request.id);
    expect(view?.triage.llmRefinement).toBeUndefined();
    expect(view?.triage.suggestedImpactArea).toBe('ux');
  });

  it('exposes idle llm refinement metadata when the refinement gate is enabled', () => {
    const config: WinstonConfig = {
      server: { port: 0, host: '127.0.0.1', authToken: '' },
      llm: { baseUrl: '', apiKey: '', model: '', systemPrompt: '', providers: [] },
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
        requestTriageRefinement: { mode: 'manual' },
      },
      quickCommands: [],
    };

    const store = new SentinelRequestStore('/tmp/winston', { config });
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feature',
      title: 'Improve terminal split usability',
      description: 'Operators want clearer split controls and better layout recovery.',
      reporter: 'reporter-1',
    });

    const view = store.getRequestView(request.id);
    expect(view?.triage.llmRefinement).toEqual({
      status: 'idle',
      mode: 'manual',
      missingInformation: [],
      themes: [],
      duplicateHints: [],
      rationale: [],
      warnings: ['LLM refinement is enabled but no model is configured.'],
    });
  });

  it('uses stored llm refinement when the fingerprint matches current request state', () => {
    const config: WinstonConfig = {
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

    const store = new SentinelRequestStore('/tmp/winston', { config });
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feature',
      title: 'Terminal profiles',
      description: 'Users want saved terminal profiles for repeated project connections.',
      reporter: 'reporter-1',
    });

    const input = store.getRequestTriageRefinementInput(request.id)!;
    const fingerprint = buildRequestTriageRefinementFingerprint(input);
    store.updateTriageRefinement(request.id, {
      fingerprint,
      refinement: {
        status: 'complete',
        mode: 'background',
        summary: 'The request should be triaged as terminal work.',
        suggestedPriority: 'high',
        suggestedImpactArea: 'terminal',
        missingInformation: ['Clarify whether this needs per-project defaults.'],
        themes: ['Terminal', 'Workflow'],
        duplicateHints: [],
        rationale: ['Saved connections are a repeated terminal workflow request.'],
        confidence: 'medium',
        warnings: [],
      },
    });

    const view = store.getRequestView(request.id);
    expect(view?.triage.llmRefinement?.status).toBe('complete');
    expect(view?.triage.llmRefinement?.suggestedImpactArea).toBe('terminal');
    expect(view?.triage.llmRefinement?.summary).toContain('triaged as terminal work');
  });

  it('falls back to idle metadata when stored llm refinement becomes stale', () => {
    const config: WinstonConfig = {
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

    const store = new SentinelRequestStore('/tmp/winston', { config });
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'bug',
      title: 'Selection breaks in editor',
      description: 'Text selection collapses when users drag across long files.',
      reporter: 'reporter-1',
    });

    const input = store.getRequestTriageRefinementInput(request.id)!;
    store.updateTriageRefinement(request.id, {
      fingerprint: buildRequestTriageRefinementFingerprint(input),
      refinement: {
        status: 'complete',
        mode: 'background',
        summary: 'Original refinement.',
        missingInformation: [],
        themes: ['Editor'],
        duplicateHints: [],
        rationale: ['Initial pass'],
        warnings: [],
      },
    });

    store.updateRequest(request.id, {
      description: 'Text selection collapses when users drag across long files in split mode.',
    });

    const view = store.getRequestView(request.id);
    expect(view?.triage.llmRefinement?.status).toBe('idle');
    expect(view?.triage.llmRefinement?.summary).toBeUndefined();
  });

  it('builds refinement telemetry for completions, failures, and applied suggestions', () => {
    const config: WinstonConfig = {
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

    const store = new SentinelRequestStore('/tmp/winston', { config });
    const projectId = store.listProjects()[0]!.id;
    const request = store.createRequest({
      projectId,
      type: 'feature',
      title: 'Saved terminals',
      description: 'Teams need reusable terminal presets.',
      reporter: 'reporter-1',
    });

    store.recordTriageRefinementQueued(request.id, 'triager-1', { manual: true });
    store.recordTriageRefinementResult(request.id, 'triager-1', {
      status: 'complete',
      latencyMs: 1200,
      cacheHit: false,
      disagreed: true,
    });
    store.recordTriageRefinementApplied(request.id, 'triager-1', { field: 'priority', disagreed: true });
    store.recordTriageRefinementResult(request.id, 'triager-1', {
      status: 'failed',
      latencyMs: 6000,
    });

    const metrics = store.getTriageRefinementMetrics({ projectId });
    expect(metrics.counts.queued).toBe(1);
    expect(metrics.counts.manualRefreshes).toBe(1);
    expect(metrics.counts.succeeded).toBe(1);
    expect(metrics.counts.failed).toBe(1);
    expect(metrics.counts.applied).toBe(1);
    expect(metrics.counts.disagreed).toBe(1);
    expect(metrics.rates.applyRate).toBe(1);
    expect(metrics.rates.disagreementRate).toBe(1);
    expect(metrics.latencyBuckets.under5s).toBe(1);
    expect(metrics.latencyBuckets.under15s).toBe(1);
  });

  it('finds similar requests and rolls duplicate impact into a canonical request', () => {
    const store = new SentinelRequestStore('/tmp/winston');
    const projectId = store.listProjects()[0]!.id;
    const canonical = store.createRequest({
      projectId,
      type: 'bug',
      title: 'Terminal prompt is clipped after resize',
      description: 'After resizing the terminal pane, the prompt overlaps the bottom border.',
      impactArea: 'terminal',
      affectedUsers: 4,
      isBlocking: true,
      affectedScope: 'Support',
      reporter: 'reporter-1',
    });
    const duplicate = store.createRequest({
      projectId,
      type: 'bug',
      title: 'Prompt gets cut off after resize',
      description: 'The prompt overlaps the bottom border after resizing terminal panes.',
      impactArea: 'terminal',
      affectedUsers: 7,
      reporter: 'reporter-2',
    });

    const matches = store.findSimilarRequests({
      projectId,
      title: 'Terminal prompt clipped after resize',
      description: 'Prompt overlaps the bottom border after resizing',
    });
    expect(matches[0]?.request.id).toBe(canonical.id);
    expect(matches[0]?.reasons).toContain('Similar title');

    const updatedDuplicate = store.setDuplicateOf(duplicate.id, canonical.id, 'triager-1');
    expect(updatedDuplicate?.duplicateOfId).toBe(canonical.id);

    const canonicalView = store.getRequestView(canonical.id);
    expect(canonicalView?.duplicateCount).toBe(1);
    expect(canonicalView?.aggregateAffectedUsers).toBe(11);
    expect(canonicalView?.aggregateBlockingCount).toBe(1);
    expect(canonicalView?.duplicateRequestIds).toEqual([duplicate.id]);
    expect(canonicalView?.triage.suggestedPriority).toBe('high');
    expect(canonicalView?.triage.suggestedImpactArea).toBe('terminal');
    expect(canonicalView?.triage.themes).toContain('Terminal');
  });
});
