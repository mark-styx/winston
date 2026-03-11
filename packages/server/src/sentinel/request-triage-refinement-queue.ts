import type { WinstonConfig } from '../config.js';
import type { SentinelRequestStore } from './requests-store.js';
import {
  analyzeRequestTriageRefinement,
  getRequestTriageRefinementMode,
  hasRequestTriageRefinementDisagreement,
  buildRequestTriageRefinementFingerprint,
  type RefineRequestTriageWithLlmInput,
  type RequestTriageRefinementOptions,
  type RequestTriageRefinementResult,
} from './request-triage-refinement.js';

export type RequestTriageRefinementQueueOptions = RequestTriageRefinementOptions;

interface QueuedRequestRefinementJob {
  key: string;
  input: RefineRequestTriageWithLlmInput;
  targets: Array<{ requestId: string; actor: string }>;
}

interface CachedRequestTriageRefinement {
  result: RequestTriageRefinementResult;
}

export class RequestTriageRefinementQueue {
  private readonly jobs: QueuedRequestRefinementJob[] = [];
  private readonly queuedByKey = new Map<string, QueuedRequestRefinementJob>();
  private readonly cache = new Map<string, CachedRequestTriageRefinement>();
  private draining = false;
  private scheduled = false;

  constructor(
    private readonly config: WinstonConfig,
    private readonly requestStore: SentinelRequestStore,
    private readonly options: RequestTriageRefinementQueueOptions = {},
  ) {}

  schedule(requestId: string, actor = 'system', options: { manual?: boolean } = {}): void {
    const refinementInput = this.requestStore.getRequestTriageRefinementInput(requestId);
    if (!refinementInput) return;
    const mode = getRequestTriageRefinementMode(this.config);
    if (mode === 'off') return;

    const key = buildRequestTriageRefinementFingerprint(refinementInput);
    const cached = this.cache.get(key);
    this.requestStore.recordTriageRefinementQueued(requestId, actor, { manual: options.manual });
    if (cached) {
      this.requestStore.updateTriageRefinement(
        requestId,
        {
          fingerprint: key,
          refinement: {
            status: 'complete',
            mode,
            generatedAt: new Date().toISOString(),
            ...cached.result,
          },
        },
        actor,
      );
      this.requestStore.recordTriageRefinementResult(requestId, actor, {
        status: 'complete',
        cacheHit: true,
        disagreed: hasRequestTriageRefinementDisagreement(refinementInput, cached.result),
      });
      return;
    }

    this.requestStore.updateTriageRefinement(
      requestId,
      {
        fingerprint: key,
        refinement: {
          status: 'pending',
          mode,
          missingInformation: [],
          themes: [],
          duplicateHints: [],
          rationale: [],
          warnings: [],
        },
      },
      actor,
    );

    const existing = this.queuedByKey.get(key);
    if (existing) {
      if (!existing.targets.some((target) => target.requestId === requestId)) {
        existing.targets.push({ requestId, actor });
      }
      return;
    }

    const job: QueuedRequestRefinementJob = {
      key,
      input: refinementInput,
      targets: [{ requestId, actor }],
    };
    this.jobs.push(job);
    this.queuedByKey.set(key, job);
    if (this.scheduled || this.draining) return;
    this.scheduled = true;
    setTimeout(() => {
      this.scheduled = false;
      void this.drain();
    }, 0);
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.jobs.length > 0) {
        const job = this.jobs.shift();
        if (!job) continue;
        const mode = getRequestTriageRefinementMode(this.config);
        const startedAt = Date.now();

        for (const target of job.targets) {
          this.requestStore.updateTriageRefinement(
            target.requestId,
            {
              fingerprint: job.key,
              refinement: {
                status: 'pending',
                mode,
                missingInformation: [],
                themes: [],
                duplicateHints: [],
                rationale: [],
                warnings: [],
              },
            },
            target.actor,
            { expectedFingerprint: job.key },
          );
        }

        try {
          const result = await analyzeRequestTriageRefinement(this.config, job.input, this.options);
          this.cache.set(job.key, { result });
          for (const target of job.targets) {
            this.requestStore.updateTriageRefinement(
              target.requestId,
              {
                fingerprint: job.key,
                refinement: {
                  status: 'complete',
                  mode,
                  generatedAt: new Date().toISOString(),
                  ...result,
                },
              },
              target.actor,
              { expectedFingerprint: job.key },
            );
            this.requestStore.recordTriageRefinementResult(target.requestId, target.actor, {
              status: 'complete',
              latencyMs: Date.now() - startedAt,
              disagreed: hasRequestTriageRefinementDisagreement(job.input, result),
            });
          }
        } catch (err) {
          for (const target of job.targets) {
            this.requestStore.updateTriageRefinement(
              target.requestId,
              {
                fingerprint: job.key,
                refinement: {
                  status: 'failed',
                  mode,
                  missingInformation: [],
                  themes: [],
                  duplicateHints: [],
                  rationale: [],
                  warnings: [],
                  error: err instanceof Error ? err.message : 'LLM triage refinement failed',
                },
              },
              target.actor,
              { expectedFingerprint: job.key },
            );
            this.requestStore.recordTriageRefinementResult(target.requestId, target.actor, {
              status: 'failed',
              latencyMs: Date.now() - startedAt,
            });
          }
        } finally {
          this.queuedByKey.delete(job.key);
        }
      }
    } finally {
      this.draining = false;
      if (this.jobs.length > 0 && !this.scheduled) {
        this.scheduled = true;
        setTimeout(() => {
          this.scheduled = false;
          void this.drain();
        }, 0);
      }
    }
  }
}
