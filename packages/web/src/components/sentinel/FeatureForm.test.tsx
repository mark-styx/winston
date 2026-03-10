// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import FeatureForm from './FeatureForm';
import type { ProjectInfo } from './types';

const projects: ProjectInfo[] = [
  { id: 'p1', name: 'Winston', path: '/Users/mark/sentinel/winston', createdAt: '2026-03-08T00:00:00.000Z' },
];

describe('FeatureForm', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input === '/api/sentinel/requests/similar') {
          return {
            ok: true,
            json: async () => [
              {
                score: 0.84,
                reasons: ['Similar title'],
                request: {
                  id: 'r-existing',
                  projectId: 'p1',
                  type: 'bug',
                  title: 'Existing terminal resize issue',
                  description: 'The prompt gets clipped after resize.',
                  status: 'triaged',
                  priority: 'high',
                  impactArea: 'terminal',
                  duplicateCount: 2,
                  aggregateAffectedUsers: 5,
                  reporter: 'user',
                  createdAt: '2026-03-08T00:00:00.000Z',
                  updatedAt: '2026-03-08T00:00:00.000Z',
                },
              },
            ],
          };
        }
        if (input === '/api/sentinel/requests/analyze-screenshot') {
          return {
            ok: true,
            json: async () => ({
              analysis: {
                summary: 'Prompt is clipped at the bottom edge.',
                suggestedTitle: 'Terminal prompt is clipped',
                suggestedType: 'bug',
                suggestedImpactArea: 'terminal',
                extractedText: 'npm run dev',
                observations: ['Prompt overlaps border'],
              },
            }),
          };
        }
        if (input === '/api/sentinel/requests') {
          return {
            ok: true,
            json: async () => ({ id: 'r1' }),
          };
        }
        if (input === '/api/sentinel/requests/r1/attachments') {
          return {
            ok: true,
            json: async () => [],
          };
        }
        throw new Error(`Unexpected fetch: ${input}`);
      }),
    );
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:test-preview'),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('analyzes screenshots and submits attachments with the request', async () => {
    const onSubmitted = vi.fn();
    const onClose = vi.fn();
    const { container } = render(<FeatureForm projects={projects} onClose={onClose} onSubmitted={onSubmitted} />);

    fireEvent.change(screen.getByLabelText('Project'), {
      target: { value: 'Winston (/Users/mark/sentinel/winston)' },
    });
    fireEvent.change(screen.getByLabelText('Describe what happened'), {
      target: { value: 'The terminal prompt gets cut off after resize.' },
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const screenshot = new File(['image-bytes'], 'terminal.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [screenshot] } });

    fireEvent.click(screen.getByRole('button', { name: 'Analyze screenshots' }));

    await waitFor(() => expect(screen.getByText('Prompt is clipped at the bottom edge.')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Continue without AI' }));

    await waitFor(() => expect(screen.getByDisplayValue('Terminal prompt is clipped')).toBeInTheDocument());
    expect((screen.getByRole('option', { name: 'Bug' }) as HTMLOptionElement).selected).toBe(true);
    expect((screen.getByRole('option', { name: 'Terminal' }) as HTMLOptionElement).selected).toBe(true);
    await waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.some(([input]) => input === '/api/sentinel/requests/similar')).toBe(true),
    );

    fireEvent.change(screen.getByPlaceholderText('How many people?'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Does this block work?' }));
    fireEvent.change(screen.getByPlaceholderText('Which team, customer, or workflow is affected?'), {
      target: { value: 'Support team' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));

    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledWith('/api/sentinel/requests', expect.objectContaining({ method: 'POST' }));
    const createCall = vi.mocked(fetch).mock.calls.find(([input]) => input === '/api/sentinel/requests');
    const createBody = JSON.parse(String(createCall?.[1]?.body)) as Record<string, unknown>;
    expect(createBody.projectId).toBe('p1');
    expect(createBody.type).toBe('bug');
    expect(createBody.title).toBe('Terminal prompt is clipped');
    expect(String(createBody.description)).toContain('Prompt is clipped at the bottom edge.');
    expect(createBody.priority).toBe('medium');
    expect(createBody.impactArea).toBe('terminal');
    expect(createBody.affectedUsers).toBe(8);
    expect(createBody.isBlocking).toBe(true);
    expect(createBody.affectedScope).toBe('Support team');
    expect(fetch).toHaveBeenCalledWith(
      '/api/sentinel/requests/r1/attachments',
      expect.objectContaining({ method: 'POST' }),
    );
    const uploadCall = vi.mocked(fetch).mock.calls.find(([input]) => input === '/api/sentinel/requests/r1/attachments');
    const uploadBody = uploadCall?.[1]?.body;
    expect(uploadBody).toBeInstanceOf(FormData);
    const uploadFormData = uploadBody as FormData;
    const meta = uploadFormData.getAll('attachmentMeta').map((entry) => JSON.parse(String(entry))) as Array<{
      index: number;
      localId: string;
      analysis?: { summary: string };
    }>;
    expect(meta).toHaveLength(1);
    expect(meta[0]?.index).toBe(0);
    expect(meta[0]?.analysis?.summary).toBe('Prompt is clipped at the bottom edge.');
  });

  it('accepts pasted screenshots into the dropzone', async () => {
    const { container } = render(<FeatureForm projects={projects} onClose={vi.fn()} />);

    const screenshot = new File(['image-bytes'], 'clipboard.png', { type: 'image/png' });
    const dropzone = container.querySelector('[aria-label="Attachment dropzone"]') as HTMLElement;
    fireEvent.paste(dropzone, {
      clipboardData: {
        files: [screenshot],
        items: [],
      },
    });

    expect(await screen.findByText('clipboard.png')).toBeInTheDocument();
  });
});
