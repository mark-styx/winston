import { useEffect, useState } from 'react';
import type { SessionInfo, SessionEventData } from './types';
import SessionLive from './SessionLive';

const statusStyles: Record<string, { bg: string; color: string }> = {
  active: { bg: '#1e3a5f', color: '#60a5fa' },
  completed: { bg: '#14532d', color: '#4ade80' },
  failed: { bg: '#7f1d1d', color: '#f87171' },
  paused: { bg: '#374151', color: '#9ca3af' },
};

function reviewScoreColor(score: number): { bg: string; color: string } {
  if (score >= 0.8) return { bg: '#14532d', color: '#4ade80' };
  if (score >= 0.5) return { bg: '#713f12', color: '#facc15' };
  return { bg: '#7f1d1d', color: '#f87171' };
}

function tierDotColor(tier: string): string {
  return tier === 'local' ? '#22c55e' : '#60a5fa';
}

interface SessionListProps {
  sessions: SessionInfo[];
  sessionEvents?: Record<string, SessionEventData[]>;
  onSelect?: (sessionId: string) => void;
  onCancelSession?: (id: string) => void;
  initialExpandedId?: string | null;
}

export default function SessionList({
  sessions,
  sessionEvents,
  onSelect,
  onCancelSession,
  initialExpandedId = null,
}: SessionListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(initialExpandedId);

  useEffect(() => {
    setExpandedId(initialExpandedId);
  }, [initialExpandedId]);

  return (
    <div
      style={{
        background: '#1e1e1e',
        border: '1px solid #333',
        borderRadius: 8,
        padding: 16,
      }}
    >
      <h3 style={{ margin: '0 0 12px', fontSize: 14, color: '#e5e5e5' }}>Chester Sessions</h3>
      {sessions.length === 0 ? (
        <div style={{ color: '#666', fontSize: 13, textAlign: 'center', padding: 20 }}>No active sessions</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {sessions.map((s) => {
            const style = statusStyles[s.status] ?? statusStyles['paused']!;
            const expanded = expandedId === s.id;
            return (
              <div
                key={s.id}
                style={{
                  background: '#252525',
                  border: '1px solid #333',
                  borderRadius: 6,
                }}
              >
                <div
                  onClick={() => {
                    setExpandedId(expanded ? null : s.id);
                    onSelect?.(s.id);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setExpandedId(expanded ? null : s.id);
                      onSelect?.(s.id);
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 10px',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 12,
                        color: '#ccc',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {s.task}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: '#888',
                        marginTop: 2,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <span>
                        {s.model} &middot; {s.id.slice(0, 8)}
                      </span>
                      {s.reviewMode && s.reviewMode !== 'standard' && (
                        <span
                          style={{
                            fontSize: 9,
                            color: '#666',
                            background: '#333',
                            padding: '1px 4px',
                            borderRadius: 2,
                          }}
                        >
                          {s.reviewMode === 'two_pass' ? '2-pass' : s.reviewMode}
                        </span>
                      )}
                    </div>
                  </div>
                  {s.reviewPassed !== undefined && (
                    <span
                      style={{
                        fontSize: 10,
                        padding: '2px 6px',
                        borderRadius: 3,
                        background: reviewScoreColor(s.reviewScore ?? 0).bg,
                        color: reviewScoreColor(s.reviewScore ?? 0).color,
                        flexShrink: 0,
                      }}
                    >
                      {((s.reviewScore ?? 0) * 10).toFixed(1)}/10
                    </span>
                  )}
                  {s.phase && (
                    <span
                      style={{
                        fontSize: 9,
                        padding: '1px 5px',
                        borderRadius: 3,
                        background: '#1e293b',
                        color: '#94a3b8',
                        border: '1px solid #334155',
                        flexShrink: 0,
                      }}
                    >
                      {s.phase}
                    </span>
                  )}
                  <span
                    style={{
                      fontSize: 10,
                      padding: '2px 6px',
                      borderRadius: 3,
                      background: style.bg,
                      color: style.color,
                      flexShrink: 0,
                    }}
                  >
                    {s.status}
                  </span>
                  <span style={{ fontSize: 12, color: '#aaa', fontFamily: 'monospace', flexShrink: 0 }}>
                    ${s.cost.toFixed(2)}
                  </span>
                </div>
                {expanded && (
                  <div style={{ padding: '0 10px 8px', borderTop: '1px solid #333' }}>
                    {s.status === 'active' && sessionEvents?.[s.id] ? (
                      <SessionLive
                        events={sessionEvents[s.id]!}
                        cost={s.cost}
                        onCancel={onCancelSession ? () => onCancelSession(s.id) : undefined}
                      />
                    ) : (
                      s.roleCosts &&
                      Object.keys(s.roleCosts).length > 0 && (
                        <>
                          <div style={{ fontSize: 10, color: '#666', marginTop: 6, marginBottom: 4 }}>Role Costs</div>
                          {Object.entries(s.roleCosts).map(([role, cost]) => (
                            <div
                              key={role}
                              style={{
                                display: 'flex',
                                gap: 6,
                                alignItems: 'center',
                                fontSize: 11,
                                color: '#888',
                                padding: '1px 0',
                              }}
                            >
                              <span
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: '50%',
                                  background: tierDotColor(s.roleTiers?.[role.toLowerCase()] ?? 'cloud'),
                                  flexShrink: 0,
                                }}
                              />
                              <span>{role}</span>
                              <span style={{ marginLeft: 'auto', fontFamily: 'monospace' }}>${cost.toFixed(3)}</span>
                            </div>
                          ))}
                        </>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
