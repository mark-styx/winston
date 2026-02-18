import type { SessionInfo } from './types';

interface CostTrackerProps {
  sessions: SessionInfo[];
}

interface TierInfo {
  label: string;
  color: string;
  models: string[];
}

const tiers: TierInfo[] = [
  { label: 'Free', color: '#22c55e', models: ['llama', 'mistral', 'gemma', 'phi', 'qwen'] },
  { label: 'Cheap', color: '#3b82f6', models: ['haiku', 'flash', 'mini'] },
  { label: 'Cloud', color: '#f59e0b', models: ['sonnet', 'gpt-4o'] },
  { label: 'Premium', color: '#ef4444', models: ['opus', 'o1', 'o3'] },
];

function classifyTier(model: string): number {
  const lower = model.toLowerCase();
  for (let i = 0; i < tiers.length; i++) {
    const tier = tiers[i]!;
    if (tier.models.some((m) => lower.includes(m))) return i;
  }
  return 1; // default to cheap
}

export default function CostTracker({ sessions }: CostTrackerProps) {
  const totalCost = sessions.reduce((sum, s) => sum + s.cost, 0);

  const tierCosts = tiers.map((tier, i) => {
    const cost = sessions.filter((s) => classifyTier(s.model) === i).reduce((sum, s) => sum + s.cost, 0);
    return { ...tier, cost };
  });

  const maxTierCost = Math.max(...tierCosts.map((t) => t.cost), 0.01);

  return (
    <div
      style={{
        background: '#1e1e1e',
        border: '1px solid #333',
        borderRadius: 8,
        padding: 16,
      }}
    >
      <h3 style={{ margin: '0 0 4px', fontSize: 14, color: '#e5e5e5' }}>Cost Tracker</h3>
      <div style={{ fontSize: 24, fontWeight: 700, color: '#e5e5e5', marginBottom: 16 }}>${totalCost.toFixed(2)}</div>

      {tierCosts.map((tier) => (
        <div key={tier.label} style={{ marginBottom: 10 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 12,
              color: '#aaa',
              marginBottom: 3,
            }}
          >
            <span>{tier.label}</span>
            <span>${tier.cost.toFixed(2)}</span>
          </div>
          <div style={{ height: 6, background: '#2a2a2a', borderRadius: 3, overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                width: `${(tier.cost / maxTierCost) * 100}%`,
                background: tier.color,
                borderRadius: 3,
                transition: 'width 0.3s ease',
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
