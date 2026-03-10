// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import RequestList from './RequestList';
import type { ProjectInfo, RequestInfo } from './types';

const projects: ProjectInfo[] = [
  { id: 'p1', name: 'Winston', path: '/Users/mark/sentinel/winston', createdAt: '2026-03-08T00:00:00.000Z' },
  { id: 'p2', name: 'Rustmius', path: '/tmp/Rustmius', createdAt: '2026-03-08T00:00:00.000Z' },
];

const requests: RequestInfo[] = [
  {
    id: 'r1',
    projectId: 'p1',
    type: 'feature',
    title: 'Improve terminal split UX',
    description: 'Add resize handles and quick presets',
    status: 'new',
    priority: 'high',
    impactArea: 'terminal',
    reporter: 'user',
    createdAt: '2026-03-08T01:00:00.000Z',
    updatedAt: '2026-03-08T01:00:00.000Z',
  },
  {
    id: 'r2',
    projectId: 'p2',
    type: 'bug',
    title: 'Clipboard paste fails',
    description: 'Paste fails in command prompt mode',
    status: 'triaged',
    priority: 'critical',
    impactArea: 'ux',
    reporter: 'user',
    createdAt: '2026-03-08T02:00:00.000Z',
    updatedAt: '2026-03-08T02:00:00.000Z',
  },
];

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string) => {
      if (url.includes('/events')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve([
              {
                id: 'e1',
                requestId: 'r1',
                actor: 'user',
                eventType: 'created',
                payload: {},
                createdAt: new Date().toISOString(),
              },
            ]),
        });
      }
      if (url.includes('/comments')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      }
      if (url.includes('/links')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      }
      if (url.includes('/attachments')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve([
              {
                id: 'a1',
                requestId: 'r1',
                kind: 'screenshot',
                filename: 'terminal.png',
                contentType: 'image/png',
                sizeBytes: 2048,
                createdAt: new Date().toISOString(),
                url: '/api/sentinel/requests/r1/attachments/a1/content',
                analysis: {
                  summary: 'Prompt is clipped at the bottom edge.',
                  observations: ['Prompt overlaps border'],
                  extractedText: 'npm run dev',
                },
              },
            ]),
        });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'not found' }) });
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RequestList', () => {
  it('renders request rows and filters by project', async () => {
    const { container } = render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Clipboard paste fails').length).toBeGreaterThan(0);

    const selects = container.querySelectorAll('select');
    fireEvent.change(selects[0]!, { target: { value: 'p1' } });

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    expect(screen.queryAllByText('Clipboard paste fails')).toHaveLength(0);
  });

  it('filters by text query', async () => {
    const { container } = render(<RequestList projects={projects} requests={requests} />);
    await waitFor(() => expect(screen.getAllByText('Clipboard paste fails').length).toBeGreaterThan(0));

    const input = container.querySelector('input[placeholder="Search title or description"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'clipboard' } });

    await waitFor(() => expect(screen.queryAllByText('Improve terminal split UX')).toHaveLength(0));
    expect(screen.getAllByText('Clipboard paste fails').length).toBeGreaterThan(0);
  });

  it('shows reopen controls for terminal-status requests', async () => {
    const terminalRequests: RequestInfo[] = [
      { ...requests[0]!, status: 'done', id: 'r-done', updatedAt: '2026-03-08T03:00:00.000Z' },
    ];
    render(<RequestList projects={projects} requests={terminalRequests} />);

    await waitFor(() => expect(screen.getAllByText('Improve terminal split UX').length).toBeGreaterThan(0));
    expect(screen.getByPlaceholderText('Reason for reopening')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeDisabled();
  });

  it('renders screenshot evidence in request detail', async () => {
    render(<RequestList projects={projects} requests={requests} />);

    await waitFor(() => expect(screen.getByText('Prompt is clipped at the bottom edge.')).toBeInTheDocument());
    expect(screen.getByText('Prompt overlaps border')).toBeInTheDocument();
    expect(screen.getByText('terminal.png')).toBeInTheDocument();
  });
});
