import type { WinstonConfig } from '../config.js';
import type { SentinelRequestStore } from './requests-store.js';
import {
  analyzeRequestTriageRefinement,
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

  schedule(requestId: string, actor = 'system'): void {
    const input = this.requestStore.getRequestTriageRefinementInput(requestId);
    if (!input) return;

    const key = buildRequestTriageRefinementFingerprint(input);
    const cached = this.cache.get(key);
    if (cached) {
      this.requestStore.updateTriageRefinement(
        requestId,
        {
          fingerprint: key,
          refinement: {
            status: 'complete',
            mode: 'background',
            generatedAt: new Date().toISOString(),
            ...cached.result,
          },
        },
        actor,
      );
      return;
    }

    this.requestStore.updateTriageRefinement(
      requestId,
      {
        fingerprint: key,
        refinement: {
          status: 'pending',
          mode: 'background',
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
      input,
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

        for (const target of job.targets) {
          this.requestStore.updateTriageRefinement(
            target.requestId,
            {
              fingerprint: job.key,
              refinement: {
                status: 'pending',
                mode: 'background',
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
                  mode: 'background',
                  generatedAt: new Date().toISOString(),
                  ...result,
                },
              },
              target.actor,
              { expectedFingerprint: job.key },
            );
          }
        } catch (err) {
          for (const target of job.targets) {
            this.requestStore.updateTriageRefinement(
              target.requestId,
              {
                fingerprint: job.key,
                refinement: {
                  status: 'failed',
                  mode: 'background',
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
