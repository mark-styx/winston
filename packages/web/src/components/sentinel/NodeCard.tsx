import type { NodeCapability } from './types';

const statusColors: Record<string, string> = {
  online: '#22c55e',
  offline: '#ef4444',
  degraded: '#eab308',
  draining: '#3b82f6',
};

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

function ProgressBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
  return (
    <div
      style={{
        height: 8,
        background: '#2a2a2a',
        borderRadius: 4,
        overflow: 'hidden',
        width: '100%',
      }}
    >
      <div
        style={{
          height: '100%',
          width: `${pct}%`,
          background: color,
          borderRadius: 4,
          transition: 'width 0.3s ease',
        }}
      />
    </div>
  );
}

interface NodeCardProps {
  node: NodeCapability;
}

export default function NodeCard({ node }: NodeCardProps) {
  const { hardware, models } = node;
  const ramUsed = hardware.ramBytes - hardware.ramAvailableBytes;
  const diskUsed = hardware.diskTotalBytes - hardware.diskAvailableBytes;
  const dotColor = statusColors[node.status] ?? '#6b7280';
  const loadedModels = models.filter((m) => m.currentlyLoaded);

  return (
    <div
      style={{
        background: '#1e1e1e',
        border: '1px solid #333',
        borderRadius: 8,
        padding: 16,
        minWidth: 260,
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: '50%',
            background: dotColor,
            display: 'inline-block',
            flexShrink: 0,
          }}
        />
        <span style={{ fontWeight: 600, fontSize: 14, color: '#e5e5e5' }}>{node.hostname}</span>
        <span style={{ fontSize: 11, color: '#888', marginLeft: 'auto' }}>
          {node.platform}/{node.arch}
        </span>
      </div>

      {/* CPU */}
      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#aaa', marginBottom: 3 }}>
          <span>CPU ({hardware.cpuCores} cores)</span>
          <span>{hardware.cpuUsagePercent.toFixed(0)}%</span>
        </div>
        <ProgressBar value={hardware.cpuUsagePercent} max={100} color="#3b82f6" />
      </div>

      {/* RAM */}
      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#aaa', marginBottom: 3 }}>
          <span>RAM</span>
          <span>
            {formatBytes(ramUsed)} / {formatBytes(hardware.ramBytes)}
          </span>
        </div>
        <ProgressBar value={ramUsed} max={hardware.ramBytes} color="#8b5cf6" />
      </div>

      {/* GPUs */}
      {hardware.gpus.map((gpu, i) => {
        const gpuKey = `${node.nodeId}-gpu-${i}`;
        return (
          <div key={gpuKey} style={{ marginBottom: 10 }}>
            <div
              style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#aaa', marginBottom: 3 }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '60%' }}>
                {gpu.name}
              </span>
              <span>
                {formatBytes(gpu.vramBytes)} {gpu.utilizationPercent.toFixed(0)}%
              </span>
            </div>
            <ProgressBar value={gpu.utilizationPercent} max={100} color="#f59e0b" />
          </div>
        );
      })}

      {/* Disk */}
      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#aaa', marginBottom: 3 }}>
          <span>Disk</span>
          <span>
            {formatBytes(diskUsed)} / {formatBytes(hardware.diskTotalBytes)}
          </span>
        </div>
        <ProgressBar value={diskUsed} max={hardware.diskTotalBytes} color="#06b6d4" />
      </div>

      {/* Loaded models */}
      {loadedModels.length > 0 && (
        <div style={{ marginTop: 8, borderTop: '1px solid #333', paddingTop: 8 }}>
          <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>Loaded Models</div>
          {loadedModels.map((m) => (
            <div
              key={m.modelName}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 12,
                color: '#ccc',
                padding: '2px 0',
              }}
            >
              <span>{m.modelName}</span>
              <span style={{ color: '#888' }}>{m.estimatedTokPerSec} tok/s</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
