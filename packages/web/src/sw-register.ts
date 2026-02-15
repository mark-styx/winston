/**
 * Registers the service worker and dispatches 'sw-update-waiting' on window
 * whenever a new SW is installed and waiting to activate.
 */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        // Notify if a new SW is already waiting (e.g. from a previous page load)
        if (registration.waiting) {
          window.dispatchEvent(new CustomEvent('sw-update-waiting'));
        }

        // Listen for new service workers that finish installing
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              // A new SW is waiting — notify the app to show an update prompt
              window.dispatchEvent(new CustomEvent('sw-update-waiting'));
            }
          });
        });
      })
      .catch(() => {});
  });
}
