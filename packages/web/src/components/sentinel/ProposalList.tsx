import { useState, useCallback } from 'react';
import type { ProposalInfo } from './types';

const impactColors: Record<string, string> = {
  low: '#22c55e',
  medium: '#f59e0b',
  high: '#ef4444',
};

interface ProposalListProps {
  proposals: ProposalInfo[];
  onReview?: (proposalId: string, action: 'approve' | 'reject', notes: string) => void;
}

export default function ProposalList({ proposals, onReview }: ProposalListProps) {
  const [notes, setNotes] = useState<Record<string, string>>({});

  const handleReview = useCallback(
    (id: string, action: 'approve' | 'reject') => {
      if (onReview) onReview(id, action, notes[id] ?? '');
    },
    [onReview, notes],
  );

  const updateNotes = useCallback((id: string, value: string) => {
    setNotes((prev) => ({ ...prev, [id]: value }));
  }, []);

  return (
    <div
      style={{
        background: '#1e1e1e',
        border: '1px solid #333',
        borderRadius: 8,
        padding: 16,
      }}
    >
      <h3 style={{ margin: '0 0 12px', fontSize: 14, color: '#e5e5e5' }}>Proposals</h3>
      {proposals.length === 0 ? (
        <div style={{ color: '#666', fontSize: 13, textAlign: 'center', padding: 20 }}>No proposals</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {proposals.map((p) => (
            <div
              key={p.id}
              style={{
                border: '1px solid #333',
                borderRadius: 6,
                padding: 12,
                background: '#252525',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#e5e5e5', flex: 1 }}>{p.title}</span>
                <span
                  style={{
                    fontSize: 10,
                    padding: '2px 6px',
                    borderRadius: 3,
                    background: '#333',
                    color: '#aaa',
                  }}
                >
                  {p.type}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 12, fontSize: 11, color: '#888', marginBottom: 8 }}>
                <span>Status: {p.status}</span>
                <span style={{ color: impactColors[p.impact] ?? '#888' }}>Impact: {p.impact}</span>
                <span>By: {p.author}</span>
              </div>

              {p.status === 'pending' && (
                <>
                  <input
                    style={{
                      width: '100%',
                      padding: '4px 8px',
                      background: '#2a2a2a',
                      border: '1px solid #444',
                      borderRadius: 4,
                      color: '#ccc',
                      fontSize: 12,
                      marginBottom: 6,
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                    placeholder="Review notes..."
                    value={notes[p.id] ?? ''}
                    onChange={(e) => updateNotes(p.id, e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      onClick={() => handleReview(p.id, 'approve')}
                      style={{
                        padding: '3px 12px',
                        background: '#14532d',
                        border: '1px solid #22c55e',
                        color: '#4ade80',
                        borderRadius: 4,
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => handleReview(p.id, 'reject')}
                      style={{
                        padding: '3px 12px',
                        background: '#7f1d1d',
                        border: '1px solid #ef4444',
                        color: '#f87171',
                        borderRadius: 4,
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      Reject
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
