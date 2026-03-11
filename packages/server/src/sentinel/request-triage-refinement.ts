import type { WinstonConfig } from '../config.js';
import type {
  SentinelRequestAttachment,
  SentinelRequestLlmRefinement,
  SentinelRequestTriageAnalysis,
  SentinelRequestWithDerivedFields,
} from './requests-store.js';

type RequestTriageRefinementMode = NonNullable<WinstonConfig['sentinel']['requestTriageRefinement']>['mode'];

export interface RefineRequestTriageWithLlmInput {
  config: WinstonConfig;
  request: Omit<SentinelRequestWithDerivedFields, 'triage'>;
  attachments: SentinelRequestAttachment[];
  deterministicTriage: SentinelRequestTriageAnalysis;
  nearbyRequests: Array<Omit<SentinelRequestWithDerivedFields, 'triage'>>;
}

export function getRequestTriageRefinementMode(config: WinstonConfig): RequestTriageRefinementMode {
  return config.sentinel.requestTriageRefinement?.mode ?? 'off';
}

function hasConfiguredLlm(config: WinstonConfig): boolean {
  return Boolean(config.llm.baseUrl.trim() && config.llm.model.trim());
}

export function refineRequestTriageWithLlm(
  input: RefineRequestTriageWithLlmInput,
): SentinelRequestLlmRefinement | undefined {
  const mode = getRequestTriageRefinementMode(input.config);
  if (mode === 'off') return undefined;

  const warnings: string[] = [];
  if (!hasConfiguredLlm(input.config)) {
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
