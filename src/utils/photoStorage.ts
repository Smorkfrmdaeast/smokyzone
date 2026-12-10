import {
  getMediaItem,
  setMediaItem,
  removeMediaItem,
  getStoredConfig,
  saveStoredConfig,
  CODE_SYNCED_FALLBACKS,
} from './siteStore';

const STORAGE_PREFIX = 'smokyzone_photo_';

export const getStoredPhoto = (key: string): string | null => {
  try {
    const val = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (val && val.trim() !== '') {
      if (val === '/images/bandana_smork.jpg') {
        localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
      } else {
        return val;
      }
    }

    const mediaVal = localStorage.getItem(`smokyzone_media_${key}`);
    if (mediaVal && mediaVal.trim() !== '') {
      if (mediaVal === '/images/bandana_smork.jpg') {
        localStorage.removeItem(`smokyzone_media_${key}`);
      } else {
        return mediaVal;
      }
    }

    const config = getStoredConfig();
    const brandVal = config.brandPhotos?.[key];
    if (brandVal && brandVal !== '/images/bandana_smork.jpg' && brandVal.trim() !== '') {
      return brandVal;
    }

    const projectVal = config.projectPhotos?.[key];
    if (projectVal && projectVal.trim() !== '') {
      return projectVal;
    }

    return null;
  } catch (err) {
    console.warn('Storage read error:', err);
    return null;
  }
};

export const setStoredPhoto = async (key: string, base64Url: string, cloudAlreadySynced = false): Promise<void> => {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, base64Url);
    localStorage.setItem(`smokyzone_media_${key}`, base64Url);
  } catch (err) {
    console.warn('Storage write error:', err);
  }

  // Upload only when the caller has not already published this image to Firestore.
  // Admin uploads publish first so the media pointer is available before local caching.
  const uploadResult = cloudAlreadySynced ? null : await setMediaItem(key, base64Url, 'image/jpeg');
  const persistedUrl = uploadResult?.downloadUrl || base64Url;

  if (uploadResult?.downloadUrl) {
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${key}`, uploadResult.downloadUrl);
      localStorage.setItem(`smokyzone_media_${key}`, uploadResult.downloadUrl);
    } catch {
      // ignore
    }
  }

  // Update siteConfig brandPhotos with the cleanest available URL
  try {
    const config = getStoredConfig();
    const updated = {
      ...config,
      brandPhotos: {
        ...(config.brandPhotos || {}),
        [key]: persistedUrl,
      },
    };
    saveStoredConfig(updated);
  } catch {
    // ignore
  }
};

export const removeStoredPhoto = async (key: string): Promise<void> => {
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
    localStorage.removeItem(`smokyzone_media_${key}`);
  } catch (err) {
    console.warn('Storage delete error:', err);
  }

  try {
    const config = getStoredConfig();
    const updatedBrandPhotos = { ...(config.brandPhotos || {}) };
    delete updatedBrandPhotos[key];
    const updated = {
      ...config,
      brandPhotos: updatedBrandPhotos,
    };
    saveStoredConfig(updated);
  } catch {
    // ignore
  }

  await removeMediaItem(key);
};

export const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

/**
 * Intelligent client-side image compression:
 * Resizes large smartphone camera photos (often 5MB - 15MB) to high-def web dimensions (max 1280px)
 * and ~80-150KB JPEG so they upload instantly, don't stall cellular data, and easily fit in Firestore.
 */
export const compressImageFile = (
  file: File,
  maxWidth = 1600,
  maxHeight = 1600,
  quality = 0.84
): Promise<string> => {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select an image file.'));
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = async () => {
      URL.revokeObjectURL(blobUrl);
      try {
        const originalWidth = img.naturalWidth || img.width;
        const originalHeight = img.naturalHeight || img.height;
        if (!originalWidth || !originalHeight) {
          throw new Error('The selected photo could not be decoded. Please choose another photo.');
        }

        const MAX_BYTES = 1.9 * 1024 * 1024; // Leave headroom below Firestore's 2 MB image limit.
        let scale = Math.min(1, maxWidth / originalWidth, maxHeight / originalHeight);
        let currentQuality = quality;

        for (let attempt = 0; attempt < 12; attempt += 1) {
          const width = Math.max(1, Math.round(originalWidth * scale));
          const height = Math.max(1, Math.round(originalHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Your browser could not prepare this photo for upload.');

          // JPEG has no transparency; use a clean white background for transparent images.
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, width, height);

          const blob = await new Promise<Blob | null>((blobResolve) => {
            canvas.toBlob(blobResolve, 'image/jpeg', currentQuality);
          });
          if (!blob) throw new Error('Photo compression failed in this browser.');

          if (blob.size <= MAX_BYTES) {
            const dataUrl = await new Promise<string>((dataResolve, dataReject) => {
              const reader = new FileReader();
              reader.onload = () => dataResolve(reader.result as string);
              reader.onerror = () => dataReject(new Error('Could not prepare the compressed photo.'));
              reader.readAsDataURL(blob);
            });
            resolve(dataUrl);
            return;
          }

          if (currentQuality > 0.48) {
            currentQuality = Math.max(0.48, currentQuality - 0.08);
          } else {
            scale *= 0.82;
          }
        }

        throw new Error('This photo is unusually large or detailed and could not be reduced below 2 MB. Please choose a smaller image.');
      } catch (error) {
        reject(error instanceof Error ? error : new Error('Photo compression failed.'));
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(blobUrl);
      reject(new Error('This photo format could not be opened by your browser. Please choose a JPG or PNG photo.'));
    };

    img.src = blobUrl;
  });
};
