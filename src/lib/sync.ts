import type { StoreSettings, SyncQueueItem } from '../types';

export interface SyncAlertState {
  shouldWarn: boolean;
  pendingCount: number;
  oldestAgeHours: number;
  reason?: string;
}

export function checkSyncWarning(queue: SyncQueueItem[], nowMs: number = Date.now()): SyncAlertState {
  const pending = queue.filter((q) => q.status !== 'synced');
  const pendingCount = pending.length;
  if (pendingCount === 0) {
    return { shouldWarn: false, pendingCount: 0, oldestAgeHours: 0 };
  }

  let oldestTs = nowMs;
  for (const item of pending) {
    const t = new Date(item.createdAt).getTime();
    if (!Number.isNaN(t) && t < oldestTs) {
      oldestTs = t;
    }
  }
  const oldestAgeHours = Math.max(0, (nowMs - oldestTs) / (1000 * 60 * 60));

  if (pendingCount > 25) {
    return {
      shouldWarn: true,
      pendingCount,
      oldestAgeHours,
      reason: `Terdapat ${pendingCount} data lokal yang belum tersinkronisasi (melebihi batas 25 transaksi).`,
    };
  }
  if (oldestAgeHours >= 24) {
    return {
      shouldWarn: true,
      pendingCount,
      oldestAgeHours,
      reason: `Terdapat ${pendingCount} data lokal belum tersinkronisasi selama lebih dari ${Math.floor(oldestAgeHours)} jam.`,
    };
  }
  return { shouldWarn: false, pendingCount, oldestAgeHours };
}

export interface BatchSyncResult {
  ok: boolean;
  syncedIds: string[];
  error?: string;
}

export async function pushBatchSync(
  settings: StoreSettings,
  pendingItems: SyncQueueItem[],
  batchSize = 25,
): Promise<BatchSyncResult> {
  if (!settings.syncEndpointUrl.trim()) {
    return {
      ok: false,
      syncedIds: [],
      error: 'URL Endpoint sinkronisasi belum diisi di menu Pengaturan.',
    };
  }
  if (!settings.syncApiToken.trim()) {
    return {
      ok: false,
      syncedIds: [],
      error: 'API Secret Token belum diisi di menu Pengaturan.',
    };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      syncedIds: [],
      error: 'Perangkat sedang offline. Data tetap aman di penyimpanan lokal IndexedDB.',
    };
  }

  const batch = pendingItems.slice(0, batchSize);
  if (batch.length === 0) {
    return { ok: true, syncedIds: [] };
  }

  try {
    if (settings.syncMode === 'gas') {
      const response = await fetch(settings.syncEndpointUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          token: settings.syncApiToken.trim(),
          storeName: settings.storeName,
          sentAt: new Date().toISOString(),
          items: batch.map((b) => ({
            id: b.id,
            entityType: b.entityType,
            entityId: b.entityId,
            payload: b.payload,
          })),
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      const data = (await response.json()) as { ok?: boolean; syncedIds?: string[]; error?: string };
      if (!data.ok) {
        return { ok: false, syncedIds: [], error: data.error || 'Server Google Apps Script menolak sinkronisasi.' };
      }
      return { ok: true, syncedIds: Array.isArray(data.syncedIds) ? data.syncedIds : batch.map((b) => b.id) };
    } else {
      // Supabase REST endpoint mode
      const response = await fetch(settings.syncEndpointUrl.trim(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: settings.syncApiToken.trim(),
          Authorization: `Bearer ${settings.syncApiToken.trim()}`,
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify(
          batch.map((b) => ({
            id: b.id,
            entity_type: b.entityType,
            entity_id: b.entityId,
            payload: b.payload,
            created_at: b.createdAt,
          })),
        ),
      });
      if (!response.ok) {
        throw new Error(`Supabase HTTP ${response.status}: ${response.statusText}`);
      }
      return { ok: true, syncedIds: batch.map((b) => b.id) };
    }
  } catch (err) {
    return {
      ok: false,
      syncedIds: [],
      error: err instanceof Error ? err.message : 'Gagal menghubungi server sinkronisasi.',
    };
  }
}
