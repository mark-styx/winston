import { useState, useEffect, useCallback, useRef } from 'react';

/**
 * Manages service worker update detection and activation.
 *
 * Listens for 'sw-update-waiting' events (dispatched by sw-register.ts),
 * exposes the waiting state, and provides a handler to accept the update
 * by posting SKIP_WAITING and reloading on controllerchange.
 */
export function useSwUpdate() {
  const [swUpdateWaiting, setSwUpdateWaiting] = useState(false);
  const controllerChangeHandler = useRef<(() => void) | null>(null);

  useEffect(() => {
    const handler = () => setSwUpdateWaiting(true);
    window.addEventListener('sw-update-waiting', handler);
    return () => {
      window.removeEventListener('sw-update-waiting', handler);
      if (controllerChangeHandler.current && navigator.serviceWorker) {
        navigator.serviceWorker.removeEventListener('controllerchange', controllerChangeHandler.current);
        controllerChangeHandler.current = null;
      }
    };
  }, []);

  const handleSwUpdate = useCallback(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    });
    // Remove any previously registered controllerchange listener to avoid duplicates
    if (controllerChangeHandler.current) {
      navigator.serviceWorker.removeEventListener('controllerchange', controllerChangeHandler.current);
    }
    // Reload when the new SW takes over (cleaned up via ref if component unmounts)
    const onControllerChange = () => window.location.reload();
    controllerChangeHandler.current = onControllerChange;
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    setSwUpdateWaiting(false);
  }, []);

  return { swUpdateWaiting, handleSwUpdate };
}
