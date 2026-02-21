import type {
  ClusterState,
  NodeCapability,
  JobInfo,
  SessionInfo,
  ProposalInfo,
  MetricsSummary,
  SentinelEvent,
  CampaignInfo,
  CampaignDetail,
  CampaignTemplate,
  LeaderInfo,
  ElectionInfo,
  FeatureRefineResult,
} from './types.js';

export class SentinelClient {
  private baseUrl: string;

  constructor(gatewayUrl: string) {
    // Strip trailing slash for consistent URL construction
    this.baseUrl = gatewayUrl.replace(/\/+$/, '');
  }

  /** Returns the current base URL (for leader-change detection). */
  getBaseUrl(): string {
    return this.baseUrl;
  }

  /** Swap the gateway URL when leadership changes. */
  setBaseUrl(url: string): void {
    this.baseUrl = url.replace(/\/+$/, '');
  }

  private async fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...init?.headers,
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Chester gateway ${init?.method ?? 'GET'} ${path} returned ${res.status}: ${body}`);
    }
    return res.json() as Promise<T>;
  }

  async getClusterStatus(): Promise<ClusterState> {
    return this.fetchJson<ClusterState>('/api/cluster');
  }

  async getNodes(): Promise<NodeCapability[]> {
    return this.fetchJson<NodeCapability[]>('/api/nodes');
  }

  async getJobs(): Promise<JobInfo[]> {
    return this.fetchJson<JobInfo[]>('/api/jobs');
  }

  async getSessions(): Promise<SessionInfo[]> {
    return this.fetchJson<SessionInfo[]>('/api/sessions');
  }

  async getProposals(): Promise<ProposalInfo[]> {
    return this.fetchJson<ProposalInfo[]>('/api/proposals');
  }

  async getMetrics(): Promise<MetricsSummary> {
    return this.fetchJson<MetricsSummary>('/api/metrics');
  }

  async cancelJob(jobId: string): Promise<{ jobId: string; wasRunning: boolean; message: string }> {
    return this.fetchJson(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    });
  }

  async cancelSession(sessionId: string): Promise<{ status: string; id: string }> {
    return this.fetchJson(`/api/sessions/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
    });
  }

  async reviewProposal(id: string, action: 'approve' | 'reject', notes?: string): Promise<void> {
    await this.fetchJson<unknown>(`/api/proposals/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: JSON.stringify({ action, notes }),
    });
  }

  async submitFeature(title: string, description?: string, priority?: string): Promise<JobInfo> {
    return this.fetchJson<JobInfo>('/api/features', {
      method: 'POST',
      body: JSON.stringify({ title, description, priority }),
    });
  }

  async refineFeature(rawIdea: string): Promise<FeatureRefineResult> {
    return this.fetchJson<FeatureRefineResult>('/api/features/refine', {
      method: 'POST',
      body: JSON.stringify({ rawIdea }),
    });
  }

  // --- Campaign methods ---

  async getCampaigns(): Promise<CampaignInfo[]> {
    return this.fetchJson<CampaignInfo[]>('/api/campaigns');
  }

  async getCampaign(id: string): Promise<CampaignDetail> {
    return this.fetchJson<CampaignDetail>(`/api/campaigns/${encodeURIComponent(id)}`);
  }

  async startCampaign(req: {
    northStarPath?: string;
    northStarYaml?: string;
    mode?: string;
    budget?: number;
    cluster?: boolean;
  }): Promise<CampaignInfo> {
    return this.fetchJson<CampaignInfo>('/api/campaigns', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  async pauseCampaign(id: string): Promise<void> {
    await this.fetchJson(`/api/campaigns/${encodeURIComponent(id)}/pause`, { method: 'POST' });
  }

  async resumeCampaign(id: string): Promise<void> {
    await this.fetchJson(`/api/campaigns/${encodeURIComponent(id)}/resume`, { method: 'POST' });
  }

  async stopCampaign(id: string): Promise<void> {
    await this.fetchJson(`/api/campaigns/${encodeURIComponent(id)}/stop`, { method: 'POST' });
  }

  async getCampaignTemplates(): Promise<CampaignTemplate[]> {
    return this.fetchJson<CampaignTemplate[]>('/api/campaigns/templates');
  }

  async drainNode(nodeId: string): Promise<{ success: boolean; nodeId: string; message: string }> {
    return this.fetchJson(`/api/nodes/${encodeURIComponent(nodeId)}/drain`, {
      method: 'POST',
    });
  }

  async kickNode(nodeId: string): Promise<{ success: boolean; nodeId: string; message: string }> {
    return this.fetchJson(`/api/nodes/${encodeURIComponent(nodeId)}/kick`, {
      method: 'POST',
    });
  }

  async getLeader(): Promise<{ elected: boolean; leader?: LeaderInfo; message?: string }> {
    return this.fetchJson('/api/leader');
  }

  async getElectionState(): Promise<ElectionInfo> {
    return this.fetchJson<ElectionInfo>('/api/election');
  }

  async health(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/health`, {
        signal: AbortSignal.timeout(5000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Connects to Chester's SSE event stream (/api/events).
   * Returns an AbortController to stop the stream.
   * Calls onEvent for each parsed SSE event, onError on connection loss.
   */
  streamEvents(
    onEvent: (eventType: string, data: SentinelEvent) => void,
    onError: (err: Error) => void,
  ): AbortController {
    const controller = new AbortController();

    const connect = async () => {
      try {
        const res = await fetch(`${this.baseUrl}/api/events`, {
          signal: controller.signal,
          headers: { Accept: 'text/event-stream' },
        });
        if (!res.ok || !res.body) {
          onError(new Error(`SSE connection failed: ${res.status}`));
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          // Split on double newline (SSE event boundary)
          const parts = buffer.split('\n\n');
          buffer = parts.pop()!;

          for (const part of parts) {
            if (!part.trim()) continue;
            let eventType = '';
            let data = '';
            for (const line of part.split('\n')) {
              if (line.startsWith('event: ')) eventType = line.slice(7);
              else if (line.startsWith('data: ')) data = line.slice(6);
            }
            if (eventType && data) {
              try {
                onEvent(eventType, JSON.parse(data) as SentinelEvent);
              } catch {
                // Ignore malformed JSON
              }
            }
          }
        }
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        onError(err instanceof Error ? err : new Error('SSE stream error'));
      }
    };

    void connect();
    return controller;
  }
}
