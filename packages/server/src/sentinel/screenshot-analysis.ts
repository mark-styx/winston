import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import OpenAI from 'openai';
import type { WinstonConfig } from '../config.js';
import type { SentinelImpactArea, SentinelRequestType, SentinelScreenshotAnalysis } from './requests-store.js';

export interface ScreenshotAnalysisInput {
  buffer: Buffer;
  contentType: string;
  filename: string;
  requestType?: SentinelRequestType;
  context?: string;
}

export interface ScreenshotAnalysisOptions {
  analyzeWithVision?: (config: WinstonConfig, input: ScreenshotAnalysisInput) => Promise<SentinelScreenshotAnalysis>;
  extractText?: (input: ScreenshotAnalysisInput) => Promise<string | undefined>;
  summarizeTextOnly?: (
    config: WinstonConfig,
    input: ScreenshotAnalysisInput,
    extractedText: string,
    visionError: Error,
  ) => Promise<SentinelScreenshotAnalysis>;
}

const execFileAsync = promisify(execFile);
const OCR_SCRIPT_TIMEOUT_MS = 15_000;
const OCR_SWIFT_SOURCE = String.raw`import Foundation
import Vision
import ImageIO

struct OCRResult: Encodable {
  let text: String
  let error: String?
}

func emit(_ result: OCRResult) {
  let encoder = JSONEncoder()
  if let data = try? encoder.encode(result), let text = String(data: data, encoding: .utf8) {
    print(text)
  } else {
    print("{\"text\":\"\",\"error\":\"Failed to encode OCR result\"}")
  }
}

guard CommandLine.arguments.count > 1 else {
  emit(OCRResult(text: "", error: "Missing image path"))
  exit(1)
}

let imagePath = CommandLine.arguments[1]
let imageUrl = URL(fileURLWithPath: imagePath)
guard let source = CGImageSourceCreateWithURL(imageUrl as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
  emit(OCRResult(text: "", error: "Failed to read image"))
  exit(2)
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true

do {
  let handler = VNImageRequestHandler(cgImage: image, options: [:])
  try handler.perform([request])
  let lines = (request.results ?? []).compactMap { observation in
    observation.topCandidates(1).first?.string.trimmingCharacters(in: .whitespacesAndNewlines)
  }.filter { !$0.isEmpty }
  emit(OCRResult(text: lines.joined(separator: "\n"), error: nil))
} catch {
  emit(OCRResult(text: "", error: error.localizedDescription))
  exit(3)
}
`;

let ocrScriptPathPromise: Promise<string> | null = null;

function extractJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return text.slice(start, end + 1);
}

function toRequestType(value: unknown): SentinelRequestType | undefined {
  return value === 'feature' || value === 'feedback' || value === 'bug' ? value : undefined;
}

function toImpactArea(value: unknown): SentinelImpactArea | undefined {
  return value === 'ux' ||
    value === 'terminal' ||
    value === 'editor' ||
    value === 'agent' ||
    value === 'infra' ||
    value === 'other'
    ? value
    : undefined;
}

function hasLlmConfig(config: WinstonConfig): boolean {
  return Boolean(config.llm.baseUrl?.trim() && config.llm.model?.trim());
}

function buildOpenAiClient(config: WinstonConfig): OpenAI {
  return new OpenAI({
    baseURL: config.llm.baseUrl,
    apiKey: config.llm.apiKey || 'not-needed',
  });
}

function extractAnalysisJson(raw: string): Record<string, unknown> {
  const json = extractJsonObject(raw);
  if (!json) {
    throw new Error('model did not return JSON');
  }

  try {
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    throw new Error('model returned invalid JSON');
  }
}

function toObservations(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    : [];
}

function parseAnalysisResponse(
  raw: string,
  fallbackExtractedText?: string,
  mode: SentinelScreenshotAnalysis['mode'] = 'vision',
): SentinelScreenshotAnalysis {
  const parsed = extractAnalysisJson(raw);
  const summary = typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : '';
  if (!summary) {
    throw new Error('analysis summary missing');
  }

  return {
    summary,
    mode,
    suggestedTitle:
      typeof parsed.suggestedTitle === 'string' && parsed.suggestedTitle.trim()
        ? parsed.suggestedTitle.trim()
        : undefined,
    suggestedType: toRequestType(parsed.suggestedType),
    suggestedImpactArea: toImpactArea(parsed.suggestedImpactArea),
    extractedText:
      typeof parsed.extractedText === 'string' && parsed.extractedText.trim()
        ? parsed.extractedText.trim()
        : fallbackExtractedText?.trim() || undefined,
    observations: toObservations(parsed.observations),
    rawResponse: raw,
  };
}

function withAnalysisMode(
  analysis: SentinelScreenshotAnalysis,
  mode: NonNullable<SentinelScreenshotAnalysis['mode']>,
): SentinelScreenshotAnalysis {
  return analysis.mode ? analysis : { ...analysis, mode };
}

async function analyzeWithVisionModel(
  config: WinstonConfig,
  input: ScreenshotAnalysisInput,
): Promise<SentinelScreenshotAnalysis> {
  if (!hasLlmConfig(config)) {
    throw new Error('LLM screenshot analysis is not configured');
  }

  const base64 = input.buffer.toString('base64');
  const prompt = [
    'Analyze this product screenshot for a non-technical feedback intake form.',
    'Return strict JSON with keys: summary, suggestedTitle, suggestedType, suggestedImpactArea, extractedText, observations.',
    'summary should be one concise sentence.',
    'suggestedType must be one of: feature, feedback, bug.',
    'suggestedImpactArea must be one of: ux, terminal, editor, agent, infra, other.',
    'observations must be an array of short bullets.',
    input.requestType
      ? `Current user-selected type: ${input.requestType}. Only change it if the screenshot strongly suggests another type.`
      : '',
    input.context?.trim() ? `User context: ${input.context.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const client = buildOpenAiClient(config);

  const response = await client.chat.completions.create({
    model: config.llm.model,
    messages: [
      {
        role: 'system',
        content: 'You analyze UI screenshots and return machine-readable JSON only.',
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${input.contentType};base64,${base64}` } },
        ],
      },
    ] as never,
  });

  const raw = response.choices[0]?.message?.content?.trim() || '';
  return parseAnalysisResponse(raw, undefined, 'vision');
}

async function ensureOcrSwiftScriptPath(): Promise<string> {
  if (!ocrScriptPathPromise) {
    ocrScriptPathPromise = (async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'winston-ocr-'));
      const scriptPath = path.join(dir, 'ocr.swift');
      await fs.writeFile(scriptPath, OCR_SWIFT_SOURCE, 'utf8');
      return scriptPath;
    })();
  }
  return ocrScriptPathPromise;
}

async function extractTextWithMacOsVision(input: ScreenshotAnalysisInput): Promise<string | undefined> {
  if (process.platform !== 'darwin') return undefined;

  const scriptPath = await ensureOcrSwiftScriptPath();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'winston-ocr-image-'));
  const extension = path.extname(input.filename) || '.png';
  const imagePath = path.join(tempDir, `input${extension}`);
  await fs.writeFile(imagePath, input.buffer);

  try {
    const { stdout } = await execFileAsync('/usr/bin/swift', [scriptPath, imagePath], {
      timeout: OCR_SCRIPT_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
    });
    const parsed = JSON.parse(stdout.trim() || '{}') as { text?: unknown; error?: unknown };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      throw new Error(parsed.error.trim());
    }
    return typeof parsed.text === 'string' && parsed.text.trim() ? parsed.text.trim() : undefined;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

async function summarizeExtractedText(
  config: WinstonConfig,
  input: ScreenshotAnalysisInput,
  extractedText: string,
  visionError: Error,
): Promise<SentinelScreenshotAnalysis> {
  if (!hasLlmConfig(config)) {
    throw new Error('LLM text summarization is not configured');
  }

  const prompt = [
    'A screenshot was submitted in a non-technical feedback intake form.',
    'The active model could not inspect the image directly, so you are working from OCR text and user context only.',
    'Be conservative. Do not invent visual details that are not supported by the OCR text or the user context.',
    'Return strict JSON with keys: summary, suggestedTitle, suggestedType, suggestedImpactArea, extractedText, observations.',
    'summary should be one concise sentence.',
    'suggestedType must be one of: feature, feedback, bug.',
    'suggestedImpactArea must be one of: ux, terminal, editor, agent, infra, other.',
    'observations must be an array of short bullets.',
    input.requestType
      ? `Current user-selected type: ${input.requestType}. Only change it if the OCR text strongly suggests another type.`
      : '',
    input.context?.trim() ? `User context: ${input.context.trim()}` : '',
    `Vision error: ${visionError.message}`,
    `OCR text:\n${extractedText}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const client = buildOpenAiClient(config);
  const response = await client.chat.completions.create({
    model: config.llm.model,
    messages: [
      {
        role: 'system',
        content: 'You turn OCR text from UI screenshots into cautious JSON summaries for product intake.',
      },
      {
        role: 'user',
        content: prompt,
      },
    ],
  });

  const raw = response.choices[0]?.message?.content?.trim() || '';
  return parseAnalysisResponse(raw, extractedText, 'ocr_summary');
}

function buildOcrOnlyFallback(
  extractedText: string,
  visionError: Error,
  summaryError?: Error,
): SentinelScreenshotAnalysis {
  const reasons = [visionError.message, summaryError?.message].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
  return {
    summary: 'Screenshot text was extracted with OCR because direct image analysis was unavailable.',
    mode: 'ocr_text_only',
    extractedText,
    observations: ['Visual analysis was unavailable, so this result is based on OCR text only.'],
    unavailableReason: reasons.join(' | ') || 'Visual analysis unavailable',
  };
}

export async function analyzeScreenshotBuffer(
  config: WinstonConfig,
  input: ScreenshotAnalysisInput,
  options: ScreenshotAnalysisOptions = {},
): Promise<SentinelScreenshotAnalysis> {
  const analyzeWithVision = options.analyzeWithVision ?? analyzeWithVisionModel;
  const extractText = options.extractText ?? extractTextWithMacOsVision;
  const summarizeTextOnly = options.summarizeTextOnly ?? summarizeExtractedText;

  try {
    return withAnalysisMode(await analyzeWithVision(config, input), 'vision');
  } catch (err) {
    const visionError = err instanceof Error ? err : new Error('Visual screenshot analysis failed');
    const extractedText = await extractText(input);
    if (!extractedText) {
      throw visionError;
    }

    try {
      return withAnalysisMode(await summarizeTextOnly(config, input, extractedText, visionError), 'ocr_summary');
    } catch (summaryErr) {
      return buildOcrOnlyFallback(
        extractedText,
        visionError,
        summaryErr instanceof Error ? summaryErr : new Error('OCR-only summarization failed'),
      );
    }
  }
}
