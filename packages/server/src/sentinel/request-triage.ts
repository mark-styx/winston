import type {
  SentinelImpactArea,
  SentinelRequestAttachment,
  SentinelRequestPriority,
  SentinelRequestWithDerivedFields,
  SentinelRequestTriageAnalysis,
  SentinelRequestTriageRiskFlag,
} from './requests-store.js';

interface BuildRequestTriageAnalysisInput {
  request: Omit<SentinelRequestWithDerivedFields, 'triage'>;
  attachments: SentinelRequestAttachment[];
  now?: Date;
}

const IMPACT_KEYWORDS: Array<{ area: SentinelImpactArea; keywords: string[] }> = [
  { area: 'terminal', keywords: ['terminal', 'shell', 'prompt', 'pane', 'split', 'ssh', 'resize', 'tab'] },
  { area: 'editor', keywords: ['editor', 'file', 'buffer', 'cursor', 'save', 'syntax', 'diff', 'search'] },
  { area: 'ux', keywords: ['copy', 'paste', 'clipboard', 'modal', 'dialog', 'button', 'layout', 'onboarding'] },
  { area: 'agent', keywords: ['agent', 'campaign', 'proposal', 'approval', 'session', 'automation', 'sentinel'] },
  { area: 'infra', keywords: ['auth', 'login', 'port', 'network', 'latency', 'timeout', 'server', 'crash'] },
];

const THEME_KEYWORDS: Array<{ theme: string; keywords: string[] }> = [
  { theme: 'Terminal', keywords: ['terminal', 'shell', 'prompt', 'pane', 'split', 'ssh'] },
  { theme: 'Editor', keywords: ['editor', 'cursor', 'buffer', 'file', 'save', 'search'] },
  { theme: 'Clipboard', keywords: ['copy', 'paste', 'clipboard'] },
  { theme: 'Layout', keywords: ['layout', 'resize', 'panel', 'split', 'sidebar'] },
  { theme: 'Authentication', keywords: ['auth', 'login', 'token', 'unauthorized', 'permission'] },
  { theme: 'Performance', keywords: ['slow', 'lag', 'latency', 'performance', 'freeze', 'hang'] },
  { theme: 'Collaboration', keywords: ['comment', 'share', 'watcher', 'notification', 'reply'] },
  { theme: 'Automation', keywords: ['agent', 'campaign', 'proposal', 'queue', 'automation'] },
];

function normalizeText(value: string | undefined): string {
  return (value ?? '').toLowerCase();
}

function daysBetween(from: string | undefined, now: Date): number {
  if (!from) return 0;
  const timestamp = Date.parse(from);
  if (Number.isNaN(timestamp)) return 0;
  return Math.floor((now.getTime() - timestamp) / (1000 * 60 * 60 * 24));
}

function priorityRank(priority: SentinelRequestPriority): number {
  switch (priority) {
    case 'critical':
      return 4;
    case 'high':
      return 3;
    case 'medium':
      return 2;
    default:
      return 1;
  }
}

function priorityFromRank(rank: number): SentinelRequestPriority {
  if (rank >= 4) return 'critical';
  if (rank === 3) return 'high';
  if (rank === 2) return 'medium';
  return 'low';
}

function inferSuggestedPriority(
  request: Omit<SentinelRequestWithDerivedFields, 'triage'>,
  rationale: string[],
  risks: SentinelRequestTriageRiskFlag[],
): SentinelRequestPriority {
  let rank = priorityRank(request.priority);
  const affectedUsers = request.aggregateAffectedUsers ?? request.affectedUsers ?? 0;
  const blockingReports = request.aggregateBlockingCount ?? (request.isBlocking ? 1 : 0);

  if (blockingReports >= 2) {
    rank = Math.max(rank, 4);
    rationale.push(`${blockingReports} blocking reports are attached to this request.`);
  } else if (request.isBlocking) {
    rank = Math.max(rank, 3);
    rationale.push('A reporter marked this as blocking work.');
  }

  if (affectedUsers >= 15) {
    rank = Math.max(rank, 4);
    rationale.push(`${affectedUsers} affected users suggests broad impact.`);
  } else if (affectedUsers >= 5) {
    rank = Math.max(rank, 3);
    rationale.push(`${affectedUsers} affected users suggests elevated impact.`);
  } else if (affectedUsers >= 2) {
    rank = Math.max(rank, 2);
    rationale.push(`${affectedUsers} affected users are recorded.`);
  }

  if (request.type === 'bug' && request.status !== 'done' && request.status !== 'rejected') {
    rank = Math.max(rank, 3);
    rationale.push('Open bugs should be triaged at least as high priority.');
  }

  if (risks.some((risk) => risk.code === 'blocked_stale')) {
    rank = Math.max(rank, 4);
    rationale.push('The request is blocked and stale.');
  } else if (risks.some((risk) => risk.code === 'awaiting_first_triage')) {
    rank = Math.max(rank, 3);
    rationale.push('The request has been waiting for first triage.');
  }

  return priorityFromRank(rank);
}

function inferSuggestedImpactArea(
  request: Omit<SentinelRequestWithDerivedFields, 'triage'>,
  attachments: SentinelRequestAttachment[],
  rationale: string[],
): SentinelImpactArea {
  const sources = [
    request.title,
    request.description,
    request.reproducibility,
    ...attachments.map((attachment) => attachment.analysis?.summary ?? ''),
    ...attachments.map((attachment) => attachment.analysis?.extractedText ?? ''),
  ];
  const corpus = normalizeText(sources.filter(Boolean).join('\n'));
  const scores = new Map<SentinelImpactArea, number>();
  for (const entry of IMPACT_KEYWORDS) {
    let score = 0;
    for (const keyword of entry.keywords) {
      if (corpus.includes(keyword)) score += 1;
    }
    if (score > 0) scores.set(entry.area, score);
  }

  const ranked = [...scores.entries()].sort((left, right) => right[1] - left[1]);
  const top = ranked[0];
  if (!top) return request.impactArea;

  const suggested = top[0];
  const currentScore = scores.get(request.impactArea) ?? 0;
  if (request.impactArea !== 'other' && suggested !== request.impactArea && top[1] <= currentScore) {
    return request.impactArea;
  }

  if (suggested !== request.impactArea) {
    rationale.push(`Language in the request points more strongly to the ${suggested} area.`);
  }
  return suggested;
}

function inferMissingInformation(
  request: Omit<SentinelRequestWithDerivedFields, 'triage'>,
  attachments: SentinelRequestAttachment[],
): string[] {
  const missing = new Set<string>();
  const hasScreenshot = attachments.some((attachment) => attachment.kind === 'screenshot');
  const descriptionLength = request.description.trim().length;

  if (descriptionLength < 40) {
    missing.add('Expand the description with expected behavior, actual behavior, and user impact.');
  }
  if (request.type === 'bug' && !request.reproducibility?.trim()) {
    missing.add('Add reproducibility details or clear steps to reproduce the bug.');
  }
  if (!request.affectedUsers && !request.isBlocking) {
    missing.add('Estimate affected users or mark whether this blocks work.');
  }
  if ((request.type === 'bug' || request.impactArea === 'ux' || request.impactArea === 'terminal') && !hasScreenshot) {
    missing.add('Attach a screenshot so triage can see the failure mode quickly.');
  }
  if (request.type === 'feature' && descriptionLength < 80) {
    missing.add('Describe the workflow and outcome the user wants, not just the feature label.');
  }

  return [...missing];
}

function inferRiskFlags(
  request: Omit<SentinelRequestWithDerivedFields, 'triage'>,
  now: Date,
): SentinelRequestTriageRiskFlag[] {
  const risks: SentinelRequestTriageRiskFlag[] = [];
  const createdDays = daysBetween(request.createdAt, now);
  const updatedDays = daysBetween(request.updatedAt, now);
  const nextActionDays = daysBetween(request.nextActionUpdatedAt ?? request.updatedAt, now);
  const closedDays = daysBetween(request.lastClosedAt, now);
  const blockingReports = request.aggregateBlockingCount ?? (request.isBlocking ? 1 : 0);

  if (request.status === 'new' && createdDays >= 2) {
    risks.push({ code: 'awaiting_first_triage', label: 'Awaiting first triage', severity: 'danger' });
  }
  if ((request.status === 'triaged' || request.status === 'planned') && updatedDays >= 5) {
    risks.push({ code: 'triage_aging', label: 'Triage aging without execution', severity: 'warning' });
  }
  if (request.status === 'blocked' && updatedDays >= 2) {
    risks.push({ code: 'blocked_stale', label: 'Blocked and stale', severity: 'danger' });
  }
  if (request.nextActionOwner === 'reporter' && nextActionDays >= 3) {
    risks.push({ code: 'waiting_on_reporter', label: 'Waiting on reporter reply', severity: 'warning' });
  }
  if ((request.status === 'done' || request.status === 'rejected') && closedDays >= 3) {
    risks.push({ code: 'awaiting_confirmation', label: 'Awaiting closure confirmation', severity: 'info' });
  }
  if (blockingReports >= 2 && request.status !== 'done' && request.status !== 'rejected') {
    risks.push({ code: 'multi_blocking_reports', label: 'Multiple blocking reports', severity: 'danger' });
  }

  return risks;
}

function inferThemes(
  request: Omit<SentinelRequestWithDerivedFields, 'triage'>,
  attachments: SentinelRequestAttachment[],
): string[] {
  const corpus = normalizeText(
    [
      request.title,
      request.description,
      request.reproducibility,
      ...attachments.map((attachment) => attachment.analysis?.summary ?? ''),
      ...attachments.map((attachment) => attachment.analysis?.extractedText ?? ''),
    ]
      .filter(Boolean)
      .join('\n'),
  );

  const themes = THEME_KEYWORDS.filter((entry) => entry.keywords.some((keyword) => corpus.includes(keyword))).map(
    (entry) => entry.theme,
  );

  if (themes.length === 0) {
    if (request.impactArea === 'terminal') return ['Terminal'];
    if (request.impactArea === 'editor') return ['Editor'];
    if (request.impactArea === 'agent') return ['Automation'];
    if (request.impactArea === 'infra') return ['Infrastructure'];
    if (request.impactArea === 'ux') return ['User experience'];
  }

  return themes.slice(0, 3);
}

export function buildRequestTriageAnalysis(input: BuildRequestTriageAnalysisInput): SentinelRequestTriageAnalysis {
  const now = input.now ?? new Date();
  const rationale: string[] = [];
  const riskFlags = inferRiskFlags(input.request, now);
  const suggestedPriority = inferSuggestedPriority(input.request, rationale, riskFlags);
  const suggestedImpactArea = inferSuggestedImpactArea(input.request, input.attachments, rationale);
  const missingInformation = inferMissingInformation(input.request, input.attachments);
  const themes = inferThemes(input.request, input.attachments);

  let confidence: SentinelRequestTriageAnalysis['confidence'] = 'low';
  const confidenceSignals =
    rationale.length +
    riskFlags.length +
    (themes.length > 0 ? 1 : 0) +
    (input.attachments.some((attachment) => Boolean(attachment.analysis)) ? 1 : 0);
  if (confidenceSignals >= 5) confidence = 'high';
  else if (confidenceSignals >= 3) confidence = 'medium';

  const summaryParts: string[] = [];
  if (riskFlags.length > 0) summaryParts.push(`${riskFlags[0]!.label}.`);
  if (missingInformation.length > 0) summaryParts.push(`${missingInformation.length} missing detail item(s).`);
  if (themes.length > 0) summaryParts.push(`Themes: ${themes.join(', ')}.`);
  if (summaryParts.length === 0) summaryParts.push('The request has enough context for normal triage.');

  return {
    suggestedPriority,
    suggestedImpactArea,
    confidence,
    summary: summaryParts.join(' '),
    rationale,
    missingInformation,
    riskFlags,
    themes,
  };
}
