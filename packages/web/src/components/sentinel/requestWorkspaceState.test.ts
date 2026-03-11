import { describe, expect, it } from 'vitest';
import type { ProjectInfo, RequestInfo } from './types.js';
import {
  buildRequestWorkspaceHref,
  buildRequestWorkspaceSearch,
  readRequestWorkspaceState,
  sanitizeRequestWorkspaceState,
} from './requestWorkspaceState.js';

const projects: ProjectInfo[] = [
  { id: 'p1', name: 'Winston', path: '/Users/mark/sentinel/winston', createdAt: '2026-03-08T00:00:00.000Z' },
];

const requests: RequestInfo[] = [
  {
    id: 'r1',
    projectId: 'p1',
    type: 'feature',
    title: 'Improve terminal split UX',
    description: 'Add resize handles and quick presets',
    status: 'new',
    priority: 'high',
    impactArea: 'terminal',
    reporter: 'user',
    createdAt: '2026-03-08T01:00:00.000Z',
    updatedAt: '2026-03-08T01:00:00.000Z',
  },
];

describe('requestWorkspaceState', () => {
  it('reads and validates URL state safely', () => {
    const parsed = readRequestWorkspaceState(
      '?requestsProject=p2&requestsLayout=board&requestsView=aging_triage&requestsStatus=nope&requestsId=r2',
    );
    const sanitized = sanitizeRequestWorkspaceState(parsed, projects, requests);

    expect(sanitized.projectId).toBe('all');
    expect(sanitized.layoutMode).toBe('board');
    expect(sanitized.savedView).toBe('aging_triage');
    expect(sanitized.status).toBe('all');
    expect(sanitized.selectedId).toBeNull();
  });

  it('serializes non-default workspace state while preserving unrelated params', () => {
    const search = buildRequestWorkspaceSearch('?token=abc123&x=1', {
      projectId: 'p1',
      type: 'bug',
      status: 'blocked',
      priority: 'critical',
      query: 'clipboard',
      savedView: 'blocked_too_long',
      layoutMode: 'board',
      selectedId: 'r1',
    });

    expect(search).toBe(
      '?token=abc123&x=1&requestsProject=p1&requestsType=bug&requestsStatus=blocked&requestsPriority=critical&requestsQ=clipboard&requestsView=blocked_too_long&requestsLayout=board&requestsId=r1',
    );
  });

  it('builds a shareable href and omits default state', () => {
    const href = buildRequestWorkspaceHref('http://localhost:3000/sentinel?x=1', {
      projectId: 'all',
      type: 'all',
      status: 'all',
      priority: 'all',
      query: '',
      savedView: 'all',
      layoutMode: 'list',
      selectedId: null,
    });

    expect(href).toBe('http://localhost:3000/sentinel?x=1');
  });
});
