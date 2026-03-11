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
  phase?: string;
  startedAt: string;
  cost: number;
  model: string;
  reviewScore?: number;
  reviewPassed?: boolean;
  reviewMode?: string;
  roleCosts?: Record<string, number>;
  roleTiers?: Record<string, string>;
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

export interface ClusterSnapshot {
  timestamp: string;
  onlineNodes: number;
  tokensPerSec: number;
  totalCostUsd: number;
  activeJobs: number;
  queuedJobs: number;
  completedJobs: number;
  failedJobs: number;
}

export interface JobEventInfo {
  timestamp: string;
  jobId: string;
  sessionId: string;
  nodeId: string;
  eventType: string;
  model: string;
}

export interface WindowSummary {
  totalQueued: number;
  totalStarted: number;
  totalCompleted: number;
  totalFailed: number;
  avgQueueTimeMs: number;
  avgRunTimeMs: number;
  snapshotCount: number;
}

export interface MetricsSummary {
  lastHour: WindowSummary | null;
  last24h: WindowSummary | null;
  recentSnapshots: ClusterSnapshot[];
  recentJobs: JobEventInfo[];
}

// --- Campaign types ---

export interface CampaignInfo {
  id: string;
  name: string;
  status: string;
  mode: string;
  totalFeatures: number;
  completedCount: number;
  failedCount: number;
  totalCost: number;
  budget: number;
  createdAt: string;
  updatedAt: string;
  currentIteration?: number;
  maxIterations?: number;
  clusterTier?: string;
  maxParallelism?: number;
}

export interface CampaignDetail extends CampaignInfo {
  northStarPath: string;
  features: CampaignFeature[];
  completedWork?: WorkSummary[];
  failedWork?: WorkSummary[];
}

export interface CampaignFeature {
  name: string;
  description: string;
  status: string;
  sessionId: string;
  branch: string;
  prNumber?: number;
  prUrl?: string;
  cost: number;
  score: number;
  nodeId?: string;
  dependsOn?: string[];
  startedAt?: string;
  completedAt?: string;
}

export interface WorkSummary {
  id: string;
  title: string;
  description: string;
  cost: number;
  error?: string;
}

// --- Election types ---

export interface LeaderInfo {
  nodeId: string;
  hostname: string;
  electionTerm: number;
  electedAt: string;
  httpAddress: string;
  grpcAddress: string;
  daemonAddress: string;
}

export interface ElectionInfo {
  enabled: boolean;
  leader?: LeaderInfo;
  electionTerm?: number;
  message?: string;
}

// --- Alert & Session event types ---

export interface AlertNotification {
  id: string;
  severity: string;
  title: string;
  message: string;
  sourceNodeId?: string;
  sourceJobId?: string;
  timestamp: string;
}

export interface SessionEventData {
  phase: string;
  agentRole: string;
  message: string;
  progress: number;
  timestamp: string;
  eventType: string;
}

export interface CampaignRealtimeEvent {
  id: string;
  campaignId?: string;
  sessionId?: string;
  featureName?: string;
  nodeId?: string;
  batchId?: string;
  title: string;
  detail?: string;
  timestamp: string;
  eventType: string;
  raw: Record<string, unknown>;
}

export interface FeatureRefineResult {
  task: string;
  priority: number;
  tags: string[];
  relevantFiles: string[];
  assumptions: string[];
  openQuestions: string[];
}

export type RequestType = 'feature' | 'feedback' | 'bug';
export type RequestStatus = 'new' | 'triaged' | 'planned' | 'in_progress' | 'blocked' | 'done' | 'rejected';
export type RequestPriority = 'low' | 'medium' | 'high' | 'critical';
export type RequestImpactArea = 'ux' | 'terminal' | 'editor' | 'agent' | 'infra' | 'other';
export type RequestNextActionOwner = 'none' | 'reporter' | 'team';
export type RequestCommentVisibility = 'internal' | 'public';
export type RequestCommentKind = 'note' | 'status_update' | 'closure_feedback';
export type RequestClosureFeedbackOutcome = 'solved' | 'partially_solved' | 'not_solved';
export type RequestTriageConfidence = 'low' | 'medium' | 'high';
export type RequestTriageRiskSeverity = 'info' | 'warning' | 'danger';
export type RequestTriageRefinementStatus = 'idle' | 'pending' | 'complete' | 'failed';
export type RequestTriageRefinementMode = 'off' | 'manual' | 'background';

export interface ProjectInfo {
  id: string;
  name: string;
  path: string;
  repoUrl?: string;
  createdAt: string;
}

export interface RequestInfo {
  id: string;
  projectId: string;
  type: RequestType;
  title: string;
  description: string;
  status: RequestStatus;
  priority: RequestPriority;
  impactArea: RequestImpactArea;
  affectedUsers?: number;
  isBlocking?: boolean;
  affectedScope?: string;
  duplicateOfId?: string;
  duplicateCount?: number;
  duplicateRequestIds?: string[];
  aggregateAffectedUsers?: number;
  aggregateBlockingCount?: number;
  reproducibility?: string;
  reporter: string;
  assignee?: string;
  watchers?: string[];
  nextActionOwner?: RequestNextActionOwner;
  nextActionLabel?: string;
  nextActionUpdatedAt?: string;
  lastActivityActor?: string;
  lastActivitySummary?: string;
  lastCommentAt?: string;
  lastCommentAuthor?: string;
  lastClosedAt?: string;
  lastClosedBy?: string;
  lastClosedStatus?: Extract<RequestStatus, 'done' | 'rejected'>;
  lastReopenedAt?: string;
  lastReopenedBy?: string;
  lastReopenReason?: string;
  links?: RequestLinkInfo[];
  triage?: RequestTriageInfo;
  createdAt: string;
  updatedAt: string;
}

export type RequestBulkAction = 'transition' | 'set_next_action';

export interface RequestBulkActionResult {
  id: string;
  ok: boolean;
  error?: string;
  request?: RequestInfo | null;
}

export interface RequestBulkActionResponse {
  action: RequestBulkAction;
  total: number;
  succeeded: number;
  failed: number;
  results: RequestBulkActionResult[];
}

export interface RequestTriageRiskFlagInfo {
  code: string;
  label: string;
  severity: RequestTriageRiskSeverity;
}

export interface RequestTriageDuplicateHintInfo {
  requestId: string;
  title: string;
  score: number;
  reasons: string[];
}

export interface RequestLlmRefinementInfo {
  status: RequestTriageRefinementStatus;
  mode: RequestTriageRefinementMode;
  generatedAt?: string;
  summary?: string;
  suggestedPriority?: RequestPriority;
  suggestedImpactArea?: RequestImpactArea;
  missingInformation: string[];
  themes: string[];
  duplicateHints: RequestTriageDuplicateHintInfo[];
  rationale: string[];
  confidence?: RequestTriageConfidence;
  warnings: string[];
  error?: string;
}

export interface RequestTriageInfo {
  suggestedPriority: RequestPriority;
  suggestedImpactArea: RequestImpactArea;
  confidence: RequestTriageConfidence;
  summary: string;
  rationale: string[];
  missingInformation: string[];
  riskFlags: RequestTriageRiskFlagInfo[];
  themes: string[];
  llmRefinement?: RequestLlmRefinementInfo;
}

export interface RequestScreenshotAnalysis {
  summary: string;
  mode?: 'vision' | 'ocr_summary' | 'ocr_text_only';
  suggestedTitle?: string;
  suggestedType?: RequestType;
  suggestedImpactArea?: RequestImpactArea;
  extractedText?: string;
  observations: string[];
  rawResponse?: string;
  unavailableReason?: string;
}

export type RequestAttachmentAnalysisStatus = 'not_requested' | 'pending' | 'processing' | 'complete' | 'failed';

export interface RequestAttachmentInfo {
  id: string;
  requestId: string;
  kind: 'screenshot' | 'attachment';
  filename: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  analysisStatus: RequestAttachmentAnalysisStatus;
  analysisUpdatedAt?: string;
  analysisError?: string;
  analysisCached?: boolean;
  analysis?: RequestScreenshotAnalysis;
  url: string;
}

export interface RequestEventInfo {
  id: string;
  requestId: string;
  actor: string;
  eventType: 'created' | 'updated';
  payload: Record<string, unknown>;
  createdAt: string;
}

export type RequestRealtimeEventType =
  | 'request.created'
  | 'request.updated'
  | 'request.transitioned'
  | 'request.comment_added'
  | 'request.linked'
  | 'request.attachment_added'
  | 'request.attachment_analysis_updated'
  | 'request.triage_refinement_updated';

export interface RequestRealtimeEvent {
  type: RequestRealtimeEventType;
  requestId: string;
  projectId: string;
  at: string;
  actor: string;
  payload?: Record<string, unknown>;
}

export type RequestNotificationKind = 'status_changed' | 'comment_added' | 'next_action' | 'linked_work';
export type RequestDigestCadence = 'off' | 'daily' | 'weekly';

export interface RequestNotificationInfo {
  id: string;
  actor: string;
  requestId: string;
  projectId: string;
  requestTitle: string;
  kind: RequestNotificationKind;
  title: string;
  message: string;
  eventType: RequestRealtimeEventType;
  createdAt: string;
  readAt?: string;
}

export interface RequestDigestPreferenceInfo {
  actor: string;
  cadence: RequestDigestCadence;
  updatedAt: string;
  lastViewedAt?: string;
}

export interface RequestDigestEntryInfo {
  requestId: string;
  projectId: string;
  requestTitle: string;
  status: RequestStatus;
  priority: RequestPriority;
  nextActionOwner: RequestNextActionOwner;
  updatedAt: string;
  lastNotificationAt: string;
  notificationCount: number;
  unreadCount: number;
  kinds: RequestNotificationKind[];
  title: string;
  message: string;
}

export interface RequestDigestInfo {
  actor: string;
  cadence: RequestDigestCadence;
  generatedAt: string;
  windowStartedAt: string;
  projectId?: string;
  lastViewedAt?: string;
  counts: {
    changedRequests: number;
    unreadNotifications: number;
    awaitingReporter: number;
    blocked: number;
    shipped: number;
    highRisk: number;
    newSinceLastViewed: number;
  };
  entries: RequestDigestEntryInfo[];
}

export interface RequestRefinementMetricsInfo {
  generatedAt: string;
  projectId?: string;
  counts: {
    pending: number;
    queued: number;
    manualRefreshes: number;
    succeeded: number;
    failed: number;
    cacheHits: number;
    applied: number;
    disagreed: number;
  };
  rates: {
    applyRate: number;
    disagreementRate: number;
  };
  latencyBuckets: {
    under1s: number;
    under5s: number;
    under15s: number;
    over15s: number;
  };
  lastActivityAt?: string;
  lastSuccessAt?: string;
  lastFailureAt?: string;
}

export interface RequestCommentInfo {
  id: string;
  requestId: string;
  author: string;
  body: string;
  visibility: RequestCommentVisibility;
  kind: RequestCommentKind;
  outcome?: RequestClosureFeedbackOutcome;
  createdAt: string;
}

export type RequestLinkType = 'session' | 'proposal' | 'campaign' | 'pr' | 'commit' | 'doc';

export interface RequestLinkInfo {
  id: string;
  requestId: string;
  linkType: RequestLinkType;
  externalId: string;
  url?: string;
  createdAt: string;
}

export interface SimilarRequestInfo {
  request: RequestInfo;
  score: number;
  reasons: string[];
}

export interface SentinelEvent {
  eventId: string;
  timestamp: string;
  type: string;
  node?: { nodeId: string; newStatus: string; reason: string };
  job?: { jobId: string; sessionId: string; nodeId: string; newStatus: string; error: string };
  session?: {
    sessionId: string;
    phase: string;
    agentRole: string;
    message: string;
    progress: number;
  };
  metrics?: {
    onlineNodes: number;
    activeJobs: number;
    queuedJobs: number;
    tokPerSec: number;
    totalCost: number;
  };
  alert?: {
    severity: string;
    title: string;
    message: string;
    sourceNodeId?: string;
    sourceJobId?: string;
  };
  proposal?: {
    proposalId: string;
    title: string;
    author: string;
    action: string;
  };
}

export interface CampaignTemplate {
  key: string;
  language: string;
  framework?: string;
  name: string;
  goals: string[];
  constraints: string[];
  tenets: string[];
  suggestedFeatures: string[];
}
