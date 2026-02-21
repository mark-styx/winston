// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SessionLive, { normalizePhase } from './SessionLive';
import type { SessionEventData } from './types';

function makeEvent(overrides: Partial<SessionEventData> = {}): SessionEventData {
  return {
    phase: 'executing',
    agentRole: 'executor',
    message: 'Implementing step 1',
    progress: 40,
    timestamp: '2026-02-21T10:00:00Z',
    eventType: 'session_phase',
    ...overrides,
  };
}

describe('normalizePhase', () => {
  it('maps Chester phase names to display names', () => {
    expect(normalizePhase('researching')).toBe('research');
    expect(normalizePhase('planning')).toBe('plan');
    expect(normalizePhase('architect_reviewing')).toBe('architect');
    expect(normalizePhase('executing')).toBe('execute');
    expect(normalizePhase('qa')).toBe('qa');
    expect(normalizePhase('qa_retry')).toBe('qa');
    expect(normalizePhase('reviewing')).toBe('review');
    expect(normalizePhase('em_signoff')).toBe('em');
    expect(normalizePhase('documenting')).toBe('document');
  });

  it('passes through already-normalized names', () => {
    expect(normalizePhase('research')).toBe('research');
    expect(normalizePhase('execute')).toBe('execute');
  });

  it('passes through unknown phases unchanged', () => {
    expect(normalizePhase('unknown_phase')).toBe('unknown_phase');
  });
});

describe('SessionLive', () => {
  it('renders all 8 pipeline stages', () => {
    render(<SessionLive events={[]} cost={0} />);
    expect(screen.getByText('Research')).toBeInTheDocument();
    expect(screen.getByText('Plan')).toBeInTheDocument();
    expect(screen.getByText('Architect')).toBeInTheDocument();
    expect(screen.getByText('Execute')).toBeInTheDocument();
    expect(screen.getByText('QA')).toBeInTheDocument();
    expect(screen.getByText('Review')).toBeInTheDocument();
    expect(screen.getByText('EM Sign-off')).toBeInTheDocument();
    expect(screen.getByText('Document')).toBeInTheDocument();
  });

  it('shows cancel button when onCancel is provided', () => {
    const onCancel = vi.fn();
    render(<SessionLive events={[]} cost={0} onCancel={onCancel} />);
    const btn = screen.getByText('Cancel');
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('does not show cancel button when onCancel is not provided', () => {
    render(<SessionLive events={[]} cost={0} />);
    expect(screen.queryByText('Cancel')).toBeNull();
  });

  it('renders progress bar when progress > 0', () => {
    const events = [makeEvent({ progress: 65 })];
    render(<SessionLive events={events} cost={0.5} />);
    expect(screen.getByText('65%')).toBeInTheDocument();
    expect(screen.getByText('Progress')).toBeInTheDocument();
  });

  it('does not render progress bar when progress is 0', () => {
    const events = [makeEvent({ progress: 0 })];
    render(<SessionLive events={events} cost={0} />);
    expect(screen.queryByText('Progress')).toBeNull();
  });

  it('shows activity feed with events', () => {
    const events = [
      makeEvent({ message: 'Starting research', agentRole: 'researcher', phase: 'researching' }),
      makeEvent({ message: 'Writing code', agentRole: 'executor', phase: 'executing' }),
    ];
    render(<SessionLive events={events} cost={1.23} />);
    expect(screen.getByText('Starting research')).toBeInTheDocument();
    expect(screen.getByText('Writing code')).toBeInTheDocument();
  });

  it('shows waiting message when no events', () => {
    render(<SessionLive events={[]} cost={0} />);
    expect(screen.getByText('Waiting for events...')).toBeInTheDocument();
  });

  it('displays cost', () => {
    render(<SessionLive events={[]} cost={2.456} />);
    expect(screen.getByText('$2.456')).toBeInTheDocument();
  });
});
