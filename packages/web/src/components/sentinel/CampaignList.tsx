import { useState, useCallback } from 'react';
import type { CampaignInfo } from './types';
import CampaignDetail from './CampaignDetail';

interface CampaignListProps {
  campaigns: CampaignInfo[];
  onNewCampaign: () => void;
}

const statusColors: Record<string, string> = {
  pending: '#888',
  planning: '#a78bfa',
  running: '#3b82f6',
  paused: '#f59e0b',
  completed: '#22c55e',
  failed: '#ef4444',
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      style={{
        padding: '2px 8px',
        borderRadius: 10,
        fontSize: 11,
        fontWeight: 600,
        background: `${statusColors[status] ?? '#888'}22`,
        color: statusColors[status] ?? '#888',
        border: `1px solid ${statusColors[status] ?? '#888'}44`,
      }}
    >
      {status}
    </span>
  );
}

function ModeBadge({ mode }: { mode: string }) {
  const colors: Record<string, string> = {
    legacy: '#888',
    iterative: '#8b5cf6',
    distributed: '#06b6d4',
  };
  return <span style={{ fontSize: 10, color: colors[mode] ?? '#888', fontWeight: 500 }}>{mode}</span>;
}

function ProgressBar({ completed, failed, total }: { completed: number; failed: number; total: number }) {
  if (total === 0) return null;
  const completedPct = (completed / total) * 100;
  const failedPct = (failed / total) * 100;

  return (
    <div style={{ height: 4, background: '#2a2a2a', borderRadius: 2, overflow: 'hidden', flex: 1, minWidth: 60 }}>
      <div style={{ display: 'flex', height: '100%' }}>
        <div style={{ width: `${completedPct}%`, background: '#22c55e', transition: 'width 0.3s ease' }} />
        <div style={{ width: `${failedPct}%`, background: '#ef4444', transition: 'width 0.3s ease' }} />
      </div>
    </div>
  );
}

export default function CampaignList({ campaigns, onNewCampaign }: CampaignListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const handleAction = useCallback(async (id: string, action: 'pause' | 'resume' | 'stop') => {
    setActionLoading(`${id}-${action}`);
    try {
      await fetch(`/api/sentinel/campaigns/${id}/${action}`, { method: 'POST' });
    } catch {
      // Real-time update will reflect state
    } finally {
      setActionLoading(null);
    }
  }, []);

  const activeCampaigns = campaigns.filter(
    (c) => c.status === 'running' || c.status === 'planning' || c.status === 'pending' || c.status === 'paused',
  );
  const historyCampaigns = campaigns.filter((c) => c.status === 'completed' || c.status === 'failed');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0, fontSize: 14, color: '#ccc' }}>Campaigns</h3>
        <button
          onClick={onNewCampaign}
          style={{
            padding: '6px 14px',
            background: '#8b5cf6',
            border: 'none',
            color: '#fff',
            borderRadius: 4,
            cursor: 'pointer',
            fontSize: 12,
          }}
        >
          New Campaign
        </button>
      </div>

      {/* Active campaigns */}
      {activeCampaigns.length > 0 && (
        <section>
          <div style={{ fontSize: 11, color: '#888', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 }}>
            Active
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {activeCampaigns.map((c) => (
              <CampaignCard
                key={c.id}
                campaign={c}
                expanded={expandedId === c.id}
                onToggle={() => setExpandedId(expandedId === c.id ? null : c.id)}
                onAction={handleAction}
                actionLoading={actionLoading}
              />
            ))}
          </div>
        </section>
      )}

      {/* History */}
      {historyCampaigns.length > 0 && (
        <section>
          <div style={{ fontSize: 11, color: '#888', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 }}>
            History
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {historyCampaigns.map((c) => (
              <CampaignCard
                key={c.id}
                campaign={c}
                expanded={expandedId === c.id}
                onToggle={() => setExpandedId(expandedId === c.id ? null : c.id)}
                onAction={handleAction}
                actionLoading={actionLoading}
              />
            ))}
          </div>
        </section>
      )}

      {/* Empty state */}
      {campaigns.length === 0 && (
        <div style={{ color: '#666', fontSize: 13, textAlign: 'center', padding: 40 }}>
          <div style={{ marginBottom: 12 }}>No campaigns yet</div>
          <button
            onClick={onNewCampaign}
            style={{
              padding: '8px 20px',
              background: '#8b5cf6',
              border: 'none',
              color: '#fff',
              borderRadius: 4,
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            Create Your First Campaign
          </button>
        </div>
      )}
    </div>
  );
}

interface CampaignCardProps {
  campaign: CampaignInfo;
  expanded: boolean;
  onToggle: () => void;
  onAction: (id: string, action: 'pause' | 'resume' | 'stop') => void;
  actionLoading: string | null;
}

function CampaignCard({ campaign: c, expanded, onToggle, onAction, actionLoading }: CampaignCardProps) {
  const total = c.mode === 'iterative' ? c.completedCount + c.failedCount : c.totalFeatures;

  return (
    <div style={{ background: '#1e1e1e', border: '1px solid #333', borderRadius: 6, overflow: 'hidden' }}>
      {/* Clickable header */}
      <div
        onClick={onToggle}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onToggle();
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '10px 12px',
          cursor: 'pointer',
        }}
      >
        {/* Expand arrow */}
        <span
          style={{
            fontSize: 10,
            color: '#666',
            transition: 'transform 0.2s',
            transform: expanded ? 'rotate(90deg)' : 'none',
          }}
        >
          &#9654;
        </span>

        {/* Info */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{c.name}</span>
            <ModeBadge mode={c.mode} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <span style={{ fontSize: 11, color: '#888' }}>
              {c.completedCount}/{total || '?'} done
            </span>
            <ProgressBar completed={c.completedCount} failed={c.failedCount} total={total || 1} />
          </div>
        </div>

        {/* Status + cost */}
        <StatusBadge status={c.status} />
        <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#aaa' }}>
          ${c.totalCost.toFixed(2)}
          {c.budget > 0 && <span style={{ color: '#666' }}>/${c.budget.toFixed(0)}</span>}
        </span>

        {/* Actions (stop propagation so clicking doesn't toggle expand) */}
        <div style={{ display: 'flex', gap: 4 }} onClick={(e) => e.stopPropagation()}>
          {c.status === 'running' && (
            <button
              onClick={() => onAction(c.id, 'pause')}
              disabled={actionLoading === `${c.id}-pause`}
              style={actionBtnStyle('#f59e0b')}
            >
              {actionLoading === `${c.id}-pause` ? '...' : 'Pause'}
            </button>
          )}
          {c.status === 'paused' && (
            <button
              onClick={() => onAction(c.id, 'resume')}
              disabled={actionLoading === `${c.id}-resume`}
              style={actionBtnStyle('#3b82f6')}
            >
              {actionLoading === `${c.id}-resume` ? '...' : 'Resume'}
            </button>
          )}
          {(c.status === 'running' || c.status === 'paused') && (
            <button
              onClick={() => onAction(c.id, 'stop')}
              disabled={actionLoading === `${c.id}-stop`}
              style={actionBtnStyle('#ef4444')}
            >
              {actionLoading === `${c.id}-stop` ? '...' : 'Stop'}
            </button>
          )}
        </div>
      </div>

      {/* Expanded detail */}
      {expanded && (
        <div style={{ borderTop: '1px solid #2a2a2a' }}>
          <CampaignDetail campaignId={c.id} campaign={c} />
        </div>
      )}
    </div>
  );
}

function actionBtnStyle(color: string): React.CSSProperties {
  return {
    padding: '3px 8px',
    background: 'transparent',
    border: `1px solid ${color}`,
    color,
    borderRadius: 3,
    cursor: 'pointer',
    fontSize: 11,
  };
}
