import type { ElectionInfo } from './types';

interface ElectionStatusProps {
  election: ElectionInfo | null;
}

export default function ElectionStatus({ election }: ElectionStatusProps) {
  if (!election || !election.enabled) {
    return (
      <div
        style={{
          background: '#1e1e1e',
          border: '1px solid #333',
          borderRadius: 8,
          padding: 16,
        }}
      >
        <h3 style={{ margin: '0 0 8px', fontSize: 14, color: '#e5e5e5' }}>Election</h3>
        <div style={{ fontSize: 12, color: '#666' }}>Static mode (election disabled)</div>
      </div>
    );
  }

  const leader = election.leader;

  return (
    <div
      style={{
        background: '#1e1e1e',
        border: '1px solid #333',
        borderRadius: 8,
        padding: 16,
      }}
    >
      <h3 style={{ margin: '0 0 8px', fontSize: 14, color: '#e5e5e5' }}>Election</h3>

      {leader ? (
        <div style={{ fontSize: 12, color: '#ccc' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
            <span
              style={{
                display: 'inline-block',
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: '#22c55e',
              }}
            />
            <span style={{ fontWeight: 600 }}>Leader: {leader.hostname || leader.nodeId}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, color: '#888' }}>
            <span>Term: {leader.electionTerm}</span>
            <span>Node: {leader.nodeId}</span>
            {leader.electedAt && <span>Elected: {new Date(leader.electedAt).toLocaleTimeString()}</span>}
            {leader.httpAddress && <span>HTTP: {leader.httpAddress}</span>}
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: '#f59e0b' }}>No leader elected</div>
      )}
    </div>
  );
}
