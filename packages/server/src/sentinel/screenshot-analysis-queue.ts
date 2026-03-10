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

export class ScreenshotAnalysisQueue {
  private readonly jobs: ScreenshotAnalysisQueueJob[] = [];
  private draining = false;
  private scheduled = false;

  constructor(
    private readonly requestStore: SentinelRequestStore,
    private readonly options: ScreenshotAnalysisQueueOptions,
  ) {}

  enqueue(job: ScreenshotAnalysisQueueJob): void {
    this.jobs.push(job);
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
        this.requestStore.updateAttachmentAnalysis(
          job.requestId,
          job.attachmentId,
          { analysisStatus: 'processing', analysisError: undefined },
          job.actor,
        );
        try {
          const analysis = await this.options.analyzeScreenshot(job.input);
          this.requestStore.updateAttachmentAnalysis(
            job.requestId,
            job.attachmentId,
            {
              analysisStatus: 'complete',
              analysis,
              analysisError: undefined,
            },
            job.actor,
          );
        } catch (err) {
          this.requestStore.updateAttachmentAnalysis(
            job.requestId,
            job.attachmentId,
            {
              analysisStatus: 'failed',
              analysisError: err instanceof Error ? err.message : 'Screenshot analysis failed',
            },
            job.actor,
          );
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
