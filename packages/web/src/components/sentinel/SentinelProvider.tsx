import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import type {
  ClusterState,
  NodeCapability,
  JobInfo,
  SessionInfo,
  ProposalInfo,
  MetricsSummary,
  CampaignInfo,
  CampaignRealtimeEvent,
  AlertNotification,
  SentinelEvent,
  SessionEventData,
  ElectionInfo,
  ProjectInfo,
  RequestInfo,
  RequestRealtimeEvent,
} from './types';
import { buildWsUrl } from '../../utils/auth';

export interface SentinelData {
  cluster: ClusterState | null;
  nodes: NodeCapability[];
  jobs: JobInfo[];
  sessions: SessionInfo[];
  proposals: ProposalInfo[];
  campaigns: CampaignInfo[];
  projects: ProjectInfo[];
  requests: RequestInfo[];
  metrics: MetricsSummary | null;
  election: ElectionInfo | null;
  alerts: AlertNotification[];
  sessionEvents: Record<string, SessionEventData[]>;
  campaignEvents: CampaignRealtimeEvent[];
  requestEvents: RequestRealtimeEvent[];
  loading: boolean;
  error: string | null;
  gatewayOnline: boolean;
  refresh: () => void;
  dismissAlert: (id: string) => void;
  clearAlerts: () => void;
}

const SentinelContext = createContext<SentinelData>({
  cluster: null,
  nodes: [],
  jobs: [],
  sessions: [],
  proposals: [],
  campaigns: [],
  projects: [],
  requests: [],
  metrics: null,
  election: null,
  alerts: [],
  sessionEvents: {},
  campaignEvents: [],
  requestEvents: [],
  loading: true,
  error: null,
  gatewayOnline: true,
  refresh: () => {},
  dismissAlert: () => {},
  clearAlerts: () => {},
});

export function useSentinel(): SentinelData {
  return useContext(SentinelContext);
}

interface SentinelProviderProps {
  children: React.ReactNode;
  onAlert?: (alert: AlertNotification) => void;
}

export function buildRequestTransitionAlert(event: RequestRealtimeEvent): AlertNotification | null {
  if (event.type !== 'request.transitioned') return null;
  const toStatus = typeof event.payload?.toStatus === 'string' ? event.payload.toStatus : '';
  if (toStatus !== 'done' && toStatus !== 'rejected' && toStatus !== 'blocked') return null;
  const request = (event.payload?.request as { title?: string } | undefined) ?? undefined;
  const title = request?.title || `Request ${event.requestId}`;
  const severity = toStatus === 'blocked' ? 'warning' : toStatus === 'rejected' ? 'error' : 'info';
  return {
    id: `request-${event.requestId}-${event.at}`,
    severity,
    title: `Request ${toStatus}: ${title}`,
    message: `Status changed to ${toStatus.replace('_', ' ')} by ${event.actor}.`,
    timestamp: event.at,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function prettifyEventType(eventType: string): string {
  return eventType
    .replace(/^Event/, '')
    .replace(/[._-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function extractCampaignRealtimeEvent(
  eventType: string,
  payload: SentinelEvent | Record<string, unknown>,
): CampaignRealtimeEvent | null {
  const root = asRecord(payload) ?? {};
  const campaign = asRecord(root['campaign']);
  const feature = asRecord(root['feature']);
  const normalized = eventType.toLowerCase();
  const typeValue = asString(root['type'])?.toLowerCase() ?? '';
  const campaignId =
    asString(campaign?.['campaignId']) ??
    asString(campaign?.['id']) ??
    asString(root['campaignId']) ??
    asString(feature?.['campaignId']);
  const sessionId =
    asString(feature?.['sessionId']) ??
    asString(campaign?.['sessionId']) ??
    asString(root['sessionId']) ??
    asString(root['job'] && asRecord(root['job'])?.['sessionId']);
  const featureName =
    asString(feature?.['name']) ?? asString(root['featureName']) ?? asString(campaign?.['featureName']);
  const nodeId =
    asString(campaign?.['nodeId']) ??
    asString(feature?.['nodeId']) ??
    asString(root['nodeId']) ??
    asString(root['node'] && asRecord(root['node'])?.['nodeId']);
  const batchId = asString(campaign?.['batchId']) ?? asString(root['batchId']);

  const hasCampaignSignal =
    normalized.includes('campaign') ||
    normalized.includes('feature') ||
    normalized.includes('batch') ||
    normalized.includes('nodeassigned') ||
    normalized.includes('node_assigned') ||
    normalized.includes('node.assigned') ||
    typeValue.includes('campaign') ||
    Boolean(campaignId) ||
    Boolean(featureName && sessionId);

  if (!hasCampaignSignal) return null;

  let title = prettifyEventType(eventType);
  if (normalized.includes('campaign') && normalized.includes('start')) title = 'Campaign started';
  else if (normalized.includes('campaign') && normalized.includes('pause')) title = 'Campaign paused';
  else if (normalized.includes('campaign') && normalized.includes('resume')) title = 'Campaign resumed';
  else if (normalized.includes('campaign') && normalized.includes('stop')) title = 'Campaign stopped';
  else if (normalized.includes('feature') && normalized.includes('start')) title = 'Feature started';
  else if (normalized.includes('feature') && (normalized.includes('complete') || normalized.includes('completed')))
    title = 'Feature completed';
  else if (normalized.includes('feature') && normalized.includes('fail')) title = 'Feature failed';
  else if (normalized.includes('batch') && normalized.includes('start')) title = 'Batch started';
  else if (normalized.includes('node') && normalized.includes('assign')) title = 'Node assigned';

  const detailParts = [
    featureName,
    asString(campaign?.['message']) ?? asString(root['message']),
    nodeId ? `node ${nodeId}` : undefined,
    batchId ? `batch ${batchId}` : undefined,
  ].filter(Boolean);

  const timestamp = asString(root['timestamp']) ?? asString(root['at']) ?? new Date().toISOString();
  const raw = root;
  const id =
    asString(root['eventId']) ?? `${eventType}-${timestamp}-${campaignId ?? featureName ?? sessionId ?? 'unknown'}`;

  return {
    id,
    campaignId,
    sessionId,
    featureName,
    nodeId,
    batchId,
    title,
    detail: detailParts.join(' · ') || undefined,
    timestamp,
    eventType,
    raw,
  };
}

export function SentinelProvider({ children, onAlert }: SentinelProviderProps) {
  const [cluster, setCluster] = useState<ClusterState | null>(null);
  const [jobs, setJobs] = useState<JobInfo[]>([]);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [proposals, setProposals] = useState<ProposalInfo[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignInfo[]>([]);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [requests, setRequests] = useState<RequestInfo[]>([]);
  const [metrics, setMetrics] = useState<MetricsSummary | null>(null);
  const [election, setElection] = useState<ElectionInfo | null>(null);
  const [alerts, setAlerts] = useState<AlertNotification[]>([]);
  const [sessionEvents, setSessionEvents] = useState<Record<string, SessionEventData[]>>({});
  const [campaignEvents, setCampaignEvents] = useState<CampaignRealtimeEvent[]>([]);
  const [requestEvents, setRequestEvents] = useState<RequestRealtimeEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [gatewayOnline, setGatewayOnline] = useState(true);
  const wsRef = useRef<WebSocket | null>(null);
  const onAlertRef = useRef(onAlert);

  // Keep ref in sync without re-creating the WS effect
  useEffect(() => {
    onAlertRef.current = onAlert;
  }, [onAlert]);

  const fetchingRef = useRef(false);

  const fetchAll = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      setLoading(true);
      setError(null);

      const [clusterRes, jobsRes, sessionsRes, proposalsRes, metricsRes, campaignsRes, projectsRes, requestsRes] =
        await Promise.all([
          fetch('/api/sentinel/cluster'),
          fetch('/api/sentinel/jobs'),
          fetch('/api/sentinel/sessions'),
          fetch('/api/sentinel/proposals'),
          fetch('/api/sentinel/metrics'),
          fetch('/api/sentinel/campaigns'),
          fetch('/api/sentinel/projects'),
          fetch('/api/sentinel/requests'),
        ]);

      const clusterData = clusterRes.ok ? ((await clusterRes.json()) as ClusterState) : null;
      const jobsData = jobsRes.ok ? ((await jobsRes.json()) as JobInfo[]) : null;
      const sessionsData = sessionsRes.ok ? ((await sessionsRes.json()) as SessionInfo[]) : null;
      const proposalsData = proposalsRes.ok ? ((await proposalsRes.json()) as ProposalInfo[]) : null;
      const metricsData = metricsRes.ok ? ((await metricsRes.json()) as MetricsSummary) : null;
      const campaignsData = campaignsRes.ok ? ((await campaignsRes.json()) as CampaignInfo[]) : null;
      const projectsData = projectsRes.ok ? ((await projectsRes.json()) as ProjectInfo[]) : null;
      const requestsData = requestsRes.ok ? ((await requestsRes.json()) as RequestInfo[]) : null;

      if (clusterData) setCluster(clusterData);
      if (jobsData) setJobs(jobsData);
      if (sessionsData) setSessions(sessionsData);
      if (proposalsData) setProposals(proposalsData);
      if (metricsData) setMetrics(metricsData);
      if (campaignsData) setCampaigns(campaignsData);
      if (projectsData) setProjects(projectsData);
      if (requestsData) setRequests(requestsData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch cluster state');
    } finally {
      setLoading(false);
      fetchingRef.current = false;
    }
  }, []);

  // WebSocket for real-time updates
  useEffect(() => {
    const ws = new WebSocket(buildWsUrl('/ws/sentinel', {}));
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          eventType?: string;
          data?: unknown;
          message?: string;
          online?: boolean;
        };
        switch (msg.type) {
          case 'cluster':
            setCluster(msg.data as ClusterState);
            break;
          case 'jobs':
            setJobs(msg.data as JobInfo[]);
            break;
          case 'sessions':
            setSessions(msg.data as SessionInfo[]);
            break;
          case 'proposals':
            setProposals(msg.data as ProposalInfo[]);
            break;
          case 'campaigns':
            setCampaigns(msg.data as CampaignInfo[]);
            break;
          case 'requests':
            setRequests(msg.data as RequestInfo[]);
            break;
          case 'request_event':
            setRequestEvents((prev) => [msg.data as RequestRealtimeEvent, ...prev].slice(0, 200));
            {
              const requestEvent = msg.data as RequestRealtimeEvent;
              const notification = buildRequestTransitionAlert(requestEvent);
              if (notification) {
                setAlerts((prev) => [notification, ...prev].slice(0, 50));
                onAlertRef.current?.(notification);
              }
            }
            break;
          case 'election':
            setElection(msg.data as ElectionInfo);
            break;
          case 'event': {
            const ev = msg.data as SentinelEvent;
            // Handle alert events
            if (ev.alert) {
              const notification: AlertNotification = {
                id: ev.eventId,
                severity: ev.alert.severity,
                title: ev.alert.title,
                message: ev.alert.message,
                sourceNodeId: ev.alert.sourceNodeId,
                sourceJobId: ev.alert.sourceJobId,
                timestamp: ev.timestamp,
              };
              setAlerts((prev) => [notification, ...prev].slice(0, 50));
              onAlertRef.current?.(notification);
            }
            // Handle session events
            if (ev.session && ev.type.startsWith('session_')) {
              const sessionEvt: SessionEventData = {
                phase: ev.session.phase,
                agentRole: ev.session.agentRole,
                message: ev.session.message,
                progress: ev.session.progress,
                timestamp: ev.timestamp,
                eventType: ev.type,
              };
              setSessionEvents((prev) => {
                const sid = ev.session!.sessionId;
                const existing = prev[sid] ?? [];
                return { ...prev, [sid]: [...existing, sessionEvt].slice(-100) };
              });
            }
            const campaignEvent = extractCampaignRealtimeEvent(msg.eventType ?? ev.type, ev);
            if (campaignEvent) {
              setCampaignEvents((prev) => [campaignEvent, ...prev].slice(0, 250));
            }
            break;
          }
          case 'gateway_status':
            setGatewayOnline(msg.online ?? true);
            break;
          case 'error':
            setError(msg.message ?? 'Unknown error');
            break;
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onerror = () => {
      setGatewayOnline(false);
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, []);

  // Initial fetch
  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const refresh = useCallback(() => {
    if (wsRef.current?.readyState === 1) {
      wsRef.current.send(JSON.stringify({ type: 'refresh' }));
    } else {
      void fetchAll();
    }
  }, [fetchAll]);

  const dismissAlert = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const clearAlerts = useCallback(() => {
    setAlerts([]);
  }, []);

  const nodes = cluster?.nodes ?? [];

  const value: SentinelData = {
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
    campaignEvents,
    requestEvents,
    loading,
    error,
    gatewayOnline,
    refresh,
    dismissAlert,
    clearAlerts,
  };

  return <SentinelContext.Provider value={value}>{children}</SentinelContext.Provider>;
}
