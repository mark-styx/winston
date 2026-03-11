import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { WinstonConfig } from '../config.js';
import { SentinelClient } from '../sentinel/client.js';
import {
  SENTINEL_CLOSURE_FEEDBACK_OUTCOMES,
  SENTINEL_REQUEST_DIGEST_CADENCES,
  SENTINEL_IMPACT_AREAS,
  SENTINEL_LINK_TYPES,
  SENTINEL_REQUEST_COMMENT_KINDS,
  SENTINEL_REQUEST_COMMENT_VISIBILITIES,
  SENTINEL_REQUEST_PRIORITIES,
  SENTINEL_REQUEST_STATUSES,
  SENTINEL_REQUEST_TYPES,
  SentinelRequestStore,
  type SentinelRequestLlmRefinement,
  type SentinelRequestNextActionOwner,
  type SentinelRequestType,
  type SentinelScreenshotAnalysis,
} from '../sentinel/requests-store.js';
import {
  analyzeRequestTriageRefinement,
  canRunRequestTriageRefinement,
  shouldRunBackgroundRequestTriageRefinement,
  type RefineRequestTriageWithLlmInput,
} from '../sentinel/request-triage-refinement.js';
import { RequestTriageRefinementQueue } from '../sentinel/request-triage-refinement-queue.js';
import { analyzeScreenshotBuffer, type ScreenshotAnalysisInput } from '../sentinel/screenshot-analysis.js';
import { buildQueuedScreenshotInput, ScreenshotAnalysisQueue } from '../sentinel/screenshot-analysis-queue.js';

type SentinelRole = 'viewer' | 'contributor' | 'triager' | 'admin';

interface SentinelActorContext {
  role: SentinelRole;
  actor: string;
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) return err.message;
  return fallback;
}

function isOneOf<T extends readonly string[]>(values: T, value: unknown): value is T[number] {
  return typeof value === 'string' && values.includes(value);
}

function isNextActionOwner(value: unknown): value is SentinelRequestNextActionOwner {
  return value === 'none' || value === 'reporter' || value === 'team';
}

function parseRole(rawRole: string | undefined): SentinelRole {
  if (rawRole === 'viewer' || rawRole === 'contributor' || rawRole === 'triager' || rawRole === 'admin') {
    return rawRole;
  }
  return 'admin';
}

function getActorContext(headers: Record<string, string | string[] | undefined>): SentinelActorContext {
  const roleHeader = headers['x-sentinel-role'];
  const actorHeader = headers['x-sentinel-actor'];
  const role = parseRole(Array.isArray(roleHeader) ? roleHeader[0] : roleHeader);
  const actorRaw = Array.isArray(actorHeader) ? actorHeader[0] : actorHeader;
  return {
    role,
    actor: actorRaw?.trim() || 'local-user',
  };
}

function hasRole(ctx: SentinelActorContext, ...allowed: SentinelRole[]): boolean {
  return allowed.includes(ctx.role);
}

const VALID_TRANSITIONS: Record<string, string[]> = {
  new: ['triaged', 'planned', 'rejected'],
  triaged: ['planned', 'in_progress', 'blocked', 'rejected'],
  planned: ['in_progress', 'blocked', 'rejected'],
  in_progress: ['blocked', 'done', 'rejected'],
  blocked: ['triaged', 'in_progress', 'rejected'],
  done: ['triaged'],
  rejected: ['triaged'],
};

const SENTINEL_ATTACHMENT_DIR = '.winston/sentinel-attachments';

export interface SentinelApiOptions {
  analyzeScreenshot?: (input: ScreenshotAnalysisInput) => Promise<SentinelScreenshotAnalysis>;
  refineRequestTriage?: (input: RefineRequestTriageWithLlmInput) => Promise<{
    summary?: string;
    suggestedPriority?: SentinelRequestLlmRefinement['suggestedPriority'];
    suggestedImpactArea?: SentinelRequestLlmRefinement['suggestedImpactArea'];
    missingInformation: string[];
    themes: string[];
    duplicateHints: SentinelRequestLlmRefinement['duplicateHints'];
    rationale: string[];
    confidence?: SentinelRequestLlmRefinement['confidence'];
    warnings: string[];
  }>;
}

interface UploadedAttachmentMeta {
  index: number;
  localId?: string;
  analysis?: SentinelScreenshotAnalysis;
}

function sanitizeFilename(filename: string): string {
  return path.basename(filename).replace(/[^\w.-]+/g, '_') || 'attachment.bin';
}

function attachmentDir(config: WinstonConfig, requestId: string): string {
  return path.join(config.project.directory, SENTINEL_ATTACHMENT_DIR, requestId);
}

function parseAttachmentMeta(value: unknown): UploadedAttachmentMeta | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value) as UploadedAttachmentMeta;
    if (!parsed || typeof parsed.index !== 'number' || !Number.isInteger(parsed.index) || parsed.index < 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function normalizeScreenshotAnalysis(analysis: SentinelScreenshotAnalysis): SentinelScreenshotAnalysis {
  if (analysis.mode || analysis.unavailableReason) return analysis;
  return { ...analysis, mode: 'vision' };
}

function serializeRequest(requestStore: SentinelRequestStore, request: { id: string } | null | undefined) {
  if (!request) return request;
  return requestStore.getRequestView(request.id) ?? null;
}

function uniqueRequestIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const normalized = ids
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value) => value.length > 0);
  return [...new Set(normalized)];
}

function canBulkTransition(currentStatus: string, toStatus: string): boolean {
  if (toStatus === 'done' || toStatus === 'rejected') return false;
  if (
    (currentStatus === 'done' || currentStatus === 'rejected' || currentStatus === 'blocked') &&
    toStatus === 'triaged'
  ) {
    return false;
  }
  return (VALID_TRANSITIONS[currentStatus] ?? []).includes(toStatus);
}

export function registerSentinelApi(
  app: FastifyInstance,
  config: WinstonConfig,
  providedRequestStore?: SentinelRequestStore,
  options: SentinelApiOptions = {},
) {
  if (!config.sentinel.enabled) return;

  const client = new SentinelClient(config.sentinel.chesterGatewayUrl);
  const requestStore = providedRequestStore ?? new SentinelRequestStore(config.project.directory, { config });
  const screenshotAnalyzer =
    options.analyzeScreenshot ??
    ((input: ScreenshotAnalysisInput) =>
      analyzeScreenshotBuffer(config, input).catch((err) => ({
        summary: 'Screenshot analysis unavailable.',
        observations: [],
        unavailableReason: errorMessage(err, 'Screenshot analysis unavailable'),
      })));
  const runScreenshotAnalyzer = (input: ScreenshotAnalysisInput) =>
    screenshotAnalyzer(input).then((analysis) => normalizeScreenshotAnalysis(analysis));
  const screenshotAnalysisQueue = new ScreenshotAnalysisQueue(requestStore, {
    analyzeScreenshot: runScreenshotAnalyzer,
  });
  const requestTriageRefinementQueue = canRunRequestTriageRefinement(config)
    ? new RequestTriageRefinementQueue(config, requestStore, {
        refineWithLlm: options.refineRequestTriage
          ? (_config, input) => options.refineRequestTriage!(input)
          : (refineConfig, input) => analyzeRequestTriageRefinement(refineConfig, input),
      })
    : null;
  const unsubscribeRefinementQueue =
    requestTriageRefinementQueue && shouldRunBackgroundRequestTriageRefinement(config)
      ? requestStore.subscribe((event) => {
          if (event.type === 'request.triage_refinement_updated') return;
          if (event.type === 'request.attachment_analysis_updated') {
            const status =
              event.payload?.attachment && typeof event.payload.attachment === 'object'
                ? (event.payload.attachment as { analysisStatus?: unknown }).analysisStatus
                : undefined;
            if (status !== 'complete' && status !== 'failed') return;
          }
          if (event.type === 'request.attachment_added') {
            const attachment =
              event.payload?.attachment && typeof event.payload.attachment === 'object'
                ? (event.payload.attachment as { kind?: unknown; hasAnalysis?: unknown; analysisStatus?: unknown })
                : undefined;
            if (
              attachment?.kind === 'screenshot' &&
              attachment.hasAnalysis !== true &&
              attachment.analysisStatus !== 'complete' &&
              attachment.analysisStatus !== 'failed'
            ) {
              return;
            }
          }
          requestTriageRefinementQueue.schedule(event.requestId, event.actor);
        })
      : null;

  app.get('/api/sentinel/projects', async () => {
    return requestStore.listProjects();
  });

  app.post<{ Body: { name?: string; path?: string; repoUrl?: string } }>(
    '/api/sentinel/projects',
    async (req, reply) => {
      const ctx = getActorContext(req.headers);
      if (!hasRole(ctx, 'admin')) return reply.status(403).send({ error: 'insufficient role for project creation' });
      const { name, path, repoUrl } = req.body;
      if (!name?.trim()) return reply.status(400).send({ error: 'name is required' });
      if (!path?.trim()) return reply.status(400).send({ error: 'path is required' });
      return requestStore.createProject({ name, path, repoUrl });
    },
  );

  app.get<{
    Querystring: {
      projectId?: string;
      type?: string;
      status?: string;
      priority?: string;
      assignee?: string;
      q?: string;
    };
  }>('/api/sentinel/requests', async (req, reply) => {
    const { projectId, type, status, priority, assignee, q } = req.query;
    if (type && !isOneOf(SENTINEL_REQUEST_TYPES, type)) {
      return reply.status(400).send({ error: `type must be one of: ${SENTINEL_REQUEST_TYPES.join(', ')}` });
    }
    if (status && !isOneOf(SENTINEL_REQUEST_STATUSES, status)) {
      return reply.status(400).send({ error: `status must be one of: ${SENTINEL_REQUEST_STATUSES.join(', ')}` });
    }
    if (priority && !isOneOf(SENTINEL_REQUEST_PRIORITIES, priority)) {
      return reply.status(400).send({ error: `priority must be one of: ${SENTINEL_REQUEST_PRIORITIES.join(', ')}` });
    }
    const typeFilter = isOneOf(SENTINEL_REQUEST_TYPES, type) ? type : undefined;
    const statusFilter = isOneOf(SENTINEL_REQUEST_STATUSES, status) ? status : undefined;
    const priorityFilter = isOneOf(SENTINEL_REQUEST_PRIORITIES, priority) ? priority : undefined;
    return requestStore.listRequests({
      projectId,
      type: typeFilter,
      status: statusFilter,
      priority: priorityFilter,
      assignee,
      q,
    });
  });

  app.get<{
    Querystring: { projectId?: string; unreadOnly?: string };
  }>('/api/sentinel/notifications', async (req) => {
    const ctx = getActorContext(req.headers);
    return requestStore.listNotifications(ctx.actor, {
      projectId: req.query.projectId?.trim() || undefined,
      unreadOnly: req.query.unreadOnly === '1' || req.query.unreadOnly === 'true',
    });
  });

  app.get<{
    Querystring: { projectId?: string };
  }>('/api/sentinel/digest', async (req) => {
    const ctx = getActorContext(req.headers);
    return requestStore.buildDigest(ctx.actor, {
      projectId: req.query.projectId?.trim() || undefined,
    });
  });

  app.post<{
    Body: { cadence?: string };
  }>('/api/sentinel/digest/preferences', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!isOneOf(SENTINEL_REQUEST_DIGEST_CADENCES, req.body.cadence)) {
      return reply.status(400).send({
        error: `cadence must be one of: ${SENTINEL_REQUEST_DIGEST_CADENCES.join(', ')}`,
      });
    }
    return requestStore.setDigestPreference(ctx.actor, { cadence: req.body.cadence });
  });

  app.post('/api/sentinel/digest/viewed', async (req) => {
    const ctx = getActorContext(req.headers);
    return requestStore.markDigestViewed(ctx.actor);
  });

  app.get<{
    Querystring: { projectId?: string };
  }>('/api/sentinel/requests/triage-refinement/metrics', async (req) => {
    return requestStore.getTriageRefinementMetrics({
      projectId: req.query.projectId?.trim() || undefined,
    });
  });

  app.post<{
    Body: { ids?: string[]; requestId?: string; projectId?: string; all?: boolean };
  }>('/api/sentinel/notifications/read', async (req) => {
    const ctx = getActorContext(req.headers);
    return requestStore.markNotificationsRead(ctx.actor, {
      ids: Array.isArray(req.body.ids) ? req.body.ids : undefined,
      requestId: req.body.requestId?.trim() || undefined,
      projectId: req.body.projectId?.trim() || undefined,
      all: req.body.all === true,
    });
  });

  app.post<{
    Body: {
      projectId?: string;
      type?: string;
      title?: string;
      description?: string;
      priority?: string;
      impactArea?: string;
      affectedUsers?: number;
      isBlocking?: boolean;
      affectedScope?: string;
      reproducibility?: string;
      reporter?: string;
      assignee?: string;
    };
  }>('/api/sentinel/requests', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for request creation' });
    }
    const {
      projectId,
      type,
      title,
      description,
      priority,
      impactArea,
      affectedUsers,
      isBlocking,
      affectedScope,
      reproducibility,
      reporter,
      assignee,
    } = req.body;
    if (!projectId) return reply.status(400).send({ error: 'projectId is required' });
    if (!requestStore.getProject(projectId)) return reply.status(404).send({ error: 'project not found' });
    if (!title?.trim()) return reply.status(400).send({ error: 'title is required' });
    if (!isOneOf(SENTINEL_REQUEST_TYPES, type)) {
      return reply.status(400).send({ error: `type must be one of: ${SENTINEL_REQUEST_TYPES.join(', ')}` });
    }
    if (priority && !isOneOf(SENTINEL_REQUEST_PRIORITIES, priority)) {
      return reply.status(400).send({ error: `priority must be one of: ${SENTINEL_REQUEST_PRIORITIES.join(', ')}` });
    }
    if (impactArea && !isOneOf(SENTINEL_IMPACT_AREAS, impactArea)) {
      return reply.status(400).send({ error: `impactArea must be one of: ${SENTINEL_IMPACT_AREAS.join(', ')}` });
    }

    const normalizedPriority = isOneOf(SENTINEL_REQUEST_PRIORITIES, priority) ? priority : undefined;
    const normalizedImpactArea = isOneOf(SENTINEL_IMPACT_AREAS, impactArea) ? impactArea : undefined;

    const created = requestStore.createRequest({
      projectId,
      type,
      title,
      description,
      priority: normalizedPriority,
      impactArea: normalizedImpactArea,
      affectedUsers,
      isBlocking,
      affectedScope,
      reproducibility,
      reporter: reporter || ctx.actor,
      assignee,
    });
    return serializeRequest(requestStore, created);
  });

  app.post<{
    Body: {
      projectId?: string;
      title?: string;
      description?: string;
      excludeRequestId?: string;
      limit?: number;
    };
  }>('/api/sentinel/requests/similar', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for similar request lookup' });
    }
    const { projectId, title, description, excludeRequestId, limit } = req.body;
    if (!projectId?.trim()) return reply.status(400).send({ error: 'projectId is required' });
    if (!requestStore.getProject(projectId)) return reply.status(404).send({ error: 'project not found' });
    return requestStore.findSimilarRequests({
      projectId: projectId.trim(),
      title,
      description,
      excludeRequestId: excludeRequestId?.trim() || undefined,
      limit,
    });
  });

  app.post('/api/sentinel/requests/analyze-screenshot', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for screenshot analysis' });
    }

    const parts = req.parts();
    let fileBuffer: Buffer | null = null;
    let filename = 'screenshot.png';
    let contentType = 'image/png';
    let context = '';
    let requestType: SentinelRequestType | undefined;

    for await (const part of parts) {
      if (part.type === 'field') {
        if (part.fieldname === 'context') context = String(part.value);
        if (part.fieldname === 'requestType' && isOneOf(SENTINEL_REQUEST_TYPES, part.value)) {
          requestType = part.value;
        }
        continue;
      }
      if (part.type === 'file') {
        filename = sanitizeFilename(part.filename || filename);
        contentType = part.mimetype || contentType;
        const chunks: Buffer[] = [];
        for await (const chunk of part.file) {
          chunks.push(chunk);
        }
        fileBuffer = Buffer.concat(chunks);
      }
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      return reply.status(400).send({ error: 'screenshot file is required' });
    }
    if (!contentType.startsWith('image/')) {
      return reply.status(400).send({ error: 'screenshot must be an image' });
    }

    const analysis = await runScreenshotAnalyzer({
      buffer: fileBuffer,
      contentType,
      filename,
      requestType,
      context,
    });
    return { analysis };
  });

  app.get<{ Params: { id: string } }>('/api/sentinel/requests/:id', async (req, reply) => {
    const request = requestStore.getRequestView(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });
    return request;
  });

  app.post<{
    Body: {
      action?: string;
      ids?: string[];
      toStatus?: string;
      owner?: string;
      label?: string;
    };
  }>('/api/sentinel/requests/bulk', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for bulk queue actions' });
    }

    const ids = uniqueRequestIds(req.body.ids);
    if (ids.length === 0) {
      return reply.status(400).send({ error: 'ids must include at least one request id' });
    }

    if (req.body.action === 'transition') {
      const toStatus = req.body.toStatus;
      if (!isOneOf(SENTINEL_REQUEST_STATUSES, toStatus)) {
        return reply.status(400).send({ error: `toStatus must be one of: ${SENTINEL_REQUEST_STATUSES.join(', ')}` });
      }
      if (toStatus === 'done' || toStatus === 'rejected') {
        return reply.status(400).send({ error: 'bulk transition only supports active workflow statuses' });
      }
      const results = ids.map((id) => {
        const request = requestStore.getRequest(id);
        if (!request) return { id, ok: false, error: 'request not found' };
        if (!canBulkTransition(request.status, toStatus)) {
          return { id, ok: false, error: `invalid bulk transition from ${request.status} to ${toStatus}` };
        }
        const updated = requestStore.updateRequest(id, { status: toStatus }, ctx.actor);
        return { id, ok: true, request: serializeRequest(requestStore, updated) };
      });
      const succeeded = results.filter((entry) => entry.ok).length;
      return {
        action: 'transition',
        total: ids.length,
        succeeded,
        failed: results.length - succeeded,
        results,
      };
    }

    if (req.body.action === 'set_next_action') {
      if (!isNextActionOwner(req.body.owner)) {
        return reply.status(400).send({ error: 'owner must be one of: none, reporter, team' });
      }
      const owner = req.body.owner;
      const results = ids.map((id) => {
        const updated = requestStore.setNextAction(id, { owner, label: req.body.label }, ctx.actor);
        if (!updated) return { id, ok: false, error: 'request not found' };
        return { id, ok: true, request: serializeRequest(requestStore, updated) };
      });
      const succeeded = results.filter((entry) => entry.ok).length;
      return {
        action: 'set_next_action',
        total: ids.length,
        succeeded,
        failed: results.length - succeeded,
        results,
      };
    }

    return reply.status(400).send({ error: 'action must be one of: transition, set_next_action' });
  });

  app.post<{ Params: { id: string } }>('/api/sentinel/requests/:id/triage-refinement/refresh', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for triage refinement refresh' });
    }
    const request = requestStore.getRequest(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });
    if (!requestTriageRefinementQueue) {
      return reply.status(400).send({ error: 'LLM triage refinement is not available' });
    }
    requestTriageRefinementQueue.schedule(req.params.id, ctx.actor, { manual: true });
    return serializeRequest(requestStore, request);
  });

  app.patch<{
    Params: { id: string };
    Body: {
      title?: string;
      description?: string;
      status?: string;
      priority?: string;
      impactArea?: string;
      affectedUsers?: number;
      isBlocking?: boolean;
      affectedScope?: string;
      assignee?: string;
      reproducibility?: string;
      triageSource?: string;
      triageSourceField?: string;
    };
  }>('/api/sentinel/requests/:id', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for request updates' });
    }
    const { status, priority, impactArea, triageSource, triageSourceField, ...rest } = req.body;
    if (
      !hasRole(ctx, 'triager', 'admin') &&
      (status !== undefined || priority !== undefined || rest.assignee !== undefined)
    ) {
      return reply.status(403).send({ error: 'insufficient role for triage fields' });
    }
    if (status && !isOneOf(SENTINEL_REQUEST_STATUSES, status)) {
      return reply.status(400).send({ error: `status must be one of: ${SENTINEL_REQUEST_STATUSES.join(', ')}` });
    }
    if (priority && !isOneOf(SENTINEL_REQUEST_PRIORITIES, priority)) {
      return reply.status(400).send({ error: `priority must be one of: ${SENTINEL_REQUEST_PRIORITIES.join(', ')}` });
    }
    if (impactArea && !isOneOf(SENTINEL_IMPACT_AREAS, impactArea)) {
      return reply.status(400).send({ error: `impactArea must be one of: ${SENTINEL_IMPACT_AREAS.join(', ')}` });
    }
    const normalizedStatus = isOneOf(SENTINEL_REQUEST_STATUSES, status) ? status : undefined;
    const normalizedPriority = isOneOf(SENTINEL_REQUEST_PRIORITIES, priority) ? priority : undefined;
    const normalizedImpactArea = isOneOf(SENTINEL_IMPACT_AREAS, impactArea) ? impactArea : undefined;
    if (triageSource !== undefined && triageSource !== 'deterministic' && triageSource !== 'llm_refinement') {
      return reply.status(400).send({ error: 'triageSource must be one of: deterministic, llm_refinement' });
    }
    if (triageSourceField !== undefined && triageSourceField !== 'priority' && triageSourceField !== 'impactArea') {
      return reply.status(400).send({ error: 'triageSourceField must be one of: priority, impactArea' });
    }
    const updated = requestStore.updateRequest(
      req.params.id,
      { ...rest, status: normalizedStatus, priority: normalizedPriority, impactArea: normalizedImpactArea },
      ctx.actor,
      {
        triageSource: triageSource === 'deterministic' || triageSource === 'llm_refinement' ? triageSource : undefined,
        triageSourceField:
          triageSourceField === 'priority' || triageSourceField === 'impactArea' ? triageSourceField : undefined,
      },
    );
    if (!updated) return reply.status(404).send({ error: 'request not found' });
    return serializeRequest(requestStore, updated);
  });

  app.post<{
    Params: { id: string };
    Body: { canonicalId?: string | null };
  }>('/api/sentinel/requests/:id/duplicate', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for duplicate linking' });
    }
    try {
      const updated = requestStore.setDuplicateOf(req.params.id, req.body.canonicalId?.trim() || null, ctx.actor);
      if (!updated) return reply.status(404).send({ error: 'request not found' });
      return updated;
    } catch (err) {
      return reply.status(400).send({ error: errorMessage(err, 'Failed to link duplicate request') });
    }
  });

  app.get<{ Params: { id: string } }>('/api/sentinel/requests/:id/events', async (req, reply) => {
    const request = requestStore.getRequest(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });
    return requestStore.listEvents(req.params.id);
  });

  app.post<{
    Params: { id: string };
    Body: { watching?: boolean; watcher?: string };
  }>('/api/sentinel/requests/:id/watch', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for watch updates' });
    }
    const watcher = req.body.watcher?.trim() || ctx.actor;
    const watching = req.body.watching ?? true;
    const updated = requestStore.setWatching(req.params.id, watcher, watching, ctx.actor);
    if (!updated) return reply.status(404).send({ error: 'request not found' });
    return serializeRequest(requestStore, updated);
  });

  app.post<{
    Params: { id: string };
    Body: { owner?: string; label?: string };
  }>('/api/sentinel/requests/:id/next-action', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for next-action updates' });
    }
    if (!isNextActionOwner(req.body.owner)) {
      return reply.status(400).send({ error: 'owner must be one of: none, reporter, team' });
    }
    const updated = requestStore.setNextAction(
      req.params.id,
      { owner: req.body.owner, label: req.body.label },
      ctx.actor,
    );
    if (!updated) return reply.status(404).send({ error: 'request not found' });
    return serializeRequest(requestStore, updated);
  });

  app.post<{
    Params: { id: string };
    Body: { toStatus?: string; actor?: string; reopenReason?: string };
  }>('/api/sentinel/requests/:id/transition', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for status transitions' });
    }
    const request = requestStore.getRequest(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });
    const toStatus = req.body.toStatus;
    if (!isOneOf(SENTINEL_REQUEST_STATUSES, toStatus)) {
      return reply.status(400).send({ error: `toStatus must be one of: ${SENTINEL_REQUEST_STATUSES.join(', ')}` });
    }
    const allowed = VALID_TRANSITIONS[request.status] ?? [];
    if (!allowed.includes(toStatus)) {
      return reply.status(400).send({ error: `invalid transition from ${request.status} to ${toStatus}` });
    }
    const isReopen =
      (request.status === 'done' || request.status === 'rejected' || request.status === 'blocked') &&
      toStatus === 'triaged';
    if ((toStatus === 'done' || toStatus === 'rejected') && !hasRole(ctx, 'admin')) {
      return reply.status(403).send({ error: 'only admin can close or reject requests' });
    }
    const reopenReason = req.body.reopenReason?.trim();
    if (isReopen && !reopenReason) {
      return reply.status(400).send({ error: 'reopenReason is required when reopening an item' });
    }
    return serializeRequest(
      requestStore,
      requestStore.updateRequest(
        req.params.id,
        { status: toStatus, reopenReason: isReopen ? reopenReason : undefined },
        ctx.actor,
      ),
    );
  });

  app.get<{ Params: { id: string } }>('/api/sentinel/requests/:id/comments', async (req, reply) => {
    const request = requestStore.getRequest(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });
    return requestStore.listComments(req.params.id);
  });

  app.post<{
    Params: { id: string };
    Body: {
      body?: string;
      author?: string;
      nextActionOwner?: string;
      nextActionLabel?: string;
      visibility?: string;
      kind?: string;
      outcome?: string;
    };
  }>('/api/sentinel/requests/:id/comments', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for comments' });
    }
    const request = requestStore.getRequest(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });
    if (req.body.nextActionOwner !== undefined && !isNextActionOwner(req.body.nextActionOwner)) {
      return reply.status(400).send({ error: 'nextActionOwner must be one of: none, reporter, team' });
    }
    if (req.body.visibility !== undefined && !isOneOf(SENTINEL_REQUEST_COMMENT_VISIBILITIES, req.body.visibility)) {
      return reply
        .status(400)
        .send({ error: `visibility must be one of: ${SENTINEL_REQUEST_COMMENT_VISIBILITIES.join(', ')}` });
    }
    if (req.body.kind !== undefined && !isOneOf(SENTINEL_REQUEST_COMMENT_KINDS, req.body.kind)) {
      return reply.status(400).send({ error: `kind must be one of: ${SENTINEL_REQUEST_COMMENT_KINDS.join(', ')}` });
    }
    if (req.body.outcome !== undefined && !isOneOf(SENTINEL_CLOSURE_FEEDBACK_OUTCOMES, req.body.outcome)) {
      return reply
        .status(400)
        .send({ error: `outcome must be one of: ${SENTINEL_CLOSURE_FEEDBACK_OUTCOMES.join(', ')}` });
    }
    if (!req.body.body?.trim() && req.body.kind !== 'closure_feedback') {
      return reply.status(400).send({ error: 'body is required' });
    }
    const comment = requestStore.addComment(req.params.id, {
      body: req.body.body,
      author: req.body.author || ctx.actor,
      visibility: req.body.visibility as 'internal' | 'public' | undefined,
      kind: req.body.kind as 'note' | 'status_update' | 'closure_feedback' | undefined,
      outcome: req.body.outcome as 'solved' | 'partially_solved' | 'not_solved' | undefined,
    });
    if (req.body.nextActionOwner !== undefined) {
      requestStore.setNextAction(
        req.params.id,
        { owner: req.body.nextActionOwner, label: req.body.nextActionLabel },
        ctx.actor,
      );
    }
    return comment;
  });

  app.post<{
    Params: { id: string };
    Body: { outcome?: string; body?: string; actor?: string };
  }>('/api/sentinel/requests/:id/closure-feedback', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for closure feedback' });
    }
    if (!isOneOf(SENTINEL_CLOSURE_FEEDBACK_OUTCOMES, req.body.outcome)) {
      return reply
        .status(400)
        .send({ error: `outcome must be one of: ${SENTINEL_CLOSURE_FEEDBACK_OUTCOMES.join(', ')}` });
    }
    try {
      return requestStore.recordClosureFeedback(req.params.id, {
        outcome: req.body.outcome,
        body: req.body.body,
        actor: req.body.actor || ctx.actor,
      });
    } catch (err) {
      const message = errorMessage(err, 'Failed to record closure feedback');
      if (message === 'request not found') return reply.status(404).send({ error: message });
      return reply.status(400).send({ error: message });
    }
  });

  app.get<{ Params: { id: string } }>('/api/sentinel/requests/:id/links', async (req, reply) => {
    const request = requestStore.getRequest(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });
    return requestStore.listLinks(req.params.id);
  });

  app.get<{ Params: { id: string } }>('/api/sentinel/requests/:id/attachments', async (req, reply) => {
    const request = requestStore.getRequest(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });
    return requestStore.listAttachments(req.params.id).map((attachment) => ({
      ...attachment,
      url: `/api/sentinel/requests/${req.params.id}/attachments/${attachment.id}/content`,
    }));
  });

  app.get<{ Params: { id: string; attachmentId: string } }>(
    '/api/sentinel/requests/:id/attachments/:attachmentId/content',
    async (req, reply) => {
      const request = requestStore.getRequest(req.params.id);
      if (!request) return reply.status(404).send({ error: 'request not found' });
      const attachment = requestStore.getAttachment(req.params.id, req.params.attachmentId);
      if (!attachment) return reply.status(404).send({ error: 'attachment not found' });
      const file = await fs.readFile(attachment.storedPath);
      reply.header('Content-Type', attachment.contentType);
      reply.header('Cache-Control', 'private, max-age=3600');
      return reply.send(file);
    },
  );

  app.post<{ Params: { id: string } }>('/api/sentinel/requests/:id/attachments', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for attachments' });
    }
    const request = requestStore.getRequest(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });

    const parts = req.parts();
    const saved: Array<ReturnType<typeof requestStore.listAttachments>[number] & { url: string }> = [];
    let parseScreenshots = false;
    let context = '';
    let requestType: SentinelRequestType | undefined;
    const attachmentMeta = new Map<number, UploadedAttachmentMeta>();
    let fileIndex = 0;

    for await (const part of parts) {
      if (part.type === 'field') {
        if (part.fieldname === 'parseScreenshots') parseScreenshots = String(part.value) === '1';
        if (part.fieldname === 'context') context = String(part.value);
        if (part.fieldname === 'requestType' && isOneOf(SENTINEL_REQUEST_TYPES, part.value)) {
          requestType = part.value;
        }
        if (part.fieldname === 'attachmentMeta') {
          const meta = parseAttachmentMeta(part.value);
          if (meta) attachmentMeta.set(meta.index, meta);
        }
        continue;
      }
      if (part.type !== 'file' || !part.filename) continue;
      const filename = sanitizeFilename(part.filename);
      const contentType = part.mimetype || 'application/octet-stream';
      const chunks: Buffer[] = [];
      for await (const chunk of part.file) {
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);
      const targetDir = attachmentDir(config, req.params.id);
      await fs.mkdir(targetDir, { recursive: true });
      const targetPath = path.join(targetDir, `${Date.now()}-${filename}`);
      await fs.writeFile(targetPath, buffer);

      const shouldAnalyze = parseScreenshots && contentType.startsWith('image/');
      const providedMeta = attachmentMeta.get(fileIndex);
      const analysis = providedMeta?.analysis;
      const queuedInput = shouldAnalyze
        ? buildQueuedScreenshotInput({
            buffer,
            contentType,
            filename,
            requestType,
            context,
          })
        : null;
      fileIndex += 1;

      let attachment = requestStore.addAttachment(
        req.params.id,
        {
          kind: contentType.startsWith('image/') ? 'screenshot' : 'attachment',
          filename,
          contentType,
          sizeBytes: buffer.length,
          storedPath: targetPath,
          analysisStatus: analysis ? 'complete' : shouldAnalyze ? 'pending' : 'not_requested',
          analysisUpdatedAt: analysis ? new Date().toISOString() : undefined,
          analysisCached: false,
          analysis,
        },
        ctx.actor,
      );

      if (queuedInput && analysis) {
        screenshotAnalysisQueue.remember(queuedInput, analysis);
      }

      if (queuedInput && !analysis) {
        screenshotAnalysisQueue.enqueue({
          requestId: req.params.id,
          attachmentId: attachment.id,
          actor: ctx.actor,
          input: queuedInput,
        });
        attachment = requestStore.getAttachment(req.params.id, attachment.id) ?? attachment;
      }
      saved.push({
        ...attachment,
        url: `/api/sentinel/requests/${req.params.id}/attachments/${attachment.id}/content`,
      });
    }

    if (saved.length === 0) {
      return reply.status(400).send({ error: 'at least one attachment is required' });
    }
    return saved;
  });

  app.post<{
    Params: { id: string };
    Body: { linkType?: string; externalId?: string; url?: string };
  }>('/api/sentinel/requests/:id/links', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'contributor', 'triager', 'admin')) {
      return reply.status(403).send({ error: 'insufficient role for linking artifacts' });
    }
    const request = requestStore.getRequest(req.params.id);
    if (!request) return reply.status(404).send({ error: 'request not found' });
    if (!isOneOf(SENTINEL_LINK_TYPES, req.body.linkType)) {
      return reply.status(400).send({ error: `linkType must be one of: ${SENTINEL_LINK_TYPES.join(', ')}` });
    }
    if (!req.body.externalId?.trim()) return reply.status(400).send({ error: 'externalId is required' });
    return requestStore.addLink(req.params.id, req.body.linkType, req.body.externalId, req.body.url);
  });

  app.get<{
    Querystring: { requestId?: string; format?: string };
  }>('/api/sentinel/audit', async (req, reply) => {
    const ctx = getActorContext(req.headers);
    if (!hasRole(ctx, 'triager', 'admin'))
      return reply.status(403).send({ error: 'insufficient role for audit access' });
    if (req.query.format === 'csv') {
      const csv = requestStore.exportAuditCsv(req.query.requestId);
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      return csv;
    }
    return requestStore.listAuditEntries(req.query.requestId);
  });

  // Cluster overview
  app.get('/api/sentinel/cluster', async (_req, reply) => {
    try {
      return await client.getClusterStatus();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to reach Chester gateway') });
    }
  });

  // List nodes
  app.get('/api/sentinel/nodes', async (_req, reply) => {
    try {
      return await client.getNodes();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch nodes') });
    }
  });

  // Metrics (time-series snapshots + summaries)
  app.get('/api/sentinel/metrics', async (_req, reply) => {
    try {
      return await client.getMetrics();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch metrics') });
    }
  });

  // List jobs
  app.get('/api/sentinel/jobs', async (_req, reply) => {
    try {
      return await client.getJobs();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch jobs') });
    }
  });

  // Cancel a job
  app.post<{ Params: { id: string } }>('/api/sentinel/jobs/:id/cancel', async (req, reply) => {
    try {
      return await client.cancelJob(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to cancel job') });
    }
  });

  // List sessions
  app.get('/api/sentinel/sessions', async (_req, reply) => {
    try {
      return await client.getSessions();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch sessions') });
    }
  });

  // Cancel a session
  app.post<{ Params: { id: string } }>('/api/sentinel/sessions/:id/cancel', async (req, reply) => {
    try {
      return await client.cancelSession(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to cancel session') });
    }
  });

  // List proposals
  app.get('/api/sentinel/proposals', async (_req, reply) => {
    try {
      return await client.getProposals();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch proposals') });
    }
  });

  // Review a proposal (approve or reject)
  app.post<{ Params: { id: string }; Body: { action: 'approve' | 'reject'; notes?: string } }>(
    '/api/sentinel/proposals/:id/review',
    async (req, reply) => {
      const { action, notes } = req.body;
      if (action !== 'approve' && action !== 'reject') {
        return reply.status(400).send({ error: 'action must be "approve" or "reject"' });
      }
      try {
        await client.reviewProposal(req.params.id, action, notes);
        return { success: true };
      } catch (err: unknown) {
        return reply.status(502).send({ error: errorMessage(err, 'Failed to review proposal') });
      }
    },
  );

  // Submit a feature for planning
  app.post<{ Body: { title: string; description?: string; priority?: string } }>(
    '/api/sentinel/features',
    async (req, reply) => {
      const { title, description, priority } = req.body;
      if (!title) {
        return reply.status(400).send({ error: 'title is required' });
      }
      try {
        return await client.submitFeature(title, description, priority);
      } catch (err: unknown) {
        return reply.status(502).send({ error: errorMessage(err, 'Failed to submit feature') });
      }
    },
  );

  // Refine a feature idea with AI
  app.post<{ Body: { rawIdea: string } }>('/api/sentinel/features/refine', async (req, reply) => {
    const { rawIdea } = req.body;
    if (!rawIdea) {
      return reply.status(400).send({ error: 'rawIdea is required' });
    }
    try {
      return await client.refineFeature(rawIdea);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to refine feature') });
    }
  });

  // --- Node action endpoints ---

  // Drain a node
  app.post<{ Params: { id: string } }>('/api/sentinel/nodes/:id/drain', async (req, reply) => {
    try {
      return await client.drainNode(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to drain node') });
    }
  });

  // Kick a node
  app.post<{ Params: { id: string } }>('/api/sentinel/nodes/:id/kick', async (req, reply) => {
    try {
      return await client.kickNode(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to kick node') });
    }
  });

  // --- Campaign endpoints ---

  // List campaigns
  app.get('/api/sentinel/campaigns', async (_req, reply) => {
    try {
      return await client.getCampaigns();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch campaigns') });
    }
  });

  // Get campaign detail
  app.get<{ Params: { id: string } }>('/api/sentinel/campaigns/:id', async (req, reply) => {
    try {
      return await client.getCampaign(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch campaign') });
    }
  });

  // Start new campaign
  app.post<{
    Body: {
      northStarPath?: string;
      northStarYaml?: string;
      mode?: string;
      budget?: number;
      cluster?: boolean;
    };
  }>('/api/sentinel/campaigns', async (req, reply) => {
    try {
      return await client.startCampaign(req.body);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to start campaign') });
    }
  });

  // Pause campaign
  app.post<{ Params: { id: string } }>('/api/sentinel/campaigns/:id/pause', async (req, reply) => {
    try {
      await client.pauseCampaign(req.params.id);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to pause campaign') });
    }
  });

  // Resume campaign
  app.post<{ Params: { id: string } }>('/api/sentinel/campaigns/:id/resume', async (req, reply) => {
    try {
      await client.resumeCampaign(req.params.id);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to resume campaign') });
    }
  });

  // Stop campaign
  app.post<{ Params: { id: string } }>('/api/sentinel/campaigns/:id/stop', async (req, reply) => {
    try {
      await client.stopCampaign(req.params.id);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to stop campaign') });
    }
  });

  // Get campaign templates
  app.get('/api/sentinel/campaigns/templates', async (_req, reply) => {
    try {
      return await client.getCampaignTemplates();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch templates') });
    }
  });

  app.addHook('onClose', (_instance, done) => {
    unsubscribeRefinementQueue?.();
    done();
  });
}
