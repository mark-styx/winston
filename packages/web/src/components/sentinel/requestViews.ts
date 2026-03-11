import type { RequestInfo, RequestPriority, RequestStatus, RequestType } from './types.js';

export type RequestSavedView =
  | 'all'
  | 'needs_triage'
  | 'waiting_on_reply'
  | 'aging_triage'
  | 'blocked_too_long'
  | 'high_risk'
  | 'recently_shipped';
export type RequestLayoutMode = 'list' | 'board';

export interface RequestFilterState {
  projectId: string;
  type: 'all' | RequestType;
  status: 'all' | RequestStatus;
  priority: 'all' | RequestPriority;
  query: string;
  savedView: RequestSavedView;
}

export interface RequestBoardColumn {
  status: RequestStatus;
  title: string;
  requests: RequestInfo[];
}

const RECENTLY_SHIPPED_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

const STATUS_LABELS: Record<RequestStatus, string> = {
  new: 'New',
  triaged: 'Triaged',
  planned: 'Planned',
  in_progress: 'In Progress',
  blocked: 'Blocked',
  done: 'Done',
  rejected: 'Rejected',
};

const BOARD_ORDER: RequestStatus[] = ['new', 'triaged', 'planned', 'in_progress', 'blocked', 'done', 'rejected'];

function hasRiskFlag(request: RequestInfo, code: string): boolean {
  return request.triage?.riskFlags.some((risk) => risk.code === code) ?? false;
}

function hasSeverity(request: RequestInfo, severity: 'info' | 'warning' | 'danger'): boolean {
  return request.triage?.riskFlags.some((risk) => risk.severity === severity) ?? false;
}

export function matchesSavedView(request: RequestInfo, savedView: RequestSavedView, now = Date.now()): boolean {
  switch (savedView) {
    case 'needs_triage':
      return request.status === 'new';
    case 'waiting_on_reply':
      return hasRiskFlag(request, 'waiting_on_reporter') || request.nextActionOwner === 'reporter';
    case 'aging_triage':
      return hasRiskFlag(request, 'awaiting_first_triage') || hasRiskFlag(request, 'triage_aging');
    case 'blocked_too_long':
      return hasRiskFlag(request, 'blocked_stale');
    case 'high_risk':
      return hasSeverity(request, 'danger');
    case 'recently_shipped':
      return request.status === 'done' && now - Date.parse(request.updatedAt) <= RECENTLY_SHIPPED_WINDOW_MS;
    default:
      return true;
  }
}

export function getFilteredRequests(
  requests: RequestInfo[],
  filters: RequestFilterState,
  now = Date.now(),
): RequestInfo[] {
  const query = filters.query.trim().toLowerCase();
  return requests
    .filter((request) => {
      if (!matchesSavedView(request, filters.savedView, now)) return false;
      if (filters.projectId !== 'all' && request.projectId !== filters.projectId) return false;
      if (filters.type !== 'all' && request.type !== filters.type) return false;
      if (filters.status !== 'all' && request.status !== filters.status) return false;
      if (filters.priority !== 'all' && request.priority !== filters.priority) return false;
      if (!query) return true;
      const haystack =
        `${request.title}\n${request.description}\n${request.reporter}\n${request.affectedScope ?? ''}`.toLowerCase();
      return haystack.includes(query);
    })
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

export function buildBoardColumns(requests: RequestInfo[]): RequestBoardColumn[] {
  return BOARD_ORDER.map((status) => ({
    status,
    title: STATUS_LABELS[status],
    requests: requests.filter((request) => request.status === status),
  })).filter((column) => column.requests.length > 0);
}
