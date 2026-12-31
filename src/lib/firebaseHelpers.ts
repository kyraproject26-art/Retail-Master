export interface RawFirebaseConfig {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

export interface ResolvedFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  usingEnvOverride: boolean;
  isConfigured: boolean;
}

function cleanEnvValue(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^['"]|['"]$/g, '');
}

export function resolveFirebaseConfig(
  env: Record<string, unknown> | undefined,
  fallback: RawFirebaseConfig | undefined,
): ResolvedFirebaseConfig {
  const e = env ?? {};
  const f = fallback ?? {};

  const envApiKey = cleanEnvValue(e.VITE_FIREBASE_API_KEY);
  const envAuthDomain = cleanEnvValue(e.VITE_FIREBASE_AUTH_DOMAIN);
  const envProjectId = cleanEnvValue(e.VITE_FIREBASE_PROJECT_ID);
  const envStorageBucket = cleanEnvValue(e.VITE_FIREBASE_STORAGE_BUCKET);
  const envSenderId = cleanEnvValue(e.VITE_FIREBASE_MESSAGING_SENDER_ID);
  const envAppId = cleanEnvValue(e.VITE_FIREBASE_APP_ID);
  const envDbId = cleanEnvValue(e.VITE_FIREBASE_DATABASE_ID);
  const envMeasurementId = cleanEnvValue(e.VITE_FIREBASE_MEASUREMENT_ID);

  const usingEnvOverride = Boolean(
    envApiKey || envAuthDomain || envProjectId || envAppId || envDbId,
  );

  const apiKey = envApiKey || cleanEnvValue(f.apiKey);
  const authDomain = envAuthDomain || cleanEnvValue(f.authDomain);
  const projectId = envProjectId || cleanEnvValue(f.projectId);
  const storageBucket = envStorageBucket || cleanEnvValue(f.storageBucket) || undefined;
  const messagingSenderId = envSenderId || cleanEnvValue(f.messagingSenderId) || undefined;
  const appId = envAppId || cleanEnvValue(f.appId);
  const rawDbId = envDbId || cleanEnvValue(f.firestoreDatabaseId);
  const firestoreDatabaseId =
    rawDbId && rawDbId !== '(default)' ? rawDbId : undefined;
  const measurementId = envMeasurementId || cleanEnvValue(f.measurementId) || undefined;

  return {
    projectId,
    appId,
    apiKey,
    authDomain,
    firestoreDatabaseId,
    storageBucket,
    messagingSenderId,
    measurementId,
    usingEnvOverride,
    isConfigured: Boolean(apiKey && authDomain && projectId && appId),
  };
}

export function mapFirebaseErrorToIndonesian(
  error: unknown,
  hostname = '',
): { message: string; isSilentCancel: boolean; code: string } {
  const rawMsg = error instanceof Error ? error.message : String(error ?? '');
  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const combined = `${rawCode} ${rawMsg}`.toLowerCase();

  if (
    combined.includes('auth/popup-closed-by-user') ||
    combined.includes('auth/cancelled-popup-request')
  ) {
    return { message: '', isSilentCancel: true, code: rawCode || 'popup-closed' };
  }

  if (combined.includes('auth/unauthorized-domain')) {
    const hostLabel = hostname ? `"${hostname}"` : 'domain ini';
    return {
      message: `Domain ${hostLabel} belum diizinkan di Firebase. Tambahkan domain tersebut di Firebase Console → Authentication → Settings → Authorized domains.`,
      isSilentCancel: false,
      code: 'auth/unauthorized-domain',
    };
  }

  if (combined.includes('auth/popup-blocked')) {
    return {
      message: 'Popup login Google diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.',
      isSilentCancel: false,
      code: 'auth/popup-blocked',
    };
  }

  if (combined.includes('auth/operation-not-allowed')) {
    return {
      message: 'Metode login Google belum aktif. Aktifkan Google di Firebase Console → Authentication → Sign-in method.',
      isSilentCancel: false,
      code: 'auth/operation-not-allowed',
    };
  }

  if (
    combined.includes('auth/invalid-api-key') ||
    combined.includes('api-key-not-valid') ||
    combined.includes('invalid api key')
  ) {
    return {
      message: 'API Key Firebase tidak valid. Periksa firebase-applet-config.json atau Environment Variables VITE_FIREBASE_* di Vercel.',
      isSilentCancel: false,
      code: 'auth/invalid-api-key',
    };
  }

  if (combined.includes('auth/network-request-failed')) {
    return {
      message: 'Gagal menghubungi server Firebase Auth. Periksa koneksi internet Anda.',
      isSilentCancel: false,
      code: 'auth/network-request-failed',
    };
  }

  if (combined.includes('permission-denied') || combined.includes('missing or insufficient permissions')) {
    return {
      message: 'Akses Firestore ditolak. Pastikan aturan keamanan (firestore.rules) sudah di-deploy ke project Firebase yang sama.',
      isSilentCancel: false,
      code: 'permission-denied',
    };
  }

  if (combined.includes('client is offline') || combined.includes('unavailable')) {
    return {
      message: 'Firestore tidak dapat dijangkau. Periksa konfigurasi Database ID dan koneksi internet.',
      isSilentCancel: false,
      code: 'unavailable',
    };
  }

  if (combined.includes('quota exceeded')) {
    return {
      message: 'Kuota harian Firestore tercapai. Kuota akan direset pukul 00:00 Pacific.',
      isSilentCancel: false,
      code: 'quota-exceeded',
    };
  }

  return {
    message: rawMsg || 'Gagal menghubungkan ke Firebase Cloud.',
    isSilentCancel: false,
    code: rawCode || 'unknown',
  };
}
