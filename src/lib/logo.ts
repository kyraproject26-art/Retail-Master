import type { StoreSettings } from '../types';

export const DEFAULT_APP_LOGO = '/icon.svg';
export const DEFAULT_APPLE_ICON = '/apple-touch-icon.png';
export const CACHED_LOGO_STORAGE_KEY = 'rm_cached_logo';
export const CACHED_STORE_NAME_KEY = 'rm_cached_store_name';
const MAX_FIRESTORE_LOGO_CHARS = 110000;

let activeManifestBlobUrl: string | null = null;

export function getAppLogoSrc(settings: Pick<StoreSettings, 'customLogoDataUrl'>): string {
  return settings.customLogoDataUrl && settings.customLogoDataUrl.startsWith('data:image/')
    ? settings.customLogoDataUrl
    : DEFAULT_APP_LOGO;
}

function updateDynamicManifest(logoDataUrl?: string, storeName = 'Retail Master'): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
    return;
  }
  let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!logoDataUrl || !logoDataUrl.startsWith('data:image/')) {
    if (activeManifestBlobUrl) {
      URL.revokeObjectURL(activeManifestBlobUrl);
      activeManifestBlobUrl = null;
    }
    if (manifestLink) {
      manifestLink.href = '/manifest.webmanifest';
    }
    return;
  }

  const mimeMatch = logoDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);/);
  const iconType = mimeMatch ? mimeMatch[1] : 'image/png';
  const manifestObj = {
    name: `${storeName} — Retail Master`,
    short_name: storeName.slice(0, 12) || 'RetailMaster',
    description: 'Aplikasi kasir Point of Sale (POS) dan akuntansi retail profesional offline-first.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#F8FAFC',
    theme_color: '#0F766E',
    lang: 'id',
    icons: [
      { src: logoDataUrl, sizes: '192x192', type: iconType, purpose: 'any' },
      { src: logoDataUrl, sizes: '512x512', type: iconType, purpose: 'any' },
    ],
  };

  if (activeManifestBlobUrl) {
    URL.revokeObjectURL(activeManifestBlobUrl);
  }
  const blob = new Blob([JSON.stringify(manifestObj)], { type: 'application/manifest+json' });
  activeManifestBlobUrl = URL.createObjectURL(blob);

  if (!manifestLink) {
    manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    document.head.appendChild(manifestLink);
  }
  manifestLink.href = activeManifestBlobUrl;
}

export function applyGlobalAppLogo(dataUrl?: string, storeName = 'Retail Master'): void {
  if (typeof document === 'undefined') return;
  const hasCustom = Boolean(dataUrl && dataUrl.startsWith('data:image/'));
  const href = hasCustom ? (dataUrl as string) : DEFAULT_APP_LOGO;
  const appleHref = hasCustom ? (dataUrl as string) : DEFAULT_APPLE_ICON;

  let favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!favicon) {
    favicon = document.createElement('link');
    favicon.rel = 'icon';
    document.head.appendChild(favicon);
  }
  favicon.href = href;
  if (href.startsWith('data:image/svg')) {
    favicon.type = 'image/svg+xml';
  } else if (href.startsWith('data:image/png')) {
    favicon.type = 'image/png';
  } else if (href.startsWith('data:image/jpeg')) {
    favicon.type = 'image/jpeg';
  } else {
    favicon.removeAttribute('type');
  }

  let appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (!appleIcon) {
    appleIcon = document.createElement('link');
    appleIcon.rel = 'apple-touch-icon';
    document.head.appendChild(appleIcon);
  }
  appleIcon.href = appleHref;

  const appleTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (appleTitle) {
    appleTitle.content = storeName || 'Retail Master';
  }

  updateDynamicManifest(hasCustom ? dataUrl : undefined, storeName);

  try {
    if (hasCustom && dataUrl) {
      localStorage.setItem(CACHED_LOGO_STORAGE_KEY, dataUrl);
    } else {
      localStorage.removeItem(CACHED_LOGO_STORAGE_KEY);
    }
    if (storeName) {
      localStorage.setItem(CACHED_STORE_NAME_KEY, storeName);
    }
  } catch {
    // Ignore localStorage quota issues
  }
}

export async function processLogoFile(
  file: File,
): Promise<{ ok: boolean; dataUrl?: string; error?: string }> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
  if (!allowed.includes(file.type)) {
    return { ok: false, error: 'Format logo harus PNG, JPG, WebP, atau SVG.' };
  }
  if (file.size > 3 * 1024 * 1024) {
    return { ok: false, error: 'Ukuran file gambar maksimal 3 MB.' };
  }

  // Keep clean small SVGs directly so they remain sharp and sync safely to Firestore
  if (file.type === 'image/svg+xml') {
    if (file.size > 60 * 1024) {
      return { ok: false, error: 'File SVG terlalu besar (maks. 60 KB).' };
    }
    const raw = await file.text();
    const encoded = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(raw)))}`;
    if (encoded.length > MAX_FIRESTORE_LOGO_CHARS) {
      return { ok: false, error: 'File SVG melebihi batas sinkronisasi cloud. Gunakan PNG/JPG.' };
    }
    return { ok: true, dataUrl: encoded };
  }

  // Resize raster image to max 192x192 so it stays crisp across icons/PWA & always fits Firestore docs
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve({ ok: false, error: 'Gagal membaca file gambar.' });
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve({ ok: false, error: 'File gambar tidak valid.' });
      img.onload = () => {
        const maxDim = 192;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ ok: false, error: 'Canvas tidak tersedia di browser.' });
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/png', 0.9);
        if (dataUrl.length > MAX_FIRESTORE_LOGO_CHARS) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        }
        if (dataUrl.length > MAX_FIRESTORE_LOGO_CHARS) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
        resolve({ ok: true, dataUrl });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
