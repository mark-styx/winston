import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import fastifyMultipart from '@fastify/multipart';
import { registerSentinelApi } from './sentinel.js';
import type { WinstonConfig } from '../config.js';

const testConfig: WinstonConfig = {
  server: { port: 0, host: '127.0.0.1', authToken: '' },
  llm: { baseUrl: '', apiKey: '', model: '', systemPrompt: '', providers: [] },
  agent: { maxIterations: 1, allowedCommands: [] },
  terminal: { shell: '/bin/sh', cwd: '/tmp' },
  project: { directory: '/tmp/winston-project' },
  cli: { claudePath: '', cursorPath: '' },
  chat: {
    maxMessages: 500,
    maxDisplayItems: 500,
    archiveThreshold: 1000,
    compressionEnabled: true,
    archiveDirectory: '/tmp',
  },
  editor: { formatOnSave: false, historyEnabled: false, historyMaxSnapshots: 20 },
  sentinel: { enabled: true, chesterGatewayUrl: 'http://localhost:50053', pollIntervalMs: 5000, fallbackUrls: [] },
  quickCommands: [],
};

function buildMultipartPayload(
  fields: Record<string, string>,
  files: Array<{ fieldName: string; filename: string; contentType: string; body: Buffer }>,
): { body: Buffer; contentType: string } {
  const boundary = `----winston-test-${Date.now()}`;
  const chunks: Buffer[] = [];

  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name=\"${name}\"\r\n\r\n${value}\r\n`, 'utf8'),
    );
  }

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name=\"${file.fieldName}\"; filename=\"${file.filename}\"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
        'utf8',
      ),
    );
    chunks.push(file.body);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

let app: ReturnType<typeof Fastify>;
let testProjectDir = '';
let analyzeCalls = 0;

async function waitFor<T>(getValue: () => Promise<T>, predicate: (value: T) => boolean, timeoutMs = 1000): Promise<T> {
  const startedAt = Date.now();
  let value = await getValue();
  while (!predicate(value)) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    value = await getValue();
  }
  return value;
}

beforeAll(async () => {
  testProjectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'winston-sentinel-'));
  testConfig.project.directory = testProjectDir;
  app = Fastify({ logger: false });
  await app.register(fastifyMultipart, { limits: { fileSize: 5 * 1024 * 1024 } });
  registerSentinelApi(app, testConfig, undefined, {
    analyzeScreenshot: async ({ filename, requestType }) => {
      analyzeCalls += 1;
      if (filename.includes('broken')) {
        throw new Error('Vision model unavailable');
      }
      return {
        summary: 'Screenshot shows a UI issue.',
        suggestedTitle: 'Terminal rendering issue',
        suggestedType: requestType ?? 'feedback',
        suggestedImpactArea: 'terminal',
        extractedText: 'npm run dev',
        observations: ['Prompt overlaps with border', 'Cursor appears clipped'],
      };
    },
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  if (testProjectDir) {
    await fs.rm(testProjectDir, { recursive: true, force: true });
  }
});

describe('Sentinel request tracking API', () => {
  it('lists default project', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    expect(res.statusCode).toBe(200);
    const projects = res.json() as Array<{ id: string; path: string }>;
    expect(projects.length).toBeGreaterThan(0);
    expect(projects[0]).toBeDefined();
    expect(projects[0]!.path).toBe(testProjectDir);
  });

  it('creates a project and request, then updates and lists events/comments', async () => {
    const createProjectRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/projects',
      payload: {
        name: 'Winston',
        path: '/Users/mark/sentinel/winston',
        repoUrl: 'https://github.com/Cleboost/Rustmius',
      },
    });
    expect(createProjectRes.statusCode).toBe(200);
    const project = createProjectRes.json() as { id: string };

    const createRequestRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      payload: {
        projectId: project.id,
        type: 'feature',
        title: 'Add project-scoped request tracking',
        description: 'Users should track feedback end-to-end',
        priority: 'high',
        impactArea: 'ux',
        affectedUsers: 6,
        isBlocking: true,
        affectedScope: 'Support',
      },
    });
    expect(createRequestRes.statusCode).toBe(200);
    const request = createRequestRes.json() as {
      id: string;
      status: string;
      priority: string;
      aggregateAffectedUsers: number;
      aggregateBlockingCount: number;
    };
    expect(request.status).toBe('new');
    expect(request.priority).toBe('high');
    expect(request.aggregateAffectedUsers).toBe(6);
    expect(request.aggregateBlockingCount).toBe(1);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests?projectId=${project.id}&status=new&type=feature`,
    });
    expect(listRes.statusCode).toBe(200);
    const listed = listRes.json() as Array<{ id: string }>;
    expect(listed.some((entry) => entry.id === request.id)).toBe(true);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/sentinel/requests/${request.id}`,
      payload: {
        status: 'triaged',
        assignee: 'owner-1',
        actor: 'triage-user',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = patchRes.json() as { status: string; assignee: string };
    expect(updated.status).toBe('triaged');
    expect(updated.assignee).toBe('owner-1');

    const transitionRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${request.id}/transition`,
      payload: { toStatus: 'planned', actor: 'pm-user' },
    });
    expect(transitionRes.statusCode).toBe(200);
    const transitioned = transitionRes.json() as { status: string };
    expect(transitioned.status).toBe('planned');

    const commentRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${request.id}/comments`,
      payload: {
        body: 'Looks good. Scheduling this for next sprint.',
        author: 'pm-user',
        visibility: 'public',
        kind: 'status_update',
      },
    });
    expect(commentRes.statusCode).toBe(200);

    const commentsRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${request.id}/comments`,
    });
    expect(commentsRes.statusCode).toBe(200);
    const comments = commentsRes.json() as Array<{
      body: string;
      author: string;
      visibility: string;
      kind: string;
    }>;
    expect(comments.length).toBe(1);
    expect(comments[0]).toBeDefined();
    expect(comments[0]!.author).toBe('pm-user');
    expect(comments[0]!.visibility).toBe('public');
    expect(comments[0]!.kind).toBe('status_update');

    const linkRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${request.id}/links`,
      payload: { linkType: 'session', externalId: 'sess-123', url: '/session/sess-123' },
    });
    expect(linkRes.statusCode).toBe(200);

    const linksRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${request.id}/links`,
    });
    expect(linksRes.statusCode).toBe(200);
    const links = linksRes.json() as Array<{ linkType: string; externalId: string }>;
    expect(links.length).toBe(1);
    expect(links[0]).toBeDefined();
    expect(links[0]!.linkType).toBe('session');

    const getRequestRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${request.id}`,
    });
    expect(getRequestRes.statusCode).toBe(200);
    const hydratedRequest = getRequestRes.json() as { links?: Array<{ linkType: string; externalId: string }> };
    expect(hydratedRequest.links?.[0]?.externalId).toBe('sess-123');

    const eventsRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${request.id}/events`,
    });
    expect(eventsRes.statusCode).toBe(200);
    const events = eventsRes.json() as Array<{ eventType: string }>;
    expect(events.length).toBe(5);
    expect(events[0]).toBeDefined();
    expect(events[1]).toBeDefined();
    expect(events[0]!.eventType).toBe('created');
    expect(events[1]!.eventType).toBe('updated');
  });

  it('returns idle llm refinement metadata when request triage refinement is enabled', async () => {
    const projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'winston-sentinel-refine-'));
    const refineConfig: WinstonConfig = {
      ...testConfig,
      project: { directory: projectDir },
      sentinel: {
        ...testConfig.sentinel,
        requestTriageRefinement: { mode: 'manual' },
      },
      llm: { ...testConfig.llm, baseUrl: 'http://localhost:11434/v1', model: 'llama3.2' },
    };
    const refineApp = Fastify({ logger: false });

    try {
      await refineApp.register(fastifyMultipart, { limits: { fileSize: 5 * 1024 * 1024 } });
      registerSentinelApi(refineApp, refineConfig);
      await refineApp.ready();

      const projectsRes = await refineApp.inject({ method: 'GET', url: '/api/sentinel/projects' });
      const projectId = (projectsRes.json() as Array<{ id: string }>)[0]!.id;

      const createRes = await refineApp.inject({
        method: 'POST',
        url: '/api/sentinel/requests',
        payload: {
          projectId,
          type: 'feature',
          title: 'Improve triage refinement',
          description: 'Operators need an optional AI advisory layer on top of deterministic triage.',
        },
      });

      expect(createRes.statusCode).toBe(200);
      const created = createRes.json() as {
        triage: {
          llmRefinement?: {
            status: string;
            mode: string;
            warnings: string[];
          };
        };
      };
      expect(created.triage.llmRefinement).toEqual({
        status: 'idle',
        mode: 'manual',
        missingInformation: [],
        themes: [],
        duplicateHints: [],
        rationale: [],
        warnings: [],
      });
    } finally {
      await refineApp.close();
      await fs.rm(projectDir, { recursive: true, force: true });
    }
  });

  it('runs background llm refinement asynchronously after request creation', async () => {
    const projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'winston-sentinel-refine-bg-'));
    const refineConfig: WinstonConfig = {
      ...testConfig,
      project: { directory: projectDir },
      sentinel: {
        ...testConfig.sentinel,
        requestTriageRefinement: { mode: 'background' },
      },
      llm: { ...testConfig.llm, baseUrl: 'http://localhost:11434/v1', model: 'llama3.2' },
    };
    const refineApp = Fastify({ logger: false });

    try {
      await refineApp.register(fastifyMultipart, { limits: { fileSize: 5 * 1024 * 1024 } });
      registerSentinelApi(refineApp, refineConfig, undefined, {
        refineRequestTriage: async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          return {
            summary: 'The request is primarily terminal workflow work.',
            suggestedPriority: 'high',
            suggestedImpactArea: 'terminal',
            missingInformation: ['Clarify whether profiles sync across devices.'],
            themes: ['Terminal', 'Workflow'],
            duplicateHints: [],
            rationale: ['Connection profiles are a repeat terminal operations request.'],
            confidence: 'medium',
            warnings: [],
          };
        },
      });
      await refineApp.ready();

      const projectsRes = await refineApp.inject({ method: 'GET', url: '/api/sentinel/projects' });
      const projectId = (projectsRes.json() as Array<{ id: string }>)[0]!.id;

      const createRes = await refineApp.inject({
        method: 'POST',
        url: '/api/sentinel/requests',
        payload: {
          projectId,
          type: 'feature',
          title: 'Saved SSH profiles',
          description: 'Teams want reusable terminal connection profiles for frequent environments.',
        },
      });

      expect(createRes.statusCode).toBe(200);
      const created = createRes.json() as {
        id: string;
        triage: {
          llmRefinement?: {
            status: string;
          };
        };
      };
      expect(created.triage.llmRefinement?.status).toBe('pending');

      await new Promise((resolve) => setTimeout(resolve, 40));

      const requestsRes = await refineApp.inject({ method: 'GET', url: '/api/sentinel/requests' });
      expect(requestsRes.statusCode).toBe(200);
      const request = (
        requestsRes.json() as Array<{
          id: string;
          triage: {
            llmRefinement?: {
              status: string;
              suggestedImpactArea?: string;
              summary?: string;
            };
          };
        }>
      ).find((entry) => entry.id === created.id);
      expect(request?.triage.llmRefinement?.status).toBe('complete');
      expect(request?.triage.llmRefinement?.suggestedImpactArea).toBe('terminal');
      expect(request?.triage.llmRefinement?.summary).toContain('terminal workflow');
    } finally {
      await refineApp.close();
      await fs.rm(projectDir, { recursive: true, force: true });
    }
  });

  it('refreshes llm refinement manually and exposes refinement metrics', async () => {
    const projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'winston-sentinel-refine-manual-'));
    const refineConfig: WinstonConfig = {
      ...testConfig,
      project: { directory: projectDir },
      sentinel: {
        ...testConfig.sentinel,
        requestTriageRefinement: { mode: 'manual' },
      },
      llm: { ...testConfig.llm, baseUrl: 'http://localhost:11434/v1', model: 'llama3.2' },
    };
    const refineApp = Fastify({ logger: false });

    try {
      await refineApp.register(fastifyMultipart, { limits: { fileSize: 5 * 1024 * 1024 } });
      registerSentinelApi(refineApp, refineConfig, undefined, {
        refineRequestTriage: async () => ({
          summary: 'The request looks like terminal workflow work.',
          suggestedPriority: 'high',
          suggestedImpactArea: 'terminal',
          missingInformation: [],
          themes: ['Terminal'],
          duplicateHints: [],
          rationale: ['Operators repeatedly ask for reusable terminal workflow setup.'],
          confidence: 'medium',
          warnings: [],
        }),
      });
      await refineApp.ready();

      const projectsRes = await refineApp.inject({ method: 'GET', url: '/api/sentinel/projects' });
      const projectId = (projectsRes.json() as Array<{ id: string }>)[0]!.id;

      const createRes = await refineApp.inject({
        method: 'POST',
        url: '/api/sentinel/requests',
        payload: {
          projectId,
          type: 'feature',
          title: 'Saved SSH profiles',
          description: 'Operators want reusable connection presets.',
        },
      });
      expect(createRes.statusCode).toBe(200);
      const created = createRes.json() as { id: string };

      const refreshRes = await refineApp.inject({
        method: 'POST',
        url: `/api/sentinel/requests/${created.id}/triage-refinement/refresh`,
      });
      expect(refreshRes.statusCode).toBe(200);

      await waitFor(
        async () => {
          const requestsRes = await refineApp.inject({ method: 'GET', url: '/api/sentinel/requests' });
          const request = (
            requestsRes.json() as Array<{ id: string; triage?: { llmRefinement?: { status?: string } } }>
          ).find((entry) => entry.id === created.id);
          return request?.triage?.llmRefinement?.status;
        },
        (status) => status === 'complete',
      );

      const patchRes = await refineApp.inject({
        method: 'PATCH',
        url: `/api/sentinel/requests/${created.id}`,
        payload: {
          priority: 'high',
          triageSource: 'llm_refinement',
          triageSourceField: 'priority',
        },
      });
      expect(patchRes.statusCode).toBe(200);

      const metricsRes = await refineApp.inject({
        method: 'GET',
        url: `/api/sentinel/requests/triage-refinement/metrics?projectId=${projectId}`,
      });
      expect(metricsRes.statusCode).toBe(200);
      const metrics = metricsRes.json() as {
        counts: { manualRefreshes: number; succeeded: number; applied: number };
        rates: { applyRate: number };
      };
      expect(metrics.counts.manualRefreshes).toBe(1);
      expect(metrics.counts.succeeded).toBe(1);
      expect(metrics.counts.applied).toBe(1);
      expect(metrics.rates.applyRate).toBe(1);
    } finally {
      await refineApp.close();
      await fs.rm(projectDir, { recursive: true, force: true });
    }
  });

  it('returns similar requests and supports duplicate rollup', async () => {
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projectId = (projectsRes.json() as Array<{ id: string }>)[0]!.id;

    const canonicalRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      payload: {
        projectId,
        type: 'bug',
        title: 'Terminal prompt is clipped after resize',
        description: 'Prompt overlaps bottom border when resizing.',
        impactArea: 'terminal',
        affectedUsers: 3,
      },
    });
    const canonical = canonicalRes.json() as { id: string };

    const duplicateRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      payload: {
        projectId,
        type: 'bug',
        title: 'Prompt cut off after resize',
        description: 'The prompt overlaps the bottom border after a resize.',
        impactArea: 'terminal',
        affectedUsers: 5,
      },
    });
    const duplicate = duplicateRes.json() as { id: string };

    const similarRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests/similar',
      payload: {
        projectId,
        title: 'Terminal prompt clipped after resize',
        description: 'Prompt overlaps the bottom border after resize',
      },
    });
    expect(similarRes.statusCode).toBe(200);
    const similar = similarRes.json() as Array<{ request: { id: string }; reasons: string[] }>;
    expect(similar[0]?.request.id).toBe(canonical.id);
    expect(similar[0]?.reasons.length).toBeGreaterThan(0);

    const duplicateLinkRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${duplicate.id}/duplicate`,
      payload: { canonicalId: canonical.id },
    });
    expect(duplicateLinkRes.statusCode).toBe(200);
    const linked = duplicateLinkRes.json() as { duplicateOfId: string };
    expect(linked.duplicateOfId).toBe(canonical.id);

    const canonicalViewRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${canonical.id}`,
    });
    expect(canonicalViewRes.statusCode).toBe(200);
    const canonicalView = canonicalViewRes.json() as {
      duplicateCount: number;
      aggregateAffectedUsers: number;
      triage: { suggestedPriority: string; suggestedImpactArea: string; themes: string[] };
    };
    expect(canonicalView.duplicateCount).toBe(1);
    expect(canonicalView.aggregateAffectedUsers).toBe(8);
    expect(canonicalView.triage.suggestedPriority).toBe('high');
    expect(canonicalView.triage.suggestedImpactArea).toBe('terminal');
    expect(canonicalView.triage.themes).toContain('Terminal');
  });

  it('rejects request creation without projectId', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      payload: {
        type: 'feature',
        title: 'missing project',
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects invalid status transition', async () => {
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    expect(projects[0]).toBeDefined();
    const projectId = projects[0]!.id;

    const createRequestRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      payload: {
        projectId,
        type: 'bug',
        title: 'Regression sample',
      },
    });
    expect(createRequestRes.statusCode).toBe(200);
    const created = createRequestRes.json() as { id: string };

    const transitionRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      payload: { toStatus: 'done' },
    });
    expect(transitionRes.statusCode).toBe(400);
  });

  it('requires reopen reason and preserves closure history on reopen', async () => {
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    const projectId = projects[0]!.id;

    const createRequestRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      payload: {
        projectId,
        type: 'feature',
        title: 'Reopen workflow test',
      },
    });
    expect(createRequestRes.statusCode).toBe(200);
    const created = createRequestRes.json() as { id: string };

    const toTriagedRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      payload: { toStatus: 'triaged' },
    });
    expect(toTriagedRes.statusCode).toBe(200);
    const toInProgressRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      payload: { toStatus: 'in_progress' },
    });
    expect(toInProgressRes.statusCode).toBe(200);
    const toDoneRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      payload: { toStatus: 'done' },
    });
    expect(toDoneRes.statusCode).toBe(200);

    const reopenWithoutReason = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      payload: { toStatus: 'triaged' },
    });
    expect(reopenWithoutReason.statusCode).toBe(400);

    const reopenWithReason = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      payload: { toStatus: 'triaged', reopenReason: 'Reporter says issue still reproduces' },
    });
    expect(reopenWithReason.statusCode).toBe(200);

    const eventsRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${created.id}/events`,
    });
    expect(eventsRes.statusCode).toBe(200);
    const events = eventsRes.json() as Array<{ payload?: { status?: string; reopenReason?: string } }>;
    const statusEvents = events
      .map((event) => event.payload?.status)
      .filter((value): value is string => typeof value === 'string');
    expect(statusEvents).toContain('done');
    expect(statusEvents).toContain('triaged');
    const reopenedEvent = events.find((event) => event.payload?.reopenReason);
    expect(reopenedEvent?.payload?.reopenReason).toBe('Reporter says issue still reproduces');
  });

  it('enforces role permissions for mutating endpoints', async () => {
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    const projectId = projects[0]!.id;

    const viewerCreate = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'viewer', 'x-sentinel-actor': 'viewer-1' },
      payload: { projectId, type: 'feature', title: 'Viewer should fail' },
    });
    expect(viewerCreate.statusCode).toBe(403);

    const contributorCreate = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'contrib-1' },
      payload: { projectId, type: 'feature', title: 'Contributor should succeed' },
    });
    expect(contributorCreate.statusCode).toBe(200);
    const created = contributorCreate.json() as { id: string };

    const contributorClose = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'contrib-1' },
      payload: { toStatus: 'done' },
    });
    expect(contributorClose.statusCode).toBe(403);
  });

  it('exports audit log as json and csv for triager/admin roles', async () => {
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    const projectId = projects[0]!.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: { projectId, type: 'feedback', title: 'Audit export request' },
    });
    expect(createRes.statusCode).toBe(200);
    const created = createRes.json() as { id: string };

    const commentRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/comments`,
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: { body: 'Need this fixed soon' },
    });
    expect(commentRes.statusCode).toBe(200);

    const viewerAudit = await app.inject({
      method: 'GET',
      url: `/api/sentinel/audit?requestId=${created.id}`,
      headers: { 'x-sentinel-role': 'viewer' },
    });
    expect(viewerAudit.statusCode).toBe(403);

    const triagerAudit = await app.inject({
      method: 'GET',
      url: `/api/sentinel/audit?requestId=${created.id}`,
      headers: { 'x-sentinel-role': 'triager' },
    });
    expect(triagerAudit.statusCode).toBe(200);
    const entries = triagerAudit.json() as Array<{ action: string }>;
    expect(entries.some((entry) => entry.action === 'request.created')).toBe(true);
    expect(entries.some((entry) => entry.action === 'request.comment_added')).toBe(true);

    const csvRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/audit?requestId=${created.id}&format=csv`,
      headers: { 'x-sentinel-role': 'admin' },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.body).toContain('request.created');
    expect(csvRes.body).toContain('request.comment_added');
  });

  it('supports watchers and next-action follow-up metadata', async () => {
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    const projectId = projects[0]!.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: { projectId, type: 'feedback', title: 'Track my follow-up' },
    });
    expect(createRes.statusCode).toBe(200);
    const created = createRes.json() as { id: string; watchers: string[]; nextActionOwner: string };
    expect(created.watchers).toEqual(['reporter-1']);
    expect(created.nextActionOwner).toBe('team');

    const watchRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/watch`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: { watching: true },
    });
    expect(watchRes.statusCode).toBe(200);
    const watched = watchRes.json() as { watchers: string[]; lastActivitySummary?: string };
    expect(watched.watchers).toContain('triager-1');
    expect(watched.lastActivitySummary).toBe('triager-1 started watching');

    const nextActionRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/next-action`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: { owner: 'reporter', label: 'Need steps to reproduce' },
    });
    expect(nextActionRes.statusCode).toBe(200);
    const nextAction = nextActionRes.json() as { nextActionOwner: string; nextActionLabel?: string };
    expect(nextAction.nextActionOwner).toBe('reporter');
    expect(nextAction.nextActionLabel).toBe('Need steps to reproduce');

    const commentRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/comments`,
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: {
        body: 'Here are the exact steps.',
        visibility: 'public',
        kind: 'status_update',
        nextActionOwner: 'team',
        nextActionLabel: 'Reporter replied',
      },
    });
    expect(commentRes.statusCode).toBe(200);

    const requestRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${created.id}`,
    });
    expect(requestRes.statusCode).toBe(200);
    const request = requestRes.json() as {
      nextActionOwner: string;
      nextActionLabel?: string;
      lastActivitySummary?: string;
      watchers: string[];
    };
    expect(request.nextActionOwner).toBe('team');
    expect(request.nextActionLabel).toBe('Reporter replied');
    expect(request.lastActivitySummary).toBe('Reporter replied');
    expect(request.watchers).toContain('triager-1');
  });

  it('supports public updates and closure feedback reopening', async () => {
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projectId = (projectsRes.json() as Array<{ id: string }>)[0]!.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: { projectId, type: 'bug', title: 'Need closure feedback' },
    });
    expect(createRes.statusCode).toBe(200);
    const created = createRes.json() as { id: string };

    const publicUpdateRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/comments`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: {
        body: 'A fix is staged for verification.',
        visibility: 'public',
        kind: 'status_update',
      },
    });
    expect(publicUpdateRes.statusCode).toBe(200);

    const triagedRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: { toStatus: 'triaged' },
    });
    expect(triagedRes.statusCode).toBe(200);

    const progressRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: { toStatus: 'in_progress' },
    });
    expect(progressRes.statusCode).toBe(200);

    const closeRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      headers: { 'x-sentinel-role': 'admin', 'x-sentinel-actor': 'admin-1' },
      payload: { toStatus: 'done' },
    });
    expect(closeRes.statusCode).toBe(200);

    const closureFeedbackRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/closure-feedback`,
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: { outcome: 'partially_solved', body: 'The main issue is fixed, but copy still breaks.' },
    });
    expect(closureFeedbackRes.statusCode).toBe(200);
    const closureFeedback = closureFeedbackRes.json() as {
      reopened: boolean;
      comment: { visibility: string; kind: string; outcome?: string };
      request: { status: string; lastClosedStatus?: string; lastReopenReason?: string };
    };
    expect(closureFeedback.reopened).toBe(true);
    expect(closureFeedback.comment.visibility).toBe('public');
    expect(closureFeedback.comment.kind).toBe('closure_feedback');
    expect(closureFeedback.comment.outcome).toBe('partially_solved');
    expect(closureFeedback.request.status).toBe('triaged');
    expect(closureFeedback.request.lastClosedStatus).toBe('done');
    expect(closureFeedback.request.lastReopenReason).toBe('The main issue is fixed, but copy still breaks.');

    const commentsRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${created.id}/comments`,
    });
    const comments = commentsRes.json() as Array<{ visibility: string; kind: string; outcome?: string }>;
    expect(comments.map((entry) => entry.kind)).toEqual(['status_update', 'closure_feedback']);
    expect(comments.every((entry) => entry.visibility === 'public')).toBe(true);
  });

  it('lists and marks watcher notifications as read', async () => {
    const reporter = 'reporter-notify-1';
    const triager = 'triager-notify-1';
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    const projectId = projects[0]!.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': reporter },
      payload: { projectId, type: 'feedback', title: 'Need notification feed' },
    });
    expect(createRes.statusCode).toBe(200);
    const created = createRes.json() as { id: string };

    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/watch`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': triager },
      payload: { watching: true },
    });

    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/next-action`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': triager },
      payload: { owner: 'reporter', label: 'Need exact steps' },
    });

    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/comments`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': triager },
      payload: { body: 'Please share the exact steps.', visibility: 'public', kind: 'status_update' },
    });

    const reporterNotificationsRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/notifications?projectId=${projectId}`,
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': reporter },
    });
    expect(reporterNotificationsRes.statusCode).toBe(200);
    const reporterNotifications = reporterNotificationsRes.json() as Array<{
      id: string;
      kind: string;
      title: string;
      readAt?: string;
    }>;
    expect(reporterNotifications).toHaveLength(2);
    expect(reporterNotifications.map((entry) => entry.kind)).toEqual(['comment_added', 'next_action']);
    expect(reporterNotifications[0]?.title).toContain('New reporter update');
    expect(reporterNotifications.every((entry) => !entry.readAt)).toBe(true);

    const markReadRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/notifications/read',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': reporter },
      payload: { ids: [reporterNotifications[0]!.id] },
    });
    expect(markReadRes.statusCode).toBe(200);
    const marked = markReadRes.json() as Array<{ id: string; readAt?: string }>;
    expect(marked.find((entry) => entry.id === reporterNotifications[0]!.id)?.readAt).toBeTruthy();

    const unreadRes = await app.inject({
      method: 'GET',
      url: '/api/sentinel/notifications?unreadOnly=1',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': reporter },
    });
    expect(unreadRes.statusCode).toBe(200);
    const unread = unreadRes.json() as Array<{ id: string }>;
    expect(unread).toHaveLength(1);
  });

  it('supports bulk queue transitions and follow-up actions', async () => {
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projectId = (projectsRes.json() as Array<{ id: string }>)[0]!.id;

    const createdIds: string[] = [];
    for (const title of ['Need queue triage', 'Need queue planning', 'Already shipped']) {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/sentinel/requests',
        headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
        payload: { projectId, type: 'bug', title },
      });
      expect(createRes.statusCode).toBe(200);
      createdIds.push((createRes.json() as { id: string }).id);
    }

    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${createdIds[1]}/transition`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: { toStatus: 'triaged' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${createdIds[2]}/transition`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: { toStatus: 'planned' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${createdIds[2]}/transition`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: { toStatus: 'in_progress' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${createdIds[2]}/transition`,
      headers: { 'x-sentinel-role': 'admin', 'x-sentinel-actor': 'admin-1' },
      payload: { toStatus: 'done' },
    });

    const bulkTransitionRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests/bulk',
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: {
        action: 'transition',
        ids: createdIds,
        toStatus: 'planned',
      },
    });
    expect(bulkTransitionRes.statusCode).toBe(200);
    const bulkTransition = bulkTransitionRes.json() as {
      action: string;
      total: number;
      succeeded: number;
      failed: number;
      results: Array<{ id: string; ok: boolean; error?: string; request?: { status: string } }>;
    };
    expect(bulkTransition.action).toBe('transition');
    expect(bulkTransition.total).toBe(3);
    expect(bulkTransition.succeeded).toBe(2);
    expect(bulkTransition.failed).toBe(1);
    expect(bulkTransition.results.find((entry) => entry.id === createdIds[0])?.request?.status).toBe('planned');
    expect(bulkTransition.results.find((entry) => entry.id === createdIds[1])?.request?.status).toBe('planned');
    expect(bulkTransition.results.find((entry) => entry.id === createdIds[2])?.ok).toBe(false);
    expect(bulkTransition.results.find((entry) => entry.id === createdIds[2])?.error).toContain(
      'invalid bulk transition',
    );

    const bulkNextActionRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests/bulk',
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': 'triager-1' },
      payload: {
        action: 'set_next_action',
        ids: createdIds.slice(0, 2),
        owner: 'reporter',
        label: 'Need screenshots',
      },
    });
    expect(bulkNextActionRes.statusCode).toBe(200);
    const bulkNextAction = bulkNextActionRes.json() as {
      succeeded: number;
      failed: number;
      results: Array<{ id: string; ok: boolean; request?: { nextActionOwner: string; nextActionLabel?: string } }>;
    };
    expect(bulkNextAction.succeeded).toBe(2);
    expect(bulkNextAction.failed).toBe(0);
    expect(bulkNextAction.results.every((entry) => entry.ok)).toBe(true);
    expect(bulkNextAction.results[0]?.request?.nextActionOwner).toBe('reporter');
    expect(bulkNextAction.results[0]?.request?.nextActionLabel).toBe('Need screenshots');
  });

  it('returns digest summaries and updates digest preferences', async () => {
    const reporter = 'reporter-digest';
    const triager = 'triager-digest';
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projectId = (projectsRes.json() as Array<{ id: string }>)[0]!.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': reporter },
      payload: { projectId, type: 'feedback', title: 'Need digest updates' },
    });
    expect(createRes.statusCode).toBe(200);
    const created = createRes.json() as { id: string };

    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/next-action`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': triager },
      payload: { owner: 'reporter', label: 'Need video capture' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': triager },
      payload: { toStatus: 'triaged' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${created.id}/transition`,
      headers: { 'x-sentinel-role': 'triager', 'x-sentinel-actor': triager },
      payload: { toStatus: 'blocked' },
    });

    const digestRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/digest?projectId=${projectId}`,
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': reporter },
    });
    expect(digestRes.statusCode).toBe(200);
    const digest = digestRes.json() as {
      cadence: string;
      counts: { changedRequests: number; awaitingReporter: number; blocked: number; newSinceLastViewed: number };
      entries: Array<{ requestId: string; unreadCount: number }>;
    };
    expect(digest.cadence).toBe('daily');
    expect(digest.counts.changedRequests).toBe(1);
    expect(digest.counts.awaitingReporter).toBe(0);
    expect(digest.counts.blocked).toBe(1);
    expect(digest.entries[0]?.requestId).toBe(created.id);
    expect(digest.entries[0]?.unreadCount).toBeGreaterThan(0);

    const prefRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/digest/preferences',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': reporter },
      payload: { cadence: 'weekly' },
    });
    expect(prefRes.statusCode).toBe(200);
    expect((prefRes.json() as { cadence: string }).cadence).toBe('weekly');

    const viewedRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/digest/viewed',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': reporter },
    });
    expect(viewedRes.statusCode).toBe(200);
    expect((viewedRes.json() as { lastViewedAt?: string }).lastViewedAt).toBeTruthy();

    const reviewedDigestRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/digest?projectId=${projectId}`,
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': reporter },
    });
    expect(reviewedDigestRes.statusCode).toBe(200);
    const reviewedDigest = reviewedDigestRes.json() as { cadence: string; counts: { newSinceLastViewed: number } };
    expect(reviewedDigest.cadence).toBe('weekly');
    expect(reviewedDigest.counts.newSinceLastViewed).toBe(0);
  });

  it('analyzes screenshots and stores request attachments', async () => {
    analyzeCalls = 0;
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    const projectId = projects[0]!.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: { projectId, type: 'feedback', title: 'Need screenshot support' },
    });
    expect(createRes.statusCode).toBe(200);
    const request = createRes.json() as { id: string };

    const screenshotBody = Buffer.from('fake png body');

    const analysisPayload = buildMultipartPayload(
      {
        requestType: 'feedback',
        context: 'The terminal output is cut off',
      },
      [{ fieldName: 'file', filename: 'terminal.png', contentType: 'image/png', body: screenshotBody }],
    );

    const analysisRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests/analyze-screenshot',
      headers: { 'x-sentinel-role': 'contributor', 'content-type': analysisPayload.contentType },
      payload: analysisPayload.body,
    });
    expect(analysisRes.statusCode).toBe(200);
    const analysisResult = analysisRes.json() as {
      analysis: { suggestedImpactArea: string; observations: string[]; mode?: string };
    };
    expect(analysisResult.analysis.suggestedImpactArea).toBe('terminal');
    expect(analysisResult.analysis.observations).toHaveLength(2);
    expect(analysisResult.analysis.mode).toBe('vision');

    const uploadPayload = buildMultipartPayload(
      {
        parseScreenshots: '1',
        requestType: 'feedback',
        context: 'The terminal output is cut off',
      },
      [{ fieldName: 'attachment', filename: 'terminal.png', contentType: 'image/png', body: screenshotBody }],
    );

    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${request.id}/attachments`,
      headers: {
        'x-sentinel-role': 'contributor',
        'x-sentinel-actor': 'reporter-1',
        'content-type': uploadPayload.contentType,
      },
      payload: uploadPayload.body,
    });
    expect(uploadRes.statusCode).toBe(200);
    const attachments = uploadRes.json() as Array<{
      id: string;
      analysisStatus: string;
      analysisCached?: boolean;
      analysis?: { summary: string; extractedText?: string };
      url: string;
    }>;
    expect(attachments).toHaveLength(1);
    expect(attachments[0]?.analysisStatus).toBe('pending');
    expect(attachments[0]?.analysis).toBeUndefined();
    expect(attachments[0]?.url).toContain(`/api/sentinel/requests/${request.id}/attachments/`);

    const listed = await waitFor(
      async () => {
        const listRes = await app.inject({
          method: 'GET',
          url: `/api/sentinel/requests/${request.id}/attachments`,
        });
        expect(listRes.statusCode).toBe(200);
        return listRes.json() as Array<{
          id: string;
          url: string;
          analysisStatus: string;
          analysisCached?: boolean;
          analysis?: { summary: string; extractedText?: string; mode?: string };
        }>;
      },
      (entries) => entries[0]?.analysisStatus === 'complete',
    );
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(attachments[0]?.id);
    expect(listed[0]?.analysis?.summary).toBe('Screenshot shows a UI issue.');
    expect(listed[0]?.analysis?.extractedText).toBe('npm run dev');
    expect(listed[0]?.analysis?.mode).toBe('vision');
    expect(listed[0]?.analysisCached).toBe(false);

    const contentRes = await app.inject({
      method: 'GET',
      url: attachments[0]!.url,
    });
    expect(contentRes.statusCode).toBe(200);
    expect(contentRes.headers['content-type']).toContain('image/png');

    const eventsRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${request.id}/events`,
    });
    const events = eventsRes.json() as Array<{ payload?: { attachment?: { filename?: string } } }>;
    expect(events.some((event) => event.payload?.attachment?.filename === 'terminal.png')).toBe(true);
    expect(analyzeCalls).toBe(2);
  });

  it('reuses client-provided screenshot analysis during attachment upload', async () => {
    analyzeCalls = 0;
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    const projectId = projects[0]!.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: { projectId, type: 'bug', title: 'Already analyzed screenshot' },
    });
    expect(createRes.statusCode).toBe(200);
    const request = createRes.json() as { id: string };

    const uploadPayload = buildMultipartPayload(
      {
        parseScreenshots: '1',
        requestType: 'bug',
        context: 'The prompt overlaps the terminal border',
        attachmentMeta: JSON.stringify({
          index: 0,
          localId: 'terminal.png-1234-100',
          analysis: {
            summary: 'Prompt is clipped under the terminal border.',
            mode: 'vision',
            suggestedTitle: 'Prompt clipping regression',
            suggestedType: 'bug',
            suggestedImpactArea: 'terminal',
            extractedText: 'npm run dev',
            observations: ['Prompt overlaps border'],
          },
        }),
      },
      [
        {
          fieldName: 'attachment',
          filename: 'terminal.png',
          contentType: 'image/png',
          body: Buffer.from('fake png body'),
        },
      ],
    );

    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${request.id}/attachments`,
      headers: {
        'x-sentinel-role': 'contributor',
        'x-sentinel-actor': 'reporter-1',
        'content-type': uploadPayload.contentType,
      },
      payload: uploadPayload.body,
    });
    expect(uploadRes.statusCode).toBe(200);
    const attachments = uploadRes.json() as Array<{
      analysisStatus: string;
      analysisCached?: boolean;
      analysis?: { summary: string; observations: string[]; mode?: string };
    }>;
    expect(attachments[0]?.analysisStatus).toBe('complete');
    expect(attachments[0]?.analysis?.summary).toBe('Prompt is clipped under the terminal border.');
    expect(attachments[0]?.analysis?.observations).toEqual(['Prompt overlaps border']);
    expect(attachments[0]?.analysis?.mode).toBe('vision');
    expect(attachments[0]?.analysisCached).toBe(false);
    expect(analyzeCalls).toBe(0);
  });

  it('reuses cached screenshot analysis across requests with matching inputs', async () => {
    analyzeCalls = 0;
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    const projectId = projects[0]!.id;

    const createOneRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: { projectId, type: 'feedback', title: 'Cache warmup' },
    });
    const firstRequest = createOneRes.json() as { id: string };

    const sharedFields = {
      parseScreenshots: '1',
      requestType: 'feedback',
      context: 'cache-test-terminal-output-is-cut-off',
    };
    const sharedBody = Buffer.from('fake png body');

    const firstUploadPayload = buildMultipartPayload(sharedFields, [
      { fieldName: 'attachment', filename: 'terminal.png', contentType: 'image/png', body: sharedBody },
    ]);

    const firstUploadRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${firstRequest.id}/attachments`,
      headers: {
        'x-sentinel-role': 'contributor',
        'x-sentinel-actor': 'reporter-1',
        'content-type': firstUploadPayload.contentType,
      },
      payload: firstUploadPayload.body,
    });
    expect(firstUploadRes.statusCode).toBe(200);

    await waitFor(
      async () => {
        const listRes = await app.inject({
          method: 'GET',
          url: `/api/sentinel/requests/${firstRequest.id}/attachments`,
        });
        return listRes.json() as Array<{ analysisStatus: string }>;
      },
      (entries) => entries[0]?.analysisStatus === 'complete',
    );

    const createTwoRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-2' },
      payload: { projectId, type: 'feedback', title: 'Cache hit' },
    });
    const secondRequest = createTwoRes.json() as { id: string };

    const secondUploadPayload = buildMultipartPayload(sharedFields, [
      { fieldName: 'attachment', filename: 'renamed-terminal.png', contentType: 'image/png', body: sharedBody },
    ]);

    const secondUploadRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${secondRequest.id}/attachments`,
      headers: {
        'x-sentinel-role': 'contributor',
        'x-sentinel-actor': 'reporter-2',
        'content-type': secondUploadPayload.contentType,
      },
      payload: secondUploadPayload.body,
    });
    expect(secondUploadRes.statusCode).toBe(200);
    const secondAttachments = secondUploadRes.json() as Array<{
      analysisStatus: string;
      analysisCached?: boolean;
      analysis?: { summary: string; mode?: string };
    }>;
    expect(secondAttachments[0]?.analysisStatus).toBe('complete');
    expect(secondAttachments[0]?.analysis?.summary).toBe('Screenshot shows a UI issue.');
    expect(secondAttachments[0]?.analysis?.mode).toBe('vision');
    expect(secondAttachments[0]?.analysisCached).toBe(true);
    expect(analyzeCalls).toBe(1);
  });

  it('marks screenshot analysis as failed when background processing errors', async () => {
    analyzeCalls = 0;
    const projectsRes = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    const projects = projectsRes.json() as Array<{ id: string }>;
    const projectId = projects[0]!.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      headers: { 'x-sentinel-role': 'contributor', 'x-sentinel-actor': 'reporter-1' },
      payload: { projectId, type: 'bug', title: 'Broken screenshot analyzer' },
    });
    expect(createRes.statusCode).toBe(200);
    const request = createRes.json() as { id: string };

    const uploadPayload = buildMultipartPayload(
      {
        parseScreenshots: '1',
        requestType: 'bug',
        context: 'The analyzer should fail for this file',
      },
      [
        {
          fieldName: 'attachment',
          filename: 'broken-terminal.png',
          contentType: 'image/png',
          body: Buffer.from('fake png body'),
        },
      ],
    );

    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/sentinel/requests/${request.id}/attachments`,
      headers: {
        'x-sentinel-role': 'contributor',
        'x-sentinel-actor': 'reporter-1',
        'content-type': uploadPayload.contentType,
      },
      payload: uploadPayload.body,
    });
    expect(uploadRes.statusCode).toBe(200);

    const listed = await waitFor(
      async () => {
        const listRes = await app.inject({
          method: 'GET',
          url: `/api/sentinel/requests/${request.id}/attachments`,
        });
        expect(listRes.statusCode).toBe(200);
        return listRes.json() as Array<{ analysisStatus: string; analysisError?: string; analysis?: unknown }>;
      },
      (entries) => entries[0]?.analysisStatus === 'failed',
    );

    expect(listed[0]?.analysis).toBeUndefined();
    expect(listed[0]?.analysisError).toBe('Vision model unavailable');
    expect(analyzeCalls).toBe(1);
  });
});
