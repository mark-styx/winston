import { useState, useEffect, useCallback, useRef } from 'react';
import type { ClusterState, NodeCapability, JobInfo, SessionInfo, ProposalInfo } from './types';

interface SentinelData {
  cluster: ClusterState | null;
  nodes: NodeCapability[];
  jobs: JobInfo[];
  sessions: SessionInfo[];
  proposals: ProposalInfo[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useSentinel(): SentinelData {
  const [cluster, setCluster] = useState<ClusterState | null>(null);
  const [jobs, setJobs] = useState<JobInfo[]>([]);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [proposals, setProposals] = useState<ProposalInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const fetchAll = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [clusterRes, jobsRes, sessionsRes, proposalsRes] = await Promise.all([
        fetch('/api/sentinel/cluster'),
        fetch('/api/sentinel/jobs'),
        fetch('/api/sentinel/sessions'),
        fetch('/api/sentinel/proposals'),
      ]);

      if (clusterRes.ok) {
        const data = (await clusterRes.json()) as ClusterState;
        setCluster(data);
      }
      if (jobsRes.ok) {
        const data = (await jobsRes.json()) as JobInfo[];
        setJobs(data);
      }
      if (sessionsRes.ok) {
        const data = (await sessionsRes.json()) as SessionInfo[];
        setSessions(data);
      }
      if (proposalsRes.ok) {
        const data = (await proposalsRes.json()) as ProposalInfo[];
        setProposals(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch cluster state');
    } finally {
      setLoading(false);
    }
  }, []);

  // WebSocket for real-time updates
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/sentinel`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          data?: unknown;
          message?: string;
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
          case 'error':
            setError(msg.message ?? 'Unknown error');
            break;
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onerror = () => {
      setError('WebSocket connection error');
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
    // Send refresh via WebSocket if connected, also re-fetch via HTTP
    if (wsRef.current?.readyState === 1) {
      wsRef.current.send(JSON.stringify({ type: 'refresh' }));
    }
    void fetchAll();
  }, [fetchAll]);

  const nodes = cluster?.nodes ?? [];

  return { cluster, nodes, jobs, sessions, proposals, loading, error, refresh };
}
