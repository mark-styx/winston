import type { RequestInfo, RequestTriageRiskFlagInfo, RequestTriageRiskSeverity } from './types.js';

export interface RequestThemeCluster {
  theme: string;
  count: number;
}

export function buildRequestThemeClusters(requests: RequestInfo[], limit = 5): RequestThemeCluster[] {
  const counts = new Map<string, number>();
  for (const request of requests) {
    const seen = new Set<string>();
    for (const theme of request.triage?.themes ?? []) {
      if (seen.has(theme)) continue;
      seen.add(theme);
      counts.set(theme, (counts.get(theme) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .sort((left, right) => {
      if (right[1] !== left[1]) return right[1] - left[1];
      return left[0].localeCompare(right[0]);
    })
    .slice(0, limit)
    .map(([theme, count]) => ({ theme, count }));
}

export function getPrimaryRiskFlag(request: RequestInfo): RequestTriageRiskFlagInfo | null {
  return request.triage?.riskFlags?.[0] ?? null;
}

export function getRiskFlagStyle(severity: RequestTriageRiskSeverity): {
  background: string;
  border: string;
  color: string;
} {
  switch (severity) {
    case 'danger':
      return { background: 'rgba(127, 29, 29, 0.24)', border: '#991b1b', color: '#fecaca' };
    case 'warning':
      return { background: 'rgba(124, 45, 18, 0.24)', border: '#9a3412', color: '#fdba74' };
    default:
      return { background: 'rgba(29, 78, 216, 0.14)', border: '#1d4ed8', color: '#bfdbfe' };
  }
}
