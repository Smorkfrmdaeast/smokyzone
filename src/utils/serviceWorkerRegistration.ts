// Smoky Zone: clear legacy app caches and unregister the old service worker.
// The previous cache-first worker could serve stale HTML/JS bundles after deployments.
export const registerServiceWorker = () => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  const clearLegacyWorker = async () => {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    } catch (error) {
      console.warn('[Smoky Zone] Could not unregister legacy service worker:', error);
    }

    if ('caches' in window) {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((key) => key.startsWith('smokyzone-'))
            .map((key) => caches.delete(key))
        );
      } catch (error) {
        console.warn('[Smoky Zone] Could not clear legacy app cache:', error);
      }
    }
  };

  void clearLegacyWorker();
};
