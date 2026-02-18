import { useCallback } from 'react';
import type { JobInfo } from './types';

const statusStyles: Record<string, { bg: string; color: string }> = {
  pending: { bg: '#374151', color: '#9ca3af' },
  running: { bg: '#1e3a5f', color: '#60a5fa' },
  completed: { bg: '#14532d', color: '#4ade80' },
  failed: { bg: '#7f1d1d', color: '#f87171' },
};

interface JobQueueProps {
  jobs: JobInfo[];
  onCancel?: (jobId: string) => void;
}

export default function JobQueue({ jobs, onCancel }: JobQueueProps) {
  const handleCancel = useCallback(
    (jobId: string) => {
      if (onCancel) onCancel(jobId);
    },
    [onCancel],
  );

  return (
    <div
      style={{
        background: '#1e1e1e',
        border: '1px solid #333',
        borderRadius: 8,
        padding: 16,
        overflow: 'auto',
      }}
    >
      <h3 style={{ margin: '0 0 12px', fontSize: 14, color: '#e5e5e5' }}>Job Queue</h3>
      {jobs.length === 0 ? (
        <div style={{ color: '#666', fontSize: 13, textAlign: 'center', padding: 20 }}>No jobs</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ color: '#888', textAlign: 'left' }}>
              <th style={{ padding: '4px 8px', fontWeight: 500, borderBottom: '1px solid #333' }}>ID</th>
              <th style={{ padding: '4px 8px', fontWeight: 500, borderBottom: '1px solid #333' }}>Model</th>
              <th style={{ padding: '4px 8px', fontWeight: 500, borderBottom: '1px solid #333' }}>Node</th>
              <th style={{ padding: '4px 8px', fontWeight: 500, borderBottom: '1px solid #333' }}>Status</th>
              <th style={{ padding: '4px 8px', fontWeight: 500, borderBottom: '1px solid #333' }}>Pri</th>
              <th style={{ padding: '4px 8px', fontWeight: 500, borderBottom: '1px solid #333' }}></th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => {
              const style = statusStyles[job.status] ?? statusStyles['pending']!;
              const cancellable = job.status === 'pending' || job.status === 'running';
              return (
                <tr key={job.id} style={{ borderBottom: '1px solid #2a2a2a' }}>
                  <td style={{ padding: '6px 8px', color: '#aaa', fontFamily: 'monospace' }}>{job.id.slice(0, 8)}</td>
                  <td style={{ padding: '6px 8px', color: '#ccc' }}>{job.model}</td>
                  <td style={{ padding: '6px 8px', color: '#aaa', fontFamily: 'monospace' }}>
                    {job.nodeId.slice(0, 8)}
                  </td>
                  <td style={{ padding: '6px 8px' }}>
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '2px 8px',
                        borderRadius: 4,
                        fontSize: 11,
                        background: style.bg,
                        color: style.color,
                      }}
                    >
                      {job.status}
                    </span>
                  </td>
                  <td
                    style={{
                      padding: '6px 8px',
                      color: job.priority === 'critical' ? '#ef4444' : job.priority === 'high' ? '#f59e0b' : '#aaa',
                      textAlign: 'center',
                      textTransform: 'capitalize',
                    }}
                  >
                    {job.priority}
                  </td>
                  <td style={{ padding: '6px 8px' }}>
                    {cancellable && (
                      <button
                        onClick={() => handleCancel(job.id)}
                        style={{
                          background: 'transparent',
                          border: '1px solid #555',
                          color: '#f87171',
                          borderRadius: 4,
                          padding: '2px 8px',
                          fontSize: 11,
                          cursor: 'pointer',
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
