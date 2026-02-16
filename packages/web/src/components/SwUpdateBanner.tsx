export function SwUpdateBanner({ onUpdate }: { onUpdate: () => void }) {
  return (
    <div className="sw-update-banner">
      <span>A new version is available.</span>
      <button className="sw-update-btn" onClick={onUpdate}>
        Reload
      </button>
    </div>
  );
}
