import { createHash } from 'node:crypto';
import type { SentinelRequestStore, SentinelRequestType, SentinelScreenshotAnalysis } from './requests-store.js';
import type { ScreenshotAnalysisInput } from './screenshot-analysis.js';

export interface ScreenshotAnalysisQueueJob {
  requestId: string;
  attachmentId: string;
  actor: string;
  input: ScreenshotAnalysisInput;
}

export interface ScreenshotAnalysisQueueOptions {
  analyzeScreenshot: (input: ScreenshotAnalysisInput) => Promise<SentinelScreenshotAnalysis>;
}

interface QueuedAttachmentTarget {
  requestId: string;
  attachmentId: string;
  actor: string;
}

interface QueuedAnalysisJob {
  key: string;
  input: ScreenshotAnalysisInput;
  targets: QueuedAttachmentTarget[];
}

interface CachedAnalysisResult {
  analysis: SentinelScreenshotAnalysis;
}

export function buildScreenshotAnalysisCacheKey(input: ScreenshotAnalysisInput): string {
  const hash = createHash('sha256');
  hash.update(input.buffer);
  hash.update('\0');
  hash.update(input.contentType);
  hash.update('\0');
  hash.update(input.requestType ?? '');
  hash.update('\0');
  hash.update(input.context?.trim() ?? '');
  return hash.digest('hex');
}

export class ScreenshotAnalysisQueue {
  private readonly jobs: QueuedAnalysisJob[] = [];
  private readonly queuedByKey = new Map<string, QueuedAnalysisJob>();
  private readonly cache = new Map<string, CachedAnalysisResult>();
  private draining = false;
  private scheduled = false;

  constructor(
    private readonly requestStore: SentinelRequestStore,
    private readonly options: ScreenshotAnalysisQueueOptions,
  ) {}

  remember(input: ScreenshotAnalysisInput, analysis: SentinelScreenshotAnalysis): void {
    this.cache.set(buildScreenshotAnalysisCacheKey(input), { analysis });
  }

  enqueue(job: ScreenshotAnalysisQueueJob): void {
    const key = buildScreenshotAnalysisCacheKey(job.input);
    const cached = this.cache.get(key);
    if (cached) {
      this.requestStore.updateAttachmentAnalysis(
        job.requestId,
        job.attachmentId,
        {
          analysisStatus: 'complete',
          analysis: cached.analysis,
          analysisError: undefined,
          analysisCached: true,
        },
        job.actor,
      );
      return;
    }

    const existing = this.queuedByKey.get(key);
    if (existing) {
      existing.targets.push({
        requestId: job.requestId,
        attachmentId: job.attachmentId,
        actor: job.actor,
      });
      return;
    }

    const queued: QueuedAnalysisJob = {
      key,
      input: job.input,
      targets: [
        {
          requestId: job.requestId,
          attachmentId: job.attachmentId,
          actor: job.actor,
        },
      ],
    };
    this.jobs.push(queued);
    this.queuedByKey.set(key, queued);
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
          this.requestStore.updateAttachmentAnalysis(
            target.requestId,
            target.attachmentId,
            { analysisStatus: 'processing', analysisError: undefined, analysisCached: false },
            target.actor,
          );
        }

        try {
          const analysis = await this.options.analyzeScreenshot(job.input);
          this.cache.set(job.key, { analysis });
          for (const target of job.targets) {
            this.requestStore.updateAttachmentAnalysis(
              target.requestId,
              target.attachmentId,
              {
                analysisStatus: 'complete',
                analysis,
                analysisError: undefined,
                analysisCached: false,
              },
              target.actor,
            );
          }
        } catch (err) {
          for (const target of job.targets) {
            this.requestStore.updateAttachmentAnalysis(
              target.requestId,
              target.attachmentId,
              {
                analysisStatus: 'failed',
                analysisError: err instanceof Error ? err.message : 'Screenshot analysis failed',
                analysisCached: false,
              },
              target.actor,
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

export function buildQueuedScreenshotInput(input: {
  buffer: Buffer;
  contentType: string;
  filename: string;
  requestType?: SentinelRequestType;
  context?: string;
}): ScreenshotAnalysisInput {
  return {
    buffer: input.buffer,
    contentType: input.contentType,
    filename: input.filename,
    requestType: input.requestType,
    context: input.context,
  };
}
