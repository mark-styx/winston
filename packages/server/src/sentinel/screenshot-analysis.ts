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

export async function analyzeScreenshotBuffer(
  config: WinstonConfig,
  input: ScreenshotAnalysisInput,
): Promise<SentinelScreenshotAnalysis> {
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
    `Filename: ${input.filename}`,
  ]
    .filter(Boolean)
    .join('\n');

  const client = new OpenAI({
    baseURL: config.llm.baseUrl,
    apiKey: config.llm.apiKey || 'not-needed',
  });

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
  const json = extractJsonObject(raw);
  if (!json) {
    throw new Error('model did not return JSON');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(json) as Record<string, unknown>;
  } catch {
    throw new Error('model returned invalid JSON');
  }

  const observations = Array.isArray(parsed.observations)
    ? parsed.observations.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    : [];

  const summary = typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : '';
  if (!summary) {
    throw new Error('analysis summary missing');
  }

  return {
    summary,
    suggestedTitle:
      typeof parsed.suggestedTitle === 'string' && parsed.suggestedTitle.trim()
        ? parsed.suggestedTitle.trim()
        : undefined,
    suggestedType: toRequestType(parsed.suggestedType),
    suggestedImpactArea: toImpactArea(parsed.suggestedImpactArea),
    extractedText:
      typeof parsed.extractedText === 'string' && parsed.extractedText.trim() ? parsed.extractedText.trim() : undefined,
    observations,
    rawResponse: raw,
  };
}
