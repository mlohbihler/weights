import { applyUpdate, updateReady } from '../pwa';
import { Icon } from './Icon';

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
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}
