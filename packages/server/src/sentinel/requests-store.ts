import { randomUUID } from 'node:crypto';

export type SentinelRequestType = 'feature' | 'feedback' | 'bug';
export type SentinelRequestStatus = 'new' | 'triaged' | 'planned' | 'in_progress' | 'blocked' | 'done' | 'rejected';
export type SentinelRequestPriority = 'low' | 'medium' | 'high' | 'critical';
export type SentinelImpactArea = 'ux' | 'terminal' | 'editor' | 'agent' | 'infra' | 'other';
export type SentinelRequestNextActionOwner = 'none' | 'reporter' | 'team';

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

export type SentinelRequestRealtimeEventType =
  | 'request.created'
  | 'request.updated'
  | 'request.transitioned'
  | 'request.comment_added'
  | 'request.linked'
  | 'request.attachment_added'
  | 'request.attachment_analysis_updated';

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
  assignee?: string;
  reproducibility?: string;
  reopenReason?: string;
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

export interface NotificationQuery {
  projectId?: string;
  unreadOnly?: boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

function normalizePath(path: string): string {
  return path.trim().replace(/\/+$/, '') || '/';
}

export class SentinelRequestStore {
  private readonly projects = new Map<string, SentinelProject>();
  private readonly requests = new Map<string, SentinelRequest>();
  private readonly events = new Map<string, SentinelRequestEvent[]>();
  private readonly comments = new Map<string, SentinelRequestComment[]>();
  private readonly links = new Map<string, SentinelRequestLink[]>();
  private readonly attachments = new Map<string, SentinelRequestAttachment[]>();
  private readonly notifications = new Map<string, SentinelRequestNotification[]>();
  private readonly auditEntries: SentinelRequestAuditEntry[] = [];
  private readonly listeners = new Set<SentinelRequestRealtimeListener>();

  constructor(defaultProjectPath: string) {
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

  listRequests(query: RequestQuery): SentinelRequest[] {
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
      .map((request) => ({ ...request, links: this.listLinks(request.id) }));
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

  updateRequest(id: string, input: UpdateRequestInput, actor = 'local-user'): SentinelRequest | undefined {
    const existing = this.requests.get(id);
    if (!existing) return undefined;

    const nextAction =
      input.status === 'done' || input.status === 'rejected'
        ? { owner: 'none' as const, label: undefined }
        : input.status === 'triaged' && existing.status !== 'triaged'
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
      assignee: input.assignee === undefined ? existing.assignee : input.assignee.trim() || undefined,
      reproducibility:
        input.reproducibility === undefined ? existing.reproducibility : input.reproducibility.trim() || undefined,
      nextActionOwner: nextAction?.owner ?? existing.nextActionOwner,
      nextActionLabel: nextAction?.owner === 'none' ? undefined : (nextAction?.label ?? existing.nextActionLabel),
      nextActionUpdatedAt: nextAction ? nowIso() : existing.nextActionUpdatedAt,
      lastActivityActor: actor,
      lastActivitySummary: summary,
      updatedAt: nowIso(),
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
    const eventType =
      input.status !== undefined && input.status !== existing.status ? 'request.transitioned' : 'request.updated';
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

    return updated;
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
      lastActivitySummary:
        owner === 'none' ? 'Cleared next action' : `Waiting on ${owner === 'reporter' ? 'reporter' : 'team'} follow-up`,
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

  addComment(requestId: string, body: string, author = 'local-user'): SentinelRequestComment {
    const created: SentinelRequestComment = {
      id: randomUUID(),
      requestId,
      author: author.trim() || 'local-user',
      body: body.trim(),
      createdAt: nowIso(),
    };
    const existing = this.comments.get(requestId) ?? [];
    this.comments.set(requestId, [...existing, created]);
    this.appendEvent(requestId, {
      actor: created.author,
      eventType: 'updated',
      payload: { commentId: created.id, comment: created.body },
    });
    const request = this.requests.get(requestId);
    if (request) {
      const updatedAt = nowIso();
      const reporterReplied = request.nextActionOwner === 'reporter' && created.author === request.reporter;
      const teamReplied = request.nextActionOwner === 'team' && created.author !== request.reporter;
      const updated = {
        ...request,
        nextActionOwner: reporterReplied ? 'team' : teamReplied ? 'none' : request.nextActionOwner,
        nextActionLabel: reporterReplied ? 'Reporter replied' : teamReplied ? undefined : request.nextActionLabel,
        nextActionUpdatedAt: reporterReplied || teamReplied ? updatedAt : request.nextActionUpdatedAt,
        lastCommentAt: created.createdAt,
        lastCommentAuthor: created.author,
        lastActivityActor: created.author,
        lastActivitySummary:
          created.author === request.reporter ? 'Reporter replied' : `${created.author} added a comment`,
        updatedAt,
      };
      this.requests.set(requestId, updated);
      this.appendAudit({
        requestId,
        projectId: updated.projectId,
        actor: created.author,
        action: 'request.comment_added',
        details: { commentId: created.id, body: created.body },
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
        title:
          created.author === request.reporter
            ? `Reporter replied on ${updated.title}`
            : `New team reply on ${updated.title}`,
        message: created.body.slice(0, 180),
      });
    }
    return created;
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
    },
  ): void {
    const recipients = [...new Set(request.watchers.map((watcher) => watcher.trim()).filter(Boolean))].filter(
      (watcher) => watcher !== actor,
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
export const SENTINEL_LINK_TYPES = ['session', 'proposal', 'campaign', 'pr', 'commit', 'doc'] as const;
