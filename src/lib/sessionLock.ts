import type { ActiveCashierSession, User } from '../types';

const ACTIVE_CASHIER_KEY = 'rm_active_cashier_session';
const DEVICE_ID_KEY = 'rm_device_id';

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

export function readLocalActiveCashier(): ActiveCashierSession | null {
  try {
    const raw = localStorage.getItem(ACTIVE_CASHIER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveCashierSession>;
    if (!parsed || !parsed.userId || !parsed.username) return null;
    return {
      userId: String(parsed.userId),
      username: String(parsed.username),
      name: String(parsed.name || parsed.username),
      loggedInAt: String(parsed.loggedInAt || new Date().toISOString()),
      deviceId: String(parsed.deviceId || ''),
    };
  } catch {
    return null;
  }
}

export function writeLocalActiveCashier(session: ActiveCashierSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(ACTIVE_CASHIER_KEY);
    } else {
      localStorage.setItem(ACTIVE_CASHIER_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage errors
  }
}

export function checkCashierLoginAllowed(
  targetUser: Pick<User, 'id' | 'role' | 'name' | 'username'>,
  activeCashier: ActiveCashierSession | null,
): { allowed: boolean; reason?: string } {
  // Admin Utama may always log in concurrently with 1 active cashier
  if (targetUser.role === 'admin') {
    return { allowed: true };
  }
  if (!activeCashier) {
    return { allowed: true };
  }
  if (activeCashier.userId === targetUser.id) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Akun kasir "${activeCashier.name}" (@${activeCashier.username}) sedang aktif login. Hanya 1 akun kasir dan 1 Admin yang diizinkan aktif bersamaan.`,
  };
}

export const ACTIVE_CASHIER_STORAGE_KEY = ACTIVE_CASHIER_KEY;
