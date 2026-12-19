// Remove the legacy cache-first worker once, not on every page visit.
// Repeating cache cleanup on every launch adds avoidable work and defeats warm caching.
export const registerServiceWorker = () => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  const cleanupKey = 'smokyzone-legacy-worker-cleanup-v1';
  try {
    if (window.localStorage.getItem(cleanupKey) === 'done') return;
  } catch {
    // If storage is unavailable, still attempt the one-time cleanup for this visit.
  }

  const clearLegacyWorker = async () => {
    let cleanupSucceeded = true;

    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    } catch (error) {
      cleanupSucceeded = false;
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
        cleanupSucceeded = false;
        console.warn('[Smoky Zone] Could not clear legacy app cache:', error);
      }
    }

    if (cleanupSucceeded) {
      try {
        window.localStorage.setItem(cleanupKey, 'done');
      } catch {
        // Cleanup remains safe to retry if browser storage is unavailable.
      }
    }
  };

  void clearLegacyWorker();
};
