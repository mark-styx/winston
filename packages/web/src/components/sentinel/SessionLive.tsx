import { useEffect, useRef } from 'react';
import type { SessionEventData } from './types';

const PIPELINE_PHASES = ['research', 'plan', 'architect', 'execute', 'review', 'document'];

const phaseLabels: Record<string, string> = {
  research: 'Research',
  plan: 'Plan',
  architect: 'Architect',
  execute: 'Execute',
  review: 'Review',
  document: 'Document',
};

const roleColors: Record<string, string> = {
  researcher: '#8b5cf6',
  planner: '#3b82f6',
  architect: '#06b6d4',
  executor: '#22c55e',
  reviewer: '#f59e0b',
  documenter: '#ec4899',
};

function getPhaseStatus(phase: string, currentPhase: string): 'completed' | 'current' | 'future' {
  const currentIdx = PIPELINE_PHASES.indexOf(currentPhase.toLowerCase());
  const phaseIdx = PIPELINE_PHASES.indexOf(phase);
  if (phaseIdx < currentIdx) return 'completed';
  if (phaseIdx === currentIdx) return 'current';
  return 'future';
}

interface SessionLiveProps {
  events: SessionEventData[];
  cost: number;
}

export default function SessionLive({ events, cost }: SessionLiveProps) {
  const feedRef = useRef<HTMLDivElement>(null);

  // Auto-scroll feed to bottom
  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [events]);

  const latestPhase = events.length > 0 ? events[events.length - 1]!.phase.toLowerCase() : '';
  const latestProgress = events.length > 0 ? events[events.length - 1]!.progress : 0;

  return (
    <div style={{ padding: '8px 0' }}>
      {/* Agent Pipeline */}
      <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 10, color: '#666', marginBottom: 6 }}>Agent Pipeline</div>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          {PIPELINE_PHASES.map((phase, i) => {
            const status = getPhaseStatus(phase, latestPhase);
            return (
              <div key={phase} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '2px 8px',
                    borderRadius: 10,
                    fontSize: 10,
                    background: status === 'completed' ? '#14532d' : status === 'current' ? '#1e3a5f' : '#252525',
                    color: status === 'completed' ? '#4ade80' : status === 'current' ? '#60a5fa' : '#555',
                    border: `1px solid ${
                      status === 'completed' ? '#166534' : status === 'current' ? '#1d4ed8' : '#333'
                    }`,
                  }}
                >
                  {status === 'completed' && <span style={{ fontSize: 10 }}>&#10003;</span>}
                  {status === 'current' && (
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: '#60a5fa',
                        display: 'inline-block',
                        animation: 'pulse 1.5s ease-in-out infinite',
                      }}
                    />
                  )}
                  {status === 'future' && (
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: '#555',
                        display: 'inline-block',
                      }}
                    />
                  )}
                  {phaseLabels[phase]}
                </div>
                {i < PIPELINE_PHASES.length - 1 && <span style={{ color: '#333', fontSize: 10 }}>&#8594;</span>}
              </div>
            );
          })}
        </div>
      </div>

      {/* Progress bar */}
      {latestProgress > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div
            style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#888', marginBottom: 3 }}
          >
            <span>Progress</span>
            <span>{latestProgress}%</span>
          </div>
          <div style={{ height: 4, background: '#2a2a2a', borderRadius: 2, overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                width: `${latestProgress}%`,
                background: '#3b82f6',
                borderRadius: 2,
                transition: 'width 0.5s ease',
              }}
            />
          </div>
        </div>
      )}

      {/* Live Activity Feed */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: 10, color: '#666' }}>Live Activity</span>
          <span style={{ fontSize: 12, fontFamily: 'monospace', color: '#f59e0b' }}>${cost.toFixed(3)}</span>
        </div>
        <div
          ref={feedRef}
          style={{
            maxHeight: 160,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
          }}
        >
          {events.length === 0 ? (
            <div style={{ fontSize: 11, color: '#555', textAlign: 'center', padding: 10 }}>Waiting for events...</div>
          ) : (
            events.slice(-20).map((evt, i) => {
              const roleColor = roleColors[evt.agentRole.toLowerCase()] ?? '#888';
              return (
                <div
                  key={`${evt.timestamp}-${i}`}
                  style={{
                    display: 'flex',
                    gap: 6,
                    alignItems: 'flex-start',
                    fontSize: 11,
                    color: '#aaa',
                  }}
                >
                  <span style={{ color: '#555', fontSize: 10, flexShrink: 0, minWidth: 52 }}>
                    {new Date(evt.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                  {evt.agentRole && (
                    <span
                      style={{
                        fontSize: 9,
                        padding: '1px 5px',
                        borderRadius: 3,
                        background: `${roleColor}22`,
                        color: roleColor,
                        flexShrink: 0,
                      }}
                    >
                      {evt.agentRole}
                    </span>
                  )}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {evt.message || evt.eventType.replace('session_', '')}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
