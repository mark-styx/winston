import type { ProjectInfo, RequestInfo, RequestPriority, RequestStatus, RequestType } from './types.js';
import type { RequestLayoutMode, RequestSavedView } from './requestViews.js';

export interface RequestWorkspaceUrlState {
  projectId: string;
  type: 'all' | RequestType;
  status: 'all' | RequestStatus;
  priority: 'all' | RequestPriority;
  query: string;
  savedView: RequestSavedView;
  layoutMode: RequestLayoutMode;
  selectedId: string | null;
}

const REQUEST_SAVED_VIEWS: RequestSavedView[] = [
  'all',
  'needs_triage',
  'waiting_on_reply',
  'aging_triage',
  'blocked_too_long',
  'high_risk',
  'recently_shipped',
];
const REQUEST_LAYOUT_MODES: RequestLayoutMode[] = ['list', 'board'];
const REQUEST_TYPES: Array<'all' | RequestType> = ['all', 'feature', 'feedback', 'bug'];
const REQUEST_STATUSES: Array<'all' | RequestStatus> = [
  'all',
  'new',
  'triaged',
  'planned',
  'in_progress',
  'blocked',
  'done',
  'rejected',
];
const REQUEST_PRIORITIES: Array<'all' | RequestPriority> = ['all', 'critical', 'high', 'medium', 'low'];

export const DEFAULT_REQUEST_WORKSPACE_STATE: RequestWorkspaceUrlState = {
  projectId: 'all',
  type: 'all',
  status: 'all',
  priority: 'all',
  query: '',
  savedView: 'all',
  layoutMode: 'list',
  selectedId: null,
};

function readEnumValue<T extends string>(value: string | null, options: readonly T[], fallback: T): T {
  if (value && options.includes(value as T)) return value as T;
  return fallback;
}

export function readRequestWorkspaceState(search: string): RequestWorkspaceUrlState {
  const params = new URLSearchParams(search);
  return {
    projectId: params.get('requestsProject') || DEFAULT_REQUEST_WORKSPACE_STATE.projectId,
    type: readEnumValue(params.get('requestsType'), REQUEST_TYPES, DEFAULT_REQUEST_WORKSPACE_STATE.type),
    status: readEnumValue(params.get('requestsStatus'), REQUEST_STATUSES, DEFAULT_REQUEST_WORKSPACE_STATE.status),
    priority: readEnumValue(
      params.get('requestsPriority'),
      REQUEST_PRIORITIES,
      DEFAULT_REQUEST_WORKSPACE_STATE.priority,
    ),
    query: params.get('requestsQ')?.trim() || DEFAULT_REQUEST_WORKSPACE_STATE.query,
    savedView: readEnumValue(
      params.get('requestsView'),
      REQUEST_SAVED_VIEWS,
      DEFAULT_REQUEST_WORKSPACE_STATE.savedView,
    ),
    layoutMode: readEnumValue(
      params.get('requestsLayout'),
      REQUEST_LAYOUT_MODES,
      DEFAULT_REQUEST_WORKSPACE_STATE.layoutMode,
    ),
    selectedId: params.get('requestsId')?.trim() || null,
  };
}

export function sanitizeRequestWorkspaceState(
  state: RequestWorkspaceUrlState,
  projects: ProjectInfo[],
  requests: RequestInfo[],
): RequestWorkspaceUrlState {
  const projectId =
    state.projectId === 'all' || projects.some((project) => project.id === state.projectId) ? state.projectId : 'all';
  const selectedId =
    state.selectedId && requests.some((request) => request.id === state.selectedId) ? state.selectedId : null;
  return {
    ...state,
    projectId,
    selectedId,
    query: state.query.trim(),
  };
}

export function buildRequestWorkspaceSearch(currentSearch: string, state: RequestWorkspaceUrlState): string {
  const params = new URLSearchParams(currentSearch);
  const setOrDelete = (key: string, value: string | null, defaultValue?: string | null) => {
    if (!value || value === defaultValue) {
      params.delete(key);
      return;
    }
    params.set(key, value);
  };

  setOrDelete('requestsProject', state.projectId, DEFAULT_REQUEST_WORKSPACE_STATE.projectId);
  setOrDelete('requestsType', state.type, DEFAULT_REQUEST_WORKSPACE_STATE.type);
  setOrDelete('requestsStatus', state.status, DEFAULT_REQUEST_WORKSPACE_STATE.status);
  setOrDelete('requestsPriority', state.priority, DEFAULT_REQUEST_WORKSPACE_STATE.priority);
  setOrDelete('requestsQ', state.query.trim(), DEFAULT_REQUEST_WORKSPACE_STATE.query);
  setOrDelete('requestsView', state.savedView, DEFAULT_REQUEST_WORKSPACE_STATE.savedView);
  setOrDelete('requestsLayout', state.layoutMode, DEFAULT_REQUEST_WORKSPACE_STATE.layoutMode);
  setOrDelete('requestsId', state.selectedId, null);

  const nextSearch = params.toString();
  return nextSearch ? `?${nextSearch}` : '';
}

export function buildRequestWorkspaceHref(href: string, state: RequestWorkspaceUrlState): string {
  const url = new URL(href);
  url.search = buildRequestWorkspaceSearch(url.search, state);
  return url.toString();
}
