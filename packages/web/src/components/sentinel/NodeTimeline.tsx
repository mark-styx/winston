import { useState } from 'react';

const MAX_POINTS = 30;

interface NodeTimelineProps {
  value: number; // current cpuUsagePercent (0-100)
  color?: string;
  width?: number;
  height?: number;
}

interface SparklineState {
  points: number[];
  lastValue: number;
}

/**
 * SVG sparkline showing the last N CPU usage values.
 * Accumulates values using React state only (no refs, no effects).
 */
export default function NodeTimeline({ value, color = '#3b82f6', width = 120, height = 24 }: NodeTimelineProps) {
  const [state, setState] = useState<SparklineState>({ points: [value], lastValue: value });

  // Adjust state during render when value changes
  if (value !== state.lastValue) {
    const next = [...state.points, value];
    setState({
      points: next.length > MAX_POINTS ? next.slice(next.length - MAX_POINTS) : next,
      lastValue: value,
    });
  }

  const { points } = state;
  if (points.length < 2) return null;

  const padding = 1;
  const drawWidth = width - padding * 2;
  const drawHeight = height - padding * 2;

  const polylinePoints = points
    .map((v, i) => {
      const x = padding + (i / (points.length - 1)) * drawWidth;
      const y = padding + drawHeight - (v / 100) * drawHeight;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const pathParts = points.map((v, i) => {
    const x = padding + (i / (points.length - 1)) * drawWidth;
    const y = padding + drawHeight - (v / 100) * drawHeight;
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const fillPath = `${pathParts.join(' ')} L${(padding + drawWidth).toFixed(1)},${(padding + drawHeight).toFixed(1)} L${padding.toFixed(1)},${(padding + drawHeight).toFixed(1)} Z`;

  return (
    <svg width={width} height={height} style={{ display: 'block', flexShrink: 0 }} viewBox={`0 0 ${width} ${height}`}>
      <polyline
        points={polylinePoints}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d={fillPath} fill={color} fillOpacity={0.1} />
    </svg>
  );
}
