import { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import type {
  RequestAttachmentInfo,
  RequestAttachmentAnalysisStatus,
  RequestBulkActionResponse,
  RequestClosureFeedbackOutcome,
  RequestDigestCadence,
  RequestDigestInfo,
  RequestRefinementMetricsInfo,
  ProjectInfo,
  RequestCommentInfo,
  RequestCommentVisibility,
  RequestEventInfo,
  RequestLlmRefinementInfo,
  RequestNextActionOwner,
  RequestNotificationInfo,
  RequestInfo,
  RequestLinkInfo,
  RequestLinkType,
  RequestPriority,
  RequestScreenshotAnalysis,
  RequestStatus,
  RequestTriageConfidence,
  RequestType,
} from './types.js';
import {
  buildBoardColumns,
  getFilteredRequests,
  type RequestLayoutMode,
  type RequestSavedView,
} from './requestViews.js';
import { getRequestProgress, type RequestProgressState, type RequestProgressTone } from './requestProgress.js';
import {
  buildRequestWorkspaceHref,
  buildRequestWorkspaceSearch,
  readRequestWorkspaceState,
  sanitizeRequestWorkspaceState,
} from './requestWorkspaceState.js';
import { buildRequestThemeClusters, getPrimaryRiskFlag, getRiskFlagStyle } from './requestTriage.js';
import { useSentinel } from './SentinelProvider.js';

interface RequestListProps {
  projects: ProjectInfo[];
  requests: RequestInfo[];
  onRequestUpdated?: () => void;
}

function badgeColor(status: RequestStatus): string {
  switch (status) {
    case 'done':
      return '#14532d';
    case 'in_progress':
      return '#1e3a8a';
    case 'blocked':
      return '#7f1d1d';
    case 'rejected':
      return '#4b5563';
    case 'triaged':
      return '#4c1d95';
    case 'planned':
      return '#134e4a';
    default:
      return '#3f3f46';
  }
}

function priorityColor(priority: RequestPriority): string {
  switch (priority) {
    case 'critical':
      return '#ef4444';
    case 'high':
      return '#f97316';
    case 'medium':
      return '#eab308';
    default:
      return '#22c55e';
  }
}

function formatAttachmentSize(sizeBytes: number): string {
  if (sizeBytes >= 1024 * 1024) return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
  if (sizeBytes >= 1024) return `${Math.round(sizeBytes / 1024)} KB`;
  return `${sizeBytes} B`;
}

function attachmentAnalysisLabel(status: RequestAttachmentAnalysisStatus): string | null {
  switch (status) {
    case 'pending':
      return 'Queued for analysis';
    case 'processing':
      return 'Analyzing screenshot';
    case 'failed':
      return 'Analysis failed';
    case 'complete':
      return 'Analysis ready';
    default:
      return null;
  }
}

function attachmentAnalysisColor(status: RequestAttachmentAnalysisStatus): string {
  switch (status) {
    case 'pending':
      return '#92400e';
    case 'processing':
      return '#1d4ed8';
    case 'failed':
      return '#991b1b';
    case 'complete':
      return '#14532d';
    default:
      return '#334155';
  }
}

function attachmentModeLabel(mode: RequestScreenshotAnalysis['mode']): string | null {
  switch (mode) {
    case 'vision':
      return 'Vision parsed';
    case 'ocr_summary':
      return 'OCR summary';
    case 'ocr_text_only':
      return 'OCR only';
    default:
      return null;
  }
}

function attachmentModeColor(mode: RequestScreenshotAnalysis['mode']): string {
  switch (mode) {
    case 'vision':
      return '#164e63';
    case 'ocr_summary':
      return '#4338ca';
    case 'ocr_text_only':
      return '#9a3412';
    default:
      return '#334155';
  }
}

const STATUS_FLOW: RequestStatus[] = ['new', 'triaged', 'planned', 'in_progress', 'blocked', 'done', 'rejected'];
const VALID_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  new: ['triaged', 'planned', 'rejected'],
  triaged: ['planned', 'in_progress', 'blocked', 'rejected'],
  planned: ['in_progress', 'blocked', 'rejected'],
  in_progress: ['blocked', 'done', 'rejected'],
  blocked: ['triaged', 'in_progress', 'rejected'],
  done: ['triaged'],
  rejected: ['triaged'],
};
const TERMINAL_REOPENABLE_STATUSES = new Set<RequestStatus>(['done', 'rejected', 'blocked']);
const CURRENT_ACTOR = 'local-user';
const BULK_ACTION_LABELS = {
  reporter: 'Need reporter reply',
  team: 'Needs team follow-up',
} as const;

function nextActionLabel(owner: RequestNextActionOwner | undefined, label?: string): string | null {
  if (!owner || owner === 'none') return null;
  return label || (owner === 'reporter' ? 'Waiting on reporter reply' : 'Waiting on team follow-up');
}

function nextActionColor(owner: RequestNextActionOwner | undefined): string {
  switch (owner) {
    case 'reporter':
      return '#7c2d12';
    case 'team':
      return '#1d4ed8';
    default:
      return '#334155';
  }
}

function watcherCount(request: RequestInfo): number {
  return request.watchers?.length ?? 0;
}

function formatImpactSummary(request: RequestInfo): string | null {
  const parts: string[] = [];
  if ((request.aggregateAffectedUsers ?? request.affectedUsers ?? 0) > 0) {
    const total = request.aggregateAffectedUsers ?? request.affectedUsers ?? 0;
    parts.push(`${total} affected`);
  }
  if (request.aggregateBlockingCount || request.isBlocking) {
    const blockingCount = request.aggregateBlockingCount ?? (request.isBlocking ? 1 : 0);
    parts.push(blockingCount > 1 ? `${blockingCount} blocking reports` : 'Blocking');
  }
  if (request.duplicateCount) {
    parts.push(`${request.duplicateCount} duplicate${request.duplicateCount === 1 ? '' : 's'}`);
  }
  if (request.affectedScope) parts.push(request.affectedScope);
  return parts.length > 0 ? parts.join(' • ') : null;
}

function duplicateBadgeLabel(request: RequestInfo, canonical?: RequestInfo | null): string | null {
  if (!request.duplicateOfId) return null;
  return canonical ? `Duplicate of ${canonical.title}` : 'Duplicate request';
}

function commentKindLabel(comment: RequestCommentInfo): string {
  if (comment.kind === 'closure_feedback') {
    if (comment.outcome === 'solved') return 'Solved';
    if (comment.outcome === 'partially_solved') return 'Partially solved';
    return 'Not solved';
  }
  return comment.visibility === 'public' ? 'Reporter update' : 'Internal note';
}

function commentKindColor(comment: RequestCommentInfo): { background: string; color: string } {
  if (comment.kind === 'closure_feedback') {
    if (comment.outcome === 'solved') return { background: '#14532d', color: '#dcfce7' };
    if (comment.outcome === 'partially_solved') return { background: '#9a3412', color: '#ffedd5' };
    return { background: '#991b1b', color: '#fee2e2' };
  }
  return comment.visibility === 'public'
    ? { background: '#1d4ed8', color: '#dbeafe' }
    : { background: '#334155', color: '#e2e8f0' };
}

function triageConfidenceColor(confidence: RequestTriageConfidence): { background: string; color: string } {
  switch (confidence) {
    case 'high':
      return { background: '#14532d', color: '#dcfce7' };
    case 'medium':
      return { background: '#1d4ed8', color: '#dbeafe' };
    default:
      return { background: '#334155', color: '#e2e8f0' };
  }
}

function refinementStatusTone(refinement: RequestLlmRefinementInfo | undefined): {
  background: string;
  color: string;
  border: string;
} {
  switch (refinement?.status) {
    case 'complete':
      return { background: 'rgba(6, 95, 70, 0.18)', color: '#d1fae5', border: '#065f46' };
    case 'failed':
      return { background: 'rgba(127, 29, 29, 0.18)', color: '#fecaca', border: '#991b1b' };
    case 'pending':
      return { background: 'rgba(29, 78, 216, 0.16)', color: '#bfdbfe', border: '#1d4ed8' };
    default:
      return { background: 'rgba(51, 65, 85, 0.28)', color: '#cbd5e1', border: '#334155' };
  }
}

function refinementStatusLabel(refinement: RequestLlmRefinementInfo | undefined): string {
  if (!refinement) return 'Unavailable';
  if (refinement.status === 'pending') return 'Analyzing';
  if (refinement.status === 'complete') return 'Ready';
  if (refinement.status === 'failed') return 'Failed';
  return refinement.mode === 'manual' ? 'Manual' : 'Idle';
}

function refinementAgreementState(
  triage: RequestInfo['triage'],
): 'aligned' | 'different' | 'pending' | 'failed' | 'idle' | 'none' {
  const refinement = triage?.llmRefinement;
  if (!refinement) return 'none';
  if (refinement.status === 'pending') return 'pending';
  if (refinement.status === 'failed') return 'failed';
  if (refinement.status !== 'complete') return 'idle';
  const priority = refinement.suggestedPriority ?? triage?.suggestedPriority;
  const impactArea = refinement.suggestedImpactArea ?? triage?.suggestedImpactArea;
  return priority !== triage?.suggestedPriority || impactArea !== triage?.suggestedImpactArea ? 'different' : 'aligned';
}

function refinementAgreementLabel(triage: RequestInfo['triage']): string | null {
  switch (refinementAgreementState(triage)) {
    case 'aligned':
      return 'Matches baseline';
    case 'different':
      return 'Differs from baseline';
    case 'pending':
      return 'AI pending';
    case 'failed':
      return 'AI failed';
    case 'idle':
      return 'AI ready on refresh';
    default:
      return null;
  }
}

function refinementAgreementStyle(triage: RequestInfo['triage']): {
  background: string;
  color: string;
  border: string;
} {
  switch (refinementAgreementState(triage)) {
    case 'aligned':
      return { background: 'rgba(6, 95, 70, 0.18)', color: '#d1fae5', border: '#065f46' };
    case 'different':
      return { background: 'rgba(67, 56, 202, 0.2)', color: '#c7d2fe', border: '#4338ca' };
    case 'pending':
      return { background: 'rgba(29, 78, 216, 0.16)', color: '#bfdbfe', border: '#1d4ed8' };
    case 'failed':
      return { background: 'rgba(127, 29, 29, 0.18)', color: '#fecaca', border: '#991b1b' };
    default:
      return { background: 'rgba(51, 65, 85, 0.28)', color: '#cbd5e1', border: '#334155' };
  }
}

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function canBulkTransition(status: RequestStatus, toStatus: RequestStatus): boolean {
  if (toStatus === 'done' || toStatus === 'rejected') return false;
  if (TERMINAL_REOPENABLE_STATUSES.has(status) && toStatus === 'triaged') return false;
  return VALID_TRANSITIONS[status]?.includes(toStatus) ?? false;
}

function bulkActionButtonStyle(disabled: boolean): React.CSSProperties {
  return {
    padding: '7px 10px',
    borderRadius: 999,
    border: '1px solid #3f3f46',
    background: disabled ? '#18181b' : '#111827',
    color: disabled ? '#71717a' : '#e5e7eb',
    cursor: disabled ? 'not-allowed' : 'pointer',
    fontSize: 11,
  };
}

function progressToneStyle(tone: RequestProgressTone): { background: string; color: string; border: string } {
  switch (tone) {
    case 'success':
      return { background: 'rgba(6, 95, 70, 0.2)', color: '#d1fae5', border: '#065f46' };
    case 'warning':
      return { background: 'rgba(124, 45, 18, 0.2)', color: '#fdba74', border: '#9a3412' };
    case 'info':
      return { background: 'rgba(29, 78, 216, 0.16)', color: '#bfdbfe', border: '#1d4ed8' };
    default:
      return { background: 'rgba(51, 65, 85, 0.28)', color: '#cbd5e1', border: '#334155' };
  }
}

function progressStepColors(state: RequestProgressState): { background: string; border: string; color: string } {
  switch (state) {
    case 'complete':
      return { background: '#0f766e', border: '#0f766e', color: '#d1fae5' };
    case 'current':
      return { background: '#1d4ed8', border: '#1d4ed8', color: '#dbeafe' };
    default:
      return { background: '#18181b', border: '#3f3f46', color: '#71717a' };
  }
}

function isWatching(request: RequestInfo): boolean {
  return (request.watchers ?? []).includes(CURRENT_ACTOR);
}

function notificationColor(kind: RequestNotificationInfo['kind']): string {
  switch (kind) {
    case 'status_changed':
      return '#1d4ed8';
    case 'comment_added':
      return '#065f46';
    case 'next_action':
      return '#7c2d12';
    case 'linked_work':
      return '#4c1d95';
    default:
      return '#334155';
  }
}

function digestCadenceLabel(cadence: RequestDigestCadence): string {
  if (cadence === 'weekly') return 'Weekly digest';
  if (cadence === 'off') return 'Digest paused';
  return 'Daily digest';
}

const SAVED_VIEW_COPY: Record<RequestSavedView, { label: string; description: string }> = {
  all: { label: 'All requests', description: 'See the full intake stream.' },
  needs_triage: { label: 'Needs triage', description: 'Fresh requests that still need review.' },
  waiting_on_reply: {
    label: 'Awaiting reporter',
    description: 'Requests explicitly waiting on reporter follow-up or missing details.',
  },
  aging_triage: {
    label: 'Aging triage',
    description: 'New or triaged requests sitting too long without decisive movement.',
  },
  blocked_too_long: {
    label: 'Blocked too long',
    description: 'Blocked work that has gone stale and needs intervention.',
  },
  high_risk: {
    label: 'High risk',
    description: 'Requests carrying danger-level triage risk signals.',
  },
  recently_shipped: { label: 'Recently shipped', description: 'Completed requests updated in the last two weeks.' },
};

export default function RequestList({ projects, requests, onRequestUpdated }: RequestListProps) {
  const { campaigns, sessions, proposals } = useSentinel();
  const initialWorkspaceState = sanitizeRequestWorkspaceState(
    readRequestWorkspaceState(typeof window === 'undefined' ? '' : window.location.search),
    projects,
    requests,
  );
  const [projectId, setProjectId] = useState(initialWorkspaceState.projectId);
  const [type, setType] = useState<'all' | RequestType>(initialWorkspaceState.type);
  const [status, setStatus] = useState<'all' | RequestStatus>(initialWorkspaceState.status);
  const [priority, setPriority] = useState<'all' | RequestPriority>(initialWorkspaceState.priority);
  const [q, setQ] = useState(initialWorkspaceState.query);
  const [savedView, setSavedView] = useState<RequestSavedView>(initialWorkspaceState.savedView);
  const [layoutMode, setLayoutMode] = useState<RequestLayoutMode>(initialWorkspaceState.layoutMode);
  const [selectedRequestIds, setSelectedRequestIds] = useState<string[]>([]);

  const [selectedId, setSelectedId] = useState<string | null>(initialWorkspaceState.selectedId);
  const [timeline, setTimeline] = useState<RequestEventInfo[]>([]);
  const [comments, setComments] = useState<RequestCommentInfo[]>([]);
  const [links, setLinks] = useState<RequestLinkInfo[]>([]);
  const [attachments, setAttachments] = useState<RequestAttachmentInfo[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [commentVisibility, setCommentVisibility] = useState<RequestCommentVisibility>('internal');
  const [closureFeedbackBody, setClosureFeedbackBody] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [linkType, setLinkType] = useState<RequestLinkType>('session');
  const [linkExternalId, setLinkExternalId] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [affectedUsersDraft, setAffectedUsersDraft] = useState('');
  const [affectedScopeDraft, setAffectedScopeDraft] = useState('');
  const [blockingDraft, setBlockingDraft] = useState(false);
  const [duplicateCanonicalId, setDuplicateCanonicalId] = useState('');
  const [nextActionOwner, setNextActionOwner] = useState<'unchanged' | RequestNextActionOwner>('unchanged');
  const [nextActionLabelDraft, setNextActionLabelDraft] = useState('');
  const [notifications, setNotifications] = useState<RequestNotificationInfo[]>([]);
  const [notificationFilter, setNotificationFilter] = useState<'unread' | 'all'>('unread');
  const [notificationsBusy, setNotificationsBusy] = useState(false);
  const [digest, setDigest] = useState<RequestDigestInfo | null>(null);
  const [digestBusy, setDigestBusy] = useState(false);
  const [refinementMetrics, setRefinementMetrics] = useState<RequestRefinementMetricsInfo | null>(null);
  const [refinementMetricsBusy, setRefinementMetricsBusy] = useState(false);
  const [refreshingRefinement, setRefreshingRefinement] = useState(false);
  const [shareStatus, setShareStatus] = useState<'copied' | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shareStatusTimerRef = useRef<number | null>(null);

  const projectMap = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);

  const filtered = useMemo(() => {
    return getFilteredRequests(requests, {
      projectId,
      type,
      status,
      priority,
      query: q,
      savedView,
    });
  }, [projectId, priority, q, requests, savedView, status, type]);

  const boardColumns = useMemo(() => buildBoardColumns(filtered), [filtered]);
  const filteredRequestIds = useMemo(() => filtered.map((request) => request.id), [filtered]);
  const selectedRequests = useMemo(
    () => filtered.filter((request) => selectedRequestIds.includes(request.id)),
    [filtered, selectedRequestIds],
  );
  const themeClusters = useMemo(() => buildRequestThemeClusters(filtered), [filtered]);
  const atRiskCount = useMemo(
    () => filtered.filter((request) => (request.triage?.riskFlags.length ?? 0) > 0).length,
    [filtered],
  );
  const missingInfoCount = useMemo(
    () => filtered.filter((request) => (request.triage?.missingInformation.length ?? 0) > 0).length,
    [filtered],
  );
  const unreadNotificationCount = useMemo(
    () => notifications.filter((notification) => !notification.readAt).length,
    [notifications],
  );
  const visibleNotifications = useMemo(
    () =>
      (notificationFilter === 'unread'
        ? notifications.filter((notification) => !notification.readAt)
        : notifications
      ).slice(0, 6),
    [notificationFilter, notifications],
  );
  const savedViewCounts = useMemo(
    () =>
      (Object.keys(SAVED_VIEW_COPY) as RequestSavedView[]).reduce<Record<RequestSavedView, number>>(
        (acc, key) => {
          acc[key] = getFilteredRequests(requests, {
            projectId: 'all',
            type: 'all',
            status: 'all',
            priority: 'all',
            query: '',
            savedView: key,
          }).length;
          return acc;
        },
        {
          all: 0,
          needs_triage: 0,
          waiting_on_reply: 0,
          aging_triage: 0,
          blocked_too_long: 0,
          high_risk: 0,
          recently_shipped: 0,
        },
      ),
    [requests],
  );
  const progressByRequestId = useMemo(
    () =>
      new Map(
        requests.map(
          (request) => [request.id, getRequestProgress(request, { campaigns, sessions, proposals })] as const,
        ),
      ),
    [campaigns, proposals, requests, sessions],
  );
  const requestById = useMemo(() => new Map(requests.map((request) => [request.id, request] as const)), [requests]);
  const bulkTriagedIds = useMemo(
    () =>
      selectedRequests.filter((request) => canBulkTransition(request.status, 'triaged')).map((request) => request.id),
    [selectedRequests],
  );
  const bulkPlannedIds = useMemo(
    () =>
      selectedRequests.filter((request) => canBulkTransition(request.status, 'planned')).map((request) => request.id),
    [selectedRequests],
  );
  const bulkExecutionIds = useMemo(
    () =>
      selectedRequests
        .filter((request) => canBulkTransition(request.status, 'in_progress'))
        .map((request) => request.id),
    [selectedRequests],
  );
  const bulkBlockedIds = useMemo(
    () =>
      selectedRequests.filter((request) => canBulkTransition(request.status, 'blocked')).map((request) => request.id),
    [selectedRequests],
  );
  const restoreWorkspaceState = useCallback(
    (search: string) => {
      const state = sanitizeRequestWorkspaceState(readRequestWorkspaceState(search), projects, requests);
      setProjectId(state.projectId);
      setType(state.type);
      setStatus(state.status);
      setPriority(state.priority);
      setQ(state.query);
      setSavedView(state.savedView);
      setLayoutMode(state.layoutMode);
      setSelectedId(state.selectedId);
    },
    [projects, requests],
  );

  useEffect(() => {
    setSelectedRequestIds((current) => current.filter((id) => filteredRequestIds.includes(id)));
  }, [filteredRequestIds]);

  useEffect(() => {
    if (!selectedId && filtered.length > 0) {
      setSelectedId(filtered[0]?.id ?? null);
      return;
    }
    if (selectedId && !filtered.some((request) => request.id === selectedId)) {
      setSelectedId(filtered[0]?.id ?? null);
    }
  }, [filtered, selectedId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const nextSearch = buildRequestWorkspaceSearch(window.location.search, {
      projectId,
      type,
      status,
      priority,
      query: q,
      savedView,
      layoutMode,
      selectedId,
    });
    const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState({}, '', nextUrl);
    }
  }, [layoutMode, priority, projectId, q, savedView, selectedId, status, type]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = () => restoreWorkspaceState(window.location.search);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [restoreWorkspaceState]);

  const selected = filtered.find((request) => request.id === selectedId) ?? null;
  const selectedCanonical = selected?.duplicateOfId ? (requestById.get(selected.duplicateOfId) ?? null) : null;
  const duplicateCandidates = useMemo(() => {
    if (!selected) return [];
    return requests
      .filter(
        (request) =>
          request.projectId === selected.projectId &&
          request.id !== selected.id &&
          !request.duplicateOfId &&
          request.status !== 'done' &&
          request.status !== 'rejected',
      )
      .sort((left, right) => {
        const leftDupes = left.duplicateCount ?? 0;
        const rightDupes = right.duplicateCount ?? 0;
        if (rightDupes !== leftDupes) return rightDupes - leftDupes;
        return Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
      });
  }, [requests, selected]);
  const publicComments = useMemo(() => comments.filter((comment) => comment.visibility === 'public'), [comments]);
  const internalComments = useMemo(() => comments.filter((comment) => comment.visibility === 'internal'), [comments]);
  const selectedProgress = useMemo(
    () =>
      selected
        ? getRequestProgress(selected, {
            links: links.length > 0 ? links : selected.links,
            campaigns,
            sessions,
            proposals,
          })
        : null,
    [campaigns, links, proposals, selected, sessions],
  );
  const hasPendingAttachmentAnalysis = useMemo(
    () =>
      attachments.some(
        (attachment) => attachment.analysisStatus === 'pending' || attachment.analysisStatus === 'processing',
      ),
    [attachments],
  );
  const hasPendingRefinement = selected?.triage?.llmRefinement?.status === 'pending';

  const refreshDetail = useCallback(async () => {
    if (!selectedId) return;
    setError(null);
    try {
      const [eventsRes, commentsRes, linksRes, attachmentsRes] = await Promise.all([
        fetch(`/api/sentinel/requests/${selectedId}/events`),
        fetch(`/api/sentinel/requests/${selectedId}/comments`),
        fetch(`/api/sentinel/requests/${selectedId}/links`),
        fetch(`/api/sentinel/requests/${selectedId}/attachments`),
      ]);
      if (!eventsRes.ok || !commentsRes.ok || !linksRes.ok || !attachmentsRes.ok) {
        throw new Error('Failed to load request detail');
      }
      setTimeline((await eventsRes.json()) as RequestEventInfo[]);
      setComments((await commentsRes.json()) as RequestCommentInfo[]);
      setLinks((await linksRes.json()) as RequestLinkInfo[]);
      setAttachments((await attachmentsRes.json()) as RequestAttachmentInfo[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load request detail');
      setTimeline([]);
      setComments([]);
      setLinks([]);
      setAttachments([]);
    }
  }, [selectedId]);

  useEffect(() => {
    if (!selected) {
      setAffectedUsersDraft('');
      setAffectedScopeDraft('');
      setBlockingDraft(false);
      setDuplicateCanonicalId('');
      return;
    }
    setAffectedUsersDraft(selected.affectedUsers ? String(selected.affectedUsers) : '');
    setAffectedScopeDraft(selected.affectedScope ?? '');
    setBlockingDraft(Boolean(selected.isBlocking));
    setDuplicateCanonicalId(selected.duplicateOfId ?? '');
  }, [selected]);

  useEffect(() => {
    void refreshDetail();
  }, [refreshDetail]);

  useEffect(() => {
    if (!selected) return;
    setLinks(selected.links ?? []);
    void refreshDetail();
  }, [selected?.updatedAt, selected, refreshDetail]);

  useEffect(() => {
    if (!selectedId || !hasPendingAttachmentAnalysis) return;
    const timer = window.setTimeout(() => {
      void refreshDetail();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [hasPendingAttachmentAnalysis, refreshDetail, selectedId]);

  useEffect(() => {
    setNextActionOwner('unchanged');
    setNextActionLabelDraft('');
    setCommentVisibility('internal');
    setClosureFeedbackBody('');
  }, [selectedId]);

  useEffect(() => {
    return () => {
      if (shareStatusTimerRef.current) {
        window.clearTimeout(shareStatusTimerRef.current);
      }
    };
  }, []);

  const refreshNotifications = useCallback(async () => {
    setNotificationsBusy(true);
    try {
      const params = new URLSearchParams();
      if (projectId !== 'all') params.set('projectId', projectId);
      const res = await fetch(`/api/sentinel/notifications${params.toString() ? `?${params.toString()}` : ''}`);
      if (!res.ok) throw new Error('Failed to load notifications');
      setNotifications((await res.json()) as RequestNotificationInfo[]);
    } catch (err) {
      setError((current) => current ?? (err instanceof Error ? err.message : 'Failed to load notifications'));
    } finally {
      setNotificationsBusy(false);
    }
  }, [projectId]);

  const refreshDigest = useCallback(async () => {
    setDigestBusy(true);
    try {
      const params = new URLSearchParams();
      if (projectId !== 'all') params.set('projectId', projectId);
      const res = await fetch(`/api/sentinel/digest${params.toString() ? `?${params.toString()}` : ''}`);
      if (!res.ok) throw new Error('Failed to load digest');
      setDigest((await res.json()) as RequestDigestInfo);
    } catch (err) {
      setError((current) => current ?? (err instanceof Error ? err.message : 'Failed to load digest'));
    } finally {
      setDigestBusy(false);
    }
  }, [projectId]);

  const refreshRefinementMetrics = useCallback(async () => {
    setRefinementMetricsBusy(true);
    try {
      const params = new URLSearchParams();
      if (projectId !== 'all') params.set('projectId', projectId);
      const res = await fetch(
        `/api/sentinel/requests/triage-refinement/metrics${params.toString() ? `?${params.toString()}` : ''}`,
      );
      if (!res.ok) throw new Error('Failed to load refinement metrics');
      setRefinementMetrics((await res.json()) as RequestRefinementMetricsInfo);
    } catch (err) {
      setError((current) => current ?? (err instanceof Error ? err.message : 'Failed to load refinement metrics'));
    } finally {
      setRefinementMetricsBusy(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!selectedId || !hasPendingRefinement) return;
    const timer = window.setTimeout(() => {
      onRequestUpdated?.();
      void refreshRefinementMetrics();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [hasPendingRefinement, onRequestUpdated, refreshRefinementMetrics, selectedId]);

  const refreshReporterVisibility = useCallback(async () => {
    await Promise.all([refreshNotifications(), refreshDigest()]);
  }, [refreshDigest, refreshNotifications]);

  const handleTransition = useCallback(
    async (toStatus: RequestStatus, requestedReopenReason?: string) => {
      if (!selected) return;
      setBusy(true);
      setError(null);
      try {
        const isReopen = TERMINAL_REOPENABLE_STATUSES.has(selected.status) && toStatus === 'triaged';
        const res = await fetch(`/api/sentinel/requests/${selected.id}/transition`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            toStatus,
            reopenReason: isReopen ? requestedReopenReason?.trim() || undefined : undefined,
          }),
        });
        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        if (isReopen) setReopenReason('');
        onRequestUpdated?.();
        await refreshReporterVisibility();
        await refreshDetail();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Transition failed');
      } finally {
        setBusy(false);
      }
    },
    [onRequestUpdated, refreshDetail, refreshReporterVisibility, selected],
  );

  const handleAddComment = useCallback(async () => {
    if (!selected || !commentBody.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const payload =
        nextActionOwner === 'unchanged'
          ? {
              body: commentBody.trim(),
              visibility: commentVisibility,
              kind: commentVisibility === 'public' ? 'status_update' : 'note',
            }
          : {
              body: commentBody.trim(),
              visibility: commentVisibility,
              kind: commentVisibility === 'public' ? 'status_update' : 'note',
              nextActionOwner,
              nextActionLabel: nextActionOwner === 'none' ? undefined : nextActionLabelDraft.trim() || undefined,
            };
      const res = await fetch(`/api/sentinel/requests/${selected.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setCommentBody('');
      setCommentVisibility('internal');
      setNextActionOwner('unchanged');
      setNextActionLabelDraft('');
      onRequestUpdated?.();
      await refreshReporterVisibility();
      await refreshDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add comment');
    } finally {
      setBusy(false);
    }
  }, [
    commentBody,
    commentVisibility,
    nextActionLabelDraft,
    nextActionOwner,
    onRequestUpdated,
    refreshDetail,
    refreshReporterVisibility,
    selected,
  ]);

  const handleClosureFeedback = useCallback(
    async (outcome: RequestClosureFeedbackOutcome) => {
      if (!selected) return;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/sentinel/requests/${selected.id}/closure-feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            outcome,
            body: closureFeedbackBody.trim() || undefined,
          }),
        });
        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        setClosureFeedbackBody('');
        onRequestUpdated?.();
        await refreshReporterVisibility();
        await refreshDetail();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to record closure feedback');
      } finally {
        setBusy(false);
      }
    },
    [closureFeedbackBody, onRequestUpdated, refreshDetail, refreshReporterVisibility, selected],
  );

  const handleToggleWatching = useCallback(async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sentinel/requests/${selected.id}/watch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ watching: !isWatching(selected) }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      onRequestUpdated?.();
      await refreshReporterVisibility();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update watch state');
    } finally {
      setBusy(false);
    }
  }, [onRequestUpdated, refreshReporterVisibility, selected]);

  const handleSetNextAction = useCallback(
    async (owner: RequestNextActionOwner, label?: string) => {
      if (!selected) return;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/sentinel/requests/${selected.id}/next-action`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ owner, label }),
        });
        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        onRequestUpdated?.();
        await refreshReporterVisibility();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update next action');
      } finally {
        setBusy(false);
      }
    },
    [onRequestUpdated, refreshReporterVisibility, selected],
  );

  const handleAddLink = useCallback(async () => {
    if (!selected || !linkExternalId.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sentinel/requests/${selected.id}/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ linkType, externalId: linkExternalId.trim(), url: linkUrl.trim() || undefined }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setLinkExternalId('');
      setLinkUrl('');
      onRequestUpdated?.();
      await refreshReporterVisibility();
      await refreshDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add link');
    } finally {
      setBusy(false);
    }
  }, [linkExternalId, linkType, linkUrl, onRequestUpdated, refreshDetail, refreshReporterVisibility, selected]);

  const handleSaveImpact = useCallback(async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const normalizedAffectedUsers = affectedUsersDraft.trim()
        ? Number.parseInt(affectedUsersDraft.trim(), 10) || undefined
        : undefined;
      const res = await fetch(`/api/sentinel/requests/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          affectedUsers: normalizedAffectedUsers,
          isBlocking: blockingDraft,
          affectedScope: affectedScopeDraft.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      onRequestUpdated?.();
      await refreshReporterVisibility();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update impact metadata');
    } finally {
      setBusy(false);
    }
  }, [affectedScopeDraft, affectedUsersDraft, blockingDraft, onRequestUpdated, refreshReporterVisibility, selected]);

  const handleApplySuggestedValue = useCallback(
    async (
      field: 'priority' | 'impactArea',
      value: RequestPriority | string | undefined,
      sourceLabel: string,
      source?: { triageSource?: 'deterministic' | 'llm_refinement'; triageSourceField?: 'priority' | 'impactArea' },
    ) => {
      if (!selected || !value) return;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/sentinel/requests/${selected.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [field]: value, ...source }),
        });
        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        onRequestUpdated?.();
        await refreshReporterVisibility();
        await refreshDetail();
        if (source?.triageSource === 'llm_refinement') {
          await refreshRefinementMetrics();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : `Failed to apply ${sourceLabel}`);
      } finally {
        setBusy(false);
      }
    },
    [onRequestUpdated, refreshDetail, refreshRefinementMetrics, refreshReporterVisibility, selected],
  );

  const handleApplyTriageSuggestion = useCallback(
    async (field: 'priority' | 'impactArea') => {
      if (!selected?.triage) return;
      const value = field === 'priority' ? selected.triage.suggestedPriority : selected.triage.suggestedImpactArea;
      await handleApplySuggestedValue(field, value, `suggested ${field}`);
    },
    [handleApplySuggestedValue, selected],
  );

  const handleRefreshTriageRefinement = useCallback(async () => {
    if (!selected?.triage?.llmRefinement) return;
    setRefreshingRefinement(true);
    setError(null);
    try {
      const res = await fetch(`/api/sentinel/requests/${selected.id}/triage-refinement/refresh`, {
        method: 'POST',
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      onRequestUpdated?.();
      await refreshDetail();
      await refreshRefinementMetrics();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh triage refinement');
    } finally {
      setRefreshingRefinement(false);
    }
  }, [onRequestUpdated, refreshDetail, refreshRefinementMetrics, selected]);

  const handleSetDuplicate = useCallback(async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sentinel/requests/${selected.id}/duplicate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ canonicalId: duplicateCanonicalId.trim() || null }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      onRequestUpdated?.();
      await refreshReporterVisibility();
      await refreshDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update duplicate link');
    } finally {
      setBusy(false);
    }
  }, [duplicateCanonicalId, onRequestUpdated, refreshDetail, refreshReporterVisibility, selected]);

  const handleToggleRequestSelection = useCallback((requestId: string) => {
    setSelectedRequestIds((current) =>
      current.includes(requestId) ? current.filter((id) => id !== requestId) : [...current, requestId],
    );
  }, []);

  const handleToggleAllVisibleRequests = useCallback(() => {
    setSelectedRequestIds((current) => {
      if (filteredRequestIds.length === 0) return [];
      const allSelected = filteredRequestIds.every((id) => current.includes(id));
      if (allSelected) return current.filter((id) => !filteredRequestIds.includes(id));
      return [...new Set([...current, ...filteredRequestIds])];
    });
  }, [filteredRequestIds]);

  const handleBulkQueueAction = useCallback(
    async (
      payload:
        | { action: 'transition'; ids: string[]; toStatus: RequestStatus }
        | { action: 'set_next_action'; ids: string[]; owner: RequestNextActionOwner; label?: string },
    ) => {
      if (payload.ids.length === 0) return;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch('/api/sentinel/requests/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = (await res.json()) as { error?: string } | RequestBulkActionResponse;
        if (!res.ok) {
          throw new Error('error' in body ? (body.error ?? `HTTP ${res.status}`) : `HTTP ${res.status}`);
        }
        const result = body as RequestBulkActionResponse;
        const failedIds = result.results.filter((entry) => !entry.ok).map((entry) => entry.id);
        setSelectedRequestIds(failedIds);
        onRequestUpdated?.();
        await refreshReporterVisibility();
        await refreshDetail();
        if (result.failed > 0) {
          const firstFailure = result.results.find((entry) => !entry.ok)?.error ?? 'Some requests failed to update';
          setError(`${result.succeeded} updated, ${result.failed} failed. ${firstFailure}`);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Bulk queue action failed');
      } finally {
        setBusy(false);
      }
    },
    [onRequestUpdated, refreshDetail, refreshReporterVisibility],
  );

  const handleNotificationRead = useCallback(
    async (input: { ids?: string[]; requestId?: string; projectId?: string; all?: boolean }) => {
      await fetch('/api/sentinel/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      await refreshReporterVisibility();
    },
    [refreshReporterVisibility],
  );

  const handleSelectNotification = useCallback(
    async (notification: RequestNotificationInfo) => {
      setSelectedId(notification.requestId);
      if (!notification.readAt) {
        await handleNotificationRead({ ids: [notification.id] });
      }
    },
    [handleNotificationRead],
  );

  const handleDigestCadence = useCallback(
    async (cadence: RequestDigestCadence) => {
      setDigestBusy(true);
      setError(null);
      try {
        const res = await fetch('/api/sentinel/digest/preferences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cadence }),
        });
        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        await refreshDigest();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update digest cadence');
      } finally {
        setDigestBusy(false);
      }
    },
    [refreshDigest],
  );

  const handleDigestViewed = useCallback(async () => {
    setDigestBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/sentinel/digest/viewed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      await refreshDigest();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark digest reviewed');
    } finally {
      setDigestBusy(false);
    }
  }, [refreshDigest]);

  const handleSelectDigestEntry = useCallback((requestId: string) => {
    setSelectedId(requestId);
  }, []);

  const handleCopyWorkspaceLink = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const href = buildRequestWorkspaceHref(window.location.href, {
      projectId,
      type,
      status,
      priority,
      query: q,
      savedView,
      layoutMode,
      selectedId,
    });
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(href);
      } else {
        const input = document.createElement('textarea');
        input.value = href;
        input.setAttribute('readonly', 'true');
        input.style.position = 'absolute';
        input.style.left = '-9999px';
        document.body.appendChild(input);
        input.select();
        const copied = document.execCommand?.('copy');
        document.body.removeChild(input);
        if (!copied) throw new Error('copy failed');
      }
      setShareStatus('copied');
    } catch {
      setShareStatus('failed');
    } finally {
      if (shareStatusTimerRef.current) {
        window.clearTimeout(shareStatusTimerRef.current);
      }
      shareStatusTimerRef.current = window.setTimeout(() => setShareStatus(null), 1800);
    }
  }, [layoutMode, priority, projectId, q, savedView, selectedId, status, type]);

  useEffect(() => {
    void refreshReporterVisibility();
  }, [refreshReporterVisibility, requests]);

  useEffect(() => {
    void refreshRefinementMetrics();
  }, [refreshRefinementMetrics, requests]);

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '7px 9px',
    background: '#232323',
    border: '1px solid #3f3f46',
    borderRadius: 4,
    color: '#e5e5e5',
    fontSize: 12,
    boxSizing: 'border-box',
  };

  const panelStyle: React.CSSProperties = {
    border: '1px solid #333',
    borderRadius: 16,
    background: 'linear-gradient(180deg, rgba(23, 23, 23, 0.98) 0%, rgba(15, 15, 15, 0.98) 100%)',
  };

  return (
    <section style={{ display: 'grid', gridTemplateColumns: '1.65fr 1fr', gap: 14, height: '100%' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
        <div style={{ ...panelStyle, padding: 14, display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 11, color: '#7dd3fc', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                Request Workspace
              </div>
              <h3 style={{ margin: '6px 0 0', fontSize: 18, color: '#f8fafc' }}>Triage incoming feedback fast</h3>
              <div style={{ marginTop: 6, color: '#94a3b8', fontSize: 12 }}>
                {filtered.length} visible request{filtered.length === 1 ? '' : 's'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {(['list', 'board'] as RequestLayoutMode[]).map((mode) => {
                const active = layoutMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-label={`View ${mode}`}
                    onClick={() => setLayoutMode(mode)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 999,
                      border: `1px solid ${active ? '#2f5b87' : '#3f3f46'}`,
                      background: active ? 'rgba(37, 99, 235, 0.16)' : 'transparent',
                      color: active ? '#dbeafe' : '#cbd5e1',
                      cursor: 'pointer',
                      fontSize: 12,
                      textTransform: 'capitalize',
                    }}
                  >
                    {mode}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => void handleCopyWorkspaceLink()}
                style={{
                  padding: '8px 12px',
                  borderRadius: 999,
                  border: '1px solid #3f3f46',
                  background: 'rgba(15, 23, 42, 0.88)',
                  color: '#e2e8f0',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                Copy view link
              </button>
            </div>
          </div>
          {shareStatus && (
            <div style={{ color: shareStatus === 'copied' ? '#7dd3fc' : '#fca5a5', fontSize: 12 }}>
              {shareStatus === 'copied'
                ? 'Workspace link copied to clipboard.'
                : 'Unable to copy link automatically. Use the current URL instead.'}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {(Object.keys(SAVED_VIEW_COPY) as RequestSavedView[]).map((view) => {
              const active = savedView === view;
              return (
                <button
                  key={view}
                  type="button"
                  onClick={() => setSavedView(view)}
                  style={{
                    textAlign: 'left',
                    borderRadius: 14,
                    border: `1px solid ${active ? '#2f5b87' : '#2f2f35'}`,
                    background: active ? 'rgba(20, 42, 74, 0.85)' : 'rgba(18, 18, 18, 0.88)',
                    padding: 12,
                    display: 'grid',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                    <span style={{ color: '#f8fafc', fontSize: 13, fontWeight: 600 }}>
                      {SAVED_VIEW_COPY[view].label}
                    </span>
                    <span
                      style={{
                        minWidth: 24,
                        padding: '2px 7px',
                        borderRadius: 999,
                        background: active ? 'rgba(125, 211, 252, 0.2)' : 'rgba(63, 63, 70, 0.85)',
                        color: active ? '#bfdbfe' : '#d4d4d8',
                        fontSize: 11,
                        textAlign: 'center',
                      }}
                    >
                      {savedViewCounts[view]}
                    </span>
                  </div>
                  <div style={{ color: '#94a3b8', fontSize: 12, lineHeight: 1.45 }}>
                    {SAVED_VIEW_COPY[view].description}
                  </div>
                </button>
              );
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 0.9fr 0.9fr 0.9fr 1.7fr', gap: 8 }}>
            <select style={inputStyle} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="all">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
            <select style={inputStyle} value={type} onChange={(e) => setType(e.target.value as 'all' | RequestType)}>
              <option value="all">All types</option>
              <option value="feature">Feature</option>
              <option value="feedback">Feedback</option>
              <option value="bug">Bug</option>
            </select>
            <select
              style={inputStyle}
              value={status}
              onChange={(e) => setStatus(e.target.value as 'all' | RequestStatus)}
            >
              <option value="all">All status</option>
              <option value="new">New</option>
              <option value="triaged">Triaged</option>
              <option value="planned">Planned</option>
              <option value="in_progress">In Progress</option>
              <option value="blocked">Blocked</option>
              <option value="done">Done</option>
              <option value="rejected">Rejected</option>
            </select>
            <select
              style={inputStyle}
              value={priority}
              onChange={(e) => setPriority(e.target.value as 'all' | RequestPriority)}
            >
              <option value="all">All priority</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <input
              style={inputStyle}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search title, description, or reporter"
            />
          </div>

          <div
            data-testid="request-bulk-toolbar"
            style={{
              border: '1px solid #2f2f35',
              borderRadius: 14,
              background: 'rgba(17, 24, 39, 0.88)',
              padding: 12,
              display: 'grid',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div>
                <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>Queue actions</div>
                <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 3 }}>
                  {selectedRequestIds.length} selected • {filtered.length} visible in this queue
                </div>
              </div>
              <div
                style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}
              >
                <button
                  type="button"
                  onClick={() => handleToggleAllVisibleRequests()}
                  disabled={filtered.length === 0}
                  style={{
                    padding: '7px 10px',
                    borderRadius: 999,
                    border: '1px solid #3f3f46',
                    background: filtered.length === 0 ? '#18181b' : '#111827',
                    color: filtered.length === 0 ? '#71717a' : '#e5e7eb',
                    cursor: filtered.length === 0 ? 'not-allowed' : 'pointer',
                    fontSize: 11,
                  }}
                >
                  {filtered.length > 0 && filteredRequestIds.every((id) => selectedRequestIds.includes(id))
                    ? 'Clear visible'
                    : 'Select visible'}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRequestIds([])}
                  disabled={selectedRequestIds.length === 0}
                  style={{
                    padding: '7px 10px',
                    borderRadius: 999,
                    border: '1px solid #3f3f46',
                    background: selectedRequestIds.length === 0 ? '#18181b' : '#1f2937',
                    color: selectedRequestIds.length === 0 ? '#71717a' : '#e5e7eb',
                    cursor: selectedRequestIds.length === 0 ? 'not-allowed' : 'pointer',
                    fontSize: 11,
                  }}
                >
                  Clear selection
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={busy || bulkTriagedIds.length === 0}
                onClick={() =>
                  void handleBulkQueueAction({ action: 'transition', ids: bulkTriagedIds, toStatus: 'triaged' })
                }
                style={bulkActionButtonStyle(busy || bulkTriagedIds.length === 0)}
              >
                Mark triaged
              </button>
              <button
                type="button"
                disabled={busy || bulkPlannedIds.length === 0}
                onClick={() =>
                  void handleBulkQueueAction({ action: 'transition', ids: bulkPlannedIds, toStatus: 'planned' })
                }
                style={bulkActionButtonStyle(busy || bulkPlannedIds.length === 0)}
              >
                Move to planned
              </button>
              <button
                type="button"
                disabled={busy || bulkExecutionIds.length === 0}
                onClick={() =>
                  void handleBulkQueueAction({ action: 'transition', ids: bulkExecutionIds, toStatus: 'in_progress' })
                }
                style={bulkActionButtonStyle(busy || bulkExecutionIds.length === 0)}
              >
                Start execution
              </button>
              <button
                type="button"
                disabled={busy || bulkBlockedIds.length === 0}
                onClick={() =>
                  void handleBulkQueueAction({ action: 'transition', ids: bulkBlockedIds, toStatus: 'blocked' })
                }
                style={bulkActionButtonStyle(busy || bulkBlockedIds.length === 0)}
              >
                Mark blocked
              </button>
              <button
                type="button"
                disabled={busy || selectedRequestIds.length === 0}
                onClick={() =>
                  void handleBulkQueueAction({
                    action: 'set_next_action',
                    ids: selectedRequestIds,
                    owner: 'reporter',
                    label: BULK_ACTION_LABELS.reporter,
                  })
                }
                style={bulkActionButtonStyle(busy || selectedRequestIds.length === 0)}
              >
                Need reporter reply
              </button>
              <button
                type="button"
                disabled={busy || selectedRequestIds.length === 0}
                onClick={() =>
                  void handleBulkQueueAction({
                    action: 'set_next_action',
                    ids: selectedRequestIds,
                    owner: 'team',
                    label: BULK_ACTION_LABELS.team,
                  })
                }
                style={bulkActionButtonStyle(busy || selectedRequestIds.length === 0)}
              >
                Team follow-up
              </button>
              <button
                type="button"
                disabled={busy || selectedRequestIds.length === 0}
                onClick={() =>
                  void handleBulkQueueAction({ action: 'set_next_action', ids: selectedRequestIds, owner: 'none' })
                }
                style={bulkActionButtonStyle(busy || selectedRequestIds.length === 0)}
              >
                Clear follow-up
              </button>
            </div>
          </div>

          <div
            style={{
              border: '1px solid #2f2f35',
              borderRadius: 14,
              background: 'linear-gradient(135deg, rgba(18, 24, 39, 0.96) 0%, rgba(17, 24, 39, 0.78) 100%)',
              padding: 12,
              display: 'grid',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div>
                <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>Triage signals</div>
                <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 3 }}>
                  {atRiskCount} at-risk request{atRiskCount === 1 ? '' : 's'} • {missingInfoCount} missing context
                </div>
              </div>
              <div style={{ color: '#93c5fd', fontSize: 11 }}>Advisory only. Operators still decide final triage.</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {themeClusters.length === 0 && (
                <span style={{ color: '#94a3b8', fontSize: 12 }}>No theme clusters yet for the current view.</span>
              )}
              {themeClusters.map((cluster) => (
                <span
                  key={cluster.theme}
                  style={{
                    borderRadius: 999,
                    border: '1px solid #1d4ed8',
                    background: 'rgba(29, 78, 216, 0.16)',
                    color: '#dbeafe',
                    padding: '4px 9px',
                    fontSize: 11,
                  }}
                >
                  {cluster.theme} • {cluster.count}
                </span>
              ))}
            </div>
          </div>

          <div
            data-testid="request-refinement-metrics"
            style={{
              border: '1px solid #2f2f35',
              borderRadius: 14,
              background: 'rgba(17, 24, 39, 0.9)',
              padding: 12,
              display: 'grid',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div>
                <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>Refinement health</div>
                <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 3 }}>
                  {projectId === 'all' ? 'All tracked projects' : (projectMap.get(projectId)?.name ?? 'This project')}
                </div>
              </div>
              <button
                type="button"
                disabled={refinementMetricsBusy}
                onClick={() => void refreshRefinementMetrics()}
                style={{
                  padding: '6px 10px',
                  borderRadius: 999,
                  border: '1px solid #3f3f46',
                  background: refinementMetricsBusy ? '#18181b' : '#111827',
                  color: refinementMetricsBusy ? '#71717a' : '#e5e7eb',
                  cursor: refinementMetricsBusy ? 'not-allowed' : 'pointer',
                  fontSize: 11,
                }}
              >
                Refresh
              </button>
            </div>
            {refinementMetrics ? (
              <>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#052e16',
                      color: '#bbf7d0',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {refinementMetrics.counts.succeeded} succeeded
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#450a0a',
                      color: '#fecaca',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {refinementMetrics.counts.failed} failed
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#312e81',
                      color: '#c7d2fe',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {formatPercent(refinementMetrics.rates.disagreementRate)} disagreement
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#164e63',
                      color: '#bae6fd',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {formatPercent(refinementMetrics.rates.applyRate)} apply rate
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#1e293b',
                      color: '#e2e8f0',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {refinementMetrics.counts.pending} pending now
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#3f3f46',
                      color: '#e5e7eb',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {refinementMetrics.counts.cacheHits} cache hits
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                  {[
                    ['<1s', refinementMetrics.latencyBuckets.under1s],
                    ['1-5s', refinementMetrics.latencyBuckets.under5s],
                    ['5-15s', refinementMetrics.latencyBuckets.under15s],
                    ['15s+', refinementMetrics.latencyBuckets.over15s],
                  ].map(([label, count]) => (
                    <div
                      key={label}
                      style={{
                        borderRadius: 12,
                        border: '1px solid #2f2f35',
                        background: 'rgba(15, 23, 42, 0.76)',
                        padding: 10,
                        display: 'grid',
                        gap: 4,
                      }}
                    >
                      <div style={{ color: '#94a3b8', fontSize: 11 }}>Latency {label}</div>
                      <div style={{ color: '#f8fafc', fontSize: 16, fontWeight: 700 }}>{count}</div>
                    </div>
                  ))}
                </div>
                <div style={{ color: '#94a3b8', fontSize: 12 }}>
                  {refinementMetrics.counts.manualRefreshes} manual refresh
                  {refinementMetrics.counts.manualRefreshes === 1 ? '' : 'es'} • {refinementMetrics.counts.applied}{' '}
                  refined suggestion{refinementMetrics.counts.applied === 1 ? '' : 's'} applied
                  {refinementMetrics.lastSuccessAt
                    ? ` • last success ${new Date(refinementMetrics.lastSuccessAt).toLocaleString()}`
                    : ''}
                  {refinementMetrics.lastFailureAt
                    ? ` • last failure ${new Date(refinementMetrics.lastFailureAt).toLocaleString()}`
                    : ''}
                </div>
              </>
            ) : (
              <div style={{ color: '#94a3b8', fontSize: 12 }}>No refinement telemetry recorded yet.</div>
            )}
          </div>

          <div
            style={{
              border: '1px solid #2f2f35',
              borderRadius: 14,
              background: 'rgba(13, 18, 28, 0.88)',
              padding: 12,
              display: 'grid',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div>
                <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>Reporter visibility</div>
                <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 3 }}>
                  {unreadNotificationCount} unread update{unreadNotificationCount === 1 ? '' : 's'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {(['unread', 'all'] as const).map((mode) => {
                  const active = notificationFilter === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setNotificationFilter(mode)}
                      style={{
                        padding: '6px 10px',
                        borderRadius: 999,
                        border: `1px solid ${active ? '#2f5b87' : '#3f3f46'}`,
                        background: active ? 'rgba(37, 99, 235, 0.16)' : 'transparent',
                        color: active ? '#dbeafe' : '#cbd5e1',
                        cursor: 'pointer',
                        fontSize: 11,
                        textTransform: 'capitalize',
                      }}
                    >
                      {mode}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={notificationsBusy || unreadNotificationCount === 0}
                  onClick={() =>
                    void handleNotificationRead({ all: true, projectId: projectId === 'all' ? undefined : projectId })
                  }
                  style={{
                    padding: '6px 10px',
                    borderRadius: 999,
                    border: '1px solid #3f3f46',
                    background: unreadNotificationCount === 0 ? '#18181b' : '#111827',
                    color: unreadNotificationCount === 0 ? '#71717a' : '#e5e7eb',
                    cursor: notificationsBusy || unreadNotificationCount === 0 ? 'not-allowed' : 'pointer',
                    fontSize: 11,
                  }}
                >
                  Mark all read
                </button>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {visibleNotifications.length === 0 && (
                <div style={{ color: '#94a3b8', fontSize: 12 }}>
                  {notificationFilter === 'unread'
                    ? 'No unread reporter-facing updates.'
                    : 'No notifications for the current workspace.'}
                </div>
              )}
              {visibleNotifications.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  onClick={() => void handleSelectNotification(notification)}
                  style={{
                    textAlign: 'left',
                    border: `1px solid ${notification.readAt ? '#2f2f35' : '#2f5b87'}`,
                    borderRadius: 12,
                    background: notification.readAt ? 'rgba(18, 18, 18, 0.78)' : 'rgba(17, 37, 64, 0.62)',
                    padding: 10,
                    display: 'grid',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
                      <span
                        style={{
                          fontSize: 10,
                          textTransform: 'uppercase',
                          letterSpacing: 0.5,
                          color: '#f8fafc',
                          background: notificationColor(notification.kind),
                          borderRadius: 999,
                          padding: '3px 7px',
                          flexShrink: 0,
                        }}
                      >
                        {notification.kind.replace('_', ' ')}
                      </span>
                      <span
                        style={{
                          color: '#f8fafc',
                          fontSize: 12,
                          fontWeight: notification.readAt ? 500 : 700,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {notification.title}
                      </span>
                    </div>
                    {!notification.readAt && (
                      <span style={{ color: '#7dd3fc', fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                        Unread
                      </span>
                    )}
                  </div>
                  <div style={{ color: '#cbd5e1', fontSize: 12, lineHeight: 1.45 }}>{notification.message}</div>
                  <div style={{ color: '#71717a', fontSize: 11 }}>
                    {new Date(notification.createdAt).toLocaleString()} • {notification.requestTitle}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div
            style={{
              border: '1px solid #2f2f35',
              borderRadius: 14,
              background: 'rgba(13, 18, 28, 0.88)',
              padding: 12,
              display: 'grid',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div>
                <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>Digest summary</div>
                <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 3 }}>
                  {digest ? digestCadenceLabel(digest.cadence) : 'Daily digest'} for{' '}
                  {projectId === 'all' ? 'all tracked projects' : (projectMap.get(projectId)?.name ?? 'this project')}
                </div>
              </div>
              <div
                style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}
              >
                {(['off', 'daily', 'weekly'] as const).map((cadence) => {
                  const active = (digest?.cadence ?? 'daily') === cadence;
                  return (
                    <button
                      key={cadence}
                      type="button"
                      disabled={digestBusy}
                      onClick={() => void handleDigestCadence(cadence)}
                      style={{
                        padding: '6px 10px',
                        borderRadius: 999,
                        border: `1px solid ${active ? '#2f5b87' : '#3f3f46'}`,
                        background: active ? 'rgba(37, 99, 235, 0.16)' : 'transparent',
                        color: active ? '#dbeafe' : '#cbd5e1',
                        cursor: digestBusy ? 'not-allowed' : 'pointer',
                        fontSize: 11,
                        textTransform: 'capitalize',
                      }}
                    >
                      {cadence}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={digestBusy || !digest}
                  onClick={() => void handleDigestViewed()}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 999,
                    border: '1px solid #3f3f46',
                    background: !digest ? '#18181b' : '#111827',
                    color: !digest ? '#71717a' : '#e5e7eb',
                    cursor: digestBusy || !digest ? 'not-allowed' : 'pointer',
                    fontSize: 11,
                  }}
                >
                  Mark reviewed
                </button>
              </div>
            </div>

            {digest && (
              <>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#111827',
                      color: '#dbeafe',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {digest.counts.changedRequests} changed
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#1f2937',
                      color: '#fef3c7',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {digest.counts.unreadNotifications} unread
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#431407',
                      color: '#fdba74',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {digest.counts.awaitingReporter} awaiting reporter
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#450a0a',
                      color: '#fecaca',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {digest.counts.blocked} blocked
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#052e16',
                      color: '#bbf7d0',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {digest.counts.shipped} shipped
                  </span>
                  <span
                    style={{
                      borderRadius: 999,
                      background: '#312e81',
                      color: '#c7d2fe',
                      padding: '4px 9px',
                      fontSize: 11,
                    }}
                  >
                    {digest.counts.newSinceLastViewed} new since review
                  </span>
                </div>
                <div style={{ color: '#94a3b8', fontSize: 12 }}>
                  Window started {new Date(digest.windowStartedAt).toLocaleString()}
                  {digest.lastViewedAt ? ` • last reviewed ${new Date(digest.lastViewedAt).toLocaleString()}` : ''}
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {digest.entries.length === 0 ? (
                    <div style={{ color: '#94a3b8', fontSize: 12 }}>
                      No request changes in the current digest window.
                    </div>
                  ) : (
                    digest.entries.slice(0, 4).map((entry) => (
                      <button
                        key={entry.requestId}
                        type="button"
                        onClick={() => handleSelectDigestEntry(entry.requestId)}
                        style={{
                          textAlign: 'left',
                          border: `1px solid ${entry.unreadCount > 0 ? '#2f5b87' : '#2f2f35'}`,
                          borderRadius: 12,
                          background: entry.unreadCount > 0 ? 'rgba(17, 37, 64, 0.4)' : 'rgba(18, 18, 18, 0.78)',
                          padding: 10,
                          display: 'grid',
                          gap: 6,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                          <div style={{ color: '#f8fafc', fontSize: 12, fontWeight: 700, minWidth: 0 }}>
                            {entry.title}
                          </div>
                          <div style={{ color: '#7dd3fc', fontSize: 11, whiteSpace: 'nowrap' }}>
                            {entry.unreadCount} unread
                          </div>
                        </div>
                        <div style={{ color: '#cbd5e1', fontSize: 12, lineHeight: 1.45 }}>{entry.message}</div>
                        <div style={{ color: '#71717a', fontSize: 11 }}>
                          {entry.requestTitle} • {entry.notificationCount} update
                          {entry.notificationCount === 1 ? '' : 's'} •{' '}
                          {new Date(entry.lastNotificationAt).toLocaleString()}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {layoutMode === 'list' ? (
          <div style={{ ...panelStyle, overflow: 'hidden' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '44px 1.6fr 1fr 0.7fr 0.8fr 0.9fr 1fr',
                gap: 8,
                padding: '10px 12px',
                background: '#1b1b1b',
                borderBottom: '1px solid #333',
                fontSize: 11,
                color: '#999',
                textTransform: 'uppercase',
                letterSpacing: 0.4,
              }}
            >
              <div>
                <input
                  type="checkbox"
                  aria-label="Select visible requests"
                  checked={filtered.length > 0 && filteredRequestIds.every((id) => selectedRequestIds.includes(id))}
                  onChange={() => handleToggleAllVisibleRequests()}
                />
              </div>
              <div>Title</div>
              <div>Project</div>
              <div>Type</div>
              <div>Status</div>
              <div>Priority</div>
              <div>Updated</div>
            </div>

            {filtered.length === 0 && (
              <div style={{ padding: 16, color: '#888', fontSize: 13 }}>No requests match current filters.</div>
            )}

            {filtered.map((request) => (
              <button
                key={request.id}
                type="button"
                onClick={() => setSelectedId(request.id)}
                data-testid={`request-row-${request.id}`}
                style={{
                  width: '100%',
                  border: 'none',
                  borderBottom: '1px solid #2a2a2a',
                  background: selectedId === request.id ? '#232323' : 'transparent',
                  textAlign: 'left',
                  display: 'grid',
                  gridTemplateColumns: '44px 1.6fr 1fr 0.7fr 0.8fr 0.9fr 1fr',
                  gap: 8,
                  padding: '10px 12px',
                  fontSize: 12,
                  alignItems: 'center',
                  color: '#e5e5e5',
                  cursor: 'pointer',
                }}
              >
                <div>
                  <span
                    role="checkbox"
                    aria-label={`Select request ${request.title}`}
                    aria-checked={selectedRequestIds.includes(request.id)}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleToggleRequestSelection(request.id);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 16,
                      height: 16,
                      borderRadius: 4,
                      border: `1px solid ${selectedRequestIds.includes(request.id) ? '#60a5fa' : '#52525b'}`,
                      background: selectedRequestIds.includes(request.id) ? '#1d4ed8' : 'transparent',
                      color: '#eff6ff',
                      fontSize: 11,
                    }}
                  >
                    {selectedRequestIds.includes(request.id) ? '✓' : ''}
                  </span>
                </div>
                {(() => {
                  const progress = progressByRequestId.get(request.id);
                  const primaryRisk = getPrimaryRiskFlag(request);
                  return (
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          color: '#f5f5f5',
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {request.title}
                      </div>
                      <div
                        style={{
                          color: '#888',
                          fontSize: 11,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {progress?.headline || request.lastActivitySummary || request.description || 'No description'}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                        {progress?.badges.slice(0, 2).map((badge) => {
                          const tone = progressToneStyle(badge.tone);
                          return (
                            <span
                              key={badge.label}
                              style={{
                                fontSize: 10,
                                borderRadius: 999,
                                padding: '2px 7px',
                                background: tone.background,
                                color: tone.color,
                                border: `1px solid ${tone.border}`,
                              }}
                            >
                              {badge.label}
                            </span>
                          );
                        })}
                        {nextActionLabel(request.nextActionOwner, request.nextActionLabel) && (
                          <span
                            style={{
                              fontSize: 10,
                              borderRadius: 999,
                              padding: '2px 7px',
                              background: nextActionColor(request.nextActionOwner),
                              color: '#fff',
                            }}
                          >
                            {nextActionLabel(request.nextActionOwner, request.nextActionLabel)}
                          </span>
                        )}
                        {isWatching(request) && (
                          <span
                            style={{
                              fontSize: 10,
                              borderRadius: 999,
                              padding: '2px 7px',
                              background: '#065f46',
                              color: '#d1fae5',
                            }}
                          >
                            Watching
                          </span>
                        )}
                        {primaryRisk && (
                          <span
                            style={{
                              fontSize: 10,
                              borderRadius: 999,
                              padding: '2px 7px',
                              border: `1px solid ${getRiskFlagStyle(primaryRisk.severity).border}`,
                              background: getRiskFlagStyle(primaryRisk.severity).background,
                              color: getRiskFlagStyle(primaryRisk.severity).color,
                            }}
                          >
                            {primaryRisk.label}
                          </span>
                        )}
                        {refinementAgreementLabel(request.triage) && (
                          <span
                            style={{
                              fontSize: 10,
                              borderRadius: 999,
                              padding: '2px 7px',
                              border: `1px solid ${refinementAgreementStyle(request.triage).border}`,
                              background: refinementAgreementStyle(request.triage).background,
                              color: refinementAgreementStyle(request.triage).color,
                            }}
                          >
                            {refinementAgreementLabel(request.triage)}
                          </span>
                        )}
                        {(request.triage?.missingInformation.length ?? 0) > 0 && (
                          <span
                            style={{
                              fontSize: 10,
                              borderRadius: 999,
                              padding: '2px 7px',
                              background: '#3f3f46',
                              color: '#e5e7eb',
                            }}
                          >
                            Needs detail
                          </span>
                        )}
                        {duplicateBadgeLabel(
                          request,
                          request.duplicateOfId ? (requestById.get(request.duplicateOfId) ?? null) : null,
                        ) && (
                          <span
                            style={{
                              fontSize: 10,
                              borderRadius: 999,
                              padding: '2px 7px',
                              background: '#3f2b0d',
                              color: '#fde68a',
                            }}
                          >
                            {duplicateBadgeLabel(
                              request,
                              request.duplicateOfId ? (requestById.get(request.duplicateOfId) ?? null) : null,
                            )}
                          </span>
                        )}
                      </div>
                      {formatImpactSummary(request) && (
                        <div style={{ color: '#93c5fd', fontSize: 11, marginTop: 4 }}>
                          {formatImpactSummary(request)}
                        </div>
                      )}
                      {(request.triage?.themes.length ?? 0) > 0 && (
                        <div style={{ color: '#818cf8', fontSize: 11, marginTop: 4 }}>
                          Themes: {request.triage?.themes.join(' • ')}
                        </div>
                      )}
                    </div>
                  );
                })()}
                <div style={{ color: '#c5c5c5' }}>{projectMap.get(request.projectId)?.name ?? 'Unknown project'}</div>
                <div style={{ color: '#ddd', textTransform: 'capitalize' }}>{request.type}</div>
                <div>
                  <span
                    style={{
                      fontSize: 11,
                      color: '#fff',
                      background: badgeColor(request.status),
                      padding: '2px 7px',
                      borderRadius: 999,
                      textTransform: 'capitalize',
                    }}
                  >
                    {request.status.replace('_', ' ')}
                  </span>
                </div>
                <div style={{ color: priorityColor(request.priority), fontWeight: 600, textTransform: 'capitalize' }}>
                  {request.priority}
                </div>
                <div style={{ color: '#999', display: 'grid', gap: 4 }}>
                  <span>{new Date(request.updatedAt).toLocaleString()}</span>
                  <span style={{ fontSize: 11, color: '#71717a' }}>
                    {watcherCount(request)} watcher{watcherCount(request) === 1 ? '' : 's'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div style={{ ...panelStyle, padding: 12, overflowX: 'auto' }}>
            {boardColumns.length === 0 && (
              <div style={{ padding: 16, color: '#888', fontSize: 13 }}>No requests match current filters.</div>
            )}
            {boardColumns.length > 0 && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${boardColumns.length}, minmax(220px, 1fr))`,
                  gap: 12,
                  alignItems: 'start',
                }}
              >
                {boardColumns.map((column) => (
                  <div
                    key={column.status}
                    aria-label={`${column.title} request column`}
                    data-testid={`request-board-column-${column.status}`}
                    style={{
                      border: '1px solid #2f2f35',
                      borderRadius: 14,
                      background: 'rgba(14, 14, 14, 0.92)',
                      minHeight: 180,
                      display: 'grid',
                      alignContent: 'start',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        alignItems: 'center',
                        padding: '12px 12px 10px',
                        borderBottom: '1px solid #26262b',
                      }}
                    >
                      <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>{column.title}</div>
                      <div
                        style={{
                          minWidth: 22,
                          padding: '2px 7px',
                          borderRadius: 999,
                          background: badgeColor(column.status),
                          color: '#fff',
                          fontSize: 11,
                          textAlign: 'center',
                        }}
                      >
                        {column.requests.length}
                      </div>
                    </div>
                    <div style={{ display: 'grid', gap: 8, padding: 10 }}>
                      {column.requests.map((request) => (
                        <button
                          key={request.id}
                          type="button"
                          onClick={() => setSelectedId(request.id)}
                          data-testid={`request-board-card-${request.id}`}
                          style={{
                            textAlign: 'left',
                            border: `1px solid ${selectedId === request.id ? '#2f5b87' : '#303038'}`,
                            borderRadius: 12,
                            background: selectedId === request.id ? 'rgba(17, 37, 64, 0.86)' : 'rgba(24, 24, 27, 0.92)',
                            padding: 12,
                            display: 'grid',
                            gap: 8,
                            cursor: 'pointer',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              gap: 8,
                              alignItems: 'flex-start',
                            }}
                          >
                            <span
                              role="checkbox"
                              aria-label={`Select request ${request.title}`}
                              aria-checked={selectedRequestIds.includes(request.id)}
                              onClick={(event) => {
                                event.stopPropagation();
                                handleToggleRequestSelection(request.id);
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: 16,
                                height: 16,
                                borderRadius: 4,
                                border: `1px solid ${selectedRequestIds.includes(request.id) ? '#60a5fa' : '#52525b'}`,
                                background: selectedRequestIds.includes(request.id) ? '#1d4ed8' : 'transparent',
                                color: '#eff6ff',
                                fontSize: 11,
                              }}
                            >
                              {selectedRequestIds.includes(request.id) ? '✓' : ''}
                            </span>
                          </div>
                          {(() => {
                            const progress = progressByRequestId.get(request.id);
                            const primaryRisk = getPrimaryRiskFlag(request);
                            return (
                              <>
                                <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 600 }}>{request.title}</div>
                                <div style={{ color: '#94a3b8', fontSize: 12, lineHeight: 1.5 }}>
                                  {progress?.detail ||
                                    request.lastActivitySummary ||
                                    request.description ||
                                    'No description'}
                                </div>
                                {progress && progress.badges.length > 0 && (
                                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                    {progress.badges.slice(0, 2).map((badge) => {
                                      const tone = progressToneStyle(badge.tone);
                                      return (
                                        <span
                                          key={badge.label}
                                          style={{
                                            fontSize: 10,
                                            borderRadius: 999,
                                            padding: '3px 8px',
                                            background: tone.background,
                                            color: tone.color,
                                            border: `1px solid ${tone.border}`,
                                          }}
                                        >
                                          {badge.label}
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                                {primaryRisk && (
                                  <div
                                    style={{
                                      justifySelf: 'start',
                                      fontSize: 10,
                                      borderRadius: 999,
                                      padding: '3px 8px',
                                      border: `1px solid ${getRiskFlagStyle(primaryRisk.severity).border}`,
                                      background: getRiskFlagStyle(primaryRisk.severity).background,
                                      color: getRiskFlagStyle(primaryRisk.severity).color,
                                    }}
                                  >
                                    {primaryRisk.label}
                                  </div>
                                )}
                                {refinementAgreementLabel(request.triage) && (
                                  <div
                                    style={{
                                      justifySelf: 'start',
                                      fontSize: 10,
                                      borderRadius: 999,
                                      padding: '3px 8px',
                                      border: `1px solid ${refinementAgreementStyle(request.triage).border}`,
                                      background: refinementAgreementStyle(request.triage).background,
                                      color: refinementAgreementStyle(request.triage).color,
                                    }}
                                  >
                                    {refinementAgreementLabel(request.triage)}
                                  </div>
                                )}
                                {(request.triage?.missingInformation.length ?? 0) > 0 && (
                                  <div
                                    style={{
                                      justifySelf: 'start',
                                      fontSize: 10,
                                      borderRadius: 999,
                                      padding: '3px 8px',
                                      background: '#3f3f46',
                                      color: '#e5e7eb',
                                    }}
                                  >
                                    Needs detail
                                  </div>
                                )}
                                {duplicateBadgeLabel(
                                  request,
                                  request.duplicateOfId ? (requestById.get(request.duplicateOfId) ?? null) : null,
                                ) && (
                                  <div style={{ color: '#fde68a', fontSize: 11 }}>
                                    {duplicateBadgeLabel(
                                      request,
                                      request.duplicateOfId ? (requestById.get(request.duplicateOfId) ?? null) : null,
                                    )}
                                  </div>
                                )}
                                {formatImpactSummary(request) && (
                                  <div style={{ color: '#93c5fd', fontSize: 11 }}>{formatImpactSummary(request)}</div>
                                )}
                                {(request.triage?.themes.length ?? 0) > 0 && (
                                  <div style={{ color: '#818cf8', fontSize: 11 }}>
                                    Themes: {request.triage?.themes.join(' • ')}
                                  </div>
                                )}
                              </>
                            );
                          })()}
                          {nextActionLabel(request.nextActionOwner, request.nextActionLabel) && (
                            <div
                              style={{
                                color: '#fff',
                                background: nextActionColor(request.nextActionOwner),
                                fontSize: 10,
                                borderRadius: 999,
                                padding: '3px 8px',
                                justifySelf: 'start',
                              }}
                            >
                              {nextActionLabel(request.nextActionOwner, request.nextActionLabel)}
                            </div>
                          )}
                          {duplicateBadgeLabel(
                            request,
                            request.duplicateOfId ? (requestById.get(request.duplicateOfId) ?? null) : null,
                          ) && (
                            <div
                              style={{
                                color: '#fde68a',
                                background: '#3f2b0d',
                                fontSize: 10,
                                borderRadius: 999,
                                padding: '3px 8px',
                                justifySelf: 'start',
                              }}
                            >
                              {duplicateBadgeLabel(
                                request,
                                request.duplicateOfId ? (requestById.get(request.duplicateOfId) ?? null) : null,
                              )}
                            </div>
                          )}
                          {formatImpactSummary(request) && (
                            <div style={{ color: '#93c5fd', fontSize: 11 }}>{formatImpactSummary(request)}</div>
                          )}
                          <div
                            style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}
                          >
                            <span style={{ color: '#cbd5e1', fontSize: 11 }}>
                              {projectMap.get(request.projectId)?.name ?? 'Unknown project'}
                            </span>
                            <span style={{ color: priorityColor(request.priority), fontSize: 11, fontWeight: 700 }}>
                              {request.priority.toUpperCase()}
                            </span>
                          </div>
                          <div style={{ color: '#71717a', fontSize: 11 }}>
                            Updated {new Date(request.updatedAt).toLocaleString()} • {watcherCount(request)} watcher
                            {watcherCount(request) === 1 ? '' : 's'}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <aside style={{ ...panelStyle, padding: 12, overflow: 'auto' }}>
        {!selected && <div style={{ color: '#888', fontSize: 13 }}>Select a request to view details.</div>}

        {selected && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15 }}>{selected.title}</h3>
              <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>
                {projectMap.get(selected.projectId)?.name ?? 'Unknown project'} • {selected.type}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {nextActionLabel(selected.nextActionOwner, selected.nextActionLabel) && (
                  <span
                    style={{
                      fontSize: 11,
                      borderRadius: 999,
                      padding: '4px 9px',
                      background: nextActionColor(selected.nextActionOwner),
                      color: '#fff',
                    }}
                  >
                    {nextActionLabel(selected.nextActionOwner, selected.nextActionLabel)}
                  </span>
                )}
                <span
                  style={{
                    fontSize: 11,
                    borderRadius: 999,
                    padding: '4px 9px',
                    background: isWatching(selected) ? '#065f46' : '#1f2937',
                    color: isWatching(selected) ? '#d1fae5' : '#cbd5e1',
                  }}
                >
                  {watcherCount(selected)} watcher{watcherCount(selected) === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            <p style={{ margin: 0, color: '#d4d4d4', fontSize: 13 }}>{selected.description || 'No description.'}</p>
            {(selected.lastClosedAt || selected.lastReopenedAt) && (
              <div
                style={{
                  border: '1px solid #334155',
                  borderRadius: 10,
                  padding: 10,
                  background: 'rgba(15, 23, 42, 0.38)',
                  display: 'grid',
                  gap: 6,
                }}
              >
                <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Closure context
                </div>
                {selected.lastClosedAt && (
                  <div style={{ color: '#e2e8f0', fontSize: 12 }}>
                    Closed as {selected.lastClosedStatus?.replace('_', ' ') || 'done'} on{' '}
                    {new Date(selected.lastClosedAt).toLocaleString()}
                    {selected.lastClosedBy ? ` by ${selected.lastClosedBy}` : ''}.
                  </div>
                )}
                {selected.lastReopenedAt && (
                  <div style={{ color: '#cbd5e1', fontSize: 12 }}>
                    Reopened on {new Date(selected.lastReopenedAt).toLocaleString()}
                    {selected.lastReopenedBy ? ` by ${selected.lastReopenedBy}` : ''}
                    {selected.lastReopenReason ? `: ${selected.lastReopenReason}` : '.'}
                  </div>
                )}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggleWatching()}
                style={{
                  padding: '7px 10px',
                  borderRadius: 999,
                  border: '1px solid #3f3f46',
                  background: isWatching(selected) ? 'rgba(6, 95, 70, 0.2)' : '#1f2937',
                  color: '#e5e7eb',
                  cursor: busy ? 'not-allowed' : 'pointer',
                }}
              >
                {isWatching(selected) ? 'Unfollow updates' : 'Follow updates'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSetNextAction('reporter', 'Need reporter reply')}
                style={{
                  padding: '7px 10px',
                  borderRadius: 999,
                  border: '1px solid #7c2d12',
                  background: 'rgba(124, 45, 18, 0.18)',
                  color: '#fdba74',
                  cursor: busy ? 'not-allowed' : 'pointer',
                }}
              >
                Need reporter reply
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSetNextAction('team', 'Needs team follow-up')}
                style={{
                  padding: '7px 10px',
                  borderRadius: 999,
                  border: '1px solid #1d4ed8',
                  background: 'rgba(29, 78, 216, 0.16)',
                  color: '#bfdbfe',
                  cursor: busy ? 'not-allowed' : 'pointer',
                }}
              >
                Needs team follow-up
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSetNextAction('none')}
                style={{
                  padding: '7px 10px',
                  borderRadius: 999,
                  border: '1px solid #334155',
                  background: '#111827',
                  color: '#cbd5e1',
                  cursor: busy ? 'not-allowed' : 'pointer',
                }}
              >
                Clear follow-up
              </button>
            </div>
            {(selected.lastActivitySummary || selected.lastActivityActor) && (
              <div
                style={{
                  border: '1px solid #2f2f35',
                  borderRadius: 10,
                  padding: '10px 12px',
                  background: 'rgba(18, 18, 18, 0.85)',
                  color: '#cbd5e1',
                  fontSize: 12,
                }}
              >
                Latest update: {selected.lastActivitySummary || 'Activity updated'}
                {selected.lastActivityActor ? ` by ${selected.lastActivityActor}` : ''}
                {selected.updatedAt ? ` • ${new Date(selected.updatedAt).toLocaleString()}` : ''}
              </div>
            )}
            {selectedProgress && (
              <div
                style={{
                  border: '1px solid #2f2f35',
                  borderRadius: 12,
                  padding: 12,
                  background: 'rgba(15, 23, 42, 0.44)',
                  display: 'grid',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                  <div style={{ display: 'grid', gap: 5 }}>
                    <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>Progress</div>
                    <div style={{ color: '#dbeafe', fontSize: 13 }}>{selectedProgress.headline}</div>
                    <div style={{ color: '#94a3b8', fontSize: 12, lineHeight: 1.5 }}>{selectedProgress.detail}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {selectedProgress.outcome &&
                      (() => {
                        const tone = progressToneStyle(selectedProgress.outcome.tone);
                        return (
                          <span
                            style={{
                              fontSize: 10,
                              borderRadius: 999,
                              padding: '3px 8px',
                              background: tone.background,
                              color: tone.color,
                              border: `1px solid ${tone.border}`,
                            }}
                          >
                            {selectedProgress.outcome.label}
                          </span>
                        );
                      })()}
                    {selectedProgress.badges.map((badge) => {
                      const tone = progressToneStyle(badge.tone);
                      return (
                        <span
                          key={badge.label}
                          style={{
                            fontSize: 10,
                            borderRadius: 999,
                            padding: '3px 8px',
                            background: tone.background,
                            color: tone.color,
                            border: `1px solid ${tone.border}`,
                          }}
                        >
                          {badge.label}
                        </span>
                      );
                    })}
                  </div>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                    gap: 8,
                  }}
                >
                  {selectedProgress.steps.map((step) => {
                    const colors = progressStepColors(step.state);
                    return (
                      <div key={step.key} style={{ display: 'grid', gap: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              width: 20,
                              height: 20,
                              borderRadius: 999,
                              border: `1px solid ${colors.border}`,
                              background: colors.background,
                              color: '#fff',
                              display: 'grid',
                              placeItems: 'center',
                              fontSize: 10,
                              fontWeight: 700,
                            }}
                          >
                            {step.state === 'complete' ? '✓' : step.state === 'current' ? '•' : ''}
                          </span>
                          <span style={{ color: colors.color, fontSize: 11, fontWeight: 600 }}>{step.label}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                    Execution milestones
                  </div>
                  {selectedProgress.milestones.length === 0 && (
                    <div style={{ color: '#777', fontSize: 12 }}>
                      No linked execution milestones yet. Link a proposal, session, campaign, or PR to show progress
                      here.
                    </div>
                  )}
                  {selectedProgress.milestones.map((milestone) => (
                    <div
                      key={milestone.id}
                      style={{
                        border: '1px solid #233047',
                        borderRadius: 10,
                        padding: '9px 10px',
                        background: 'rgba(2, 6, 23, 0.68)',
                      }}
                    >
                      <div style={{ color: '#e2e8f0', fontSize: 12, fontWeight: 600 }}>{milestone.title}</div>
                      <div style={{ color: '#cbd5e1', fontSize: 12, marginTop: 4 }}>{milestone.detail}</div>
                      <div style={{ color: '#64748b', fontSize: 11, marginTop: 4 }}>
                        {new Date(milestone.timestamp).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {selected.triage && (
              <div
                style={{
                  border: '1px solid #2f2f35',
                  borderRadius: 12,
                  padding: 12,
                  background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.84) 0%, rgba(30, 41, 59, 0.5) 100%)',
                  display: 'grid',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                  <div style={{ display: 'grid', gap: 5 }}>
                    <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>Triage assistant</div>
                    <div style={{ color: '#dbeafe', fontSize: 13 }}>{selected.triage.summary}</div>
                    <div style={{ color: '#94a3b8', fontSize: 12, lineHeight: 1.5 }}>
                      Suggestions are derived from current impact, duplicate rollups, and screenshot evidence.
                    </div>
                  </div>
                  <span
                    style={{
                      borderRadius: 999,
                      padding: '4px 9px',
                      fontSize: 10,
                      textTransform: 'uppercase',
                      letterSpacing: 0.5,
                      ...triageConfidenceColor(selected.triage.confidence),
                    }}
                  >
                    {selected.triage.confidence} confidence
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div
                    style={{
                      border: '1px solid #233047',
                      borderRadius: 10,
                      padding: '10px 12px',
                      background: 'rgba(2, 6, 23, 0.52)',
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <div style={{ color: '#94a3b8', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      Suggested priority
                    </div>
                    <div
                      style={{ color: priorityColor(selected.triage.suggestedPriority), fontSize: 14, fontWeight: 700 }}
                    >
                      {selected.triage.suggestedPriority}
                    </div>
                    <button
                      type="button"
                      disabled={busy || selected.priority === selected.triage.suggestedPriority}
                      onClick={() => void handleApplyTriageSuggestion('priority')}
                      style={{
                        padding: '7px 10px',
                        borderRadius: 8,
                        border: '1px solid #1d4ed8',
                        background:
                          selected.priority === selected.triage.suggestedPriority
                            ? '#111827'
                            : 'rgba(29, 78, 216, 0.16)',
                        color: selected.priority === selected.triage.suggestedPriority ? '#6b7280' : '#bfdbfe',
                        cursor:
                          busy || selected.priority === selected.triage.suggestedPriority ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {selected.priority === selected.triage.suggestedPriority ? 'Priority aligned' : 'Use suggestion'}
                    </button>
                  </div>
                  <div
                    style={{
                      border: '1px solid #233047',
                      borderRadius: 10,
                      padding: '10px 12px',
                      background: 'rgba(2, 6, 23, 0.52)',
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <div style={{ color: '#94a3b8', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      Suggested area
                    </div>
                    <div style={{ color: '#7dd3fc', fontSize: 14, fontWeight: 700 }}>
                      {selected.triage.suggestedImpactArea.replace('_', ' ')}
                    </div>
                    <button
                      type="button"
                      disabled={busy || selected.impactArea === selected.triage.suggestedImpactArea}
                      onClick={() => void handleApplyTriageSuggestion('impactArea')}
                      style={{
                        padding: '7px 10px',
                        borderRadius: 8,
                        border: '1px solid #1d4ed8',
                        background:
                          selected.impactArea === selected.triage.suggestedImpactArea
                            ? '#111827'
                            : 'rgba(29, 78, 216, 0.16)',
                        color: selected.impactArea === selected.triage.suggestedImpactArea ? '#6b7280' : '#bfdbfe',
                        cursor:
                          busy || selected.impactArea === selected.triage.suggestedImpactArea
                            ? 'not-allowed'
                            : 'pointer',
                      }}
                    >
                      {selected.impactArea === selected.triage.suggestedImpactArea ? 'Area aligned' : 'Use suggestion'}
                    </button>
                  </div>
                </div>
                {selected.triage.rationale.length > 0 && (
                  <div style={{ display: 'grid', gap: 6 }}>
                    <div style={{ color: '#9ca3af', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      Why
                    </div>
                    <div style={{ display: 'grid', gap: 6 }}>
                      {selected.triage.rationale.map((reason) => (
                        <div key={reason} style={{ color: '#cbd5e1', fontSize: 12 }}>
                          {reason}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div style={{ color: '#9ca3af', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      Missing information
                    </div>
                    {selected.triage.missingInformation.length === 0 && (
                      <div style={{ color: '#86efac', fontSize: 12 }}>No obvious context gaps detected.</div>
                    )}
                    {selected.triage.missingInformation.map((item) => (
                      <div
                        key={item}
                        style={{
                          border: '1px solid #3f3f46',
                          borderRadius: 10,
                          padding: '8px 10px',
                          background: 'rgba(24, 24, 27, 0.84)',
                          color: '#e5e7eb',
                          fontSize: 12,
                        }}
                      >
                        {item}
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div style={{ color: '#9ca3af', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      Risks and themes
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {selected.triage.riskFlags.map((risk) => (
                        <span
                          key={risk.code}
                          style={{
                            borderRadius: 999,
                            padding: '4px 9px',
                            fontSize: 10,
                            ...getRiskFlagStyle(risk.severity),
                          }}
                        >
                          {risk.label}
                        </span>
                      ))}
                      {selected.triage.riskFlags.length === 0 && (
                        <span style={{ color: '#86efac', fontSize: 12 }}>No active risk flags.</span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {selected.triage.themes.map((theme) => (
                        <span
                          key={theme}
                          style={{
                            borderRadius: 999,
                            border: '1px solid #4338ca',
                            background: 'rgba(67, 56, 202, 0.18)',
                            color: '#c4b5fd',
                            padding: '4px 9px',
                            fontSize: 10,
                          }}
                        >
                          {theme}
                        </span>
                      ))}
                      {selected.triage.themes.length === 0 && (
                        <span style={{ color: '#94a3b8', fontSize: 12 }}>No theme cluster detected yet.</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
            {selected.triage?.llmRefinement && (
              <div
                data-testid="request-llm-refinement"
                style={{
                  border: '1px solid #2f2f35',
                  borderRadius: 12,
                  padding: 12,
                  background: 'linear-gradient(135deg, rgba(17, 24, 39, 0.88) 0%, rgba(15, 23, 42, 0.56) 100%)',
                  display: 'grid',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                  <div style={{ display: 'grid', gap: 5 }}>
                    <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>LLM refinement</div>
                    <div style={{ color: '#cbd5e1', fontSize: 12, lineHeight: 1.5 }}>
                      Advisory overlay on top of the deterministic triage assistant. It never changes request state by
                      itself.
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {refinementAgreementLabel(selected.triage) && (
                      <span
                        style={{
                          borderRadius: 999,
                          padding: '4px 9px',
                          fontSize: 10,
                          textTransform: 'uppercase',
                          letterSpacing: 0.5,
                          border: `1px solid ${refinementAgreementStyle(selected.triage).border}`,
                          background: refinementAgreementStyle(selected.triage).background,
                          color: refinementAgreementStyle(selected.triage).color,
                        }}
                      >
                        {refinementAgreementLabel(selected.triage)}
                      </span>
                    )}
                    <span
                      style={{
                        borderRadius: 999,
                        padding: '4px 9px',
                        fontSize: 10,
                        textTransform: 'uppercase',
                        letterSpacing: 0.5,
                        border: `1px solid ${refinementStatusTone(selected.triage.llmRefinement).border}`,
                        background: refinementStatusTone(selected.triage.llmRefinement).background,
                        color: refinementStatusTone(selected.triage.llmRefinement).color,
                      }}
                    >
                      {refinementStatusLabel(selected.triage.llmRefinement)}
                    </span>
                    <span
                      style={{
                        borderRadius: 999,
                        padding: '4px 9px',
                        fontSize: 10,
                        border: '1px solid #334155',
                        background: 'rgba(15, 23, 42, 0.6)',
                        color: '#cbd5e1',
                        textTransform: 'uppercase',
                        letterSpacing: 0.5,
                      }}
                    >
                      {selected.triage.llmRefinement.mode}
                    </span>
                    <button
                      type="button"
                      data-testid="request-refinement-refresh"
                      disabled={busy || refreshingRefinement || selected.triage.llmRefinement.status === 'pending'}
                      onClick={() => void handleRefreshTriageRefinement()}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 999,
                        border: '1px solid #3b82f6',
                        background:
                          busy || refreshingRefinement || selected.triage.llmRefinement.status === 'pending'
                            ? '#111827'
                            : 'rgba(29, 78, 216, 0.16)',
                        color:
                          busy || refreshingRefinement || selected.triage.llmRefinement.status === 'pending'
                            ? '#6b7280'
                            : '#bfdbfe',
                        cursor:
                          busy || refreshingRefinement || selected.triage.llmRefinement.status === 'pending'
                            ? 'not-allowed'
                            : 'pointer',
                        fontSize: 11,
                      }}
                    >
                      {refreshingRefinement || selected.triage.llmRefinement.status === 'pending'
                        ? 'Refreshing...'
                        : 'Refresh refinement'}
                    </button>
                    {selected.triage.llmRefinement.confidence && (
                      <span
                        style={{
                          borderRadius: 999,
                          padding: '4px 9px',
                          fontSize: 10,
                          textTransform: 'uppercase',
                          letterSpacing: 0.5,
                          ...triageConfidenceColor(selected.triage.llmRefinement.confidence),
                        }}
                      >
                        {selected.triage.llmRefinement.confidence} confidence
                      </span>
                    )}
                  </div>
                </div>
                {selected.triage.llmRefinement.generatedAt && (
                  <div style={{ color: '#94a3b8', fontSize: 12 }}>
                    Generated {new Date(selected.triage.llmRefinement.generatedAt).toLocaleString()}
                  </div>
                )}
                {selected.triage.llmRefinement.summary && (
                  <div style={{ color: '#dbeafe', fontSize: 13 }}>{selected.triage.llmRefinement.summary}</div>
                )}
                {selected.triage.llmRefinement.status === 'pending' && (
                  <div style={{ color: '#93c5fd', fontSize: 12 }}>
                    Refinement is running in the background. The deterministic triage remains the source of truth until
                    this finishes.
                  </div>
                )}
                {selected.triage.llmRefinement.status === 'failed' && selected.triage.llmRefinement.error && (
                  <div style={{ color: '#fecaca', fontSize: 12 }}>{selected.triage.llmRefinement.error}</div>
                )}
                {selected.triage.llmRefinement.warnings.length > 0 && (
                  <div style={{ display: 'grid', gap: 6 }}>
                    {selected.triage.llmRefinement.warnings.map((warning) => (
                      <div
                        key={warning}
                        style={{
                          border: '1px solid #7c2d12',
                          borderRadius: 10,
                          padding: '8px 10px',
                          background: 'rgba(124, 45, 18, 0.14)',
                          color: '#fdba74',
                          fontSize: 12,
                        }}
                      >
                        {warning}
                      </div>
                    ))}
                  </div>
                )}
                {selected.triage.llmRefinement.status === 'complete' && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div
                        style={{
                          border: '1px solid #233047',
                          borderRadius: 10,
                          padding: '10px 12px',
                          background: 'rgba(2, 6, 23, 0.52)',
                          display: 'grid',
                          gap: 8,
                        }}
                      >
                        <div style={{ color: '#94a3b8', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                          Refined priority
                        </div>
                        <div
                          style={{
                            color: priorityColor(
                              selected.triage.llmRefinement.suggestedPriority ?? selected.triage.suggestedPriority,
                            ),
                            fontSize: 14,
                            fontWeight: 700,
                          }}
                        >
                          {selected.triage.llmRefinement.suggestedPriority ?? selected.triage.suggestedPriority}
                        </div>
                        {selected.triage.llmRefinement.suggestedPriority && (
                          <button
                            type="button"
                            disabled={busy || selected.priority === selected.triage.llmRefinement.suggestedPriority}
                            onClick={() =>
                              void handleApplySuggestedValue(
                                'priority',
                                selected.triage!.llmRefinement!.suggestedPriority,
                                'refined priority',
                                { triageSource: 'llm_refinement', triageSourceField: 'priority' },
                              )
                            }
                            style={{
                              padding: '7px 10px',
                              borderRadius: 8,
                              border: '1px solid #0f766e',
                              background:
                                selected.priority === selected.triage.llmRefinement.suggestedPriority
                                  ? '#111827'
                                  : 'rgba(15, 118, 110, 0.16)',
                              color:
                                selected.priority === selected.triage.llmRefinement.suggestedPriority
                                  ? '#6b7280'
                                  : '#99f6e4',
                              cursor:
                                busy || selected.priority === selected.triage.llmRefinement.suggestedPriority
                                  ? 'not-allowed'
                                  : 'pointer',
                            }}
                          >
                            {selected.priority === selected.triage.llmRefinement.suggestedPriority
                              ? 'Priority aligned'
                              : 'Use refinement'}
                          </button>
                        )}
                      </div>
                      <div
                        style={{
                          border: '1px solid #233047',
                          borderRadius: 10,
                          padding: '10px 12px',
                          background: 'rgba(2, 6, 23, 0.52)',
                          display: 'grid',
                          gap: 8,
                        }}
                      >
                        <div style={{ color: '#94a3b8', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                          Refined area
                        </div>
                        <div style={{ color: '#67e8f9', fontSize: 14, fontWeight: 700 }}>
                          {(
                            selected.triage.llmRefinement.suggestedImpactArea ?? selected.triage.suggestedImpactArea
                          ).replace('_', ' ')}
                        </div>
                        {selected.triage.llmRefinement.suggestedImpactArea && (
                          <button
                            type="button"
                            disabled={busy || selected.impactArea === selected.triage.llmRefinement.suggestedImpactArea}
                            onClick={() =>
                              void handleApplySuggestedValue(
                                'impactArea',
                                selected.triage!.llmRefinement!.suggestedImpactArea,
                                'refined impact area',
                                { triageSource: 'llm_refinement', triageSourceField: 'impactArea' },
                              )
                            }
                            style={{
                              padding: '7px 10px',
                              borderRadius: 8,
                              border: '1px solid #0f766e',
                              background:
                                selected.impactArea === selected.triage.llmRefinement.suggestedImpactArea
                                  ? '#111827'
                                  : 'rgba(15, 118, 110, 0.16)',
                              color:
                                selected.impactArea === selected.triage.llmRefinement.suggestedImpactArea
                                  ? '#6b7280'
                                  : '#99f6e4',
                              cursor:
                                busy || selected.impactArea === selected.triage.llmRefinement.suggestedImpactArea
                                  ? 'not-allowed'
                                  : 'pointer',
                            }}
                          >
                            {selected.impactArea === selected.triage.llmRefinement.suggestedImpactArea
                              ? 'Area aligned'
                              : 'Use refinement'}
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
                      <div style={{ display: 'grid', gap: 8 }}>
                        <div style={{ color: '#9ca3af', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                          Refined rationale and gaps
                        </div>
                        {selected.triage.llmRefinement.rationale.length > 0 ? (
                          selected.triage.llmRefinement.rationale.map((reason) => (
                            <div
                              key={reason}
                              style={{
                                border: '1px solid #233047',
                                borderRadius: 10,
                                padding: '8px 10px',
                                background: 'rgba(2, 6, 23, 0.52)',
                                color: '#dbeafe',
                                fontSize: 12,
                              }}
                            >
                              {reason}
                            </div>
                          ))
                        ) : (
                          <div style={{ color: '#94a3b8', fontSize: 12 }}>No additional rationale provided.</div>
                        )}
                        {selected.triage.llmRefinement.missingInformation.length > 0 && (
                          <div style={{ display: 'grid', gap: 6 }}>
                            {selected.triage.llmRefinement.missingInformation.map((item) => (
                              <div
                                key={item}
                                style={{
                                  border: '1px solid #3f3f46',
                                  borderRadius: 10,
                                  padding: '8px 10px',
                                  background: 'rgba(24, 24, 27, 0.84)',
                                  color: '#e5e7eb',
                                  fontSize: 12,
                                }}
                              >
                                {item}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'grid', gap: 8 }}>
                        <div style={{ color: '#9ca3af', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                          Themes and duplicates
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {selected.triage.llmRefinement.themes.length > 0 ? (
                            selected.triage.llmRefinement.themes.map((theme) => (
                              <span
                                key={theme}
                                style={{
                                  borderRadius: 999,
                                  border: '1px solid #0f766e',
                                  background: 'rgba(15, 118, 110, 0.18)',
                                  color: '#99f6e4',
                                  padding: '4px 9px',
                                  fontSize: 10,
                                }}
                              >
                                {theme}
                              </span>
                            ))
                          ) : (
                            <span style={{ color: '#94a3b8', fontSize: 12 }}>No additional themes detected.</span>
                          )}
                        </div>
                        <div style={{ display: 'grid', gap: 6 }}>
                          {selected.triage.llmRefinement.duplicateHints.length > 0 ? (
                            selected.triage.llmRefinement.duplicateHints.map((hint) => (
                              <div
                                key={hint.requestId}
                                style={{
                                  border: '1px solid #233047',
                                  borderRadius: 10,
                                  padding: '8px 10px',
                                  background: 'rgba(2, 6, 23, 0.52)',
                                  display: 'grid',
                                  gap: 4,
                                }}
                              >
                                <div style={{ color: '#f8fafc', fontSize: 12, fontWeight: 600 }}>{hint.title}</div>
                                <div style={{ color: '#67e8f9', fontSize: 11 }}>
                                  Match {(hint.score * 100).toFixed(0)}%
                                </div>
                                {hint.reasons.map((reason) => (
                                  <div key={reason} style={{ color: '#cbd5e1', fontSize: 11 }}>
                                    {reason}
                                  </div>
                                ))}
                              </div>
                            ))
                          ) : (
                            <span style={{ color: '#94a3b8', fontSize: 12 }}>No duplicate candidates suggested.</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
            <div
              style={{
                border: '1px solid #2f2f35',
                borderRadius: 12,
                padding: 12,
                background: 'rgba(18, 24, 39, 0.62)',
                display: 'grid',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                <div style={{ display: 'grid', gap: 4 }}>
                  <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 700 }}>Impact and duplicate handling</div>
                  <div style={{ color: '#94a3b8', fontSize: 12 }}>
                    Capture how broad this is, then roll it into a canonical request if it is a repeat ask.
                  </div>
                </div>
                {formatImpactSummary(selected) && (
                  <div style={{ color: '#93c5fd', fontSize: 12 }}>{formatImpactSummary(selected)}</div>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '0.7fr 1fr auto', gap: 8 }}>
                <input
                  style={inputStyle}
                  value={affectedUsersDraft}
                  onChange={(e) => setAffectedUsersDraft(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder="Affected users"
                />
                <input
                  style={inputStyle}
                  value={affectedScopeDraft}
                  onChange={(e) => setAffectedScopeDraft(e.target.value)}
                  placeholder="Affected team, account, or workflow"
                />
                <button
                  type="button"
                  onClick={() => setBlockingDraft((current) => !current)}
                  style={{
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: `1px solid ${blockingDraft ? '#991b1b' : '#334155'}`,
                    background: blockingDraft ? 'rgba(127, 29, 29, 0.26)' : '#111827',
                    color: blockingDraft ? '#fecaca' : '#cbd5e1',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {blockingDraft ? 'Blocking' : 'Not blocking'}
                </button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => void handleSaveImpact()}
                  disabled={busy}
                  style={{
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid #1d4ed8',
                    background: 'rgba(29, 78, 216, 0.16)',
                    color: '#bfdbfe',
                    cursor: busy ? 'not-allowed' : 'pointer',
                  }}
                >
                  Save impact
                </button>
              </div>

              {selectedCanonical && (
                <div
                  style={{
                    border: '1px solid #4b5563',
                    borderRadius: 10,
                    padding: '10px 12px',
                    background: 'rgba(24, 24, 27, 0.9)',
                    display: 'grid',
                    gap: 6,
                  }}
                >
                  <div style={{ color: '#fde68a', fontSize: 12, fontWeight: 700 }}>
                    This request is linked as a duplicate
                  </div>
                  <div style={{ color: '#e5e7eb', fontSize: 12 }}>{selectedCanonical.title}</div>
                  <div style={{ color: '#94a3b8', fontSize: 11 }}>
                    Canonical request has {selectedCanonical.duplicateCount ?? 0} duplicate
                    {(selectedCanonical.duplicateCount ?? 0) === 1 ? '' : 's'} and{' '}
                    {selectedCanonical.aggregateAffectedUsers ?? selectedCanonical.affectedUsers ?? 0} affected users.
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'start' }}>
                <div style={{ display: 'grid', gap: 8 }}>
                  <select
                    style={inputStyle}
                    value={duplicateCanonicalId}
                    onChange={(e) => setDuplicateCanonicalId(e.target.value)}
                  >
                    <option value="">No canonical request selected</option>
                    {duplicateCandidates.map((request) => (
                      <option key={request.id} value={request.id}>
                        {request.title}
                        {request.duplicateCount ? ` (${request.duplicateCount} duplicates)` : ''}
                      </option>
                    ))}
                  </select>
                  <div style={{ color: '#94a3b8', fontSize: 11 }}>
                    Pick the canonical request that should carry execution for this issue.
                  </div>
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => void handleSetDuplicate()}
                    disabled={busy}
                    style={{
                      padding: '7px 10px',
                      borderRadius: 8,
                      border: '1px solid #a16207',
                      background: 'rgba(161, 98, 7, 0.18)',
                      color: '#fcd34d',
                      cursor: busy ? 'not-allowed' : 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {duplicateCanonicalId ? 'Mark duplicate' : 'Clear duplicate'}
                  </button>
                </div>
              </div>
            </div>
            {(() => {
              const nextStatuses = VALID_TRANSITIONS[selected.status] ?? [];
              const showReopen = TERMINAL_REOPENABLE_STATUSES.has(selected.status) && nextStatuses.includes('triaged');
              const actionStatuses = showReopen ? nextStatuses.filter((entry) => entry !== 'triaged') : nextStatuses;
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {actionStatuses.length > 0 && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      {STATUS_FLOW.filter((entry) => actionStatuses.includes(entry)).map((nextStatus) => (
                        <button
                          key={nextStatus}
                          type="button"
                          disabled={busy || selected.status === nextStatus}
                          onClick={() => void handleTransition(nextStatus)}
                          style={{
                            padding: '6px 8px',
                            borderRadius: 4,
                            border: '1px solid #444',
                            background: selected.status === nextStatus ? '#2d2d2d' : '#202020',
                            color: selected.status === nextStatus ? '#fff' : '#bbb',
                            cursor: busy || selected.status === nextStatus ? 'not-allowed' : 'pointer',
                            fontSize: 11,
                            textTransform: 'capitalize',
                          }}
                        >
                          {nextStatus.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  )}
                  {showReopen && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                        Reopen
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          style={inputStyle}
                          value={reopenReason}
                          onChange={(e) => setReopenReason(e.target.value)}
                          placeholder="Reason for reopening"
                        />
                        <button
                          type="button"
                          disabled={busy || !reopenReason.trim()}
                          onClick={() => void handleTransition('triaged', reopenReason)}
                          style={{
                            padding: '7px 10px',
                            borderRadius: 4,
                            border: '1px solid #444',
                            background: '#7c3aed',
                            color: '#fff',
                            fontSize: 12,
                            cursor: busy || !reopenReason.trim() ? 'not-allowed' : 'pointer',
                            opacity: busy || !reopenReason.trim() ? 0.5 : 1,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Reopen
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {error && <div style={{ color: '#f87171', fontSize: 12 }}>{error}</div>}

            <div>
              <h4 style={{ margin: '0 0 6px', fontSize: 12, color: '#9ca3af', textTransform: 'uppercase' }}>
                Request timeline
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {timeline.length === 0 && <div style={{ color: '#777', fontSize: 12 }}>No timeline events yet.</div>}
                {timeline.map((event) => (
                  <div key={event.id} style={{ border: '1px solid #333', borderRadius: 6, padding: '7px 9px' }}>
                    <div style={{ fontSize: 11, color: '#a3a3a3' }}>
                      {event.eventType} • {event.actor} • {new Date(event.createdAt).toLocaleString()}
                    </div>
                    <pre style={{ margin: '4px 0 0', color: '#d1d5db', whiteSpace: 'pre-wrap', fontSize: 11 }}>
                      {JSON.stringify(event.payload, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 style={{ margin: '0 0 6px', fontSize: 12, color: '#9ca3af', textTransform: 'uppercase' }}>
                Evidence
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {attachments.length === 0 && (
                  <div style={{ color: '#777', fontSize: 12 }}>No screenshots or files yet.</div>
                )}
                {attachments.map((attachment) => (
                  <div
                    key={attachment.id}
                    data-testid={`request-attachment-${attachment.analysisStatus}`}
                    style={{
                      border: '1px solid #333',
                      borderRadius: 10,
                      padding: 10,
                      background: 'rgba(15, 23, 42, 0.34)',
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', gap: 10 }}>
                      {attachment.kind === 'screenshot' ? (
                        <img
                          src={attachment.url}
                          alt={attachment.filename}
                          style={{
                            width: 92,
                            height: 72,
                            objectFit: 'cover',
                            borderRadius: 8,
                            border: '1px solid #334155',
                            background: '#020617',
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 92,
                            height: 72,
                            borderRadius: 8,
                            border: '1px solid #334155',
                            display: 'grid',
                            placeItems: 'center',
                            color: '#94a3b8',
                            fontSize: 12,
                          }}
                        >
                          File
                        </div>
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <div style={{ color: '#f8fafc', fontSize: 13, fontWeight: 600 }}>{attachment.filename}</div>
                          {attachmentAnalysisLabel(attachment.analysisStatus) && (
                            <span
                              style={{
                                fontSize: 10,
                                textTransform: 'uppercase',
                                letterSpacing: 0.6,
                                color: '#f8fafc',
                                background: attachmentAnalysisColor(attachment.analysisStatus),
                                borderRadius: 999,
                                padding: '3px 7px',
                              }}
                            >
                              {attachmentAnalysisLabel(attachment.analysisStatus)}
                            </span>
                          )}
                          {attachment.analysis?.mode && attachmentModeLabel(attachment.analysis.mode) && (
                            <span
                              style={{
                                fontSize: 10,
                                textTransform: 'uppercase',
                                letterSpacing: 0.6,
                                color: '#e2e8f0',
                                background: attachmentModeColor(attachment.analysis.mode),
                                borderRadius: 999,
                                padding: '3px 7px',
                              }}
                            >
                              {attachmentModeLabel(attachment.analysis.mode)}
                            </span>
                          )}
                          {attachment.analysisCached && (
                            <span
                              style={{
                                fontSize: 10,
                                textTransform: 'uppercase',
                                letterSpacing: 0.6,
                                color: '#d1fae5',
                                background: '#065f46',
                                borderRadius: 999,
                                padding: '3px 7px',
                              }}
                            >
                              Cached analysis
                            </span>
                          )}
                        </div>
                        <div style={{ color: '#94a3b8', fontSize: 11, marginTop: 3 }}>
                          {attachment.kind} • {formatAttachmentSize(attachment.sizeBytes)} •{' '}
                          {new Date(attachment.createdAt).toLocaleString()}
                        </div>
                        {attachment.analysisStatus === 'pending' && (
                          <div style={{ color: '#fbbf24', fontSize: 12, marginTop: 8 }}>
                            Screenshot analysis will run in the background after upload.
                          </div>
                        )}
                        {attachment.analysisStatus === 'processing' && (
                          <div style={{ color: '#93c5fd', fontSize: 12, marginTop: 8 }}>
                            Winston is parsing the screenshot now. This pane refreshes automatically.
                          </div>
                        )}
                        {attachment.analysisStatus === 'failed' && (
                          <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 8 }}>
                            {attachment.analysisError || 'Screenshot analysis failed.'}
                          </div>
                        )}
                        {attachment.analysis?.summary && (
                          <div style={{ color: '#dbeafe', fontSize: 12, marginTop: 8 }}>
                            {attachment.analysis.summary}
                          </div>
                        )}
                        {attachment.analysis?.mode === 'ocr_summary' && (
                          <div style={{ color: '#c4b5fd', fontSize: 11, marginTop: 6 }}>
                            Direct image parsing was unavailable. This summary was derived from OCR text.
                          </div>
                        )}
                        {attachment.analysis?.mode === 'ocr_text_only' && (
                          <div style={{ color: '#fdba74', fontSize: 11, marginTop: 6 }}>
                            OCR text was extracted, but no higher-confidence screenshot summary was available.
                          </div>
                        )}
                        {attachment.analysis?.observations && attachment.analysis.observations.length > 0 && (
                          <div style={{ color: '#93c5fd', fontSize: 11, marginTop: 6 }}>
                            {attachment.analysis.observations.join(' • ')}
                          </div>
                        )}
                        {attachment.analysis?.extractedText && (
                          <pre
                            style={{
                              margin: '8px 0 0',
                              fontSize: 11,
                              color: '#cbd5e1',
                              whiteSpace: 'pre-wrap',
                              background: '#0f172a',
                              border: '1px solid #233047',
                              borderRadius: 8,
                              padding: 8,
                            }}
                          >
                            {attachment.analysis.extractedText}
                          </pre>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 style={{ margin: '0 0 6px', fontSize: 12, color: '#9ca3af', textTransform: 'uppercase' }}>
                Linked work
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {links.length === 0 && <div style={{ color: '#777', fontSize: 12 }}>No links yet.</div>}
                {links.map((link) => (
                  <div key={link.id} style={{ border: '1px solid #333', borderRadius: 6, padding: '7px 9px' }}>
                    <div style={{ fontSize: 11, color: '#a3a3a3' }}>
                      {link.linkType === 'pr' ? 'PR' : link.linkType.charAt(0).toUpperCase() + link.linkType.slice(1)} •{' '}
                      {new Date(link.createdAt).toLocaleString()}
                    </div>
                    <div style={{ fontSize: 12, color: '#ddd', marginTop: 4 }}>{link.externalId}</div>
                    {link.url && (
                      <a href={link.url} style={{ color: '#60a5fa', fontSize: 11 }} target="_blank" rel="noreferrer">
                        {link.url}
                      </a>
                    )}
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: '0.8fr 1fr 1fr auto', gap: 6 }}>
                <select
                  style={inputStyle}
                  value={linkType}
                  onChange={(e) => setLinkType(e.target.value as RequestLinkType)}
                >
                  <option value="session">Session</option>
                  <option value="proposal">Proposal</option>
                  <option value="campaign">Campaign</option>
                  <option value="pr">PR</option>
                  <option value="commit">Commit</option>
                  <option value="doc">Doc</option>
                </select>
                <input
                  style={inputStyle}
                  value={linkExternalId}
                  onChange={(e) => setLinkExternalId(e.target.value)}
                  placeholder="External ID"
                />
                <input
                  style={inputStyle}
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="URL (optional)"
                />
                <button
                  type="button"
                  onClick={() => void handleAddLink()}
                  disabled={busy || !linkExternalId.trim()}
                  style={{
                    padding: '7px 10px',
                    borderRadius: 4,
                    border: '1px solid #444',
                    background: '#0f766e',
                    color: '#fff',
                    fontSize: 12,
                    cursor: busy || !linkExternalId.trim() ? 'not-allowed' : 'pointer',
                    opacity: busy || !linkExternalId.trim() ? 0.5 : 1,
                  }}
                >
                  Link
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gap: 10 }}>
              <h4 style={{ margin: 0, fontSize: 12, color: '#9ca3af', textTransform: 'uppercase' }}>
                Updates and notes
              </h4>

              <div
                style={{
                  border: '1px solid #1e3a8a',
                  borderRadius: 10,
                  padding: 10,
                  background: 'rgba(30, 58, 138, 0.12)',
                  display: 'grid',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <div>
                    <div style={{ color: '#dbeafe', fontSize: 12, fontWeight: 600 }}>Reporter updates</div>
                    <div style={{ color: '#93c5fd', fontSize: 11 }}>
                      Reporter-visible progress, replies, and closure confirmations.
                    </div>
                  </div>
                  <div style={{ color: '#93c5fd', fontSize: 11 }}>{publicComments.length} item(s)</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {publicComments.length === 0 && (
                    <div style={{ color: '#93c5fd', fontSize: 12 }}>No reporter-visible updates yet.</div>
                  )}
                  {publicComments.map((comment) => (
                    <div key={comment.id} style={{ border: '1px solid #1d4ed8', borderRadius: 8, padding: '8px 10px' }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 11, color: '#bfdbfe' }}>
                          {comment.author} • {new Date(comment.createdAt).toLocaleString()}
                        </div>
                        <span
                          style={{
                            fontSize: 10,
                            textTransform: 'uppercase',
                            letterSpacing: 0.5,
                            borderRadius: 999,
                            padding: '3px 7px',
                            ...commentKindColor(comment),
                          }}
                        >
                          {commentKindLabel(comment)}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: '#eff6ff', marginTop: 5 }}>{comment.body}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div
                style={{
                  border: '1px solid #333',
                  borderRadius: 10,
                  padding: 10,
                  background: 'rgba(15, 23, 42, 0.28)',
                  display: 'grid',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <div>
                    <div style={{ color: '#e5e7eb', fontSize: 12, fontWeight: 600 }}>Internal notes</div>
                    <div style={{ color: '#94a3b8', fontSize: 11 }}>
                      Operator-only context that should not be used as reporter-facing status.
                    </div>
                  </div>
                  <div style={{ color: '#94a3b8', fontSize: 11 }}>{internalComments.length} item(s)</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {internalComments.length === 0 && (
                    <div style={{ color: '#94a3b8', fontSize: 12 }}>No internal notes yet.</div>
                  )}
                  {internalComments.map((comment) => (
                    <div key={comment.id} style={{ border: '1px solid #333', borderRadius: 8, padding: '8px 10px' }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 11, color: '#a3a3a3' }}>
                          {comment.author} • {new Date(comment.createdAt).toLocaleString()}
                        </div>
                        <span
                          style={{
                            fontSize: 10,
                            textTransform: 'uppercase',
                            letterSpacing: 0.5,
                            borderRadius: 999,
                            padding: '3px 7px',
                            ...commentKindColor(comment),
                          }}
                        >
                          {commentKindLabel(comment)}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: '#ddd', marginTop: 5 }}>{comment.body}</div>
                    </div>
                  ))}
                </div>
              </div>

              {(selected.status === 'done' || selected.status === 'rejected') && (
                <div
                  style={{
                    border: '1px solid #14532d',
                    borderRadius: 10,
                    padding: 10,
                    background: 'rgba(20, 83, 45, 0.16)',
                    display: 'grid',
                    gap: 8,
                  }}
                >
                  <div style={{ color: '#dcfce7', fontSize: 12, fontWeight: 600 }}>Closure check</div>
                  <div style={{ color: '#bbf7d0', fontSize: 11 }}>
                    Capture whether the reporter considers this resolved. Partial and failed confirmations reopen the
                    request for triage without losing the prior closure record.
                  </div>
                  <input
                    style={inputStyle}
                    value={closureFeedbackBody}
                    onChange={(e) => setClosureFeedbackBody(e.target.value)}
                    placeholder="Optional reporter-visible closure note"
                  />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleClosureFeedback('solved')}
                      style={{
                        padding: '7px 10px',
                        borderRadius: 999,
                        border: '1px solid #14532d',
                        background: '#14532d',
                        color: '#dcfce7',
                        cursor: busy ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Solved
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleClosureFeedback('partially_solved')}
                      style={{
                        padding: '7px 10px',
                        borderRadius: 999,
                        border: '1px solid #9a3412',
                        background: 'rgba(154, 52, 18, 0.2)',
                        color: '#fdba74',
                        cursor: busy ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Partially solved
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleClosureFeedback('not_solved')}
                      style={{
                        padding: '7px 10px',
                        borderRadius: 999,
                        border: '1px solid #991b1b',
                        background: 'rgba(153, 27, 27, 0.22)',
                        color: '#fecaca',
                        cursor: busy ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Not solved
                    </button>
                  </div>
                </div>
              )}

              <div style={{ marginTop: 2, display: 'grid', gap: 6 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                  <select
                    style={inputStyle}
                    value={commentVisibility}
                    onChange={(e) => setCommentVisibility(e.target.value as RequestCommentVisibility)}
                  >
                    <option value="internal">Internal note</option>
                    <option value="public">Reporter update</option>
                  </select>
                  <select
                    style={inputStyle}
                    value={nextActionOwner}
                    onChange={(e) => setNextActionOwner(e.target.value as 'unchanged' | RequestNextActionOwner)}
                  >
                    <option value="unchanged">Leave follow-up unchanged</option>
                    <option value="reporter">Request reporter reply</option>
                    <option value="team">Needs team follow-up</option>
                    <option value="none">Clear follow-up</option>
                  </select>
                  <input
                    style={inputStyle}
                    value={nextActionLabelDraft}
                    onChange={(e) => setNextActionLabelDraft(e.target.value)}
                    placeholder="Optional follow-up note"
                    disabled={nextActionOwner === 'unchanged' || nextActionOwner === 'none'}
                  />
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    style={inputStyle}
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder={
                      commentVisibility === 'public' ? 'Add a reporter-visible status update' : 'Add an internal note'
                    }
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddComment()}
                    disabled={busy || !commentBody.trim()}
                    style={{
                      padding: '7px 10px',
                      borderRadius: 4,
                      border: '1px solid #444',
                      background: commentVisibility === 'public' ? '#1d4ed8' : '#475569',
                      color: '#fff',
                      fontSize: 12,
                      cursor: busy || !commentBody.trim() ? 'not-allowed' : 'pointer',
                      opacity: busy || !commentBody.trim() ? 0.5 : 1,
                    }}
                  >
                    {commentVisibility === 'public' ? 'Post update' : 'Add note'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </aside>
    </section>
  );
}
