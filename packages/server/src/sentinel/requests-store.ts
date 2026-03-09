import { randomUUID } from 'node:crypto';

export type SentinelRequestType = 'feature' | 'feedback' | 'bug';
export type SentinelRequestStatus = 'new' | 'triaged' | 'planned' | 'in_progress' | 'blocked' | 'done' | 'rejected';
export type SentinelRequestPriority = 'low' | 'medium' | 'high' | 'critical';
export type SentinelImpactArea = 'ux' | 'terminal' | 'editor' | 'agent' | 'infra' | 'other';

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
}

export interface RequestQuery {
  projectId?: string;
  type?: SentinelRequestType;
  status?: SentinelRequestStatus;
  priority?: SentinelRequestPriority;
  assignee?: string;
  q?: string;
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

  getProject(id: string): SentinelProject | undefined {
    return this.projects.get(id);
  }

  createRequest(input: CreateRequestInput): SentinelRequest {
    const now = nowIso();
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
      reporter: input.reporter?.trim() || 'local-user',
      assignee: input.assignee?.trim() || undefined,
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
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  updateRequest(id: string, input: UpdateRequestInput, actor = 'local-user'): SentinelRequest | undefined {
    const existing = this.requests.get(id);
    if (!existing) return undefined;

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
      updatedAt: nowIso(),
    };

    this.requests.set(id, updated);
    this.appendEvent(id, {
      actor,
      eventType: 'updated',
      payload: input as Record<string, unknown>,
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
    return created;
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
