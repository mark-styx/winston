import { useState, useEffect } from 'react';
import type { CampaignInfo, CampaignDetail as CampaignDetailType, CampaignFeature, WorkSummary } from './types';

interface CampaignDetailProps {
  campaignId: string;
  campaign: CampaignInfo;
}

const featureStatusColors: Record<string, string> = {
  pending: '#888',
  running: '#3b82f6',
  completed: '#22c55e',
  failed: '#ef4444',
  skipped: '#666',
};

function FeatureStatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'completed':
      return <span style={{ color: '#22c55e' }}>&#10003;</span>;
    case 'failed':
      return <span style={{ color: '#ef4444' }}>&#10007;</span>;
    case 'running':
      return <span style={{ color: '#3b82f6' }}>&#9679;</span>;
    case 'skipped':
      return <span style={{ color: '#666' }}>&#8212;</span>;
    default:
      return <span style={{ color: '#888' }}>&#9675;</span>;
  }
}

export default function CampaignDetail({ campaignId, campaign }: CampaignDetailProps) {
  const [detail, setDetail] = useState<CampaignDetailType | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadDetail = async () => {
      try {
        const res = await fetch(`/api/sentinel/campaigns/${encodeURIComponent(campaignId)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as CampaignDetailType;
        if (!cancelled) {
          setDetail(data);
          setLoading(false);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load detail');
          setLoading(false);
        }
      }
    };

    void loadDetail();

    return () => {
      cancelled = true;
    };
  }, [campaignId]);

  if (loading) {
    return <div style={{ padding: 12, color: '#888', fontSize: 12 }}>Loading campaign detail...</div>;
  }

  if (error) {
    return <div style={{ padding: 12, color: '#f87171', fontSize: 12 }}>Error: {error}</div>;
  }

  if (!detail) return null;

  const isIterative = campaign.mode === 'iterative';
  const isDistributed = campaign.mode === 'distributed';

  return (
    <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Progress summary */}
      <div style={{ display: 'flex', gap: 16, fontSize: 12 }}>
        <div>
          <span style={{ color: '#888' }}>Status: </span>
          <span style={{ color: featureStatusColors[campaign.status] ?? '#888' }}>{campaign.status}</span>
        </div>
        <div>
          <span style={{ color: '#888' }}>Cost: </span>
          <span style={{ fontFamily: 'monospace' }}>${campaign.totalCost.toFixed(2)}</span>
          {campaign.budget > 0 && <span style={{ color: '#666' }}> / ${campaign.budget.toFixed(0)}</span>}
        </div>
        {isIterative && campaign.currentIteration !== undefined && (
          <div>
            <span style={{ color: '#888' }}>Iteration: </span>
            <span>
              {campaign.currentIteration}/{campaign.maxIterations ?? '?'}
            </span>
          </div>
        )}
        {isDistributed && (
          <>
            {campaign.clusterTier && (
              <div>
                <span style={{ color: '#888' }}>Tier: </span>
                <span>{campaign.clusterTier}</span>
              </div>
            )}
            {campaign.maxParallelism !== undefined && campaign.maxParallelism > 0 && (
              <div>
                <span style={{ color: '#888' }}>Parallelism: </span>
                <span>{campaign.maxParallelism}</span>
              </div>
            )}
          </>
        )}
        <div>
          <span style={{ color: '#888' }}>Created: </span>
          <span>{new Date(campaign.createdAt).toLocaleDateString()}</span>
        </div>
      </div>

      {/* Feature list (legacy + distributed modes) */}
      {detail.features.length > 0 && (
        <section>
          <div style={{ fontSize: 11, color: '#888', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 }}>
            Features ({detail.features.filter((f) => f.status === 'completed').length}/{detail.features.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {detail.features.map((f) => (
              <FeatureRow key={f.name} feature={f} isDistributed={isDistributed} />
            ))}
          </div>
        </section>
      )}

      {/* Iterative mode: work summaries */}
      {isIterative && (detail.completedWork?.length ?? 0) + (detail.failedWork?.length ?? 0) > 0 && (
        <section>
          <div style={{ fontSize: 11, color: '#888', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 }}>
            Work Items
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {detail.completedWork?.map((w) => (
              <WorkRow key={w.id} work={w} type="completed" />
            ))}
            {detail.failedWork?.map((w) => (
              <WorkRow key={w.id} work={w} type="failed" />
            ))}
          </div>
        </section>
      )}

      {/* Empty iterative state */}
      {isIterative &&
        detail.features.length === 0 &&
        (detail.completedWork?.length ?? 0) === 0 &&
        (detail.failedWork?.length ?? 0) === 0 && (
          <div style={{ color: '#666', fontSize: 12, textAlign: 'center', padding: 16 }}>
            Iterative campaign — work items are planned dynamically each iteration
          </div>
        )}
    </div>
  );
}

function FeatureRow({ feature: f, isDistributed }: { feature: CampaignFeature; isDistributed: boolean }) {
  const [showDeps, setShowDeps] = useState(false);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 8px',
        background: '#252525',
        borderRadius: 4,
        fontSize: 12,
      }}
    >
      <FeatureStatusIcon status={f.status} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontWeight: 500 }}>{f.name}</span>
          {f.prUrl && (
            <a
              href={f.prUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: '#60a5fa', fontSize: 11, textDecoration: 'none' }}
              onClick={(e) => e.stopPropagation()}
            >
              PR #{f.prNumber}
            </a>
          )}
        </div>
        {f.description && (
          <div
            style={{ fontSize: 11, color: '#888', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {f.description}
          </div>
        )}
        {f.dependsOn && f.dependsOn.length > 0 && (
          <div>
            <span onClick={() => setShowDeps(!showDeps)} style={{ fontSize: 10, color: '#666', cursor: 'pointer' }}>
              {showDeps ? '▾' : '▸'} {f.dependsOn.length} dep{f.dependsOn.length > 1 ? 's' : ''}
            </span>
            {showDeps && <div style={{ fontSize: 10, color: '#666', marginTop: 2 }}>{f.dependsOn.join(', ')}</div>}
          </div>
        )}
      </div>

      {/* Node assignment (distributed) */}
      {isDistributed && f.nodeId && <span style={{ fontSize: 10, color: '#06b6d4' }}>{f.nodeId.slice(0, 8)}</span>}

      {/* Score */}
      {f.score > 0 && (
        <span style={{ fontSize: 11, color: f.score >= 7 ? '#22c55e' : f.score >= 4 ? '#f59e0b' : '#ef4444' }}>
          {f.score.toFixed(1)}
        </span>
      )}

      {/* Cost */}
      <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#aaa' }}>${f.cost.toFixed(2)}</span>

      {/* Branch */}
      {f.branch && (
        <span
          style={{
            fontSize: 10,
            color: '#888',
            fontFamily: 'monospace',
            maxWidth: 100,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {f.branch}
        </span>
      )}
    </div>
  );
}

function WorkRow({ work: w, type }: { work: WorkSummary; type: 'completed' | 'failed' }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      style={{
        padding: '6px 8px',
        background: '#252525',
        borderRadius: 4,
        fontSize: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {type === 'completed' ? (
          <span style={{ color: '#22c55e' }}>&#10003;</span>
        ) : (
          <span
            style={{ color: '#ef4444', cursor: w.error ? 'pointer' : 'default' }}
            onClick={() => w.error && setExpanded(!expanded)}
          >
            &#10007;
          </span>
        )}
        <span style={{ flex: 1, fontWeight: 500 }}>{w.title}</span>
        {w.cost > 0 && (
          <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#aaa' }}>${w.cost.toFixed(2)}</span>
        )}
      </div>
      {w.description && (
        <div style={{ fontSize: 11, color: '#888', marginTop: 2, marginLeft: 20 }}>{w.description}</div>
      )}
      {expanded && w.error && (
        <div
          style={{
            fontSize: 11,
            color: '#f87171',
            marginTop: 4,
            marginLeft: 20,
            fontFamily: 'monospace',
            whiteSpace: 'pre-wrap',
          }}
        >
          {w.error}
        </div>
      )}
    </div>
  );
}
