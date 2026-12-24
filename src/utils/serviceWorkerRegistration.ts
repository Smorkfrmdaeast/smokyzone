// Smoky Zone: remove the retired cache-first app worker and its cached shell.
// A stale worker can keep an older homepage (title, portrait and layout) visible
// even after Vercel has deployed the current production build.
const LEGACY_RELOAD_KEY = 'smokyzone_legacy_worker_cleanup_reload_v1';

export const registerServiceWorker = () => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  const clearLegacyWorker = async () => {
    let hadLegacyWorker = false;
    let legacyCacheKeys: string[] = [];

    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      hadLegacyWorker = registrations.length > 0 || Boolean(navigator.serviceWorker.controller);
      await Promise.all(registrations.map((registration) => registration.unregister()));
    } catch (error) {
      console.warn('[Smoky Zone] Could not unregister legacy service worker:', error);
    }

    if ('caches' in window) {
      try {
        const keys = await caches.keys();
        legacyCacheKeys = keys.filter((key) => key.startsWith('smokyzone-'));
        await Promise.all(legacyCacheKeys.map((key) => caches.delete(key)));
      } catch (error) {
        console.warn('[Smoky Zone] Could not clear legacy app cache:', error);
      }
    }

    // Unregistering a worker does not release the already-open page from its
    // controller. Reload once after cleanup so this tab fetches the current
    // Vercel HTML and hashed assets from the network instead of stale cache.
    if (hadLegacyWorker || legacyCacheKeys.length > 0) {
      try {
        if (sessionStorage.getItem(LEGACY_RELOAD_KEY) === '1') {
          sessionStorage.removeItem(LEGACY_RELOAD_KEY);
          return;
        }
        sessionStorage.setItem(LEGACY_RELOAD_KEY, '1');
      } catch {
        // If session storage is unavailable, still perform the one-time reload.
      }
      window.location.reload();
    } else {
      try {
        sessionStorage.removeItem(LEGACY_RELOAD_KEY);
      } catch {
        // ignore
      }
    }
  };

  void clearLegacyWorker();
};
