import type { StoreSettings } from '../types';

export const DEFAULT_APP_LOGO = '/icon.svg';
export const DEFAULT_APPLE_ICON = '/apple-touch-icon.png';

export function getAppLogoSrc(settings: Pick<StoreSettings, 'customLogoDataUrl'>): string {
  return settings.customLogoDataUrl && settings.customLogoDataUrl.startsWith('data:image/')
    ? settings.customLogoDataUrl
    : DEFAULT_APP_LOGO;
}

export function applyGlobalAppLogo(dataUrl?: string): void {
  if (typeof document === 'undefined') return;
  const href = dataUrl && dataUrl.startsWith('data:image/') ? dataUrl : DEFAULT_APP_LOGO;
  const appleHref = dataUrl && dataUrl.startsWith('data:image/') ? dataUrl : DEFAULT_APPLE_ICON;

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

  // Keep clean small SVGs directly
  if (file.type === 'image/svg+xml') {
    if (file.size > 150 * 1024) {
      return { ok: false, error: 'File SVG terlalu besar (maks. 150 KB).' };
    }
    const raw = await file.text();
    const encoded = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(raw)))}`;
    return { ok: true, dataUrl: encoded };
  }

  // Resize raster image to max 256x256 PNG so it stays crisp and fast in IndexedDB & favicon
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve({ ok: false, error: 'Gagal membaca file gambar.' });
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve({ ok: false, error: 'File gambar tidak valid.' });
      img.onload = () => {
        const maxDim = 256;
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
        const dataUrl = canvas.toDataURL('image/png', 0.92);
        resolve({ ok: true, dataUrl });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
