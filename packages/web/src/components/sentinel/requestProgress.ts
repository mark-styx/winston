import type { CampaignInfo, ProposalInfo, RequestInfo, RequestLinkInfo, RequestStatus, SessionInfo } from './types.js';

export type RequestProgressStage = 'received' | 'triaged' | 'planned' | 'execution' | 'shipped';
export type RequestProgressState = 'complete' | 'current' | 'upcoming';
export type RequestProgressTone = 'neutral' | 'info' | 'success' | 'warning';

export interface RequestProgressStep {
  key: RequestProgressStage;
  label: string;
  state: RequestProgressState;
}

export interface RequestProgressBadge {
  label: string;
  tone: RequestProgressTone;
}

export interface RequestProgressMilestone {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
}

export interface RequestProgressSummary {
  headline: string;
  detail: string;
  stage: RequestProgressStage;
  steps: RequestProgressStep[];
  badges: RequestProgressBadge[];
  milestones: RequestProgressMilestone[];
  outcome?: RequestProgressBadge;
}

interface RequestProgressContext {
  links?: RequestLinkInfo[];
  campaigns?: CampaignInfo[];
  sessions?: SessionInfo[];
  proposals?: ProposalInfo[];
}

const STAGES: Array<{ key: RequestProgressStage; label: string }> = [
  { key: 'received', label: 'Received' },
  { key: 'triaged', label: 'Triaged' },
  { key: 'planned', label: 'Planned' },
  { key: 'execution', label: 'In execution' },
  { key: 'shipped', label: 'Shipped' },
];

const ACTIVE_SESSION_STATUSES = new Set(['queued', 'starting', 'running', 'active', 'pending', 'review']);
const ACTIVE_CAMPAIGN_STATUSES = new Set(['pending', 'planning', 'running', 'paused']);

function formatLinkType(linkType: RequestLinkInfo['linkType']): string {
  switch (linkType) {
    case 'pr':
      return 'PR';
    default:
      return linkType.charAt(0).toUpperCase() + linkType.slice(1);
  }
}

function pushBadge(badges: RequestProgressBadge[], label: string, tone: RequestProgressTone): void {
  if (badges.some((badge) => badge.label === label)) return;
  badges.push({ label, tone });
}

function getStageState(stage: RequestProgressStage, currentStage: RequestProgressStage): RequestProgressState {
  const stageIndex = STAGES.findIndex((entry) => entry.key === stage);
  const currentIndex = STAGES.findIndex((entry) => entry.key === currentStage);
  if (stageIndex < currentIndex) return 'complete';
  if (stageIndex === currentIndex) return 'current';
  return 'upcoming';
}

function getLiveCampaignLabel(campaign: CampaignInfo | undefined): string | null {
  if (!campaign) return null;
  switch (campaign.status) {
    case 'running':
      return 'Campaign running';
    case 'paused':
      return 'Campaign paused';
    case 'planning':
      return 'Campaign planning';
    case 'pending':
      return 'Campaign queued';
    default:
      return 'Campaign linked';
  }
}

function getActiveSessionLabel(session: SessionInfo | undefined): string | null {
  if (!session) return null;
  if (ACTIVE_SESSION_STATUSES.has(session.status.toLowerCase())) return 'Session active';
  return 'Session linked';
}

export function getRequestProgress(request: RequestInfo, context: RequestProgressContext = {}): RequestProgressSummary {
  const links = context.links ?? request.links ?? [];
  const campaignsById = new Map((context.campaigns ?? []).map((campaign) => [campaign.id, campaign]));
  const sessionsById = new Map((context.sessions ?? []).map((session) => [session.id, session]));
  const proposalsById = new Map((context.proposals ?? []).map((proposal) => [proposal.id, proposal]));

  const proposalLinks = links.filter((link) => link.linkType === 'proposal');
  const sessionLinks = links.filter((link) => link.linkType === 'session');
  const campaignLinks = links.filter((link) => link.linkType === 'campaign');
  const prLinks = links.filter((link) => link.linkType === 'pr');
  const commitLinks = links.filter((link) => link.linkType === 'commit');
  const docLinks = links.filter((link) => link.linkType === 'doc');

  const liveCampaigns = campaignLinks
    .map((link) => campaignsById.get(link.externalId))
    .filter((campaign): campaign is CampaignInfo => Boolean(campaign));
  const liveSessions = sessionLinks
    .map((link) => sessionsById.get(link.externalId))
    .filter((session): session is SessionInfo => Boolean(session));
  const liveProposals = proposalLinks
    .map((link) => proposalsById.get(link.externalId))
    .filter((proposal): proposal is ProposalInfo => Boolean(proposal));

  const activeCampaign =
    liveCampaigns.find((campaign) => ACTIVE_CAMPAIGN_STATUSES.has(campaign.status.toLowerCase())) ?? liveCampaigns[0];
  const activeSession =
    liveSessions.find((session) => ACTIVE_SESSION_STATUSES.has(session.status.toLowerCase())) ?? liveSessions[0];

  const hasTriaged = request.status !== 'new';
  const hasPlanned =
    request.status === 'planned' ||
    request.status === 'in_progress' ||
    request.status === 'blocked' ||
    request.status === 'done' ||
    request.status === 'rejected' ||
    proposalLinks.length > 0;
  const hasExecution =
    request.status === 'in_progress' ||
    request.status === 'blocked' ||
    request.status === 'done' ||
    request.status === 'rejected' ||
    sessionLinks.length > 0 ||
    campaignLinks.length > 0 ||
    prLinks.length > 0 ||
    commitLinks.length > 0;

  let stage: RequestProgressStage = 'received';
  if (request.status === 'done') stage = 'shipped';
  else if (hasExecution) stage = 'execution';
  else if (hasPlanned) stage = 'planned';
  else if (hasTriaged) stage = 'triaged';

  let headline = 'Request received';
  let detail = 'Waiting for triage so the team can decide whether this should turn into work.';

  if (request.status === 'done') {
    headline = 'Shipped';
    detail = 'This request is marked done and available for reporters to validate.';
  } else if (request.status === 'rejected') {
    headline = 'Closed';
    detail = 'This request was closed without shipping new work.';
  } else if (activeCampaign) {
    headline = getLiveCampaignLabel(activeCampaign) ?? 'Campaign linked';
    detail = `Campaign ${activeCampaign.name} is attached to this request.`;
  } else if (campaignLinks.length > 0) {
    headline = 'Campaign linked';
    detail = 'This request has a campaign attached, but Winston does not have a live campaign snapshot yet.';
  } else if (activeSession) {
    headline = getActiveSessionLabel(activeSession) ?? 'Session linked';
    detail = `Execution session ${activeSession.id} is attached to this request.`;
  } else if (prLinks.length > 0) {
    headline = 'PR linked';
    detail = 'Implementation has reached a pull request that reporters can follow.';
  } else if (hasExecution) {
    headline = request.status === 'blocked' ? 'Work started, now blocked' : 'Work started';
    detail = 'This request already has execution artifacts linked to it.';
  } else if (hasPlanned) {
    headline = liveProposals.length > 0 ? 'Proposal ready' : 'Planned for implementation';
    detail = 'The request has moved past intake and is ready for implementation work.';
  } else if (hasTriaged) {
    headline = 'Triaged';
    detail = 'The team has reviewed the request and is deciding how to schedule it.';
  }

  const badges: RequestProgressBadge[] = [];
  if (request.status === 'done') pushBadge(badges, 'Shipped', 'success');
  if (request.status === 'blocked') pushBadge(badges, 'Blocked', 'warning');
  const liveCampaignLabel = getLiveCampaignLabel(activeCampaign);
  if (liveCampaignLabel) pushBadge(badges, liveCampaignLabel, activeCampaign?.status === 'paused' ? 'warning' : 'info');
  else if (campaignLinks.length > 0) pushBadge(badges, 'Campaign linked', 'info');
  const activeSessionLabel = getActiveSessionLabel(activeSession);
  if (activeSessionLabel) pushBadge(badges, activeSessionLabel, 'info');
  if (prLinks.length > 0)
    pushBadge(badges, prLinks.length === 1 ? 'PR linked' : `${prLinks.length} PRs linked`, 'info');
  if (proposalLinks.length > 0) {
    pushBadge(
      badges,
      proposalLinks.length === 1 ? 'Proposal linked' : `${proposalLinks.length} proposals linked`,
      'neutral',
    );
  }
  if (commitLinks.length > 0 && request.status !== 'done') pushBadge(badges, 'Commit linked', 'neutral');
  if (docLinks.length > 0)
    pushBadge(badges, docLinks.length === 1 ? 'Docs linked' : `${docLinks.length} docs linked`, 'neutral');

  const milestones = links
    .slice()
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
    .map((link) => ({
      id: link.id,
      title: `${formatLinkType(link.linkType)} linked`,
      detail: link.externalId,
      timestamp: link.createdAt,
    }));

  const outcome =
    request.status === 'rejected'
      ? { label: 'Closed without shipping', tone: 'neutral' as const }
      : request.status === 'blocked'
        ? { label: 'Needs unblock', tone: 'warning' as const }
        : undefined;

  const steps = STAGES.map((entry) => {
    let state = getStageState(entry.key, stage);
    if (request.status === 'rejected' && entry.key === 'shipped') state = 'upcoming';
    if (request.status === 'new' && entry.key === 'received') state = 'current';
    if (request.status === 'triaged' && entry.key === 'triaged') state = 'current';
    if (request.status === 'planned' && entry.key === 'planned') state = 'current';
    if ((request.status === 'in_progress' || request.status === 'blocked') && entry.key === 'execution')
      state = 'current';
    if (request.status === 'done' && entry.key === 'shipped') state = 'current';
    return { key: entry.key, label: entry.label, state };
  });

  return { headline, detail, stage, steps, badges, milestones, outcome };
}

export function getRequestStatusTone(status: RequestStatus): RequestProgressTone {
  switch (status) {
    case 'done':
      return 'success';
    case 'blocked':
      return 'warning';
    case 'in_progress':
    case 'planned':
      return 'info';
    default:
      return 'neutral';
  }
}
