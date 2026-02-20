import { AreaChart, Area, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import type { MetricsSummary, ClusterSnapshot, WindowSummary } from './types';

function formatTime(timestamp: string): string {
  const d = new Date(timestamp);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const chartColors = {
  active: '#3b82f6',
  queued: '#f59e0b',
  completed: '#22c55e',
  failed: '#ef4444',
  nodes: '#8b5cf6',
  grid: '#2a2a2a',
  text: '#888',
};

const tooltipStyle = {
  contentStyle: {
    background: '#1e1e1e',
    border: '1px solid #333',
    borderRadius: 6,
    fontSize: 12,
    color: '#e5e5e5',
  },
  labelStyle: { color: '#aaa' },
};

function SummaryCard({
  label,
  hourValue,
  dayValue,
  color,
  suffix,
}: {
  label: string;
  hourValue: string;
  dayValue: string;
  color: string;
  suffix?: string;
}) {
  return (
    <div
      style={{
        background: '#1e1e1e',
        border: '1px solid #333',
        borderRadius: 6,
        padding: '10px 14px',
        flex: 1,
        minWidth: 120,
      }}
    >
      <div style={{ fontSize: 11, color: '#888', marginBottom: 6 }}>{label}</div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
        <div>
          <span style={{ fontSize: 20, fontWeight: 700, color }}>{hourValue}</span>
          {suffix && <span style={{ fontSize: 11, color: '#888' }}>{suffix}</span>}
          <div style={{ fontSize: 10, color: '#666' }}>1h</div>
        </div>
        <div>
          <span style={{ fontSize: 14, fontWeight: 600, color: '#aaa' }}>{dayValue}</span>
          {suffix && <span style={{ fontSize: 10, color: '#666' }}>{suffix}</span>}
          <div style={{ fontSize: 10, color: '#666' }}>24h</div>
        </div>
      </div>
    </div>
  );
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}

function successRate(w: WindowSummary): string {
  const total = w.totalCompleted + w.totalFailed;
  if (total === 0) return '--';
  return `${((w.totalCompleted / total) * 100).toFixed(0)}`;
}

interface MetricsChartsProps {
  metrics: MetricsSummary;
}

export default function MetricsCharts({ metrics }: MetricsChartsProps) {
  const snapshots: ClusterSnapshot[] = metrics.recentSnapshots;
  const chartData = snapshots.map((s) => ({
    ...s,
    time: formatTime(s.timestamp),
  }));

  const lastHour = metrics.lastHour;
  const last24h = metrics.last24h;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Summary stats row */}
      {(lastHour || last24h) && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <SummaryCard
            label="Completed"
            hourValue={String(lastHour?.totalCompleted ?? '--')}
            dayValue={String(last24h?.totalCompleted ?? '--')}
            color={chartColors.completed}
          />
          <SummaryCard
            label="Failed"
            hourValue={String(lastHour?.totalFailed ?? '--')}
            dayValue={String(last24h?.totalFailed ?? '--')}
            color={chartColors.failed}
          />
          <SummaryCard
            label="Success Rate"
            hourValue={lastHour ? successRate(lastHour) : '--'}
            dayValue={last24h ? successRate(last24h) : '--'}
            color={chartColors.completed}
            suffix="%"
          />
          <SummaryCard
            label="Avg Queue Time"
            hourValue={lastHour ? formatDuration(lastHour.avgQueueTimeMs) : '--'}
            dayValue={last24h ? formatDuration(last24h.avgQueueTimeMs) : '--'}
            color={chartColors.queued}
          />
          <SummaryCard
            label="Avg Run Time"
            hourValue={lastHour ? formatDuration(lastHour.avgRunTimeMs) : '--'}
            dayValue={last24h ? formatDuration(last24h.avgRunTimeMs) : '--'}
            color={chartColors.active}
          />
        </div>
      )}

      {/* Charts row */}
      {chartData.length > 1 && (
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
          {/* Job Throughput */}
          <div
            style={{
              background: '#1e1e1e',
              border: '1px solid #333',
              borderRadius: 8,
              padding: 16,
            }}
          >
            <div style={{ fontSize: 12, color: '#aaa', marginBottom: 12 }}>Job Throughput</div>
            <ResponsiveContainer width="100%" height={180}>
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                <XAxis dataKey="time" tick={{ fill: chartColors.text, fontSize: 10 }} stroke={chartColors.grid} />
                <YAxis
                  tick={{ fill: chartColors.text, fontSize: 10 }}
                  stroke={chartColors.grid}
                  allowDecimals={false}
                />
                <Tooltip {...tooltipStyle} />
                <Area
                  type="monotone"
                  dataKey="activeJobs"
                  name="Active"
                  stroke={chartColors.active}
                  fill={chartColors.active}
                  fillOpacity={0.15}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="queuedJobs"
                  name="Queued"
                  stroke={chartColors.queued}
                  fill={chartColors.queued}
                  fillOpacity={0.08}
                  strokeWidth={1.5}
                />
                <Area
                  type="monotone"
                  dataKey="completedJobs"
                  name="Completed"
                  stroke={chartColors.completed}
                  fill={chartColors.completed}
                  fillOpacity={0.05}
                  strokeWidth={1.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* Node Health */}
          <div
            style={{
              background: '#1e1e1e',
              border: '1px solid #333',
              borderRadius: 8,
              padding: 16,
            }}
          >
            <div style={{ fontSize: 12, color: '#aaa', marginBottom: 12 }}>Node Availability</div>
            <ResponsiveContainer width="100%" height={180}>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                <XAxis dataKey="time" tick={{ fill: chartColors.text, fontSize: 10 }} stroke={chartColors.grid} />
                <YAxis
                  tick={{ fill: chartColors.text, fontSize: 10 }}
                  stroke={chartColors.grid}
                  allowDecimals={false}
                />
                <Tooltip {...tooltipStyle} />
                <Line
                  type="stepAfter"
                  dataKey="onlineNodes"
                  name="Online Nodes"
                  stroke={chartColors.nodes}
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
