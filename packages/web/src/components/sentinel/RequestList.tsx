import { useMemo, useState } from 'react';
import type { ProjectInfo, RequestInfo, RequestPriority, RequestStatus, RequestType } from './types.js';

interface RequestListProps {
  projects: ProjectInfo[];
  requests: RequestInfo[];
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

export default function RequestList({ projects, requests }: RequestListProps) {
  const [projectId, setProjectId] = useState('all');
  const [type, setType] = useState<'all' | RequestType>('all');
  const [status, setStatus] = useState<'all' | RequestStatus>('all');
  const [priority, setPriority] = useState<'all' | RequestPriority>('all');
  const [q, setQ] = useState('');

  const projectMap = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return requests.filter((request) => {
      if (projectId !== 'all' && request.projectId !== projectId) return false;
      if (type !== 'all' && request.type !== type) return false;
      if (status !== 'all' && request.status !== status) return false;
      if (priority !== 'all' && request.priority !== priority) return false;
      if (query) {
        const haystack = `${request.title}\n${request.description}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [projectId, type, status, priority, q, requests]);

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

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr 1fr 2fr', gap: 8 }}>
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
        <select style={inputStyle} value={status} onChange={(e) => setStatus(e.target.value as 'all' | RequestStatus)}>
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
          placeholder="Search title or description"
        />
      </div>

      <div style={{ border: '1px solid #333', borderRadius: 8, overflow: 'hidden' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.6fr 1fr 0.7fr 0.7fr 0.9fr 1fr',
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
          <div
            key={request.id}
            style={{
              display: 'grid',
              gridTemplateColumns: '1.6fr 1fr 0.7fr 0.7fr 0.9fr 1fr',
              gap: 8,
              padding: '10px 12px',
              borderBottom: '1px solid #2a2a2a',
              fontSize: 12,
              alignItems: 'center',
            }}
          >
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
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {request.description || 'No description'}
              </div>
            </div>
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
            <div style={{ color: '#999' }}>{new Date(request.updatedAt).toLocaleString()}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
