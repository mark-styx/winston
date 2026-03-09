// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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

describe('RequestList', () => {
  it('renders request rows and filters by project', () => {
    const { container } = render(<RequestList projects={projects} requests={requests} />);

    expect(screen.getByText('Improve terminal split UX')).toBeInTheDocument();
    expect(screen.getByText('Clipboard paste fails')).toBeInTheDocument();

    const selects = container.querySelectorAll('select');
    fireEvent.change(selects[0]!, { target: { value: 'p1' } });

    expect(screen.getByText('Improve terminal split UX')).toBeInTheDocument();
    expect(screen.queryByText('Clipboard paste fails')).not.toBeInTheDocument();
  });

  it('filters by text query', () => {
    const { container } = render(<RequestList projects={projects} requests={requests} />);
    const input = container.querySelector('input[placeholder="Search title or description"]') as HTMLInputElement;

    fireEvent.change(input, { target: { value: 'clipboard' } });

    expect(screen.queryByText('Improve terminal split UX')).not.toBeInTheDocument();
    expect(screen.getByText('Clipboard paste fails')).toBeInTheDocument();
  });
});
