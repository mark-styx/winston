import { createHash } from 'node:crypto';
import OpenAI from 'openai';
import type { WinstonConfig } from '../config.js';
import type {
  SentinelImpactArea,
  SentinelRequestAttachment,
  SentinelRequestLlmRefinement,
  SentinelRequestPriority,
  SentinelRequestTriageAnalysis,
  SentinelRequestTriageDuplicateHint,
  SentinelRequestWithDerivedFields,
  SentinelTriageConfidence,
} from './requests-store.js';

type RequestTriageRefinementMode = NonNullable<WinstonConfig['sentinel']['requestTriageRefinement']>['mode'];

export interface RefineRequestTriageWithLlmInput {
  config: WinstonConfig;
  request: Omit<SentinelRequestWithDerivedFields, 'triage'>;
  attachments: SentinelRequestAttachment[];
  deterministicTriage: SentinelRequestTriageAnalysis;
  nearbyRequests: Array<Omit<SentinelRequestWithDerivedFields, 'triage'>>;
}

export interface StoredRequestTriageRefinement {
  fingerprint: string;
  refinement: SentinelRequestLlmRefinement;
}

export interface RequestTriageRefinementResult {
  summary?: string;
  suggestedPriority?: SentinelRequestPriority;
  suggestedImpactArea?: SentinelImpactArea;
  missingInformation: string[];
  themes: string[];
  duplicateHints: SentinelRequestTriageDuplicateHint[];
  rationale: string[];
  confidence?: SentinelTriageConfidence;
  warnings: string[];
}

export interface RequestTriageRefinementOptions {
  refineWithLlm?: (
    config: WinstonConfig,
    input: RefineRequestTriageWithLlmInput,
  ) => Promise<RequestTriageRefinementResult>;
}

const PRIORITIES = new Set<SentinelRequestPriority>(['low', 'medium', 'high', 'critical']);
const IMPACT_AREAS = new Set<SentinelImpactArea>(['ux', 'terminal', 'editor', 'agent', 'infra', 'other']);
const CONFIDENCE_LEVELS = new Set<SentinelTriageConfidence>(['low', 'medium', 'high']);

function hasConfiguredLlm(config: WinstonConfig): boolean {
  return Boolean(config.llm.baseUrl.trim() && config.llm.model.trim());
}

function buildOpenAiClient(config: WinstonConfig): OpenAI {
  return new OpenAI({
    baseURL: config.llm.baseUrl,
    apiKey: config.llm.apiKey || 'not-needed',
  });
}

function extractJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return text.slice(start, end + 1);
}

function parseJsonObject(raw: string): Record<string, unknown> {
  const json = extractJsonObject(raw);
  if (!json) throw new Error('model did not return JSON');
  try {
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    throw new Error('model returned invalid JSON');
  }
}

function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .slice(0, 8);
}

function toPriority(value: unknown): SentinelRequestPriority | undefined {
  return typeof value === 'string' && PRIORITIES.has(value as SentinelRequestPriority)
    ? (value as SentinelRequestPriority)
    : undefined;
}

function toImpactArea(value: unknown): SentinelImpactArea | undefined {
  return typeof value === 'string' && IMPACT_AREAS.has(value as SentinelImpactArea)
    ? (value as SentinelImpactArea)
    : undefined;
}

function toConfidence(value: unknown): SentinelTriageConfidence | undefined {
  return typeof value === 'string' && CONFIDENCE_LEVELS.has(value as SentinelTriageConfidence)
    ? (value as SentinelTriageConfidence)
    : undefined;
}

function buildNearbyDuplicateHints(
  value: unknown,
  nearbyRequests: Array<Omit<SentinelRequestWithDerivedFields, 'triage'>>,
): SentinelRequestTriageDuplicateHint[] {
  if (!Array.isArray(value)) return [];
  const allowedIds = new Map(nearbyRequests.map((request) => [request.id, request.title]));
  return value
    .map((entry) => {
      if (typeof entry !== 'object' || entry === null) return null;
      const requestId = typeof entry['requestId'] === 'string' ? entry['requestId'].trim() : '';
      if (!requestId || !allowedIds.has(requestId)) return null;
      const title = allowedIds.get(requestId) ?? 'Related request';
      const scoreRaw = typeof entry['score'] === 'number' ? entry['score'] : Number(entry['score'] ?? 0);
      const score = Number.isFinite(scoreRaw) ? Math.max(0, Math.min(1, scoreRaw)) : 0;
      const reasons = normalizeStringList(entry['reasons']).slice(0, 3);
      return { requestId, title, score, reasons };
    })
    .filter((entry): entry is SentinelRequestTriageDuplicateHint => Boolean(entry))
    .slice(0, 3);
}

function attachmentDigest(attachment: SentinelRequestAttachment): Record<string, unknown> {
  return {
    kind: attachment.kind,
    filename: attachment.filename,
    contentType: attachment.contentType,
    analysisStatus: attachment.analysisStatus,
    analysisMode: attachment.analysis?.mode,
    analysisSummary: attachment.analysis?.summary,
    extractedText: attachment.analysis?.extractedText,
    observations: attachment.analysis?.observations ?? [],
  };
}

function nearbyRequestDigest(request: Omit<SentinelRequestWithDerivedFields, 'triage'>): Record<string, unknown> {
  return {
    id: request.id,
    title: request.title,
    type: request.type,
    status: request.status,
    priority: request.priority,
    impactArea: request.impactArea,
    duplicateCount: request.duplicateCount,
    aggregateAffectedUsers: request.aggregateAffectedUsers,
    aggregateBlockingCount: request.aggregateBlockingCount,
  };
}

export function getRequestTriageRefinementMode(config: WinstonConfig): RequestTriageRefinementMode {
  return config.sentinel.requestTriageRefinement?.mode ?? 'off';
}

export function canRunRequestTriageRefinement(config: WinstonConfig): boolean {
  return getRequestTriageRefinementMode(config) !== 'off' && hasConfiguredLlm(config);
}

export function shouldRunBackgroundRequestTriageRefinement(config: WinstonConfig): boolean {
  return getRequestTriageRefinementMode(config) === 'background' && hasConfiguredLlm(config);
}

export function buildRequestTriageRefinementFingerprint(input: RefineRequestTriageWithLlmInput): string {
  const hash = createHash('sha256');
  const payload = JSON.stringify({
    mode: getRequestTriageRefinementMode(input.config),
    request: {
      id: input.request.id,
      title: input.request.title,
      description: input.request.description,
      type: input.request.type,
      status: input.request.status,
      priority: input.request.priority,
      impactArea: input.request.impactArea,
      affectedUsers: input.request.affectedUsers,
      isBlocking: input.request.isBlocking,
      affectedScope: input.request.affectedScope,
      reproducibility: input.request.reproducibility,
      duplicateOfId: input.request.duplicateOfId,
      duplicateCount: input.request.duplicateCount,
      aggregateAffectedUsers: input.request.aggregateAffectedUsers,
      aggregateBlockingCount: input.request.aggregateBlockingCount,
      nextActionOwner: input.request.nextActionOwner,
      nextActionLabel: input.request.nextActionLabel,
      links: input.request.links?.map((link) => ({
        linkType: link.linkType,
        externalId: link.externalId,
      })),
    },
    attachments: input.attachments.map(attachmentDigest),
    deterministicTriage: {
      suggestedPriority: input.deterministicTriage.suggestedPriority,
      suggestedImpactArea: input.deterministicTriage.suggestedImpactArea,
      confidence: input.deterministicTriage.confidence,
      summary: input.deterministicTriage.summary,
      rationale: input.deterministicTriage.rationale,
      missingInformation: input.deterministicTriage.missingInformation,
      riskFlags: input.deterministicTriage.riskFlags,
      themes: input.deterministicTriage.themes,
    },
    nearbyRequests: input.nearbyRequests.map(nearbyRequestDigest),
  });
  hash.update(payload);
  return hash.digest('hex');
}

export function buildIdleRequestTriageRefinement(config: WinstonConfig): SentinelRequestLlmRefinement | undefined {
  const mode = getRequestTriageRefinementMode(config);
  if (mode === 'off') return undefined;

  const warnings: string[] = [];
  if (!hasConfiguredLlm(config)) {
    warnings.push('LLM refinement is enabled but no model is configured.');
  }

  return {
    status: 'idle',
    mode,
    missingInformation: [],
    themes: [],
    duplicateHints: [],
    rationale: [],
    warnings,
  };
}

function mergeWarnings(base: string[], next: string[]): string[] {
  return [...new Set([...base, ...next].map((entry) => entry.trim()).filter(Boolean))];
}

export function resolveRequestTriageRefinement(
  input: RefineRequestTriageWithLlmInput,
  stored?: StoredRequestTriageRefinement,
): SentinelRequestLlmRefinement | undefined {
  const idle = buildIdleRequestTriageRefinement(input.config);
  if (!idle) return undefined;
  const fingerprint = buildRequestTriageRefinementFingerprint(input);
  if (!stored || stored.fingerprint !== fingerprint) return idle;
  return {
    ...stored.refinement,
    warnings: mergeWarnings(idle.warnings, stored.refinement.warnings),
  };
}

export function hasRequestTriageRefinementDisagreement(
  input: RefineRequestTriageWithLlmInput,
  result: Pick<RequestTriageRefinementResult, 'suggestedPriority' | 'suggestedImpactArea'>,
): boolean {
  const priority = result.suggestedPriority ?? input.deterministicTriage.suggestedPriority;
  const impactArea = result.suggestedImpactArea ?? input.deterministicTriage.suggestedImpactArea;
  return (
    priority !== input.deterministicTriage.suggestedPriority ||
    impactArea !== input.deterministicTriage.suggestedImpactArea
  );
}

function buildPrompt(input: RefineRequestTriageWithLlmInput): string {
  const nearby = input.nearbyRequests
    .map((request) => `- ${request.id}: ${request.title} [${request.type}/${request.status}/${request.priority}]`)
    .join('\n');
  const attachments = input.attachments
    .map((attachment) =>
      [
        `- ${attachment.filename} (${attachment.kind}, ${attachment.analysisStatus})`,
        attachment.analysis?.summary ? `  summary: ${attachment.analysis.summary}` : '',
        attachment.analysis?.extractedText ? `  extractedText: ${attachment.analysis.extractedText}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n');

  return [
    'You are refining a deterministic triage analysis for a product feedback request.',
    'Return strict JSON only.',
    'Do not invent linked work, execution state, or impacted counts.',
    'If uncertain, keep suggestions conservative.',
    'Use nearby request IDs only when proposing duplicateHints.',
    'JSON schema:',
    '{"summary":string,"suggestedPriority":"low|medium|high|critical"|null,"suggestedImpactArea":"ux|terminal|editor|agent|infra|other"|null,"missingInformation":string[],"themes":string[],"duplicateHints":[{"requestId":string,"score":number,"reasons":string[]}],"rationale":string[],"confidence":"low|medium|high"|null}',
    '',
    `Request title: ${input.request.title}`,
    `Request type: ${input.request.type}`,
    `Current status: ${input.request.status}`,
    `Reporter priority: ${input.request.priority}`,
    `Current impact area: ${input.request.impactArea}`,
    `Affected users: ${input.request.aggregateAffectedUsers ?? input.request.affectedUsers ?? 0}`,
    `Blocking reports: ${input.request.aggregateBlockingCount ?? (input.request.isBlocking ? 1 : 0)}`,
    input.request.affectedScope ? `Affected scope: ${input.request.affectedScope}` : '',
    input.request.reproducibility ? `Reproducibility: ${input.request.reproducibility}` : '',
    `Description: ${input.request.description || '(empty)'}`,
    '',
    'Deterministic triage baseline:',
    JSON.stringify(
      {
        summary: input.deterministicTriage.summary,
        suggestedPriority: input.deterministicTriage.suggestedPriority,
        suggestedImpactArea: input.deterministicTriage.suggestedImpactArea,
        confidence: input.deterministicTriage.confidence,
        rationale: input.deterministicTriage.rationale,
        missingInformation: input.deterministicTriage.missingInformation,
        themes: input.deterministicTriage.themes,
        riskFlags: input.deterministicTriage.riskFlags,
      },
      null,
      2,
    ),
    '',
    attachments ? `Evidence:\n${attachments}` : 'Evidence: none',
    '',
    nearby ? `Nearby requests:\n${nearby}` : 'Nearby requests: none',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function analyzeRequestTriageRefinement(
  config: WinstonConfig,
  input: RefineRequestTriageWithLlmInput,
  options: RequestTriageRefinementOptions = {},
): Promise<RequestTriageRefinementResult> {
  if (options.refineWithLlm) return options.refineWithLlm(config, input);
  if (!hasConfiguredLlm(config)) {
    throw new Error('LLM triage refinement is not configured');
  }

  const client = buildOpenAiClient(config);
  const response = await client.chat.completions.create({
    model: config.llm.model,
    messages: [
      {
        role: 'system',
        content: 'You refine product triage suggestions and respond with strict JSON only.',
      },
      {
        role: 'user',
        content: buildPrompt(input),
      },
    ],
  });

  const raw = response.choices[0]?.message?.content?.trim() || '';
  const parsed = parseJsonObject(raw);

  return {
    summary: typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : undefined,
    suggestedPriority: toPriority(parsed.suggestedPriority),
    suggestedImpactArea: toImpactArea(parsed.suggestedImpactArea),
    missingInformation: normalizeStringList(parsed.missingInformation),
    themes: normalizeStringList(parsed.themes).slice(0, 5),
    duplicateHints: buildNearbyDuplicateHints(parsed.duplicateHints, input.nearbyRequests),
    rationale: normalizeStringList(parsed.rationale),
    confidence: toConfidence(parsed.confidence),
    warnings: [],
  };
}
