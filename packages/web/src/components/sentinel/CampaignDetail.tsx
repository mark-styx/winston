import { useEffect, useState } from 'react';
import { useSentinel } from './useSentinel';
import type {
  CampaignInfo,
  CampaignDetail as CampaignDetailType,
  CampaignFeature,
  CampaignRealtimeEvent,
  SessionEventData,
  SessionInfo,
  WorkSummary,
} from './types';
import { formatRelativeTime, getCampaignBudgetBurn } from './campaigns';

interface CampaignDetailProps {
  campaignId: string;
  campaign: CampaignInfo;
  onOpenSession?: (sessionId?: string) => void;
}

type TimelineItem = {
  id: string;
  timestamp: string;
  title: string;
  detail?: string;
  tone: 'info' | 'success' | 'warning' | 'critical';
  action?: { label: string; sessionId?: string };
};

const featureStatusColors: Record<string, string> = {
  pending: '#888',
  running: '#3b82f6',
  completed: '#22c55e',
  failed: '#ef4444',
  skipped: '#666',
};

const toneColors: Record<TimelineItem['tone'], string> = {
  info: '#60a5fa',
  success: '#4ade80',
  warning: '#fbbf24',
  critical: '#f87171',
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

export default function CampaignDetail({ campaignId, campaign, onOpenSession }: CampaignDetailProps) {
  const { sessions, sessionEvents, campaignEvents } = useSentinel();
  const [detail, setDetail] = useState<CampaignDetailType | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadDetail(silent = false) {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const res = await fetch(`/api/sentinel/campaigns/${encodeURIComponent(campaignId)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as CampaignDetailType;
        if (!cancelled) {
          setDetail(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load detail');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    }

    void loadDetail();

    const shouldAutoRefresh =
      campaign.status === 'running' || campaign.status === 'planning' || campaign.status === 'pending';
    if (!shouldAutoRefresh) {
      return () => {
        cancelled = true;
      };
    }

    const timer = setInterval(() => {
      void loadDetail(true);
    }, 15000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [campaignId, campaign.status]);

  if (loading) {
    return <div style={{ padding: 12, color: '#888', fontSize: 12 }}>Loading campaign detail...</div>;
  }

  if (error) {
    return <div style={{ padding: 12, color: '#f87171', fontSize: 12 }}>Error: {error}</div>;
  }

  if (!detail) return null;

  const isIterative = campaign.mode === 'iterative';
  const isDistributed = campaign.mode === 'distributed';
  const burn = getCampaignBudgetBurn(campaign);
  const runningFeatures = detail.features.filter((feature) => feature.status === 'running');
  const failedFeatures = detail.features.filter((feature) => feature.status === 'failed');
  const waitingFeatures = detail.features.filter((feature) => isWaitingOnDependencies(feature, detail.features));
  const linkedSessions = buildLinkedSessions(detail.features, sessions);
  const linkedPrs = detail.features.filter((feature) => Boolean(feature.prUrl));
  const latestActivity = getLatestActivity(campaign, detail.features, sessionEvents);
  const timeline = buildTimeline(campaign, detail.features, sessionEvents, campaignEvents);

  return (
    <div style={{ padding: 14, display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(280px, 1fr)', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <section style={panelStyle}>
          <div style={panelHeaderStyle}>
            <div>
              <div style={eyebrowStyle}>Execution</div>
              <h4 style={{ margin: '4px 0 0', fontSize: 14 }}>Current activity</h4>
            </div>
            <button
              onClick={() => {
                setRefreshing(true);
                void fetch(`/api/sentinel/campaigns/${encodeURIComponent(campaignId)}`)
                  .then(async (res) => {
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    return (await res.json()) as CampaignDetailType;
                  })
                  .then((data) => {
                    setDetail(data);
                    setError(null);
                  })
                  .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load detail'))
                  .finally(() => setRefreshing(false));
              }}
              style={secondaryButtonStyle}
            >
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
            <SummaryStat label="Running now" value={String(runningFeatures.length)} accent="#60a5fa" />
            <SummaryStat label="Failed" value={String(failedFeatures.length)} accent="#f87171" />
            <SummaryStat label="Waiting on deps" value={String(waitingFeatures.length)} accent="#fbbf24" />
            <SummaryStat label="Last activity" value={formatRelativeTime(latestActivity)} accent="#c4b5fd" />
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 10,
              marginTop: 12,
            }}
          >
            <SignalList
              title="Running now"
              empty="No features running right now"
              items={runningFeatures.map((feature) => ({
                id: feature.name,
                title: feature.name,
                meta: feature.sessionId ? `session ${feature.sessionId.slice(0, 8)}` : 'awaiting session',
                action: feature.sessionId ? { label: 'Open session', sessionId: feature.sessionId } : undefined,
              }))}
              onOpenSession={onOpenSession}
              tone="info"
            />
            <SignalList
              title="Failed recently"
              empty="No failed features"
              items={failedFeatures.slice(0, 4).map((feature) => ({
                id: feature.name,
                title: feature.name,
                meta: feature.prUrl ? `PR #${feature.prNumber}` : feature.branch || 'No PR yet',
                href: feature.prUrl,
                action: feature.sessionId ? { label: 'Inspect session', sessionId: feature.sessionId } : undefined,
              }))}
              onOpenSession={onOpenSession}
              tone="critical"
            />
            <SignalList
              title="Waiting on dependencies"
              empty="No dependency bottlenecks"
              items={waitingFeatures.slice(0, 4).map((feature) => ({
                id: feature.name,
                title: feature.name,
                meta: feature.dependsOn?.join(', ') ?? 'Pending',
              }))}
              onOpenSession={onOpenSession}
              tone="warning"
            />
          </div>
        </section>

        <section style={panelStyle}>
          <div style={panelHeaderStyle}>
            <div>
              <div style={eyebrowStyle}>Timeline</div>
              <h4 style={{ margin: '4px 0 0', fontSize: 14 }}>Recent activity</h4>
            </div>
            <div style={{ fontSize: 11, color: '#666' }}>{timeline.length} events</div>
          </div>
          {timeline.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {timeline.slice(0, 12).map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    gap: 10,
                    padding: '8px 10px',
                    background: '#202020',
                    border: '1px solid #2f2f2f',
                    borderRadius: 8,
                  }}
                >
                  <div
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: toneColors[item.tone],
                      marginTop: 5,
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                      <div style={{ fontSize: 12, color: '#e5e5e5' }}>{item.title}</div>
                      <div style={{ fontSize: 10, color: '#777', whiteSpace: 'nowrap' }}>
                        {formatRelativeTime(item.timestamp)}
                      </div>
                    </div>
                    {item.detail && <div style={{ marginTop: 3, fontSize: 11, color: '#8a8a8a' }}>{item.detail}</div>}
                    {item.action?.sessionId && onOpenSession && (
                      <button
                        onClick={() => onOpenSession(item.action?.sessionId)}
                        style={{ ...linkButtonStyle, marginTop: 6 }}
                      >
                        {item.action.label}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: '#666', fontSize: 12 }}>No recent activity available yet.</div>
          )}
        </section>

        {detail.features.length > 0 && (
          <section style={panelStyle}>
            <div style={panelHeaderStyle}>
              <div>
                <div style={eyebrowStyle}>Work graph</div>
                <h4 style={{ margin: '4px 0 0', fontSize: 14 }}>
                  Features ({detail.features.filter((feature) => feature.status === 'completed').length}/
                  {detail.features.length})
                </h4>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {detail.features.map((feature) => (
                <FeatureRow
                  key={feature.name}
                  feature={feature}
                  isDistributed={isDistributed}
                  onOpenSession={onOpenSession}
                />
              ))}
            </div>
          </section>
        )}

        {isIterative && (detail.completedWork?.length ?? 0) + (detail.failedWork?.length ?? 0) > 0 && (
          <section style={panelStyle}>
            <div style={panelHeaderStyle}>
              <div>
                <div style={eyebrowStyle}>Iteration output</div>
                <h4 style={{ margin: '4px 0 0', fontSize: 14 }}>Work items</h4>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {detail.completedWork?.map((work) => (
                <WorkRow key={work.id} work={work} type="completed" />
              ))}
              {detail.failedWork?.map((work) => (
                <WorkRow key={work.id} work={work} type="failed" />
              ))}
            </div>
          </section>
        )}
      </div>

      <aside style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <section style={panelStyle}>
          <div style={eyebrowStyle}>Mission panel</div>
          <h4 style={{ margin: '4px 0 10px', fontSize: 14 }}>Campaign summary</h4>
          <div style={{ display: 'grid', gap: 8 }}>
            <KeyValue
              label="Status"
              value={campaign.status}
              valueColor={featureStatusColors[campaign.status] ?? '#ddd'}
            />
            <KeyValue label="Mode" value={campaign.mode} />
            <KeyValue label="Created" value={new Date(campaign.createdAt).toLocaleString()} />
            <KeyValue label="Updated" value={new Date(campaign.updatedAt).toLocaleString()} />
            <KeyValue label="Cost" value={`$${campaign.totalCost.toFixed(2)}`} />
            {burn !== null && (
              <KeyValue
                label="Budget burn"
                value={`${(burn * 100).toFixed(0)}%`}
                valueColor={burn >= 0.85 ? '#fbbf24' : '#ddd'}
              />
            )}
            {isIterative && campaign.currentIteration !== undefined && (
              <KeyValue label="Iteration" value={`${campaign.currentIteration}/${campaign.maxIterations ?? '?'}`} />
            )}
            {isDistributed && campaign.clusterTier && <KeyValue label="Cluster tier" value={campaign.clusterTier} />}
            {isDistributed && campaign.maxParallelism !== undefined && campaign.maxParallelism > 0 && (
              <KeyValue label="Parallelism" value={String(campaign.maxParallelism)} />
            )}
          </div>
        </section>

        <section style={panelStyle}>
          <div style={eyebrowStyle}>Artifacts</div>
          <h4 style={{ margin: '4px 0 10px', fontSize: 14 }}>Linked assets</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <ArtifactCard title="Sessions" subtitle={`${linkedSessions.length} linked`} tone="#60a5fa">
              {linkedSessions.length > 0 ? (
                linkedSessions.slice(0, 4).map((session) => (
                  <button key={session.id} onClick={() => onOpenSession?.(session.id)} style={linkButtonStyle}>
                    {session.task || `Session ${session.id.slice(0, 8)}`}
                  </button>
                ))
              ) : (
                <ArtifactEmptyState>
                  Session links appear here when features have active or completed sessions.
                </ArtifactEmptyState>
              )}
            </ArtifactCard>

            <ArtifactCard title="Pull requests" subtitle={`${linkedPrs.length} linked`} tone="#22c55e">
              {linkedPrs.length > 0 ? (
                linkedPrs.slice(0, 4).map((feature) => (
                  <a
                    key={`${feature.name}-${feature.prUrl}`}
                    href={feature.prUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={linkButtonStyle}
                  >
                    {feature.name} · PR #{feature.prNumber}
                  </a>
                ))
              ) : (
                <ArtifactEmptyState>PR links appear here when campaign features open pull requests.</ArtifactEmptyState>
              )}
            </ArtifactCard>

            <ArtifactCard title="North star" subtitle="Launch definition" tone="#c4b5fd">
              <div style={{ fontSize: 11, color: '#bbb', wordBreak: 'break-all' }}>
                {detail.northStarPath || 'Embedded north-star YAML'}
              </div>
            </ArtifactCard>
          </div>
        </section>
      </aside>
    </div>
  );
}

function SummaryStat({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div style={{ background: '#202020', border: '1px solid #2f2f2f', borderRadius: 8, padding: '10px 12px' }}>
      <div style={{ fontSize: 18, fontWeight: 700, color: accent }}>{value}</div>
      <div style={{ marginTop: 4, fontSize: 11, color: '#777' }}>{label}</div>
    </div>
  );
}

function SignalList({
  title,
  empty,
  items,
  tone,
  onOpenSession,
}: {
  title: string;
  empty: string;
  items: Array<{
    id: string;
    title: string;
    meta: string;
    href?: string;
    action?: { label: string; sessionId?: string };
  }>;
  tone: 'info' | 'warning' | 'critical';
  onOpenSession?: (sessionId?: string) => void;
}) {
  return (
    <div style={{ background: '#202020', border: `1px solid ${toneColors[tone]}33`, borderRadius: 8, padding: 10 }}>
      <div style={{ fontSize: 11, color: '#8b8b8b', textTransform: 'uppercase', letterSpacing: 0.8 }}>{title}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
        {items.length > 0 ? (
          items.map((item) => (
            <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: 12, color: '#e5e5e5' }}>{item.title}</div>
              <div style={{ fontSize: 11, color: '#8a8a8a' }}>{item.meta}</div>
              {item.href && (
                <a href={item.href} target="_blank" rel="noreferrer" style={linkButtonStyle}>
                  Open PR
                </a>
              )}
              {item.action?.sessionId && onOpenSession && (
                <button onClick={() => onOpenSession(item.action?.sessionId)} style={linkButtonStyle}>
                  {item.action.label}
                </button>
              )}
            </div>
          ))
        ) : (
          <div style={{ fontSize: 12, color: '#666' }}>{empty}</div>
        )}
      </div>
    </div>
  );
}

function ArtifactCard({
  title,
  subtitle,
  tone,
  children,
}: {
  title: string;
  subtitle: string;
  tone: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ background: '#202020', border: `1px solid ${tone}33`, borderRadius: 8, padding: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ fontSize: 12, color: '#e5e5e5' }}>{title}</div>
        <div style={{ fontSize: 10, color: '#777' }}>{subtitle}</div>
      </div>
      <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>{children}</div>
    </div>
  );
}

function ArtifactEmptyState({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 11, color: '#666' }}>{children}</div>;
}

function KeyValue({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12 }}>
      <span style={{ color: '#777' }}>{label}</span>
      <span style={{ color: valueColor ?? '#ddd', textAlign: 'right' }}>{value}</span>
    </div>
  );
}

function FeatureRow({
  feature: featureItem,
  isDistributed,
  onOpenSession,
}: {
  feature: CampaignFeature;
  isDistributed: boolean;
  onOpenSession?: (sessionId?: string) => void;
}) {
  const [showDeps, setShowDeps] = useState(false);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 10px',
        background: '#202020',
        borderRadius: 8,
        border: '1px solid #2f2f2f',
        fontSize: 12,
      }}
    >
      <FeatureStatusIcon status={featureItem.status} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 500 }}>{featureItem.name}</span>
          {featureItem.prUrl && (
            <a
              href={featureItem.prUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={inlineLinkStyle}
              onClick={(e) => e.stopPropagation()}
            >
              PR #{featureItem.prNumber}
            </a>
          )}
          {featureItem.sessionId && onOpenSession && (
            <button onClick={() => onOpenSession(featureItem.sessionId)} style={inlineButtonStyle}>
              Session {featureItem.sessionId.slice(0, 8)}
            </button>
          )}
        </div>
        {featureItem.description && (
          <div
            style={{
              fontSize: 11,
              color: '#888',
              marginTop: 3,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {featureItem.description}
          </div>
        )}
        {featureItem.dependsOn && featureItem.dependsOn.length > 0 && (
          <div>
            <button onClick={() => setShowDeps(!showDeps)} style={inlineButtonStyle}>
              {showDeps ? 'Hide deps' : `Deps (${featureItem.dependsOn.length})`}
            </button>
            {showDeps && (
              <div style={{ fontSize: 10, color: '#666', marginTop: 2 }}>{featureItem.dependsOn.join(', ')}</div>
            )}
          </div>
        )}
      </div>

      {isDistributed && featureItem.nodeId && (
        <span style={{ fontSize: 10, color: '#06b6d4' }}>{featureItem.nodeId.slice(0, 8)}</span>
      )}

      {featureItem.score > 0 && (
        <span
          style={{
            fontSize: 11,
            color: featureItem.score >= 7 ? '#22c55e' : featureItem.score >= 4 ? '#f59e0b' : '#ef4444',
          }}
        >
          {featureItem.score.toFixed(1)}
        </span>
      )}

      <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#aaa' }}>${featureItem.cost.toFixed(2)}</span>

      {featureItem.branch && (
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
          {featureItem.branch}
        </span>
      )}
    </div>
  );
}

function WorkRow({ work: workItem, type }: { work: WorkSummary; type: 'completed' | 'failed' }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      style={{ padding: '8px 10px', background: '#202020', borderRadius: 8, border: '1px solid #2f2f2f', fontSize: 12 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {type === 'completed' ? (
          <span style={{ color: '#22c55e' }}>&#10003;</span>
        ) : (
          <span
            style={{ color: '#ef4444', cursor: workItem.error ? 'pointer' : 'default' }}
            onClick={() => workItem.error && setExpanded(!expanded)}
          >
            &#10007;
          </span>
        )}
        <span style={{ flex: 1, fontWeight: 500 }}>{workItem.title}</span>
        {workItem.cost > 0 && (
          <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#aaa' }}>${workItem.cost.toFixed(2)}</span>
        )}
      </div>
      {workItem.description && (
        <div style={{ fontSize: 11, color: '#888', marginTop: 4, marginLeft: 20 }}>{workItem.description}</div>
      )}
      {expanded && workItem.error && (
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
          {workItem.error}
        </div>
      )}
    </div>
  );
}

function buildLinkedSessions(features: CampaignFeature[], sessions: SessionInfo[]): SessionInfo[] {
  const ids = new Set(features.map((feature) => feature.sessionId).filter(Boolean));
  return sessions.filter((session) => ids.has(session.id));
}

function isWaitingOnDependencies(feature: CampaignFeature, features: CampaignFeature[]): boolean {
  if (feature.status !== 'pending' || !feature.dependsOn?.length) return false;
  const completed = new Set(
    features.filter((candidate) => candidate.status === 'completed').map((candidate) => candidate.name),
  );
  return feature.dependsOn.some((dependency) => !completed.has(dependency));
}

function buildTimeline(
  campaign: CampaignInfo,
  features: CampaignFeature[],
  sessionEvents: Record<string, SessionEventData[]>,
  campaignEvents: CampaignRealtimeEvent[],
): TimelineItem[] {
  const items: TimelineItem[] = [
    {
      id: `campaign-created-${campaign.id}`,
      timestamp: campaign.createdAt,
      title: `Campaign created`,
      detail: campaign.name,
      tone: 'info',
    },
  ];

  for (const feature of features) {
    if (feature.startedAt) {
      items.push({
        id: `${feature.name}-started`,
        timestamp: feature.startedAt,
        title: `Feature started`,
        detail: feature.name,
        tone: 'info',
        action: feature.sessionId ? { label: 'Open session', sessionId: feature.sessionId } : undefined,
      });
    }
    if (feature.completedAt) {
      items.push({
        id: `${feature.name}-completed`,
        timestamp: feature.completedAt,
        title: feature.status === 'failed' ? 'Feature failed' : 'Feature completed',
        detail: feature.name,
        tone: feature.status === 'failed' ? 'critical' : 'success',
        action: feature.sessionId ? { label: 'Open session', sessionId: feature.sessionId } : undefined,
      });
    }
    const events = feature.sessionId ? (sessionEvents[feature.sessionId] ?? []) : [];
    for (const event of events.slice(-3)) {
      items.push({
        id: `${feature.name}-${event.timestamp}-${event.eventType}`,
        timestamp: event.timestamp,
        title: `${feature.name} · ${event.phase || event.agentRole}`,
        detail: event.message,
        tone: event.eventType.includes('failed')
          ? 'critical'
          : event.eventType.includes('completed')
            ? 'success'
            : 'info',
        action: feature.sessionId ? { label: 'Open session', sessionId: feature.sessionId } : undefined,
      });
    }
  }

  const featureNames = new Set(features.map((feature) => feature.name));
  const sessionIds = new Set(features.map((feature) => feature.sessionId).filter(Boolean));
  for (const event of campaignEvents) {
    if (
      event.campaignId === campaign.id ||
      (event.sessionId && sessionIds.has(event.sessionId)) ||
      (event.featureName && featureNames.has(event.featureName))
    ) {
      items.push({
        id: `live-${event.id}`,
        timestamp: event.timestamp,
        title: event.title,
        detail: event.detail,
        tone: toTimelineTone(event.eventType),
        action: event.sessionId ? { label: 'Open session', sessionId: event.sessionId } : undefined,
      });
    }
  }

  return items.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
}

function toTimelineTone(eventType: string): TimelineItem['tone'] {
  const normalized = eventType.toLowerCase();
  if (normalized.includes('fail') || normalized.includes('error') || normalized.includes('stop')) return 'critical';
  if (normalized.includes('pause') || normalized.includes('warning')) return 'warning';
  if (normalized.includes('complete') || normalized.includes('resume')) return 'success';
  return 'info';
}

function getLatestActivity(
  campaign: CampaignInfo,
  features: CampaignFeature[],
  sessionEvents: Record<string, SessionEventData[]>,
): string {
  let latest = Date.parse(campaign.updatedAt) || Date.parse(campaign.createdAt) || Date.now();

  for (const feature of features) {
    if (feature.startedAt) latest = Math.max(latest, Date.parse(feature.startedAt) || 0);
    if (feature.completedAt) latest = Math.max(latest, Date.parse(feature.completedAt) || 0);
    const events = feature.sessionId ? (sessionEvents[feature.sessionId] ?? []) : [];
    for (const event of events) {
      latest = Math.max(latest, Date.parse(event.timestamp) || 0);
    }
  }

  return new Date(latest).toISOString();
}

const panelStyle: React.CSSProperties = {
  background: '#181818',
  border: '1px solid #2c2c2c',
  borderRadius: 10,
  padding: 12,
};

const panelHeaderStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  marginBottom: 10,
};

const eyebrowStyle: React.CSSProperties = {
  fontSize: 10,
  color: '#777',
  textTransform: 'uppercase',
  letterSpacing: 0.9,
};

const secondaryButtonStyle: React.CSSProperties = {
  padding: '6px 10px',
  background: 'transparent',
  border: '1px solid #3b3b3b',
  borderRadius: 6,
  color: '#d4d4d4',
  cursor: 'pointer',
  fontSize: 11,
};

const linkButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  width: 'fit-content',
  padding: '4px 8px',
  background: 'transparent',
  border: '1px solid #334155',
  borderRadius: 6,
  color: '#93c5fd',
  cursor: 'pointer',
  fontSize: 11,
  textDecoration: 'none',
};

const inlineLinkStyle: React.CSSProperties = {
  color: '#60a5fa',
  fontSize: 11,
  textDecoration: 'none',
};

const inlineButtonStyle: React.CSSProperties = {
  padding: '2px 6px',
  background: 'transparent',
  border: '1px solid #334155',
  borderRadius: 999,
  color: '#93c5fd',
  cursor: 'pointer',
  fontSize: 10,
};
