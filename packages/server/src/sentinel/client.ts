import type { ClusterState, NodeCapability, JobInfo, SessionInfo, ProposalInfo } from './types.js';

export class SentinelClient {
  private baseUrl: string;

  constructor(gatewayUrl: string) {
    // Strip trailing slash for consistent URL construction
    this.baseUrl = gatewayUrl.replace(/\/+$/, '');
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

  async cancelJob(jobId: string): Promise<{ jobId: string; wasRunning: boolean; message: string }> {
    return this.fetchJson(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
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
}
