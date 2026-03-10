import { describe, expect, it, vi } from 'vitest';
import type { WinstonConfig } from '../config.js';
import { analyzeScreenshotBuffer, type ScreenshotAnalysisInput } from './screenshot-analysis.js';

const testConfig: WinstonConfig = {
  server: { port: 3000, host: '127.0.0.1', authToken: '' },
  llm: { baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'text-only-model', systemPrompt: '', providers: [] },
  agent: { maxIterations: 1, allowedCommands: [] },
  terminal: { shell: '/bin/sh', cwd: '/tmp' },
  project: { directory: '/tmp/winston-project' },
  cli: { claudePath: '', cursorPath: '' },
  chat: {
    maxMessages: 500,
    maxDisplayItems: 500,
    archiveThreshold: 1000,
    compressionEnabled: true,
    archiveDirectory: '/tmp',
  },
  editor: { formatOnSave: false, historyEnabled: false, historyMaxSnapshots: 20 },
  sentinel: { enabled: true, chesterGatewayUrl: 'http://localhost:50053', pollIntervalMs: 5000, fallbackUrls: [] },
  quickCommands: [],
};

const input: ScreenshotAnalysisInput = {
  buffer: Buffer.from('fake-image'),
  contentType: 'image/png',
  filename: 'terminal.png',
  requestType: 'bug',
  context: 'terminal text is clipped',
};

describe('analyzeScreenshotBuffer', () => {
  it('returns the direct vision analysis when image analysis succeeds', async () => {
    const analyzeWithVision = vi.fn(async () => ({
      summary: 'Screenshot shows a clipped prompt.',
      suggestedType: 'bug' as const,
      observations: ['Prompt overlaps the bottom border'],
    }));
    const extractText = vi.fn(async () => 'should not be used');

    const result = await analyzeScreenshotBuffer(testConfig, input, {
      analyzeWithVision,
      extractText,
    });

    expect(result.mode).toBe('vision');
    expect(result.summary).toBe('Screenshot shows a clipped prompt.');
    expect(result.observations).toEqual(['Prompt overlaps the bottom border']);
    expect(extractText).not.toHaveBeenCalled();
  });

  it('falls back to OCR plus text-only summarization when image analysis fails', async () => {
    const analyzeWithVision = vi.fn(async () => {
      throw new Error('image input unsupported by configured model');
    });
    const extractText = vi.fn(async () => '$ npm run dev\nError: render failed');
    const summarizeTextOnly = vi.fn(async (_config, _input, extractedText: string) => ({
      summary: 'OCR text suggests a terminal rendering failure.',
      suggestedType: 'bug' as const,
      suggestedImpactArea: 'terminal' as const,
      extractedText,
      observations: ['OCR captured a command plus an error line'],
    }));

    const result = await analyzeScreenshotBuffer(testConfig, input, {
      analyzeWithVision,
      extractText,
      summarizeTextOnly,
    });

    expect(result.mode).toBe('ocr_summary');
    expect(result.summary).toBe('OCR text suggests a terminal rendering failure.');
    expect(result.extractedText).toBe('$ npm run dev\nError: render failed');
    expect(result.suggestedImpactArea).toBe('terminal');
    expect(summarizeTextOnly).toHaveBeenCalledTimes(1);
  });

  it('returns OCR-only analysis when text summarization is unavailable', async () => {
    const analyzeWithVision = vi.fn(async () => {
      throw new Error('vision model unavailable');
    });
    const extractText = vi.fn(async () => 'npm run dev\npanic: index out of range');
    const summarizeTextOnly = vi.fn(async () => {
      throw new Error('text summarizer unavailable');
    });

    const result = await analyzeScreenshotBuffer(testConfig, input, {
      analyzeWithVision,
      extractText,
      summarizeTextOnly,
    });

    expect(result.summary).toBe(
      'Screenshot text was extracted with OCR because direct image analysis was unavailable.',
    );
    expect(result.mode).toBe('ocr_text_only');
    expect(result.extractedText).toBe('npm run dev\npanic: index out of range');
    expect(result.unavailableReason).toContain('vision model unavailable');
    expect(result.unavailableReason).toContain('text summarizer unavailable');
  });

  it('returns OCR-only analysis when no LLM text summarizer is configured', async () => {
    const configWithoutLlm: WinstonConfig = {
      ...testConfig,
      llm: { ...testConfig.llm, baseUrl: '', model: '' },
    };
    const analyzeWithVision = vi.fn(async () => {
      throw new Error('LLM screenshot analysis is not configured');
    });
    const extractText = vi.fn(async () => 'Permission denied\nconnect ETIMEDOUT');

    const result = await analyzeScreenshotBuffer(configWithoutLlm, input, {
      analyzeWithVision,
      extractText,
    });

    expect(result.mode).toBe('ocr_text_only');
    expect(result.extractedText).toBe('Permission denied\nconnect ETIMEDOUT');
    expect(result.unavailableReason).toContain('LLM screenshot analysis is not configured');
    expect(result.unavailableReason).toContain('LLM text summarization is not configured');
  });
});
