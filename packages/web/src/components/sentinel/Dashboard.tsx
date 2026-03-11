import { useState, useCallback, useEffect } from 'react';
import { useSentinel } from './useSentinel';
import NodeCard from './NodeCard';
import JobQueue from './JobQueue';
import CostTracker from './CostTracker';
import FeatureForm from './FeatureForm';
import ProposalList from './ProposalList';
import SessionList from './SessionList';
import MetricsCharts from './MetricsCharts';
import CampaignList from './CampaignList';
import CampaignWizard from './CampaignWizard';
import ElectionStatus from './ElectionStatus';
import RequestList from './RequestList';
import ActiveCampaignStrip from './ActiveCampaignStrip';
import type { CampaignSavedView } from './campaigns';
import type { RequestDigestInfo, RequestNotificationInfo } from './types';
import { DEFAULT_REQUEST_WORKSPACE_STATE, buildRequestWorkspaceSearch } from './requestWorkspaceState';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

function requestNotificationColor(kind: RequestNotificationInfo['kind']): string {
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

export default function Dashboard() {
  const {
    cluster,
    nodes,
    jobs,
    sessions,
    proposals,
    campaigns,
    projects,
    requests,
    metrics,
    election,
    alerts,
    sessionEvents,
    requestEvents,
    loading,
    error,
    gatewayOnline,
    refresh,
  } = useSentinel();
  const [showFeatureForm, setShowFeatureForm] = useState(false);
  const [showCampaignWizard, setShowCampaignWizard] = useState(false);
  const [campaignSavedView, setCampaignSavedView] = useState<CampaignSavedView>('all');
  const [focusedSessionId, setFocusedSessionId] = useState<string | null>(null);
  const [requestNotifications, setRequestNotifications] = useState<RequestNotificationInfo[]>([]);
  const [requestNotificationFilter, setRequestNotificationFilter] = useState<'unread' | 'all'>('unread');
  const [requestNotificationsBusy, setRequestNotificationsBusy] = useState(false);
  const [requestDigest, setRequestDigest] = useState<RequestDigestInfo | null>(null);
  const [activeTab, setActiveTab] = useState<
    'overview' | 'jobs' | 'sessions' | 'proposals' | 'campaigns' | 'requests' | 'metrics'
  >('overview');

  const handleCancelJob = useCallback(async (jobId: string) => {
    try {
      await fetch(`/api/sentinel/jobs/${jobId}/cancel`, { method: 'POST' });
    } catch {
      // Silently fail — real-time update will reflect state
    }
  }, []);

  const handleCancelSession = useCallback(async (sessionId: string) => {
    try {
      await fetch(`/api/sentinel/sessions/${sessionId}/cancel`, { method: 'POST' });
    } catch {
      // Real-time update will reflect state
    }
  }, []);

  const handleNodeAction = useCallback(
    async (nodeId: string, action: 'drain' | 'kick') => {
      try {
        await fetch(`/api/sentinel/nodes/${nodeId}/${action}`, { method: 'POST' });
        refresh();
      } catch {
        // Real-time update will reflect state
      }
    },
    [refresh],
  );

  const handleReviewProposal = useCallback(async (proposalId: string, action: 'approve' | 'reject', notes: string) => {
    try {
      await fetch(`/api/sentinel/proposals/${proposalId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, notes }),
      });
    } catch {
      // Silently fail
    }
  }, []);

  const refreshRequestNotifications = useCallback(async () => {
    setRequestNotificationsBusy(true);
    try {
      const res = await fetch('/api/sentinel/notifications');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setRequestNotifications((await res.json()) as RequestNotificationInfo[]);
    } catch {
      // Keep dashboard usable even when notification fetch fails.
    } finally {
      setRequestNotificationsBusy(false);
    }
  }, []);

  const refreshRequestDigest = useCallback(async () => {
    try {
      const res = await fetch('/api/sentinel/digest');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setRequestDigest((await res.json()) as RequestDigestInfo);
    } catch {
      // Keep dashboard usable even when digest fetch fails.
    }
  }, []);

  const handleRefreshDashboard = useCallback(() => {
    refresh();
    void refreshRequestNotifications();
    void refreshRequestDigest();
  }, [refresh, refreshRequestDigest, refreshRequestNotifications]);

  const openCampaignsView = useCallback((view: CampaignSavedView) => {
    setCampaignSavedView(view);
    setActiveTab('campaigns');
  }, []);

  const openSessionView = useCallback((sessionId?: string) => {
    setFocusedSessionId(sessionId ?? null);
    setActiveTab('sessions');
  }, []);

  const markRequestNotificationsRead = useCallback(
    async (input: { ids?: string[]; all?: boolean }) => {
      await fetch('/api/sentinel/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      await refreshRequestNotifications();
    },
    [refreshRequestNotifications],
  );

  const openRequestView = useCallback(
    async (input: { projectId: string; requestId: string; notificationId?: string; readAt?: string }) => {
      if (typeof window !== 'undefined') {
        const nextSearch = buildRequestWorkspaceSearch(window.location.search, {
          ...DEFAULT_REQUEST_WORKSPACE_STATE,
          projectId: input.projectId,
          selectedId: input.requestId,
        });
        const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
        if (activeTab === 'requests') {
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
      }
      setActiveTab('requests');
      if (input.notificationId && !input.readAt) {
        await markRequestNotificationsRead({ ids: [input.notificationId] });
      }
    },
    [activeTab, markRequestNotificationsRead],
  );

  useEffect(() => {
    void refreshRequestNotifications();
    void refreshRequestDigest();
  }, [refreshRequestDigest, refreshRequestNotifications]);

  useEffect(() => {
    if (requestEvents.length === 0) return;
    void refreshRequestNotifications();
    void refreshRequestDigest();
  }, [requestEvents.length, refreshRequestDigest, refreshRequestNotifications]);

  if (loading && !cluster) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#888' }}>
        Loading Sentinel dashboard...
      </div>
    );
  }

  const totalCost = sessions.reduce((sum, s) => sum + s.cost, 0);
  const activeSessions = sessions.filter((s) => s.status === 'active').length;
  const unreadRequestNotifications = requestNotifications.filter((entry) => !entry.readAt).length;
  const visibleRequestNotifications = (
    requestNotificationFilter === 'unread'
      ? requestNotifications.filter((entry) => !entry.readAt)
      : requestNotifications
  ).slice(0, 5);
  const projectNameById = new Map(projects.map((project) => [project.id, project.name]));

  const tabStyle = (tab: string): React.CSSProperties => ({
    padding: '6px 14px',
    background: activeTab === tab ? '#333' : 'transparent',
    border: '1px solid',
    borderColor: activeTab === tab ? '#555' : 'transparent',
    color: activeTab === tab ? '#e5e5e5' : '#888',
    borderRadius: 4,
    cursor: 'pointer',
    fontSize: 12,
  });

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: '#161616',
        color: '#e5e5e5',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <header
        style={{
          padding: '12px 16px',
          borderBottom: '1px solid #333',
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          flexShrink: 0,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Sentinel</h2>

        {!gatewayOnline && (
          <span
            style={{
              fontSize: 11,
              color: '#f59e0b',
              background: '#2a1f00',
              border: '1px solid #5a3e00',
              borderRadius: 4,
              padding: '2px 8px',
            }}
          >
            gateway offline
          </span>
        )}
        {error && (
          <span
            style={{
              fontSize: 11,
              color: '#f87171',
              background: '#2a0000',
              border: '1px solid #5a0000',
              borderRadius: 4,
              padding: '2px 8px',
            }}
          >
            {error}
          </span>
        )}

        {cluster && (
          <div style={{ display: 'flex', gap: 16, fontSize: 12, color: '#aaa' }}>
            <span>
              <strong style={{ color: '#22c55e' }}>{cluster.onlineCount}</strong> nodes online
            </span>
            <span>
              VRAM: {formatBytes(cluster.availableVram)} / {formatBytes(cluster.totalVram)}
            </span>
            <span>
              Strategy: <strong style={{ color: '#60a5fa' }}>{cluster.strategy}</strong>
            </span>
            <span>
              Jobs: <strong>{cluster.totalJobs}</strong>
            </span>
            {alerts.length > 0 && (
              <span>
                <strong style={{ color: '#ef4444' }}>{alerts.length}</strong> alert
                {alerts.length !== 1 ? 's' : ''}
              </span>
            )}
          </div>
        )}

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button
            onClick={() => setShowFeatureForm(true)}
            style={{
              padding: '6px 14px',
              background: '#3b82f6',
              border: 'none',
              color: '#fff',
              borderRadius: 4,
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            New Request
          </button>
          <button
            onClick={handleRefreshDashboard}
            style={{
              padding: '6px 14px',
              background: 'transparent',
              border: '1px solid #555',
              color: '#aaa',
              borderRadius: 4,
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            Refresh
          </button>
        </div>
      </header>

      {/* Tabs */}
      <nav style={{ display: 'flex', gap: 4, padding: '8px 16px', borderBottom: '1px solid #2a2a2a', flexShrink: 0 }}>
        <button style={tabStyle('overview')} onClick={() => setActiveTab('overview')}>
          Overview
        </button>
        <button style={tabStyle('jobs')} onClick={() => setActiveTab('jobs')}>
          Jobs ({jobs.length})
        </button>
        <button style={tabStyle('sessions')} onClick={() => setActiveTab('sessions')}>
          Sessions ({sessions.length})
        </button>
        <button style={tabStyle('proposals')} onClick={() => setActiveTab('proposals')}>
          Proposals ({proposals.length})
        </button>
        <button style={tabStyle('campaigns')} onClick={() => setActiveTab('campaigns')}>
          Campaigns{campaigns.length > 0 ? ` (${campaigns.length})` : ''}
        </button>
        <button style={tabStyle('requests')} onClick={() => setActiveTab('requests')}>
          Requests{requests.length > 0 ? ` (${requests.length})` : ''}
          {unreadRequestNotifications > 0 ? ` · ${unreadRequestNotifications} unread` : ''}
        </button>
        <button style={tabStyle('metrics')} onClick={() => setActiveTab('metrics')}>
          Metrics
        </button>
      </nav>

      {/* Quick Stats */}
      <div
        style={{
          display: 'flex',
          gap: 16,
          padding: '10px 16px',
          borderBottom: '1px solid #2a2a2a',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            background: '#1e1e1e',
            border: '1px solid #333',
            borderRadius: 6,
            padding: '8px 14px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700 }}>${totalCost.toFixed(2)}</div>
          <div style={{ fontSize: 10, color: '#888' }}>Total Cost</div>
        </div>
        <div
          style={{
            background: '#1e1e1e',
            border: '1px solid #333',
            borderRadius: 6,
            padding: '8px 14px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, color: '#60a5fa' }}>{activeSessions}</div>
          <div style={{ fontSize: 10, color: '#888' }}>Active Sessions</div>
        </div>
        <div
          style={{
            background: '#1e1e1e',
            border: '1px solid #333',
            borderRadius: 6,
            padding: '8px 14px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, color: '#22c55e' }}>{nodes.length}</div>
          <div style={{ fontSize: 10, color: '#888' }}>Nodes</div>
        </div>
        <div
          style={{
            background: '#1e1e1e',
            border: '1px solid #333',
            borderRadius: 6,
            padding: '8px 14px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, color: '#f59e0b' }}>
            {jobs.filter((j) => j.status === 'running').length}
          </div>
          <div style={{ fontSize: 10, color: '#888' }}>Running Jobs</div>
        </div>
        <div
          style={{
            background: '#1e1e1e',
            border: '1px solid #333',
            borderRadius: 6,
            padding: '8px 14px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, color: '#8b5cf6' }}>
            {campaigns.filter((c) => c.status === 'running' || c.status === 'planning').length}
          </div>
          <div style={{ fontSize: 10, color: '#888' }}>Active Campaigns</div>
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        {activeTab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Node grid */}
            <section>
              <h3 style={{ margin: '0 0 10px', fontSize: 14, color: '#ccc' }}>Cluster Nodes</h3>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                  gap: 12,
                }}
              >
                {nodes.map((node) => (
                  <NodeCard
                    key={node.nodeId}
                    node={node}
                    onAction={(action) => void handleNodeAction(node.nodeId, action)}
                  />
                ))}
              </div>
              {nodes.length === 0 && (
                <div style={{ color: '#666', fontSize: 13, textAlign: 'center', padding: 20 }}>No nodes registered</div>
              )}
            </section>

            {/* Metrics charts */}
            {metrics && (
              <section>
                <h3 style={{ margin: '0 0 10px', fontSize: 14, color: '#ccc' }}>Metrics</h3>
                <MetricsCharts metrics={metrics} />
              </section>
            )}

            <ActiveCampaignStrip campaigns={campaigns} onOpenCampaigns={openCampaignsView} />

            <section
              style={{
                border: '1px solid #2f2f35',
                borderRadius: 14,
                background: 'rgba(13, 18, 28, 0.88)',
                padding: 14,
                display: 'grid',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 14, color: '#f8fafc' }}>Request inbox</h3>
                  <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 3 }}>
                    {unreadRequestNotifications} unread update{unreadRequestNotifications === 1 ? '' : 's'} across
                    tracked requests
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {(['unread', 'all'] as const).map((mode) => {
                    const active = requestNotificationFilter === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setRequestNotificationFilter(mode)}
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
                    disabled={requestNotificationsBusy || unreadRequestNotifications === 0}
                    onClick={() => void markRequestNotificationsRead({ all: true })}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 999,
                      border: '1px solid #3f3f46',
                      background: unreadRequestNotifications === 0 ? '#18181b' : '#111827',
                      color: unreadRequestNotifications === 0 ? '#71717a' : '#e5e7eb',
                      cursor: requestNotificationsBusy || unreadRequestNotifications === 0 ? 'not-allowed' : 'pointer',
                      fontSize: 11,
                    }}
                  >
                    Mark all read
                  </button>
                </div>
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                {visibleRequestNotifications.length === 0 ? (
                  <div style={{ color: '#94a3b8', fontSize: 12 }}>
                    {requestNotificationFilter === 'unread'
                      ? 'No unread request updates right now.'
                      : 'No tracked request updates yet.'}
                  </div>
                ) : (
                  visibleRequestNotifications.map((notification) => (
                    <button
                      key={notification.id}
                      type="button"
                      onClick={() =>
                        void openRequestView({
                          projectId: notification.projectId,
                          requestId: notification.requestId,
                          notificationId: notification.id,
                          readAt: notification.readAt,
                        })
                      }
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
                              background: requestNotificationColor(notification.kind),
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
                          <span style={{ color: '#7dd3fc', fontSize: 10, textTransform: 'uppercase' }}>Unread</span>
                        )}
                      </div>
                      <div style={{ color: '#cbd5e1', fontSize: 12 }}>{notification.message}</div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 8,
                          color: '#64748b',
                          fontSize: 11,
                        }}
                      >
                        <span>{projectNameById.get(notification.projectId) ?? notification.projectId}</span>
                        <span>{new Date(notification.createdAt).toLocaleString()}</span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </section>

            {requestDigest && (
              <section
                style={{
                  border: '1px solid #2f2f35',
                  borderRadius: 14,
                  background: 'rgba(13, 18, 28, 0.88)',
                  padding: 14,
                  display: 'grid',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 14, color: '#f8fafc' }}>Digest summary</h3>
                    <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 3 }}>
                      {requestDigest.cadence === 'weekly'
                        ? 'Weekly'
                        : requestDigest.cadence === 'off'
                          ? 'Paused'
                          : 'Daily'}{' '}
                      watcher summary
                    </div>
                  </div>
                  <div style={{ color: '#94a3b8', fontSize: 12 }}>
                    {requestDigest.counts.newSinceLastViewed} new since review
                  </div>
                </div>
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
                    {requestDigest.counts.changedRequests} changed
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
                    {requestDigest.counts.unreadNotifications} unread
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
                    {requestDigest.counts.awaitingReporter} awaiting reporter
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
                    {requestDigest.counts.blocked} blocked
                  </span>
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {requestDigest.entries.length === 0 ? (
                    <div style={{ color: '#94a3b8', fontSize: 12 }}>No digest activity in the current window.</div>
                  ) : (
                    requestDigest.entries.slice(0, 3).map((entry) => (
                      <button
                        key={entry.requestId}
                        type="button"
                        onClick={() => void openRequestView({ projectId: entry.projectId, requestId: entry.requestId })}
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
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: 8,
                            color: '#f8fafc',
                            fontSize: 12,
                          }}
                        >
                          <span>{entry.title}</span>
                          <span style={{ color: '#7dd3fc' }}>{entry.unreadCount} unread</span>
                        </div>
                        <div style={{ color: '#cbd5e1', fontSize: 12 }}>{entry.message}</div>
                        <div style={{ color: '#64748b', fontSize: 11 }}>
                          {projectNameById.get(entry.projectId) ?? entry.projectId} •{' '}
                          {new Date(entry.lastNotificationAt).toLocaleString()}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </section>
            )}

            {/* Bottom row: jobs + cost + election */}
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 12 }}>
              <JobQueue jobs={jobs.slice(0, 10)} onCancel={(id) => void handleCancelJob(id)} />
              <CostTracker sessions={sessions} />
              <ElectionStatus election={election} />
            </div>
          </div>
        )}

        {activeTab === 'jobs' && <JobQueue jobs={jobs} onCancel={(id) => void handleCancelJob(id)} />}

        {activeTab === 'sessions' && (
          <SessionList
            sessions={sessions}
            sessionEvents={sessionEvents}
            onCancelSession={handleCancelSession}
            initialExpandedId={focusedSessionId}
          />
        )}

        {activeTab === 'proposals' && (
          <ProposalList
            proposals={proposals}
            onReview={(id, action, notes) => void handleReviewProposal(id, action, notes)}
          />
        )}

        {activeTab === 'campaigns' && (
          <CampaignList
            campaigns={campaigns}
            onNewCampaign={() => setShowCampaignWizard(true)}
            initialSavedView={campaignSavedView}
            onOpenSession={openSessionView}
          />
        )}

        {activeTab === 'requests' && <RequestList projects={projects} requests={requests} onRequestUpdated={refresh} />}

        {activeTab === 'metrics' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {metrics ? (
              <MetricsCharts metrics={metrics} />
            ) : (
              <div style={{ color: '#666', fontSize: 13, textAlign: 'center', padding: 40 }}>
                No metrics data available
              </div>
            )}
          </div>
        )}
      </div>

      {/* Feature form modal */}
      {showFeatureForm && (
        <FeatureForm
          projects={projects}
          onClose={() => setShowFeatureForm(false)}
          onSubmitted={handleRefreshDashboard}
        />
      )}

      {/* Campaign wizard modal */}
      {showCampaignWizard && (
        <CampaignWizard
          onClose={() => setShowCampaignWizard(false)}
          onCreated={handleRefreshDashboard}
          clusterAvailable={(cluster?.onlineCount ?? 0) > 0}
        />
      )}
    </div>
  );
}
