export interface GPUInfo {
  name: string;
  vendor: string;
  vramBytes: number;
  vramUsedBytes?: number;
  computeCores: number;
  unifiedMemory: boolean;
  utilizationPercent: number;
}

export interface HardwareInfo {
  ramBytes: number;
  ramAvailableBytes: number;
  cpuCores: number;
  cpuUsagePercent: number;
  gpus: GPUInfo[];
  diskTotalBytes: number;
  diskAvailableBytes: number;
}

export interface ModelInfo {
  modelName: string;
  parameterCount: number;
  vramRequired: number;
  currentlyLoaded: boolean;
  estimatedTokPerSec: number;
  strengths: string[];
  quantization?: string;
  family?: string;
}

export interface NodeCapability {
  nodeId: string;
  hostname: string;
  platform: string;
  arch: string;
  hardware: HardwareInfo;
  models: ModelInfo[];
  status: string;
}

export interface ClusterState {
  nodes: NodeCapability[];
  totalVram: number;
  availableVram: number;
  onlineCount: number;
  totalJobs: number;
  strategy: string;
}

export interface JobInfo {
  id: string;
  type: string;
  status: string;
  model: string;
  nodeId: string;
  priority: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface SessionInfo {
  id: string;
  task: string;
  status: string;
  startedAt: string;
  cost: number;
  model: string;
}

export interface ProposalInfo {
  id: string;
  title: string;
  type: string;
  status: string;
  impact: string;
  author: string;
  createdAt: string;
}
