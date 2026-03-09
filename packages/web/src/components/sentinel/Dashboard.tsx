import { useState, useCallback } from 'react';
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

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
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
    loading,
    error,
    gatewayOnline,
    refresh,
  } = useSentinel();
  const [showFeatureForm, setShowFeatureForm] = useState(false);
  const [showCampaignWizard, setShowCampaignWizard] = useState(false);
  const [campaignSavedView, setCampaignSavedView] = useState<CampaignSavedView>('all');
  const [focusedSessionId, setFocusedSessionId] = useState<string | null>(null);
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

  const openCampaignsView = useCallback((view: CampaignSavedView) => {
    setCampaignSavedView(view);
    setActiveTab('campaigns');
  }, []);

  const openSessionView = useCallback((sessionId?: string) => {
    setFocusedSessionId(sessionId ?? null);
    setActiveTab('sessions');
  }, []);

  if (loading && !cluster) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#888' }}>
        Loading Sentinel dashboard...
      </div>
    );
  }

  const totalCost = sessions.reduce((sum, s) => sum + s.cost, 0);
  const activeSessions = sessions.filter((s) => s.status === 'active').length;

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
            onClick={refresh}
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
        <FeatureForm projects={projects} onClose={() => setShowFeatureForm(false)} onSubmitted={refresh} />
      )}

      {/* Campaign wizard modal */}
      {showCampaignWizard && (
        <CampaignWizard
          onClose={() => setShowCampaignWizard(false)}
          onCreated={refresh}
          clusterAvailable={(cluster?.onlineCount ?? 0) > 0}
        />
      )}
    </div>
  );
}
