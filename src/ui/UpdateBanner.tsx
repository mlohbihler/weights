import { applyUpdate, updateReady } from '../pwa';

export function UpdateBanner() {
  if (!updateReady.value) return null;
  return (
    <div class="update-banner" role="status">
      <span>A new version is ready.</span>
      <button type="button" class="button primary small" onClick={() => void applyUpdate()}>
        Update
      </button>
      <button
        type="button"
        class="icon-button tiny"
        aria-label="Later"
        onClick={() => (updateReady.value = false)}
      >
        ✕
      </button>
    </div>
  );
}
