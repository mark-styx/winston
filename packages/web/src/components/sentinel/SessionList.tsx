import type { SessionInfo } from './types';

const statusStyles: Record<string, { bg: string; color: string }> = {
  active: { bg: '#1e3a5f', color: '#60a5fa' },
  completed: { bg: '#14532d', color: '#4ade80' },
  failed: { bg: '#7f1d1d', color: '#f87171' },
  paused: { bg: '#374151', color: '#9ca3af' },
};

interface SessionListProps {
  sessions: SessionInfo[];
  onSelect?: (sessionId: string) => void;
}

export default function SessionList({ sessions, onSelect }: SessionListProps) {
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
            return (
              <div
                key={s.id}
                onClick={() => onSelect?.(s.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelect?.(s.id);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 10px',
                  background: '#252525',
                  border: '1px solid #333',
                  borderRadius: 6,
                  cursor: onSelect ? 'pointer' : 'default',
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
                  <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
                    {s.model} &middot; {s.id.slice(0, 8)}
                  </div>
                </div>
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
            );
          })}
        </div>
      )}
    </div>
  );
}
