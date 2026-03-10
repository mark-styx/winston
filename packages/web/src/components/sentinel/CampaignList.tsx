import { useEffect, useState, useCallback } from 'react';
import type { CampaignInfo } from './types';
import CampaignDetail from './CampaignDetail';
import {
  buildCampaignView,
  formatRelativeTime,
  getCampaignBudgetBurn,
  getCampaignHealth,
  getCampaignTotal,
  type CampaignSavedView,
  type CampaignSort,
} from './campaigns';

type CampaignAction = 'pause' | 'resume' | 'stop';

interface CampaignListProps {
  campaigns: CampaignInfo[];
  onNewCampaign: () => void;
  initialSavedView?: CampaignSavedView;
  onOpenSession?: (sessionId?: string) => void;
}

const statusColors: Record<string, string> = {
  pending: '#888',
  planning: '#a78bfa',
  running: '#3b82f6',
  paused: '#f59e0b',
  completed: '#22c55e',
  failed: '#ef4444',
};

const healthColors: Record<
  'critical' | 'warning' | 'info' | 'success' | 'muted',
  { background: string; border: string; color: string }
> = {
  critical: {
    background: 'rgba(127, 29, 29, 0.28)',
    border: 'rgba(248, 113, 113, 0.4)',
    color: '#fca5a5',
  },
  warning: {
    background: 'rgba(120, 53, 15, 0.26)',
    border: 'rgba(245, 158, 11, 0.42)',
    color: '#fbbf24',
  },
  info: {
    background: 'rgba(30, 64, 175, 0.22)',
    border: 'rgba(96, 165, 250, 0.36)',
    color: '#93c5fd',
  },
  success: {
    background: 'rgba(20, 83, 45, 0.25)',
    border: 'rgba(74, 222, 128, 0.36)',
    color: '#86efac',
  },
  muted: {
    background: 'rgba(64, 64, 64, 0.3)',
    border: 'rgba(140, 140, 140, 0.28)',
    color: '#a3a3a3',
  },
};

function getHealthPalette(tone: 'critical' | 'warning' | 'info' | 'success' | 'muted') {
  return healthColors[tone];
}

export default function CampaignList({
  campaigns,
  onNewCampaign,
  initialSavedView = 'all',
  onOpenSession,
}: CampaignListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [optimisticCampaigns, setOptimisticCampaigns] = useState<Record<string, Partial<CampaignInfo>>>({});
  const [selectedCampaignIds, setSelectedCampaignIds] = useState<string[]>([]);
  const [pendingStopIds, setPendingStopIds] = useState<string[] | null>(null);
  const [section, setSection] = useState<'active' | 'history'>(
    initialSavedView === 'completed_recently' ? 'history' : 'active',
  );
  const [savedView, setSavedView] = useState<CampaignSavedView>(initialSavedView);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState('all');
  const [sort, setSort] = useState<CampaignSort>('attention');

  useEffect(() => {
    setSavedView(initialSavedView);
    setSection(initialSavedView === 'completed_recently' ? 'history' : 'active');
    setStatusFilter('all');
    setModeFilter('all');
    setQuery('');
    setSort(initialSavedView === 'completed_recently' ? 'updated' : 'attention');
  }, [initialSavedView]);

  useEffect(() => {
    setOptimisticCampaigns((prev) => {
      let changed = false;
      const next: Record<string, Partial<CampaignInfo>> = {};

      for (const [campaignId, override] of Object.entries(prev)) {
        const serverCampaign = campaigns.find((campaign) => campaign.id === campaignId);
        if (!serverCampaign) {
          changed = true;
          continue;
        }
        if (override.status && override.status === serverCampaign.status) {
          changed = true;
          continue;
        }
        next[campaignId] = override;
      }

      return changed ? next : prev;
    });
  }, [campaigns]);

  const resolvedCampaigns = campaigns.map((campaign) => ({
    ...campaign,
    ...optimisticCampaigns[campaign.id],
  }));

  const setLoadingState = useCallback((ids: string[], action: CampaignAction, loading: boolean) => {
    setActionLoading((prev) => {
      const next = { ...prev };
      for (const id of ids) {
        const key = `${id}-${action}`;
        if (loading) next[key] = true;
        else delete next[key];
      }
      return next;
    });
  }, []);

  const handleAction = useCallback(
    async (ids: string[], action: CampaignAction) => {
      const previousOverrides = Object.fromEntries(ids.map((id) => [id, optimisticCampaigns[id]]));
      const optimisticStatus = action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'completed';

      setActionError(null);
      setLoadingState(ids, action, true);
      setOptimisticCampaigns((prev) => {
        const next = { ...prev };
        const updatedAt = new Date().toISOString();
        for (const id of ids) {
          next[id] = {
            ...prev[id],
            status: optimisticStatus,
            updatedAt,
          };
        }
        return next;
      });

      const failures: string[] = [];

      await Promise.all(
        ids.map(async (id) => {
          try {
            const response = await fetch(`/api/sentinel/campaigns/${id}/${action}`, { method: 'POST' });
            if (!response.ok) {
              throw new Error(`HTTP ${response.status}`);
            }
          } catch {
            failures.push(id);
          }
        }),
      );

      if (failures.length > 0) {
        setOptimisticCampaigns((prev) => {
          const next = { ...prev };
          for (const id of failures) {
            const previousOverride = previousOverrides[id];
            if (previousOverride) next[id] = previousOverride;
            else delete next[id];
          }
          return next;
        });
        setActionError(
          failures.length === ids.length
            ? `Failed to ${action} ${ids.length === 1 ? 'campaign' : `${ids.length} campaigns`}. UI state was restored.`
            : `Failed to ${action} ${failures.length} ${failures.length === 1 ? 'campaign' : 'campaigns'}. UI state was restored for the failed items.`,
        );
      }

      if (action === 'stop') {
        const successfulIds = ids.filter((id) => !failures.includes(id));
        setExpandedId((prev) => (prev && successfulIds.includes(prev) ? null : prev));
        setSelectedCampaignIds((prev) => prev.filter((id) => !successfulIds.includes(id)));
        setPendingStopIds(null);
      }

      setLoadingState(ids, action, false);
    },
    [optimisticCampaigns, setLoadingState],
  );

  const visibleCampaigns = buildCampaignView(resolvedCampaigns, {
    query,
    status: statusFilter,
    mode: modeFilter,
    sort,
    savedView,
    section,
  });

  useEffect(() => {
    if (section !== 'active') {
      setSelectedCampaignIds((prev) => (prev.length === 0 ? prev : []));
      setPendingStopIds((prev) => (prev === null ? prev : null));
      return;
    }
    const visibleIds = new Set(visibleCampaigns.map((campaign) => campaign.id));
    setSelectedCampaignIds((prev) => {
      const next = prev.filter((id) => visibleIds.has(id));
      return next.length === prev.length && next.every((id, index) => id === prev[index]) ? prev : next;
    });
    setPendingStopIds((prev) => {
      if (!prev) return prev;
      const next = prev.filter((id) => visibleIds.has(id));
      return next.length === prev.length && next.every((id, index) => id === prev[index]) ? prev : next;
    });
  }, [section, visibleCampaigns]);

  const activeCount = resolvedCampaigns.filter(
    (c) => c.status === 'running' || c.status === 'planning' || c.status === 'pending' || c.status === 'paused',
  ).length;
  const historyCount = resolvedCampaigns.filter((c) => c.status === 'completed' || c.status === 'failed').length;
  const activeNeedsAttention = resolvedCampaigns.filter((c) => {
    const health = getCampaignHealth(c);
    return section === 'active' && health.priority <= 4;
  }).length;
  const modeOptions = Array.from(new Set(resolvedCampaigns.map((c) => c.mode))).sort();
  const statusOptions = Array.from(
    new Set(
      resolvedCampaigns
        .filter((c) => (section === 'active' ? c.status !== 'completed' && c.status !== 'failed' : true))
        .map((c) => c.status),
    ),
  ).sort();
  const selectedCampaigns = visibleCampaigns.filter((campaign) => selectedCampaignIds.includes(campaign.id));
  const bulkPauseIds = selectedCampaigns
    .filter((campaign) => campaign.status === 'running')
    .map((campaign) => campaign.id);
  const bulkResumeIds = selectedCampaigns
    .filter((campaign) => campaign.status === 'paused')
    .map((campaign) => campaign.id);
  const bulkStopIds = selectedCampaigns
    .filter((campaign) => campaign.status === 'running' || campaign.status === 'paused')
    .map((campaign) => campaign.id);

  const toggleSelectedCampaign = useCallback((id: string) => {
    setPendingStopIds(null);
    setSelectedCampaignIds((prev) =>
      prev.includes(id) ? prev.filter((candidate) => candidate !== id) : [...prev, id],
    );
  }, []);

  const selectAllVisible = useCallback(() => {
    setPendingStopIds(null);
    setSelectedCampaignIds(
      visibleCampaigns
        .filter((campaign) => campaign.status === 'running' || campaign.status === 'paused')
        .map((campaign) => campaign.id),
    );
  }, [visibleCampaigns]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: 14, color: '#ccc' }}>Campaigns</h3>
          <div style={{ marginTop: 4, fontSize: 11, color: '#777' }}>
            {section === 'active'
              ? `${activeCount} active, ${activeNeedsAttention} needing attention`
              : `${historyCount} completed or failed campaigns`}
          </div>
        </div>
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

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <SectionButton active={section === 'active'} onClick={() => setSection('active')}>
          Active ({activeCount})
        </SectionButton>
        <SectionButton active={section === 'history'} onClick={() => setSection('history')}>
          History ({historyCount})
        </SectionButton>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <SavedViewButton
          active={savedView === 'needs_attention'}
          onClick={() => {
            setSection('active');
            setSavedView('needs_attention');
            setSort('attention');
          }}
        >
          Needs attention
        </SavedViewButton>
        <SavedViewButton
          active={savedView === 'running_healthy'}
          onClick={() => {
            setSection('active');
            setSavedView('running_healthy');
            setSort('updated');
          }}
        >
          Running healthy
        </SavedViewButton>
        <SavedViewButton
          active={savedView === 'paused'}
          onClick={() => {
            setSection('active');
            setSavedView('paused');
            setSort('updated');
          }}
        >
          Paused
        </SavedViewButton>
        <SavedViewButton
          active={savedView === 'completed_recently'}
          onClick={() => {
            setSection('history');
            setSavedView('completed_recently');
            setSort('updated');
          }}
        >
          Completed recently
        </SavedViewButton>
        <SavedViewButton
          active={savedView === 'all'}
          onClick={() => {
            setSavedView('all');
            setSort(section === 'active' ? 'attention' : 'updated');
          }}
        >
          All
        </SavedViewButton>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(220px, 1.6fr) repeat(3, minmax(150px, 1fr))',
          gap: 10,
        }}
      >
        <input
          aria-label="Search campaigns"
          placeholder="Search campaigns"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={inputStyle}
        />
        <select
          aria-label="Filter campaigns by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={inputStyle}
        >
          <option value="all">All statuses</option>
          {statusOptions.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter campaigns by mode"
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value)}
          style={inputStyle}
        >
          <option value="all">All modes</option>
          {modeOptions.map((mode) => (
            <option key={mode} value={mode}>
              {mode}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort campaigns"
          value={sort}
          onChange={(e) => setSort(e.target.value as CampaignSort)}
          style={inputStyle}
        >
          <option value="attention">Attention first</option>
          <option value="updated">Recently updated</option>
          <option value="cost">Highest cost</option>
          <option value="budget_burn">Budget burn</option>
        </select>
      </div>

      {actionError && (
        <div
          role="alert"
          style={{
            borderRadius: 8,
            border: '1px solid rgba(248, 113, 113, 0.4)',
            background: 'rgba(127, 29, 29, 0.18)',
            color: '#fca5a5',
            padding: '10px 12px',
            fontSize: 12,
          }}
        >
          {actionError}
        </div>
      )}

      {section === 'active' && visibleCampaigns.length > 0 && (
        <div
          data-testid="campaign-bulk-toolbar"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            padding: '12px 14px',
            borderRadius: 10,
            border: '1px solid #2d3748',
            background: '#15171d',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#d4d4d8' }}>
              {selectedCampaignIds.length > 0
                ? `${selectedCampaignIds.length} campaign${selectedCampaignIds.length === 1 ? '' : 's'} selected`
                : 'Bulk actions'}
            </div>
            <div style={{ fontSize: 11, color: '#7c8798' }}>
              Select running or paused campaigns to pause, resume, or stop them together.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button onClick={selectAllVisible} style={actionBtnStyle('#93c5fd')}>
              Select visible
            </button>
            <button
              onClick={() => {
                setSelectedCampaignIds([]);
                setPendingStopIds(null);
              }}
              disabled={selectedCampaignIds.length === 0}
              style={actionBtnStyle('#888')}
            >
              Clear
            </button>
            <button
              onClick={() => void handleAction(bulkPauseIds, 'pause')}
              disabled={bulkPauseIds.length === 0}
              style={actionBtnStyle('#f59e0b')}
            >
              Pause selected
            </button>
            <button
              onClick={() => void handleAction(bulkResumeIds, 'resume')}
              disabled={bulkResumeIds.length === 0}
              style={actionBtnStyle('#3b82f6')}
            >
              Resume selected
            </button>
            {pendingStopIds && pendingStopIds.length > 0 ? (
              <>
                <button
                  onClick={() => void handleAction(pendingStopIds, 'stop')}
                  disabled={pendingStopIds.some((id) => actionLoading[`${id}-stop`])}
                  style={actionBtnStyle('#ef4444')}
                >
                  Confirm stop ({pendingStopIds.length})
                </button>
                <button onClick={() => setPendingStopIds(null)} style={actionBtnStyle('#888')}>
                  Cancel
                </button>
              </>
            ) : (
              <button
                onClick={() => setPendingStopIds(bulkStopIds)}
                disabled={bulkStopIds.length === 0}
                style={actionBtnStyle('#ef4444')}
              >
                Stop selected
              </button>
            )}
          </div>
        </div>
      )}

      {visibleCampaigns.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {visibleCampaigns.map((campaign) => (
            <CampaignCard
              key={campaign.id}
              campaign={campaign}
              expanded={expandedId === campaign.id}
              selectable={section === 'active'}
              selected={selectedCampaignIds.includes(campaign.id)}
              onToggle={() => setExpandedId(expandedId === campaign.id ? null : campaign.id)}
              onToggleSelected={() => toggleSelectedCampaign(campaign.id)}
              onAction={(id, action) => {
                if (action === 'stop') {
                  setPendingStopIds([id]);
                  return;
                }
                void handleAction([id], action);
              }}
              onConfirmStop={(id) => void handleAction([id], 'stop')}
              onCancelStop={(id) => setPendingStopIds((prev) => (prev?.length === 1 && prev[0] === id ? null : prev))}
              actionLoading={actionLoading}
              stopPending={pendingStopIds?.length === 1 && pendingStopIds[0] === campaign.id}
              onOpenSession={onOpenSession}
            />
          ))}
        </div>
      ) : (
        <div
          style={{
            color: '#666',
            fontSize: 13,
            textAlign: 'center',
            padding: 40,
            border: '1px dashed #333',
            borderRadius: 8,
          }}
        >
          <div style={{ marginBottom: 8 }}>
            {resolvedCampaigns.length === 0 ? 'No campaigns yet' : 'No campaigns match the current filters'}
          </div>
          <div style={{ color: '#555', marginBottom: resolvedCampaigns.length === 0 ? 12 : 0 }}>
            {resolvedCampaigns.length === 0
              ? 'Create a campaign to start tracking active work here.'
              : 'Try clearing a filter or switching the saved view.'}
          </div>
          {resolvedCampaigns.length === 0 && (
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
          )}
        </div>
      )}
    </div>
  );
}

function SectionButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '7px 12px',
        borderRadius: 999,
        border: `1px solid ${active ? '#555' : '#333'}`,
        background: active ? '#2b2b2b' : 'transparent',
        color: active ? '#f5f5f5' : '#9a9a9a',
        cursor: 'pointer',
        fontSize: 12,
      }}
    >
      {children}
    </button>
  );
}

function SavedViewButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '5px 10px',
        borderRadius: 999,
        border: `1px solid ${active ? '#4c1d95' : '#333'}`,
        background: active ? 'rgba(139, 92, 246, 0.2)' : 'transparent',
        color: active ? '#ddd6fe' : '#888',
        cursor: 'pointer',
        fontSize: 11,
      }}
    >
      {children}
    </button>
  );
}

interface CampaignCardProps {
  campaign: CampaignInfo;
  expanded: boolean;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
  onToggleSelected: () => void;
  onAction: (id: string, action: CampaignAction) => void;
  onConfirmStop: (id: string) => void;
  onCancelStop: (id: string) => void;
  actionLoading: Record<string, boolean>;
  stopPending: boolean;
  onOpenSession?: (sessionId?: string) => void;
}

function CampaignCard({
  campaign: c,
  expanded,
  selectable,
  selected,
  onToggle,
  onToggleSelected,
  onAction,
  onConfirmStop,
  onCancelStop,
  actionLoading,
  stopPending,
  onOpenSession,
}: CampaignCardProps) {
  const total = getCampaignTotal(c);
  const health = getCampaignHealth(c);
  const burn = getCampaignBudgetBurn(c);
  const healthStyle = getHealthPalette(health.tone);

  return (
    <div
      data-testid={`campaign-card-${c.id}`}
      style={{
        background: '#1e1e1e',
        border: `1px solid ${healthStyle.border}`,
        borderRadius: 8,
        overflow: 'hidden',
        boxShadow: health.tone === 'critical' ? '0 0 0 1px rgba(248, 113, 113, 0.08)' : 'none',
      }}
    >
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
          gap: 12,
          padding: '12px 14px',
          cursor: 'pointer',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            fontSize: 10,
            color: '#666',
            transition: 'transform 0.2s',
            transform: expanded ? 'rotate(90deg)' : 'none',
          }}
        >
          &#9654;
        </span>

        {selectable && (c.status === 'running' || c.status === 'paused') && (
          <input
            type="checkbox"
            aria-label={`Select ${c.name}`}
            checked={selected}
            onChange={() => onToggleSelected()}
            onClick={(e) => e.stopPropagation()}
          />
        )}

        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{c.name}</span>
            <ModeBadge mode={c.mode} />
            <HealthBadge label={health.label} tone={health.tone} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, color: '#888' }}>
              {c.completedCount}/{total || '?'} done
            </span>
            <span style={{ fontSize: 11, color: c.failedCount > 0 ? '#fca5a5' : '#6b7280' }}>
              {c.failedCount} failed
            </span>
            <span style={{ fontSize: 11, color: '#666' }}>Updated {formatRelativeTime(c.updatedAt)}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
            <ProgressBar completed={c.completedCount} failed={c.failedCount} total={total || 1} />
            {burn !== null && (
              <span style={{ fontSize: 11, color: burn >= 0.85 ? '#fbbf24' : '#888', whiteSpace: 'nowrap' }}>
                {(burn * 100).toFixed(0)}% budget
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <StatusBadge status={c.status} />
          <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#aaa', minWidth: 72, textAlign: 'right' }}>
            ${c.totalCost.toFixed(2)}
            {c.budget > 0 && <span style={{ color: '#666' }}>/${c.budget.toFixed(0)}</span>}
          </span>
          <div style={{ display: 'flex', gap: 4 }} onClick={(e) => e.stopPropagation()}>
            {c.status === 'running' && (
              <button
                onClick={() => onAction(c.id, 'pause')}
                disabled={actionLoading[`${c.id}-pause`]}
                style={actionBtnStyle('#f59e0b')}
              >
                {actionLoading[`${c.id}-pause`] ? '...' : 'Pause'}
              </button>
            )}
            {c.status === 'paused' && (
              <button
                onClick={() => onAction(c.id, 'resume')}
                disabled={actionLoading[`${c.id}-resume`]}
                style={actionBtnStyle('#3b82f6')}
              >
                {actionLoading[`${c.id}-resume`] ? '...' : 'Resume'}
              </button>
            )}
            {(c.status === 'running' || c.status === 'paused') &&
              (stopPending ? (
                <>
                  <button
                    onClick={() => onConfirmStop(c.id)}
                    disabled={actionLoading[`${c.id}-stop`]}
                    style={actionBtnStyle('#ef4444')}
                  >
                    {actionLoading[`${c.id}-stop`] ? '...' : 'Confirm stop'}
                  </button>
                  <button onClick={() => onCancelStop(c.id)} style={actionBtnStyle('#888')}>
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  onClick={() => onAction(c.id, 'stop')}
                  disabled={actionLoading[`${c.id}-stop`]}
                  style={actionBtnStyle('#ef4444')}
                >
                  Stop
                </button>
              ))}
          </div>
        </div>
      </div>

      {expanded && (
        <div style={{ borderTop: '1px solid #2a2a2a' }}>
          <CampaignDetail campaignId={c.id} campaign={c} onOpenSession={onOpenSession} />
        </div>
      )}
    </div>
  );
}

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

function HealthBadge({ label, tone }: { label: string; tone: 'critical' | 'warning' | 'info' | 'success' | 'muted' }) {
  const palette = getHealthPalette(tone);
  return (
    <span
      style={{
        padding: '2px 8px',
        borderRadius: 999,
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: 0.2,
        textTransform: 'uppercase',
        background: palette.background,
        color: palette.color,
        border: `1px solid ${palette.border}`,
      }}
    >
      {label}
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
    <div style={{ height: 5, background: '#2a2a2a', borderRadius: 999, overflow: 'hidden', flex: 1, minWidth: 100 }}>
      <div style={{ display: 'flex', height: '100%' }}>
        <div style={{ width: `${completedPct}%`, background: '#22c55e', transition: 'width 0.3s ease' }} />
        <div style={{ width: `${failedPct}%`, background: '#ef4444', transition: 'width 0.3s ease' }} />
      </div>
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

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  background: '#111',
  color: '#ddd',
  border: '1px solid #333',
  borderRadius: 6,
  fontSize: 12,
};
