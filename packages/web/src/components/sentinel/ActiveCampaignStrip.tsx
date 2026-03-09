import type { CampaignInfo } from './types';
import { formatRelativeTime, getAttentionCampaigns, getCampaignBudgetBurn, getCampaignHealth } from './campaigns';

interface ActiveCampaignStripProps {
  campaigns: CampaignInfo[];
  onOpenCampaigns: (view: 'needs_attention' | 'all') => void;
}

export default function ActiveCampaignStrip({ campaigns, onOpenCampaigns }: ActiveCampaignStripProps) {
  const activeCampaigns = campaigns.filter(
    (campaign) =>
      campaign.status === 'running' ||
      campaign.status === 'planning' ||
      campaign.status === 'pending' ||
      campaign.status === 'paused',
  );
  const attentionCampaigns = getAttentionCampaigns(activeCampaigns, 5);
  const criticalCount = activeCampaigns.filter((campaign) => getCampaignHealth(campaign).priority <= 4).length;

  return (
    <section data-testid="sentinel-active-campaign-strip">
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: 14, color: '#ccc' }}>Active Campaigns</h3>
          <div style={{ marginTop: 4, fontSize: 11, color: '#777' }}>
            {activeCampaigns.length} active, {criticalCount} needing attention
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => onOpenCampaigns('needs_attention')} style={secondaryButtonStyle}>
            Needs Attention
          </button>
          <button onClick={() => onOpenCampaigns('all')} style={primaryButtonStyle}>
            Open Campaigns
          </button>
        </div>
      </div>

      {attentionCampaigns.length > 0 ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
          {attentionCampaigns.map((campaign) => {
            const health = getCampaignHealth(campaign);
            const burn = getCampaignBudgetBurn(campaign);
            return (
              <button
                key={campaign.id}
                data-testid={`campaign-strip-card-${campaign.id}`}
                onClick={() => onOpenCampaigns(health.priority <= 4 ? 'needs_attention' : 'all')}
                style={{
                  textAlign: 'left',
                  borderRadius: 8,
                  border: `1px solid ${health.priority <= 1 ? 'rgba(248, 113, 113, 0.4)' : health.priority <= 4 ? 'rgba(245, 158, 11, 0.32)' : '#333'}`,
                  background: health.priority <= 1 ? 'rgba(127, 29, 29, 0.18)' : '#1e1e1e',
                  padding: 12,
                  color: '#e5e5e5',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, minWidth: 0 }}>{campaign.name}</div>
                  <div
                    style={{
                      fontSize: 10,
                      color: health.priority <= 4 ? '#fbbf24' : '#86efac',
                      textTransform: 'uppercase',
                    }}
                  >
                    {health.label}
                  </div>
                </div>
                <div
                  style={{ marginTop: 6, display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11, color: '#8b8b8b' }}
                >
                  <span>{campaign.mode}</span>
                  <span>{campaign.completedCount} complete</span>
                  <span style={{ color: campaign.failedCount > 0 ? '#fca5a5' : '#777' }}>
                    {campaign.failedCount} failed
                  </span>
                </div>
                <div
                  style={{
                    marginTop: 10,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 11,
                  }}
                >
                  <span style={{ color: '#777' }}>Updated {formatRelativeTime(campaign.updatedAt)}</span>
                  {burn !== null && (
                    <span style={{ color: burn >= 0.85 ? '#fbbf24' : '#999' }}>{(burn * 100).toFixed(0)}% budget</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div
          style={{
            color: '#666',
            fontSize: 13,
            textAlign: 'center',
            padding: 20,
            border: '1px dashed #333',
            borderRadius: 8,
          }}
        >
          No active campaigns right now
        </div>
      )}
    </section>
  );
}

const primaryButtonStyle: React.CSSProperties = {
  padding: '6px 12px',
  background: '#8b5cf6',
  border: 'none',
  borderRadius: 6,
  color: '#fff',
  cursor: 'pointer',
  fontSize: 12,
};

const secondaryButtonStyle: React.CSSProperties = {
  padding: '6px 12px',
  background: 'transparent',
  border: '1px solid #444',
  borderRadius: 6,
  color: '#ddd',
  cursor: 'pointer',
  fontSize: 12,
};
