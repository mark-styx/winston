import { randomUUID } from 'node:crypto';
import type { WinstonConfig } from '../config.js';
import { buildRequestTriageAnalysis } from './request-triage.js';
import {
  resolveRequestTriageRefinement,
  type RefineRequestTriageWithLlmInput,
  type StoredRequestTriageRefinement,
} from './request-triage-refinement.js';

export type SentinelRequestType = 'feature' | 'feedback' | 'bug';
export type SentinelRequestStatus = 'new' | 'triaged' | 'planned' | 'in_progress' | 'blocked' | 'done' | 'rejected';
export type SentinelRequestPriority = 'low' | 'medium' | 'high' | 'critical';
export type SentinelImpactArea = 'ux' | 'terminal' | 'editor' | 'agent' | 'infra' | 'other';
export type SentinelRequestNextActionOwner = 'none' | 'reporter' | 'team';
export type SentinelRequestCommentVisibility = 'internal' | 'public';
export type SentinelRequestCommentKind = 'note' | 'status_update' | 'closure_feedback';
export type SentinelClosureFeedbackOutcome = 'solved' | 'partially_solved' | 'not_solved';
export type SentinelTriageConfidence = 'low' | 'medium' | 'high';
export type SentinelTriageRiskSeverity = 'info' | 'warning' | 'danger';
export type SentinelRequestTriageRefinementStatus = 'idle' | 'pending' | 'complete' | 'failed';
export type SentinelRequestTriageRefinementMode = NonNullable<
  WinstonConfig['sentinel']['requestTriageRefinement']
>['mode'];

export interface SentinelProject {
  id: string;
  name: string;
  path: string;
  repoUrl?: string;
  createdAt: string;
}

export interface SentinelRequest {
  id: string;
  projectId: string;
  type: SentinelRequestType;
  title: string;
  description: string;
  status: SentinelRequestStatus;
  priority: SentinelRequestPriority;
  impactArea: SentinelImpactArea;
  affectedUsers?: number;
  isBlocking?: boolean;
  affectedScope?: string;
  duplicateOfId?: string;
  reproducibility?: string;
  reporter: string;
  assignee?: string;
  watchers: string[];
  nextActionOwner: SentinelRequestNextActionOwner;
  nextActionLabel?: string;
  nextActionUpdatedAt?: string;
  lastActivityActor?: string;
  lastActivitySummary?: string;
  lastCommentAt?: string;
  lastCommentAuthor?: string;
  lastClosedAt?: string;
  lastClosedBy?: string;
  lastClosedStatus?: Extract<SentinelRequestStatus, 'done' | 'rejected'>;
  lastReopenedAt?: string;
  lastReopenedBy?: string;
  lastReopenReason?: string;
  links?: SentinelRequestLink[];
  createdAt: string;
  updatedAt: string;
}

export interface SentinelRequestEvent {
  id: string;
  requestId: string;
  actor: string;
  eventType: 'created' | 'updated';
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface SentinelRequestComment {
  id: string;
  requestId: string;
  author: string;
  body: string;
  visibility: SentinelRequestCommentVisibility;
  kind: SentinelRequestCommentKind;
  outcome?: SentinelClosureFeedbackOutcome;
  createdAt: string;
}

export type SentinelRequestLinkType = 'session' | 'proposal' | 'campaign' | 'pr' | 'commit' | 'doc';

export interface SentinelRequestLink {
  id: string;
  requestId: string;
  linkType: SentinelRequestLinkType;
  externalId: string;
  url?: string;
  createdAt: string;
}

export interface SentinelScreenshotAnalysis {
  summary: string;
  mode?: 'vision' | 'ocr_summary' | 'ocr_text_only';
  suggestedTitle?: string;
  suggestedType?: SentinelRequestType;
  suggestedImpactArea?: SentinelImpactArea;
  extractedText?: string;
  observations: string[];
  rawResponse?: string;
  unavailableReason?: string;
}

export interface SentinelRequestTriageRiskFlag {
  code: string;
  label: string;
  severity: SentinelTriageRiskSeverity;
}

export interface SentinelRequestTriageDuplicateHint {
  requestId: string;
  title: string;
  score: number;
  reasons: string[];
}

export interface SentinelRequestLlmRefinement {
  status: SentinelRequestTriageRefinementStatus;
  mode: SentinelRequestTriageRefinementMode;
  generatedAt?: string;
  summary?: string;
  suggestedPriority?: SentinelRequestPriority;
  suggestedImpactArea?: SentinelImpactArea;
  missingInformation: string[];
  themes: string[];
  duplicateHints: SentinelRequestTriageDuplicateHint[];
  rationale: string[];
  confidence?: SentinelTriageConfidence;
  warnings: string[];
  error?: string;
}

export interface SentinelRequestTriageAnalysis {
  suggestedPriority: SentinelRequestPriority;
  suggestedImpactArea: SentinelImpactArea;
  confidence: SentinelTriageConfidence;
  summary: string;
  rationale: string[];
  missingInformation: string[];
  riskFlags: SentinelRequestTriageRiskFlag[];
  themes: string[];
  llmRefinement?: SentinelRequestLlmRefinement;
}

export type SentinelAttachmentAnalysisStatus = 'not_requested' | 'pending' | 'processing' | 'complete' | 'failed';

export interface SentinelRequestAttachment {
  id: string;
  requestId: string;
  kind: 'screenshot' | 'attachment';
  filename: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  storedPath: string;
  analysisStatus: SentinelAttachmentAnalysisStatus;
  analysisUpdatedAt?: string;
  analysisError?: string;
  analysisCached?: boolean;
  analysis?: SentinelScreenshotAnalysis;
}

export interface SentinelRequestSimilarityMatch {
  request: SentinelRequestWithDerivedFields;
  score: number;
  reasons: string[];
}

export interface SentinelRequestWithDerivedFields extends SentinelRequest {
  duplicateCount: number;
  duplicateRequestIds: string[];
  aggregateAffectedUsers: number;
  aggregateBlockingCount: number;
  triage: SentinelRequestTriageAnalysis;
}

export interface SentinelRequestAuditEntry {
  id: string;
  requestId: string;
  projectId: string;
  actor: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export type SentinelRequestNotificationKind = 'status_changed' | 'comment_added' | 'next_action' | 'linked_work';
export type SentinelRequestDigestCadence = 'off' | 'daily' | 'weekly';

export interface SentinelRequestNotification {
  id: string;
  actor: string;
  requestId: string;
  projectId: string;
  requestTitle: string;
  kind: SentinelRequestNotificationKind;
  title: string;
  message: string;
  eventType: SentinelRequestRealtimeEventType;
  createdAt: string;
  readAt?: string;
}

export interface SentinelRequestDigestPreference {
  actor: string;
  cadence: SentinelRequestDigestCadence;
  updatedAt: string;
  lastViewedAt?: string;
}

export interface SentinelRequestDigestEntry {
  requestId: string;
  projectId: string;
  requestTitle: string;
  status: SentinelRequestStatus;
  priority: SentinelRequestPriority;
  nextActionOwner: SentinelRequestNextActionOwner;
  updatedAt: string;
  lastNotificationAt: string;
  notificationCount: number;
  unreadCount: number;
  kinds: SentinelRequestNotificationKind[];
  title: string;
  message: string;
}

export interface SentinelRequestDigest {
  actor: string;
  cadence: SentinelRequestDigestCadence;
  generatedAt: string;
  windowStartedAt: string;
  projectId?: string;
  lastViewedAt?: string;
  counts: {
    changedRequests: number;
    unreadNotifications: number;
    awaitingReporter: number;
    blocked: number;
    shipped: number;
    highRisk: number;
    newSinceLastViewed: number;
  };
  entries: SentinelRequestDigestEntry[];
}

export interface SentinelRequestRefinementMetrics {
  generatedAt: string;
  projectId?: string;
  counts: {
    pending: number;
    queued: number;
    manualRefreshes: number;
    succeeded: number;
    failed: number;
    cacheHits: number;
    applied: number;
    disagreed: number;
  };
  rates: {
    applyRate: number;
    disagreementRate: number;
  };
  latencyBuckets: {
    under1s: number;
    under5s: number;
    under15s: number;
    over15s: number;
  };
  lastActivityAt?: string;
  lastSuccessAt?: string;
  lastFailureAt?: string;
}

export type SentinelRequestRealtimeEventType =
  | 'request.created'
  | 'request.updated'
  | 'request.transitioned'
  | 'request.comment_added'
  | 'request.linked'
  | 'request.attachment_added'
  | 'request.attachment_analysis_updated'
  | 'request.triage_refinement_updated';

export interface SentinelRequestRealtimeEvent {
  type: SentinelRequestRealtimeEventType;
  requestId: string;
  projectId: string;
  at: string;
  actor: string;
  payload?: Record<string, unknown>;
}

type SentinelRequestRealtimeListener = (event: SentinelRequestRealtimeEvent) => void;

export interface CreateProjectInput {
  name: string;
  path: string;
  repoUrl?: string;
}

export interface CreateRequestInput {
  projectId: string;
  type: SentinelRequestType;
  title: string;
  description?: string;
  priority?: SentinelRequestPriority;
  impactArea?: SentinelImpactArea;
  affectedUsers?: number;
  isBlocking?: boolean;
  affectedScope?: string;
  reproducibility?: string;
  reporter?: string;
  assignee?: string;
}

export interface UpdateRequestInput {
  title?: string;
  description?: string;
  status?: SentinelRequestStatus;
  priority?: SentinelRequestPriority;
  impactArea?: SentinelImpactArea;
  affectedUsers?: number;
  isBlocking?: boolean;
  affectedScope?: string;
  assignee?: string;
  reproducibility?: string;
  reopenReason?: string;
}

export interface UpdateRequestMeta {
  triageSource?: 'deterministic' | 'llm_refinement';
  triageSourceField?: 'priority' | 'impactArea';
}

export interface AddRequestCommentInput {
  body?: string;
  author?: string;
  visibility?: SentinelRequestCommentVisibility;
  kind?: SentinelRequestCommentKind;
  outcome?: SentinelClosureFeedbackOutcome;
}

export interface SetRequestNextActionInput {
  owner: SentinelRequestNextActionOwner;
  label?: string;
}

export interface RequestQuery {
  projectId?: string;
  type?: SentinelRequestType;
  status?: SentinelRequestStatus;
  priority?: SentinelRequestPriority;
  assignee?: string;
  q?: string;
}

export interface SimilarRequestQuery {
  projectId: string;
  title?: string;
  description?: string;
  excludeRequestId?: string;
  limit?: number;
}

export interface NotificationQuery {
  projectId?: string;
  unreadOnly?: boolean;
}

export interface DigestQuery {
  projectId?: string;
}

export interface SentinelRequestStoreOptions {
  config?: WinstonConfig;
}

type RequestRefinementTelemetryKind = 'queued' | 'manual_refresh' | 'complete' | 'failed' | 'applied';

interface RequestRefinementTelemetryEvent {
  kind: RequestRefinementTelemetryKind;
  requestId: string;
  projectId: string;
  actor: string;
  createdAt: string;
  latencyMs?: number;
  cacheHit?: boolean;
  disagreed?: boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

function normalizePath(path: string): string {
  return path.trim().replace(/\/+$/, '') || '/';
}

function normalizeImpactCount(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const next = Math.floor(value);
  return next > 0 ? next : undefined;
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(' ')
    .map((token) => token.trim())
    .filter((token) => token.length >= 3);
}

function tokenOverlap(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) return 0;
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  let intersection = 0;
  for (const token of leftSet) {
    if (rightSet.has(token)) intersection += 1;
  }
  const union = new Set([...leftSet, ...rightSet]).size;
  return union > 0 ? intersection / union : 0;
}

export class SentinelRequestStore {
  private readonly projects = new Map<string, SentinelProject>();
  private readonly requests = new Map<string, SentinelRequest>();
  private readonly events = new Map<string, SentinelRequestEvent[]>();
  private readonly comments = new Map<string, SentinelRequestComment[]>();
  private readonly links = new Map<string, SentinelRequestLink[]>();
  private readonly attachments = new Map<string, SentinelRequestAttachment[]>();
  private readonly triageRefinements = new Map<string, StoredRequestTriageRefinement>();
  private readonly notifications = new Map<string, SentinelRequestNotification[]>();
  private readonly digestPreferences = new Map<string, SentinelRequestDigestPreference>();
  private readonly refinementTelemetry: RequestRefinementTelemetryEvent[] = [];
  private readonly auditEntries: SentinelRequestAuditEntry[] = [];
  private readonly listeners = new Set<SentinelRequestRealtimeListener>();
  private readonly config?: WinstonConfig;

  constructor(defaultProjectPath: string, options: SentinelRequestStoreOptions = {}) {
    this.config = options.config;
    const path = normalizePath(defaultProjectPath);
    const id = randomUUID();
    const createdAt = nowIso();
    this.projects.set(id, {
      id,
      name: path.split('/').filter(Boolean).pop() ?? 'project',
      path,
      createdAt,
    });
  }

  listProjects(): SentinelProject[] {
    return [...this.projects.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  createProject(input: CreateProjectInput): SentinelProject {
    const path = normalizePath(input.path);
    const duplicate = [...this.projects.values()].find((project) => project.path === path);
    if (duplicate) return duplicate;

    const project: SentinelProject = {
      id: randomUUID(),
      name: input.name.trim(),
      path,
      repoUrl: input.repoUrl?.trim() || undefined,
      createdAt: nowIso(),
    };
    this.projects.set(project.id, project);
    return project;
  }

  subscribe(listener: SentinelRequestRealtimeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getProject(id: string): SentinelProject | undefined {
    return this.projects.get(id);
  }

  createRequest(input: CreateRequestInput): SentinelRequest {
    const now = nowIso();
    const reporter = input.reporter?.trim() || 'local-user';
    const request: SentinelRequest = {
      id: randomUUID(),
      projectId: input.projectId,
      type: input.type,
      title: input.title.trim(),
      description: input.description?.trim() || '',
      status: 'new',
      priority: input.priority ?? 'medium',
      impactArea: input.impactArea ?? 'other',
      affectedUsers: normalizeImpactCount(input.affectedUsers),
      isBlocking: input.isBlocking === true || undefined,
      affectedScope: input.affectedScope?.trim() || undefined,
      reproducibility: input.reproducibility?.trim() || undefined,
      reporter,
      assignee: input.assignee?.trim() || undefined,
      watchers: [reporter],
      nextActionOwner: 'team',
      nextActionLabel: 'Needs triage',
      nextActionUpdatedAt: now,
      lastActivityActor: reporter,
      lastActivitySummary: 'Request created',
      createdAt: now,
      updatedAt: now,
    };
    this.requests.set(request.id, request);
    this.appendEvent(request.id, {
      actor: request.reporter,
      eventType: 'created',
      payload: {
        title: request.title,
        type: request.type,
        priority: request.priority,
      },
    });
    this.appendAudit({
      requestId: request.id,
      projectId: request.projectId,
      actor: request.reporter,
      action: 'request.created',
      details: { type: request.type, title: request.title, priority: request.priority },
    });
    this.emit({
      type: 'request.created',
      requestId: request.id,
      projectId: request.projectId,
      at: request.updatedAt,
      actor: request.reporter,
      payload: { request },
    });
    return request;
  }

  getRequest(id: string): SentinelRequest | undefined {
    return this.requests.get(id);
  }

  getRequestView(id: string): SentinelRequestWithDerivedFields | undefined {
    const request = this.requests.get(id);
    return request ? this.hydrateRequest(request) : undefined;
  }

  listRequests(query: RequestQuery): SentinelRequestWithDerivedFields[] {
    const needle = query.q?.trim().toLowerCase();
    return [...this.requests.values()]
      .filter((request) => {
        if (query.projectId && request.projectId !== query.projectId) return false;
        if (query.type && request.type !== query.type) return false;
        if (query.status && request.status !== query.status) return false;
        if (query.priority && request.priority !== query.priority) return false;
        if (query.assignee && request.assignee !== query.assignee) return false;
        if (needle) {
          const haystack = `${request.title}\n${request.description}`.toLowerCase();
          if (!haystack.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((request) => this.hydrateRequest(request));
  }

  findSimilarRequests(query: SimilarRequestQuery): SentinelRequestSimilarityMatch[] {
    const titleTokens = tokenize(query.title ?? '');
    const descriptionTokens = tokenize(query.description ?? '');
    const normalizedTitle = normalizeText(query.title ?? '');
    const normalizedDescription = normalizeText(query.description ?? '');
    const limit = Math.min(Math.max(query.limit ?? 5, 1), 10);
    if (!query.projectId || (titleTokens.length === 0 && descriptionTokens.length === 0)) return [];

    return [...this.requests.values()]
      .filter((request) => {
        if (request.projectId !== query.projectId) return false;
        if (query.excludeRequestId && request.id === query.excludeRequestId) return false;
        if (request.status === 'done' || request.status === 'rejected') return false;
        return true;
      })
      .map((request) => {
        const requestTitleTokens = tokenize(request.title);
        const requestDescriptionTokens = tokenize(request.description);
        const titleScore = tokenOverlap(titleTokens, requestTitleTokens);
        const descriptionScore = tokenOverlap(descriptionTokens, requestDescriptionTokens);
        const exactTitleBoost =
          normalizedTitle.length >= 8 && normalizeText(request.title).includes(normalizedTitle) ? 0.35 : 0;
        const phraseBoost =
          normalizedDescription.length >= 12 && normalizeText(request.description).includes(normalizedDescription)
            ? 0.2
            : 0;
        const score = Math.max(titleScore * 0.7 + descriptionScore * 0.3 + exactTitleBoost + phraseBoost, 0);
        const reasons: string[] = [];
        if (titleScore >= 0.28) reasons.push('Similar title');
        if (descriptionScore >= 0.22) reasons.push('Similar description');
        if (exactTitleBoost > 0) reasons.push('Title closely matches');
        if (phraseBoost > 0) reasons.push('Description closely matches');
        return {
          request: this.hydrateRequest(request),
          score,
          reasons,
        };
      })
      .filter((entry) => entry.score >= 0.22)
      .sort((left, right) => {
        if (right.score !== left.score) return right.score - left.score;
        return right.request.updatedAt.localeCompare(left.request.updatedAt);
      })
      .slice(0, limit);
  }

  listNotifications(actor: string, query: NotificationQuery = {}): SentinelRequestNotification[] {
    const notifications = this.notifications.get(actor.trim() || 'local-user') ?? [];
    return notifications
      .filter((notification) => {
        if (query.projectId && notification.projectId !== query.projectId) return false;
        if (query.unreadOnly && notification.readAt) return false;
        return true;
      })
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getDigestPreference(actor: string): SentinelRequestDigestPreference {
    const normalizedActor = actor.trim() || 'local-user';
    return (
      this.digestPreferences.get(normalizedActor) ?? {
        actor: normalizedActor,
        cadence: 'daily',
        updatedAt: nowIso(),
      }
    );
  }

  setDigestPreference(
    actor: string,
    input: { cadence: SentinelRequestDigestCadence },
  ): SentinelRequestDigestPreference {
    const existing = this.getDigestPreference(actor);
    const updated: SentinelRequestDigestPreference = {
      ...existing,
      cadence: input.cadence,
      updatedAt: nowIso(),
    };
    this.digestPreferences.set(updated.actor, updated);
    return updated;
  }

  markDigestViewed(actor: string): SentinelRequestDigestPreference {
    const existing = this.getDigestPreference(actor);
    const updated: SentinelRequestDigestPreference = {
      ...existing,
      lastViewedAt: nowIso(),
      updatedAt: nowIso(),
    };
    this.digestPreferences.set(updated.actor, updated);
    return updated;
  }

  buildDigest(actor: string, query: DigestQuery = {}): SentinelRequestDigest {
    const preference = this.getDigestPreference(actor);
    const generatedAt = nowIso();
    const lookbackMs = preference.cadence === 'weekly' ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    const windowStartedAt = new Date(Date.now() - lookbackMs).toISOString();
    const notifications = this.listNotifications(preference.actor, {
      projectId: query.projectId,
    }).filter((notification) => notification.createdAt >= windowStartedAt);
    const grouped = new Map<string, SentinelRequestNotification[]>();
    for (const notification of notifications) {
      const existing = grouped.get(notification.requestId) ?? [];
      existing.push(notification);
      grouped.set(notification.requestId, existing);
    }

    const entries: SentinelRequestDigestEntry[] = [];
    for (const [requestId, requestNotifications] of grouped.entries()) {
      const request = this.getRequestView(requestId);
      if (!request) continue;
      const sorted = requestNotifications.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const newest = sorted[0]!;
      const kinds = [...new Set(sorted.map((notification) => notification.kind))];
      entries.push({
        requestId,
        projectId: request.projectId,
        requestTitle: request.title,
        status: request.status,
        priority: request.priority,
        nextActionOwner: request.nextActionOwner,
        updatedAt: request.updatedAt,
        lastNotificationAt: newest.createdAt,
        notificationCount: sorted.length,
        unreadCount: sorted.filter((notification) => !notification.readAt).length,
        kinds,
        title: newest.title,
        message: newest.message,
      });
    }

    entries.sort((left, right) => {
      if (right.unreadCount !== left.unreadCount) return right.unreadCount - left.unreadCount;
      return right.lastNotificationAt.localeCompare(left.lastNotificationAt);
    });

    return {
      actor: preference.actor,
      cadence: preference.cadence,
      generatedAt,
      windowStartedAt,
      projectId: query.projectId,
      lastViewedAt: preference.lastViewedAt,
      counts: {
        changedRequests: entries.length,
        unreadNotifications: entries.reduce((total, entry) => total + entry.unreadCount, 0),
        awaitingReporter: entries.filter((entry) => entry.nextActionOwner === 'reporter').length,
        blocked: entries.filter((entry) => entry.status === 'blocked').length,
        shipped: entries.filter((entry) => entry.status === 'done').length,
        highRisk: entries.filter((entry) => (this.getRequestView(entry.requestId)?.triage.riskFlags.length ?? 0) > 0)
          .length,
        newSinceLastViewed: preference.lastViewedAt
          ? entries.filter((entry) => entry.lastNotificationAt > preference.lastViewedAt!).length
          : entries.length,
      },
      entries,
    };
  }

  getTriageRefinementMetrics(query: { projectId?: string } = {}): SentinelRequestRefinementMetrics {
    const relevant = this.refinementTelemetry.filter(
      (entry) => !query.projectId || entry.projectId === query.projectId,
    );
    const latencyBuckets = {
      under1s: 0,
      under5s: 0,
      under15s: 0,
      over15s: 0,
    };
    for (const entry of relevant) {
      if (typeof entry.latencyMs !== 'number' || !Number.isFinite(entry.latencyMs)) continue;
      if (entry.latencyMs < 1000) latencyBuckets.under1s += 1;
      else if (entry.latencyMs < 5000) latencyBuckets.under5s += 1;
      else if (entry.latencyMs < 15000) latencyBuckets.under15s += 1;
      else latencyBuckets.over15s += 1;
    }

    const succeeded = relevant.filter((entry) => entry.kind === 'complete').length;
    const failed = relevant.filter((entry) => entry.kind === 'failed').length;
    const applied = relevant.filter((entry) => entry.kind === 'applied').length;
    const disagreed = relevant.filter((entry) => entry.kind === 'complete' && entry.disagreed).length;
    const pending = this.listRequests(query.projectId ? { projectId: query.projectId } : {}).filter(
      (request) => request.triage.llmRefinement?.status === 'pending',
    ).length;

    return {
      generatedAt: nowIso(),
      projectId: query.projectId,
      counts: {
        pending,
        queued: relevant.filter((entry) => entry.kind === 'queued').length,
        manualRefreshes: relevant.filter((entry) => entry.kind === 'manual_refresh').length,
        succeeded,
        failed,
        cacheHits: relevant.filter((entry) => entry.kind === 'complete' && entry.cacheHit).length,
        applied,
        disagreed,
      },
      rates: {
        applyRate: succeeded > 0 ? applied / succeeded : 0,
        disagreementRate: succeeded > 0 ? disagreed / succeeded : 0,
      },
      latencyBuckets,
      lastActivityAt: relevant.length > 0 ? relevant[relevant.length - 1]!.createdAt : undefined,
      lastSuccessAt: relevant.filter((entry) => entry.kind === 'complete').slice(-1)[0]?.createdAt ?? undefined,
      lastFailureAt: relevant.filter((entry) => entry.kind === 'failed').slice(-1)[0]?.createdAt ?? undefined,
    };
  }

  recordTriageRefinementQueued(requestId: string, actor = 'system', input: { manual?: boolean } = {}): void {
    const request = this.requests.get(requestId);
    if (!request) return;
    this.refinementTelemetry.push({
      kind: 'queued',
      requestId,
      projectId: request.projectId,
      actor,
      createdAt: nowIso(),
    });
    if (input.manual) {
      this.refinementTelemetry.push({
        kind: 'manual_refresh',
        requestId,
        projectId: request.projectId,
        actor,
        createdAt: nowIso(),
      });
    }
  }

  recordTriageRefinementResult(
    requestId: string,
    actor = 'system',
    input: { status: 'complete' | 'failed'; latencyMs?: number; cacheHit?: boolean; disagreed?: boolean },
  ): void {
    const request = this.requests.get(requestId);
    if (!request) return;
    this.refinementTelemetry.push({
      kind: input.status,
      requestId,
      projectId: request.projectId,
      actor,
      createdAt: nowIso(),
      latencyMs: input.latencyMs,
      cacheHit: input.cacheHit,
      disagreed: input.disagreed,
    });
  }

  recordTriageRefinementApplied(
    requestId: string,
    actor = 'local-user',
    input: { field: 'priority' | 'impactArea'; disagreed: boolean },
  ): void {
    const request = this.requests.get(requestId);
    if (!request) return;
    this.refinementTelemetry.push({
      kind: 'applied',
      requestId,
      projectId: request.projectId,
      actor,
      createdAt: nowIso(),
      disagreed: input.disagreed,
    });
    this.appendAudit({
      requestId,
      projectId: request.projectId,
      actor,
      action: 'request.triage_refinement_applied',
      details: { field: input.field, disagreed: input.disagreed },
    });
  }

  markNotificationsRead(
    actor: string,
    input: { ids?: string[]; requestId?: string; projectId?: string; all?: boolean } = {},
  ): SentinelRequestNotification[] {
    const normalizedActor = actor.trim() || 'local-user';
    const existing = this.notifications.get(normalizedActor) ?? [];
    if (existing.length === 0) return [];
    const ids = new Set((input.ids ?? []).map((id) => id.trim()).filter(Boolean));
    const readAt = nowIso();
    const updated = existing.map((notification) => {
      const matchesId = ids.size > 0 && ids.has(notification.id);
      const matchesRequest = input.requestId ? notification.requestId === input.requestId : false;
      const matchesProject = input.projectId ? notification.projectId === input.projectId : false;
      const shouldMark =
        !notification.readAt &&
        (matchesId || matchesRequest || (input.all === true && (!input.projectId || matchesProject)));
      return shouldMark ? { ...notification, readAt } : notification;
    });
    this.notifications.set(normalizedActor, updated);
    return this.listNotifications(normalizedActor, input.projectId ? { projectId: input.projectId } : {});
  }

  updateRequest(
    id: string,
    input: UpdateRequestInput,
    actor = 'local-user',
    meta: UpdateRequestMeta = {},
  ): SentinelRequest | undefined {
    const existing = this.requests.get(id);
    if (!existing) return undefined;
    const existingView = this.hydrateRequest(existing);
    const nextStatus = input.status ?? existing.status;
    const isStatusChange = nextStatus !== existing.status;
    const isClosed = nextStatus === 'done' || nextStatus === 'rejected';
    const isReopen =
      existing.status !== 'triaged' &&
      nextStatus === 'triaged' &&
      (existing.lastClosedStatus !== undefined || existing.status === 'done' || existing.status === 'rejected');
    const updatedAt = nowIso();

    const nextAction =
      nextStatus === 'done' || nextStatus === 'rejected'
        ? { owner: 'none' as const, label: undefined }
        : nextStatus === 'triaged' && existing.status !== 'triaged'
          ? { owner: 'team' as const, label: 'Triaged and ready for planning' }
          : null;
    const summary =
      input.status !== undefined && input.status !== existing.status
        ? `Changed status to ${input.status.replace('_', ' ')}`
        : input.assignee !== undefined && input.assignee !== existing.assignee
          ? input.assignee
            ? `Assigned to ${input.assignee}`
            : 'Assignment cleared'
          : 'Updated request details';

    const updated: SentinelRequest = {
      ...existing,
      title: input.title?.trim() ?? existing.title,
      description: input.description?.trim() ?? existing.description,
      status: input.status ?? existing.status,
      priority: input.priority ?? existing.priority,
      impactArea: input.impactArea ?? existing.impactArea,
      affectedUsers:
        input.affectedUsers === undefined ? existing.affectedUsers : normalizeImpactCount(input.affectedUsers),
      isBlocking: input.isBlocking === undefined ? existing.isBlocking : input.isBlocking || undefined,
      affectedScope:
        input.affectedScope === undefined ? existing.affectedScope : input.affectedScope.trim() || undefined,
      assignee: input.assignee === undefined ? existing.assignee : input.assignee.trim() || undefined,
      reproducibility:
        input.reproducibility === undefined ? existing.reproducibility : input.reproducibility.trim() || undefined,
      nextActionOwner: nextAction?.owner ?? existing.nextActionOwner,
      nextActionLabel: nextAction?.owner === 'none' ? undefined : (nextAction?.label ?? existing.nextActionLabel),
      nextActionUpdatedAt: nextAction ? updatedAt : existing.nextActionUpdatedAt,
      lastActivityActor: actor,
      lastActivitySummary: summary,
      lastClosedAt: isStatusChange && isClosed ? updatedAt : existing.lastClosedAt,
      lastClosedBy: isStatusChange && isClosed ? actor : existing.lastClosedBy,
      lastClosedStatus: isStatusChange && isClosed ? nextStatus : existing.lastClosedStatus,
      lastReopenedAt: isStatusChange && isReopen ? updatedAt : existing.lastReopenedAt,
      lastReopenedBy: isStatusChange && isReopen ? actor : existing.lastReopenedBy,
      lastReopenReason:
        isStatusChange && isReopen ? input.reopenReason?.trim() || undefined : existing.lastReopenReason,
      updatedAt,
    };

    this.requests.set(id, updated);
    this.appendEvent(id, {
      actor,
      eventType: 'updated',
      payload: {
        ...input,
        reopenReason: input.reopenReason?.trim() || undefined,
      } as Record<string, unknown>,
    });
    const eventType = isStatusChange ? 'request.transitioned' : 'request.updated';
    const payload: Record<string, unknown> = { request: updated };
    if (eventType === 'request.transitioned') {
      payload.fromStatus = existing.status;
      payload.toStatus = updated.status;
      if (input.reopenReason?.trim()) {
        payload.reopenReason = input.reopenReason.trim();
      }
    }
    this.appendAudit({
      requestId: id,
      projectId: updated.projectId,
      actor,
      action: eventType,
      details: payload,
    });
    this.emit({
      type: eventType,
      requestId: id,
      projectId: updated.projectId,
      at: updated.updatedAt,
      actor,
      payload,
    });
    if (eventType === 'request.transitioned') {
      this.notifyWatchers(updated, actor, {
        kind: 'status_changed',
        eventType,
        title: this.buildStatusNotificationTitle(updated.status, updated.title),
        message: `${actor} changed status to ${updated.status.replaceAll('_', ' ')}.`,
      });
    }

    if (meta.triageSource === 'llm_refinement' && meta.triageSourceField) {
      const refinement = existingView.triage.llmRefinement;
      if (refinement?.status === 'complete') {
        const disagreed =
          meta.triageSourceField === 'priority'
            ? Boolean(
                refinement.suggestedPriority && refinement.suggestedPriority !== existingView.triage.suggestedPriority,
              )
            : Boolean(
                refinement.suggestedImpactArea &&
                refinement.suggestedImpactArea !== existingView.triage.suggestedImpactArea,
              );
        this.recordTriageRefinementApplied(id, actor, { field: meta.triageSourceField, disagreed });
      }
    }

    return updated;
  }

  setDuplicateOf(
    id: string,
    canonicalId: string | null,
    actor = 'local-user',
  ): SentinelRequestWithDerivedFields | undefined {
    const existing = this.requests.get(id);
    if (!existing) return undefined;
    if (canonicalId && canonicalId === id) {
      throw new Error('request cannot be marked as duplicate of itself');
    }

    let canonical: SentinelRequest | undefined;
    if (canonicalId) {
      canonical = this.requests.get(canonicalId);
      if (!canonical) throw new Error('canonical request not found');
      if (canonical.projectId !== existing.projectId) {
        throw new Error('canonical request must belong to the same project');
      }
      if (canonical.duplicateOfId) {
        throw new Error('canonical request cannot itself be a duplicate');
      }
    }

    if ((existing.duplicateOfId ?? null) === canonicalId) {
      return this.getRequestView(id);
    }

    const updatedAt = nowIso();
    const updated: SentinelRequest = {
      ...existing,
      duplicateOfId: canonicalId ?? undefined,
      nextActionOwner: canonicalId ? 'none' : existing.nextActionOwner,
      nextActionLabel: canonicalId ? undefined : existing.nextActionLabel,
      nextActionUpdatedAt: canonicalId ? updatedAt : existing.nextActionUpdatedAt,
      lastActivityActor: actor,
      lastActivitySummary: canonicalId
        ? `Linked as duplicate of ${canonical?.title ?? canonicalId}`
        : 'Duplicate link cleared',
      updatedAt,
    };
    this.requests.set(id, updated);
    this.appendEvent(id, {
      actor,
      eventType: 'updated',
      payload: {
        duplicateOfId: updated.duplicateOfId,
        canonicalId: updated.duplicateOfId,
      },
    });
    this.appendAudit({
      requestId: id,
      projectId: updated.projectId,
      actor,
      action: canonicalId ? 'request.duplicate_linked' : 'request.duplicate_cleared',
      details: {
        request: this.hydrateRequest(updated),
        canonicalId: updated.duplicateOfId,
      },
    });
    this.emit({
      type: 'request.updated',
      requestId: id,
      projectId: updated.projectId,
      at: updated.updatedAt,
      actor,
      payload: { request: this.hydrateRequest(updated), canonicalId: updated.duplicateOfId },
    });
    if (canonical) {
      const canonicalUpdated: SentinelRequest = {
        ...canonical,
        lastActivityActor: actor,
        lastActivitySummary: `Duplicate linked from ${updated.title}`,
        updatedAt,
      };
      this.requests.set(canonical.id, canonicalUpdated);
      this.appendEvent(canonical.id, {
        actor,
        eventType: 'updated',
        payload: {
          duplicateLinkedRequestId: updated.id,
        },
      });
      this.appendAudit({
        requestId: canonical.id,
        projectId: canonical.projectId,
        actor,
        action: 'request.duplicate_received',
        details: {
          duplicateRequestId: updated.id,
          request: this.hydrateRequest(canonicalUpdated),
        },
      });
      this.emit({
        type: 'request.updated',
        requestId: canonical.id,
        projectId: canonical.projectId,
        at: updatedAt,
        actor,
        payload: { request: this.hydrateRequest(canonicalUpdated), duplicateRequestId: updated.id },
      });
      this.notifyWatchers(canonicalUpdated, actor, {
        kind: 'linked_work',
        eventType: 'request.updated',
        title: `Duplicate linked to ${canonicalUpdated.title}`,
        message: `${updated.title} now rolls up under this request.`,
      });
    }
    return this.hydrateRequest(updated);
  }

  setWatching(id: string, watcher: string, watching: boolean, actor = 'local-user'): SentinelRequest | undefined {
    const existing = this.requests.get(id);
    const normalizedWatcher = watcher.trim();
    if (!existing || !normalizedWatcher) return existing;

    const current = new Set(existing.watchers);
    const hadWatcher = current.has(normalizedWatcher);
    if (watching) current.add(normalizedWatcher);
    else current.delete(normalizedWatcher);
    if (hadWatcher === watching) return existing;

    const updatedAt = nowIso();
    const updated: SentinelRequest = {
      ...existing,
      watchers: [...current].sort((a, b) => a.localeCompare(b)),
      lastActivityActor: actor,
      lastActivitySummary: watching ? `${normalizedWatcher} started watching` : `${normalizedWatcher} stopped watching`,
      updatedAt,
    };
    this.requests.set(id, updated);
    this.appendEvent(id, {
      actor,
      eventType: 'updated',
      payload: { watcher: normalizedWatcher, watching, watchers: updated.watchers },
    });
    this.appendAudit({
      requestId: id,
      projectId: updated.projectId,
      actor,
      action: 'request.watch_updated',
      details: { watcher: normalizedWatcher, watching, watchers: updated.watchers, request: updated },
    });
    this.emit({
      type: 'request.updated',
      requestId: id,
      projectId: updated.projectId,
      at: updated.updatedAt,
      actor,
      payload: { watcher: normalizedWatcher, watching, request: updated },
    });
    return updated;
  }

  setNextAction(id: string, input: SetRequestNextActionInput, actor = 'local-user'): SentinelRequest | undefined {
    const existing = this.requests.get(id);
    if (!existing) return undefined;
    const owner = input.owner;
    const label = owner === 'none' ? undefined : input.label?.trim() || undefined;
    if (existing.nextActionOwner === owner && existing.nextActionLabel === label) return existing;

    const updatedAt = nowIso();
    const updated: SentinelRequest = {
      ...existing,
      nextActionOwner: owner,
      nextActionLabel: label,
      nextActionUpdatedAt: updatedAt,
      lastActivityActor: actor,
      lastActivitySummary: owner === 'none' ? 'Cleared next action' : this.nextActionSummary(owner, label),
      updatedAt,
    };
    this.requests.set(id, updated);
    this.appendEvent(id, {
      actor,
      eventType: 'updated',
      payload: { nextActionOwner: owner, nextActionLabel: label },
    });
    this.appendAudit({
      requestId: id,
      projectId: updated.projectId,
      actor,
      action: 'request.next_action_updated',
      details: { nextActionOwner: owner, nextActionLabel: label, request: updated },
    });
    this.emit({
      type: 'request.updated',
      requestId: id,
      projectId: updated.projectId,
      at: updated.updatedAt,
      actor,
      payload: { nextActionOwner: owner, nextActionLabel: label, request: updated },
    });
    this.notifyWatchers(updated, actor, {
      kind: 'next_action',
      eventType: 'request.updated',
      title:
        owner === 'none'
          ? `Follow-up cleared on ${updated.title}`
          : `${this.nextActionSummary(owner, label)} on ${updated.title}`,
      message:
        owner === 'none'
          ? `${actor} cleared the follow-up owner.`
          : `${actor} set next action to ${this.nextActionSummary(owner, label).toLowerCase()}.`,
    });
    return updated;
  }

  listEvents(requestId: string): SentinelRequestEvent[] {
    return (this.events.get(requestId) ?? []).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  listComments(requestId: string): SentinelRequestComment[] {
    return (this.comments.get(requestId) ?? []).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  addComment(requestId: string, input: string | AddRequestCommentInput, author = 'local-user'): SentinelRequestComment {
    const request = this.requests.get(requestId);
    const normalizedInput = typeof input === 'string' ? { body: input, author } : input;
    const normalizedAuthor = normalizedInput.author?.trim() || author.trim() || 'local-user';
    const visibility = normalizedInput.visibility ?? 'internal';
    const kind = normalizedInput.kind ?? (visibility === 'public' ? 'status_update' : 'note');
    const outcome = kind === 'closure_feedback' ? normalizedInput.outcome : undefined;
    const body =
      normalizedInput.body?.trim() ||
      (kind === 'closure_feedback' && outcome ? this.closureFeedbackLabel(outcome) : '');
    if (!body) {
      throw new Error('comment body is required');
    }
    const created: SentinelRequestComment = {
      id: randomUUID(),
      requestId,
      author: normalizedAuthor,
      body,
      visibility,
      kind,
      outcome,
      createdAt: nowIso(),
    };
    const existing = this.comments.get(requestId) ?? [];
    this.comments.set(requestId, [...existing, created]);
    this.appendEvent(requestId, {
      actor: created.author,
      eventType: 'updated',
      payload: {
        commentId: created.id,
        comment: created.body,
        visibility: created.visibility,
        kind: created.kind,
        outcome: created.outcome,
      },
    });
    if (request) {
      const updatedAt = nowIso();
      const reporterReplied =
        request.nextActionOwner === 'reporter' &&
        created.author === request.reporter &&
        created.visibility === 'public';
      const teamReplied =
        request.nextActionOwner === 'team' && created.author !== request.reporter && created.visibility === 'public';
      const updated = {
        ...request,
        nextActionOwner: reporterReplied ? 'team' : teamReplied ? 'none' : request.nextActionOwner,
        nextActionLabel: reporterReplied ? 'Reporter replied' : teamReplied ? undefined : request.nextActionLabel,
        nextActionUpdatedAt: reporterReplied || teamReplied ? updatedAt : request.nextActionUpdatedAt,
        lastCommentAt: created.createdAt,
        lastCommentAuthor: created.author,
        lastActivityActor: created.author,
        lastActivitySummary: this.commentActivitySummary(request, created),
        updatedAt,
      };
      this.requests.set(requestId, updated);
      this.appendAudit({
        requestId,
        projectId: updated.projectId,
        actor: created.author,
        action: created.visibility === 'public' ? 'request.public_update_added' : 'request.comment_added',
        details: {
          commentId: created.id,
          body: created.body,
          visibility: created.visibility,
          kind: created.kind,
          outcome: created.outcome,
        },
      });
      this.emit({
        type: 'request.comment_added',
        requestId,
        projectId: updated.projectId,
        at: updated.updatedAt,
        actor: created.author,
        payload: { comment: created, request: updated },
      });
      this.notifyWatchers(updated, created.author, {
        kind: 'comment_added',
        eventType: 'request.comment_added',
        title: this.commentNotificationTitle(updated, created),
        message: created.body.slice(0, 180),
        audience: created.visibility,
      });
    }
    return created;
  }

  recordClosureFeedback(
    requestId: string,
    input: { outcome: SentinelClosureFeedbackOutcome; body?: string; actor?: string },
  ): { request: SentinelRequestWithDerivedFields; comment: SentinelRequestComment; reopened: boolean } {
    const existing = this.requests.get(requestId);
    if (!existing) {
      throw new Error('request not found');
    }
    const actor = input.actor?.trim() || existing.reporter || 'local-user';
    const body = input.body?.trim();
    const defaultBody =
      input.outcome === 'solved'
        ? 'Reporter confirmed this is solved.'
        : input.outcome === 'partially_solved'
          ? 'Reporter confirmed this is partially solved and still needs follow-up.'
          : 'Reporter confirmed this is not solved.';
    const comment = this.addComment(
      requestId,
      {
        body: body || defaultBody,
        author: actor,
        visibility: 'public',
        kind: 'closure_feedback',
        outcome: input.outcome,
      },
      actor,
    );
    let reopened = false;
    if (input.outcome !== 'solved' && (existing.status === 'done' || existing.status === 'rejected')) {
      const reopenReason = body || this.closureFeedbackLabel(input.outcome);
      this.updateRequest(requestId, { status: 'triaged', reopenReason }, actor);
      this.setNextAction(
        requestId,
        {
          owner: 'team',
          label: input.outcome === 'partially_solved' ? 'Needs follow-up for remaining gaps' : 'Needs follow-up',
        },
        actor,
      );
      reopened = true;
    }
    const request = this.getRequestView(requestId);
    if (!request) throw new Error('request not found');
    return { request, comment, reopened };
  }

  listLinks(requestId: string): SentinelRequestLink[] {
    return (this.links.get(requestId) ?? []).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  addLink(requestId: string, linkType: SentinelRequestLinkType, externalId: string, url?: string): SentinelRequestLink {
    const created: SentinelRequestLink = {
      id: randomUUID(),
      requestId,
      linkType,
      externalId: externalId.trim(),
      url: url?.trim() || undefined,
      createdAt: nowIso(),
    };
    const existing = this.links.get(requestId) ?? [];
    this.links.set(requestId, [...existing, created]);
    this.appendEvent(requestId, {
      actor: 'system',
      eventType: 'updated',
      payload: { linked: { linkType: created.linkType, externalId: created.externalId, url: created.url } },
    });
    const request = this.requests.get(requestId);
    if (request) {
      const updated = {
        ...request,
        lastActivityActor: 'system',
        lastActivitySummary: `Linked ${linkType} ${created.externalId}`,
        updatedAt: nowIso(),
      };
      this.requests.set(requestId, updated);
      this.appendAudit({
        requestId,
        projectId: updated.projectId,
        actor: 'system',
        action: 'request.linked',
        details: { linkType: created.linkType, externalId: created.externalId, url: created.url },
      });
      this.emit({
        type: 'request.linked',
        requestId,
        projectId: updated.projectId,
        at: updated.updatedAt,
        actor: 'system',
        payload: { link: created, request: updated },
      });
      this.notifyWatchers(updated, 'system', {
        kind: 'linked_work',
        eventType: 'request.linked',
        title: `Linked ${linkType} on ${updated.title}`,
        message: `${linkType.toUpperCase()} ${created.externalId} is now attached to this request.`,
      });
    }
    return created;
  }

  listAttachments(requestId: string): SentinelRequestAttachment[] {
    return (this.attachments.get(requestId) ?? []).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  getAttachment(requestId: string, attachmentId: string): SentinelRequestAttachment | undefined {
    return this.listAttachments(requestId).find((attachment) => attachment.id === attachmentId);
  }

  getRequestTriageRefinementInput(requestId: string): RefineRequestTriageWithLlmInput | undefined {
    if (!this.config) return undefined;
    const request = this.requests.get(requestId);
    return request ? this.buildRequestTriageRefinementInput(request) : undefined;
  }

  addAttachment(
    requestId: string,
    input: Omit<SentinelRequestAttachment, 'id' | 'requestId' | 'createdAt'>,
    actor = 'local-user',
  ): SentinelRequestAttachment {
    const created: SentinelRequestAttachment = {
      id: randomUUID(),
      requestId,
      createdAt: nowIso(),
      ...input,
    };
    const existing = this.attachments.get(requestId) ?? [];
    this.attachments.set(requestId, [...existing, created]);
    this.appendEvent(requestId, {
      actor,
      eventType: 'updated',
      payload: {
        attachment: {
          id: created.id,
          filename: created.filename,
          kind: created.kind,
          contentType: created.contentType,
          hasAnalysis: Boolean(created.analysis),
          analysisStatus: created.analysisStatus,
          analysisMode: created.analysis?.mode,
          analysisCached: created.analysisCached,
        },
      },
    });
    const request = this.requests.get(requestId);
    if (request) {
      const updated = {
        ...request,
        lastActivityActor: actor,
        lastActivitySummary:
          created.kind === 'screenshot'
            ? `Added screenshot ${created.filename}`
            : `Added attachment ${created.filename}`,
        updatedAt: nowIso(),
      };
      this.requests.set(requestId, updated);
      this.appendAudit({
        requestId,
        projectId: updated.projectId,
        actor,
        action: 'request.attachment_added',
        details: {
          attachmentId: created.id,
          filename: created.filename,
          kind: created.kind,
          contentType: created.contentType,
          hasAnalysis: Boolean(created.analysis),
          analysisStatus: created.analysisStatus,
          analysisMode: created.analysis?.mode,
          analysisCached: created.analysisCached,
        },
      });
      this.emit({
        type: 'request.attachment_added',
        requestId,
        projectId: updated.projectId,
        at: updated.updatedAt,
        actor,
        payload: { attachment: created, request: updated },
      });
    }
    return created;
  }

  updateAttachmentAnalysis(
    requestId: string,
    attachmentId: string,
    input: {
      analysisStatus: SentinelAttachmentAnalysisStatus;
      analysis?: SentinelScreenshotAnalysis;
      analysisError?: string;
      analysisCached?: boolean;
    },
    actor = 'system',
  ): SentinelRequestAttachment | undefined {
    const existing = this.attachments.get(requestId) ?? [];
    const index = existing.findIndex((attachment) => attachment.id === attachmentId);
    if (index === -1) return undefined;

    const updatedAttachment: SentinelRequestAttachment = {
      ...existing[index]!,
      analysisStatus: input.analysisStatus,
      analysisUpdatedAt: nowIso(),
      analysisError: input.analysisError?.trim() || undefined,
      analysisCached: input.analysisCached ?? false,
      analysis: input.analysis,
    };
    const next = existing.slice();
    next[index] = updatedAttachment;
    this.attachments.set(requestId, next);

    this.appendEvent(requestId, {
      actor,
      eventType: 'updated',
      payload: {
        attachment: {
          id: updatedAttachment.id,
          filename: updatedAttachment.filename,
          kind: updatedAttachment.kind,
          contentType: updatedAttachment.contentType,
          hasAnalysis: Boolean(updatedAttachment.analysis),
          analysisStatus: updatedAttachment.analysisStatus,
          analysisError: updatedAttachment.analysisError,
          analysisMode: updatedAttachment.analysis?.mode,
          analysisCached: updatedAttachment.analysisCached,
        },
      },
    });

    const request = this.requests.get(requestId);
    if (request) {
      const updatedRequest = {
        ...request,
        lastActivityActor: actor,
        lastActivitySummary:
          updatedAttachment.analysisStatus === 'complete'
            ? `Screenshot analysis ready for ${updatedAttachment.filename}`
            : updatedAttachment.analysisStatus === 'failed'
              ? `Screenshot analysis failed for ${updatedAttachment.filename}`
              : `Screenshot analysis ${updatedAttachment.analysisStatus} for ${updatedAttachment.filename}`,
        updatedAt: nowIso(),
      };
      this.requests.set(requestId, updatedRequest);
      this.appendAudit({
        requestId,
        projectId: updatedRequest.projectId,
        actor,
        action: 'request.attachment_analysis_updated',
        details: {
          attachmentId: updatedAttachment.id,
          filename: updatedAttachment.filename,
          analysisStatus: updatedAttachment.analysisStatus,
          analysisError: updatedAttachment.analysisError,
          hasAnalysis: Boolean(updatedAttachment.analysis),
          analysisMode: updatedAttachment.analysis?.mode,
          analysisCached: updatedAttachment.analysisCached,
        },
      });
      this.emit({
        type: 'request.attachment_analysis_updated',
        requestId,
        projectId: updatedRequest.projectId,
        at: updatedRequest.updatedAt,
        actor,
        payload: { attachment: updatedAttachment, request: updatedRequest },
      });
    }

    return updatedAttachment;
  }

  updateTriageRefinement(
    requestId: string,
    stored: StoredRequestTriageRefinement,
    actor = 'system',
    options: { expectedFingerprint?: string } = {},
  ): SentinelRequestLlmRefinement | undefined {
    const request = this.requests.get(requestId);
    if (!request) return undefined;

    const existing = this.triageRefinements.get(requestId);
    if (options.expectedFingerprint && existing && existing.fingerprint !== options.expectedFingerprint) {
      return existing.refinement;
    }

    const next: StoredRequestTriageRefinement = {
      fingerprint: stored.fingerprint,
      refinement: {
        ...stored.refinement,
        warnings: [...new Set(stored.refinement.warnings.map((entry) => entry.trim()).filter(Boolean))],
      },
    };
    this.triageRefinements.set(requestId, next);

    this.appendAudit({
      requestId,
      projectId: request.projectId,
      actor,
      action: 'request.triage_refinement_updated',
      details: {
        status: next.refinement.status,
        mode: next.refinement.mode,
        fingerprint: next.fingerprint,
        suggestedPriority: next.refinement.suggestedPriority,
        suggestedImpactArea: next.refinement.suggestedImpactArea,
        confidence: next.refinement.confidence,
        warningCount: next.refinement.warnings.length,
        error: next.refinement.error,
      },
    });
    this.emit({
      type: 'request.triage_refinement_updated',
      requestId,
      projectId: request.projectId,
      at: nowIso(),
      actor,
      payload: {
        refinement: next.refinement,
        request: this.getRequestView(requestId),
      },
    });
    return next.refinement;
  }

  private appendEvent(
    requestId: string,
    event: Omit<SentinelRequestEvent, 'id' | 'requestId' | 'createdAt'>,
  ): SentinelRequestEvent {
    const created: SentinelRequestEvent = {
      id: randomUUID(),
      requestId,
      actor: event.actor,
      eventType: event.eventType,
      payload: event.payload,
      createdAt: nowIso(),
    };
    const existing = this.events.get(requestId) ?? [];
    this.events.set(requestId, [...existing, created]);
    return created;
  }

  listAuditEntries(requestId?: string): SentinelRequestAuditEntry[] {
    const filtered = requestId
      ? this.auditEntries.filter((entry) => entry.requestId === requestId)
      : this.auditEntries.slice();
    return filtered.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  exportAuditCsv(requestId?: string): string {
    const entries = this.listAuditEntries(requestId);
    const header = ['id', 'requestId', 'projectId', 'actor', 'action', 'createdAt', 'details'];
    const rows = entries.map((entry) => [
      entry.id,
      entry.requestId,
      entry.projectId,
      entry.actor,
      entry.action,
      entry.createdAt,
      JSON.stringify(entry.details),
    ]);
    return [header, ...rows]
      .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))
      .join('\n');
  }

  private hydrateRequest(request: SentinelRequest): SentinelRequestWithDerivedFields {
    const duplicateRequests = [...this.requests.values()].filter((entry) => entry.duplicateOfId === request.id);
    const aggregateAffectedUsers = [request, ...duplicateRequests].reduce(
      (total, entry) => total + (entry.affectedUsers ?? 0),
      0,
    );
    const aggregateBlockingCount = [request, ...duplicateRequests].reduce(
      (total, entry) => total + (entry.isBlocking ? 1 : 0),
      0,
    );
    const derived = {
      ...request,
      links: this.listLinks(request.id),
      duplicateCount: duplicateRequests.length,
      duplicateRequestIds: duplicateRequests.map((entry) => entry.id),
      aggregateAffectedUsers,
      aggregateBlockingCount,
    };
    const refinementInput = this.config ? this.buildRequestTriageRefinementInput(request, derived) : undefined;
    const llmRefinement =
      this.config && refinementInput
        ? resolveRequestTriageRefinement(refinementInput, this.triageRefinements.get(request.id))
        : undefined;
    return {
      ...derived,
      triage: llmRefinement
        ? { ...refinementInput!.deterministicTriage, llmRefinement }
        : (refinementInput?.deterministicTriage ??
          buildRequestTriageAnalysis({
            request: derived,
            attachments: this.listAttachments(request.id),
          })),
    };
  }

  private buildDerivedRequest(
    request: SentinelRequest,
    duplicateRequests = [...this.requests.values()].filter((entry) => entry.duplicateOfId === request.id),
  ): Omit<SentinelRequestWithDerivedFields, 'triage'> {
    return {
      ...request,
      links: this.listLinks(request.id),
      duplicateCount: duplicateRequests.length,
      duplicateRequestIds: duplicateRequests.map((entry) => entry.id),
      aggregateAffectedUsers: [request, ...duplicateRequests].reduce(
        (total, entry) => total + (entry.affectedUsers ?? 0),
        0,
      ),
      aggregateBlockingCount: [request, ...duplicateRequests].reduce(
        (total, entry) => total + (entry.isBlocking ? 1 : 0),
        0,
      ),
    };
  }

  private buildRequestTriageRefinementInput(
    request: SentinelRequest,
    derivedRequest?: Omit<SentinelRequestWithDerivedFields, 'triage'>,
  ): RefineRequestTriageWithLlmInput {
    const derived = derivedRequest ?? this.buildDerivedRequest(request);
    const attachments = this.listAttachments(request.id);
    const deterministicTriage = buildRequestTriageAnalysis({
      request: derived,
      attachments,
    });
    const nearbyRequests = [...this.requests.values()]
      .filter((entry) => entry.projectId === request.projectId && entry.id !== request.id)
      .slice(0, 5)
      .map((entry) => this.buildDerivedRequest(entry));

    return {
      config: this.config!,
      request: derived,
      attachments,
      deterministicTriage,
      nearbyRequests,
    };
  }

  private appendAudit(entry: Omit<SentinelRequestAuditEntry, 'id' | 'createdAt'>): SentinelRequestAuditEntry {
    const created: SentinelRequestAuditEntry = {
      id: randomUUID(),
      createdAt: nowIso(),
      ...entry,
    };
    this.auditEntries.push(created);
    return created;
  }

  private nextActionSummary(owner: SentinelRequestNextActionOwner, label?: string): string {
    if (label?.trim()) return label.trim();
    if (owner === 'reporter') return 'Need reporter reply';
    if (owner === 'team') return 'Needs team follow-up';
    return 'Follow-up cleared';
  }

  private closureFeedbackLabel(outcome: SentinelClosureFeedbackOutcome): string {
    if (outcome === 'solved') return 'Solved';
    if (outcome === 'partially_solved') return 'Partially solved';
    return 'Not solved';
  }

  private commentActivitySummary(request: SentinelRequest, comment: SentinelRequestComment): string {
    if (comment.kind === 'closure_feedback' && comment.outcome) {
      return `Reporter marked this as ${this.closureFeedbackLabel(comment.outcome).toLowerCase()}`;
    }
    if (comment.author === request.reporter && comment.visibility === 'public') {
      return 'Reporter replied';
    }
    if (comment.visibility === 'public') {
      return `${comment.author} posted a reporter update`;
    }
    return `${comment.author} added an internal note`;
  }

  private commentNotificationTitle(request: SentinelRequest, comment: SentinelRequestComment): string {
    if (comment.kind === 'closure_feedback' && comment.outcome) {
      return `Reporter marked ${request.title} as ${this.closureFeedbackLabel(comment.outcome).toLowerCase()}`;
    }
    if (comment.author === request.reporter) {
      return `Reporter replied on ${request.title}`;
    }
    return comment.visibility === 'public'
      ? `New reporter update on ${request.title}`
      : `New internal note on ${request.title}`;
  }

  private buildStatusNotificationTitle(status: SentinelRequestStatus, requestTitle: string): string {
    if (status === 'done') return `Request shipped: ${requestTitle}`;
    if (status === 'blocked') return `Request blocked: ${requestTitle}`;
    if (status === 'rejected') return `Request closed: ${requestTitle}`;
    return `Request updated: ${requestTitle}`;
  }

  private notifyWatchers(
    request: SentinelRequest,
    actor: string,
    input: {
      kind: SentinelRequestNotificationKind;
      eventType: SentinelRequestRealtimeEventType;
      title: string;
      message: string;
      audience?: SentinelRequestCommentVisibility | 'all';
    },
  ): void {
    const recipients = [...new Set(request.watchers.map((watcher) => watcher.trim()).filter(Boolean))].filter(
      (watcher) => watcher !== actor && (input.audience !== 'internal' || watcher !== request.reporter),
    );
    if (recipients.length === 0) return;
    const createdAt = nowIso();
    for (const watcher of recipients) {
      const notification: SentinelRequestNotification = {
        id: randomUUID(),
        actor: watcher,
        requestId: request.id,
        projectId: request.projectId,
        requestTitle: request.title,
        kind: input.kind,
        title: input.title,
        message: input.message,
        eventType: input.eventType,
        createdAt,
      };
      const existing = this.notifications.get(watcher) ?? [];
      this.notifications.set(watcher, [notification, ...existing].slice(0, 200));
    }
  }

  private emit(event: SentinelRequestRealtimeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore listener errors so request mutations remain resilient.
      }
    }
  }
}

export const SENTINEL_REQUEST_TYPES = ['feature', 'feedback', 'bug'] as const;
export const SENTINEL_REQUEST_STATUSES = [
  'new',
  'triaged',
  'planned',
  'in_progress',
  'blocked',
  'done',
  'rejected',
] as const;
export const SENTINEL_REQUEST_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export const SENTINEL_IMPACT_AREAS = ['ux', 'terminal', 'editor', 'agent', 'infra', 'other'] as const;
export const SENTINEL_REQUEST_COMMENT_VISIBILITIES = ['internal', 'public'] as const;
export const SENTINEL_REQUEST_COMMENT_KINDS = ['note', 'status_update', 'closure_feedback'] as const;
export const SENTINEL_CLOSURE_FEEDBACK_OUTCOMES = ['solved', 'partially_solved', 'not_solved'] as const;
export const SENTINEL_LINK_TYPES = ['session', 'proposal', 'campaign', 'pr', 'commit', 'doc'] as const;
export const SENTINEL_REQUEST_DIGEST_CADENCES = ['off', 'daily', 'weekly'] as const;
