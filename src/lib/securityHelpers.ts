/**
 * Pure security and multi-device store helpers (zero DOM / Firebase dependencies).
 */

export const LOGO_PASSWORD_SHA256 =
  '5c454b102a2cfa09eacb9879133044f2ad17a7b4b9561ba1ff383861548c8fdd';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function bytesToHex(buf: ArrayBuffer): string {
  const arr = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < arr.length; i += 1) {
    hex += arr[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function sha256Hex(value: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API tidak tersedia.');
  }
  const encoded = new TextEncoder().encode(value);
  const digest = await subtle.digest('SHA-256', encoded);
  return bytesToHex(digest);
}

/**
 * Verifies the logo authorization password against its SHA-256 digest.
 * Uses exact character matching without storing plaintext in source or UI.
 */
export async function verifyLogoPassword(input: string): Promise<boolean> {
  if (!input) return false;
  const hash = await sha256Hex(input);
  if (hash.length !== LOGO_PASSWORD_SHA256.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i += 1) {
    diff |= hash.charCodeAt(i) ^ LOGO_PASSWORD_SHA256.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Converts an email address into a deterministic Firestore document ID key.
 * Mirrors firestore.rules emailKey(): lowercased with non-alphanumeric chars replaced by '_'.
 */
export function makeEmailKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 128);
}

/**
 * Resolves which store workspace ID to bind for the current verified Google session.
 */
export function resolveActiveStoreId(authUid: string, linkedStoreId?: string | null): string {
  const trimmed = typeof linkedStoreId === 'string' ? linkedStoreId.trim() : '';
  if (trimmed && VALID_ID_REGEX.test(trimmed)) {
    return trimmed;
  }
  return authUid;
}
