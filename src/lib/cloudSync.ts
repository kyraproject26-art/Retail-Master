import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { makeEmailKey } from './securityHelpers';
import {
  buildSnapshotOperations,
  CASHIER_UPDATABLE_FIELDS,
  CUSTOMER_UPDATABLE_FIELDS,
  mapCashEntry,
  mapCashier,
  mapCustomer,
  mapKasbonPayment,
  mapOpname,
  mapProduct,
  mapRestock,
  mapShift,
  mapStoreProfileFields,
  mapTransaction,
  nonNeg,
  num,
  planSnapshotWrites,
  PRODUCT_UPDATABLE_FIELDS,
  safeId,
  sanitizeEmail,
  sanitizeLogoDataUrl,
  SHIFT_UPDATABLE_FIELDS,
  stripUndefined,
  trunc,
  TX_UPDATABLE_FIELDS,
  type PlannedSnapshotWrite,
  type SnapshotColName,
} from './cloudSyncHelpers';
import type {
  ActiveCashierSession,
  BackupSlotMeta,
  CashEntry,
  Customer,
  KasbonPayment,
  Product,
  RestockRecord,
  Shift,
  StockOpnameRecord,
  StoreMember,
  StoreSettings,
  SyncQueueItem,
  Transaction,
  User,
  YearlyArchive,
} from '../types';
import type { AllAppData } from './db';

export function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /quota exceeded/i.test(msg);
}

export async function ensureStoreProfile(
  uid: string,
  email: string,
  settings: StoreSettings,
): Promise<{ isNew: boolean; remoteSettings?: Partial<StoreSettings> }> {
  const storeId = safeId(uid);
  const path = `stores/${storeId}`;
  const ref = doc(db, 'stores', storeId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: storeId,
        ...mapStoreProfileFields(email, settings),
        initialized: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { isNew: true };
    }
    const d = snap.data();
    const logoVal = sanitizeLogoDataUrl(d.customLogoDataUrl);
    return {
      isNew: !d.initialized,
      remoteSettings: {
        storeName: typeof d.storeName === 'string' ? d.storeName : settings.storeName,
        storeAddress: typeof d.storeAddress === 'string' ? d.storeAddress : settings.storeAddress,
        storePhone: typeof d.storePhone === 'string' ? d.storePhone : settings.storePhone,
        receiptFooter: typeof d.receiptFooter === 'string' ? d.receiptFooter : settings.receiptFooter,
        taxEnabled: typeof d.taxEnabled === 'boolean' ? d.taxEnabled : settings.taxEnabled,
        taxRate: typeof d.taxRate === 'number' ? d.taxRate : settings.taxRate,
        defaultPaperSize: d.defaultPaperSize || settings.defaultPaperSize,
        openingCashBalance: typeof d.openingCashBalance === 'number' ? d.openingCashBalance : settings.openingCashBalance,
        openingBankBalance: typeof d.openingBankBalance === 'number' ? d.openingBankBalance : settings.openingBankBalance,
        autoFocusScanner: typeof d.autoFocusScanner === 'boolean' ? d.autoFocusScanner : settings.autoFocusScanner,
        theme: d.theme === 'dark' || d.theme === 'light' ? d.theme : settings.theme,
        customLogoDataUrl: logoVal || undefined,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveStoreSettingsToCloud(uid: string, email: string, settings: StoreSettings): Promise<void> {
  const storeId = safeId(uid);
  const path = `stores/${storeId}`;
  const ref = doc(db, 'stores', storeId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await ensureStoreProfile(storeId, email, settings);
      return;
    }
    const existingData = snap.data();
    const preservedEmail =
      typeof existingData.ownerEmail === 'string' && existingData.ownerEmail.trim().length >= 3
        ? sanitizeEmail(existingData.ownerEmail)
        : sanitizeEmail(email);
    await updateDoc(ref, {
      ...mapStoreProfileFields(preservedEmail, settings),
      initialized: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function resolveEntityTarget(
  uid: string,
  entityType: SyncQueueItem['entityType'],
  payload: unknown,
): { col: string; data: Record<string, unknown>; updatableFields: readonly string[] } | null {
  switch (entityType) {
    case 'product':
      return {
        col: 'products',
        data: mapProduct(uid, payload as Product),
        updatableFields: PRODUCT_UPDATABLE_FIELDS,
      };
    case 'transaction':
      return {
        col: 'transactions',
        data: mapTransaction(uid, payload as Transaction),
        updatableFields: TX_UPDATABLE_FIELDS,
      };
    case 'customer':
      return {
        col: 'customers',
        data: mapCustomer(uid, payload as Customer),
        updatableFields: CUSTOMER_UPDATABLE_FIELDS,
      };
    case 'kasbon_payment':
      return {
        col: 'kasbonPayments',
        data: mapKasbonPayment(uid, payload as KasbonPayment),
        updatableFields: [],
      };
    case 'restock':
      return {
        col: 'restocks',
        data: mapRestock(uid, payload as RestockRecord),
        updatableFields: [],
      };
    case 'opname':
      return {
        col: 'opnames',
        data: mapOpname(uid, payload as StockOpnameRecord),
        updatableFields: [],
      };
    case 'cash_entry':
      return {
        col: 'cashEntries',
        data: mapCashEntry(uid, payload as CashEntry),
        updatableFields: [],
      };
    case 'shift':
      return {
        col: 'shifts',
        data: mapShift(uid, payload as Shift),
        updatableFields: SHIFT_UPDATABLE_FIELDS,
      };
    case 'user':
      return {
        col: 'cashiers',
        data: mapCashier(uid, payload as User),
        updatableFields: CASHIER_UPDATABLE_FIELDS,
      };
    default:
      return null;
  }
}

export async function pushEntityToCloud(
  uid: string,
  entityType: SyncQueueItem['entityType'],
  entityId: string,
  payload: unknown,
): Promise<boolean> {
  const target = resolveEntityTarget(uid, entityType, payload);
  if (!target) return false;
  const docId = safeId(entityId);
  const path = `stores/${uid}/${target.col}/${docId}`;
  const ref = doc(db, 'stores', safeId(uid), target.col, docId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...target.data,
        id: docId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (target.updatableFields.length > 0) {
      const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      for (const f of target.updatableFields) {
        if (target.data[f] !== undefined) patch[f] = target.data[f];
      }
      await updateDoc(ref, patch);
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteEntityFromCloud(
  uid: string,
  colName: 'products' | 'customers' | 'cashiers' | 'archives' | 'backups',
  entityId: string,
): Promise<void> {
  const docId = safeId(entityId);
  const path = `stores/${uid}/${colName}/${docId}`;
  try {
    await deleteDoc(doc(db, 'stores', safeId(uid), colName, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncYearlyArchiveToCloud(uid: string, arch: YearlyArchive): Promise<void> {
  const storeId = safeId(uid);
  const docId = safeId(arch.id);
  const path = `stores/${storeId}/archives/${docId}`;
  const ref = doc(db, 'stores', storeId, 'archives', docId);
  try {
    const snap = await getDoc(ref);
    const payload = {
      id: docId,
      ownerId: storeId,
      year: Math.min(2100, Math.max(2000, Math.round(num(arch.year, new Date().getFullYear())))),
      archivedIso: trunc(arch.archivedAt || new Date().toISOString(), 40),
      archivedBy: trunc(arch.archivedBy || 'ADMINISTRATOR', 120),
      txCount: nonNeg(arch.txCount),
      restockCount: nonNeg(arch.restockCount),
      cashEntryCount: nonNeg(arch.cashEntryCount),
      opnameCount: nonNeg(arch.opnameCount),
      shiftCount: nonNeg(arch.shiftCount),
      auditCount: nonNeg(arch.auditCount),
      totalOmzet: num(arch.totalOmzet),
      totalCogs: num(arch.totalCogs),
      grossProfit: num(arch.grossProfit),
      totalPurchases: num(arch.totalPurchases),
      totalCashIn: num(arch.totalCashIn),
      totalCashOut: num(arch.totalCashOut),
      totalOperationalExpense: num(arch.totalOperationalExpense),
      totalOpnameLoss: num(arch.totalOpnameLoss),
      netProfit: num(arch.netProfit),
      cashDeltaDrawer: num(arch.cashDeltaDrawer),
      cashDeltaBank: num(arch.cashDeltaBank),
      paymentBreakdown: {
        tunai: num(arch.paymentBreakdown?.tunai),
        qris: num(arch.paymentBreakdown?.qris),
        debit: num(arch.paymentBreakdown?.debit),
        transfer: num(arch.paymentBreakdown?.transfer),
        kasbon: num(arch.paymentBreakdown?.kasbon),
      },
      topProducts: Array.isArray(arch.topProducts)
        ? arch.topProducts.slice(0, 10).map((p) => ({
            productId: trunc(p.productId, 128),
            name: trunc(p.name, 160),
            qtySold: num(p.qtySold),
            revenue: num(p.revenue),
          }))
        : [],
      bytesSaved: nonNeg(arch.bytesSaved),
    };
    if (!snap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      const { id: _id, ownerId: _o, year: _y, ...updateFields } = payload;
      await updateDoc(ref, { ...updateFields, updatedAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncBackupMetaToCloud(uid: string, meta: BackupSlotMeta): Promise<void> {
  const storeId = safeId(uid);
  const docId = `slot_${meta.slotNumber}`;
  const path = `stores/${storeId}/backups/${docId}`;
  const ref = doc(db, 'stores', storeId, 'backups', docId);
  try {
    const snap = await getDoc(ref);
    const payload = stripUndefined({
      id: docId,
      ownerId: storeId,
      slotNumber: meta.slotNumber,
      label: trunc(meta.label, 160, `Backup Slot ${meta.slotNumber}`),
      reason: meta.reason === 'pre_archive' ? 'pre_archive' : 'manual',
      archivedYear: meta.archivedYear !== undefined ? Math.round(num(meta.archivedYear)) : undefined,
      createdIso: trunc(meta.createdAt || new Date().toISOString(), 40),
      createdBy: trunc(meta.createdBy || 'ADMINISTRATOR', 120),
      sizeBytes: nonNeg(meta.sizeBytes),
      productCount: nonNeg(meta.productCount),
      txCount: nonNeg(meta.txCount),
      customerCount: nonNeg(meta.customerCount),
      archiveCount: nonNeg(meta.archiveCount),
    });
    if (!snap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      const { id: _id, ownerId: _o, ...updateFields } = payload;
      await updateDoc(ref, { ...updateFields, updatedAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteArchivedYearDocsFromCloud(
  uid: string,
  idsByCollection: Array<{ col: 'transactions' | 'restocks' | 'cashEntries' | 'kasbonPayments' | 'opnames' | 'shifts'; ids: string[] }>,
): Promise<void> {
  const storeId = safeId(uid);
  const targets: Array<{ col: string; id: string }> = [];
  for (const group of idsByCollection) {
    for (const rawId of group.ids) {
      targets.push({ col: group.col, id: safeId(rawId) });
    }
  }
  const chunkSize = 400;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const slice = targets.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const item of slice) {
      batch.delete(doc(db, 'stores', storeId, item.col, item.id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `stores/${storeId}/archive_prune`);
    }
  }
}

// mapCashier is imported from ./cloudSyncHelpers

export async function syncCashierToCloud(uid: string, u: User): Promise<void> {
  const docId = safeId(u.id);
  const path = `stores/${uid}/cashiers/${docId}`;
  const ref = doc(db, 'stores', safeId(uid), 'cashiers', docId);
  try {
    const snap = await getDoc(ref);
    const body = mapCashier(uid, u);
    if (!snap.exists()) {
      await setDoc(ref, { ...body, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, {
        username: body.username,
        name: body.name,
        passwordHash: body.passwordHash,
        salt: body.salt,
        isActive: body.isActive,
        updatedIso: body.updatedIso,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function lookupLinkedStoreIdForEmail(
  email: string,
): Promise<{ storeId: string; role: 'admin' | 'cashier'; label: string } | null> {
  const key = makeEmailKey(email);
  if (!key) return null;
  try {
    const snap = await getDoc(doc(db, 'memberDirectory', key));
    if (!snap.exists()) return null;
    const d = snap.data();
    const storeId = typeof d.storeId === 'string' ? d.storeId.trim() : '';
    if (!storeId) return null;
    return {
      storeId,
      role: d.role === 'admin' ? 'admin' : 'cashier',
      label: typeof d.label === 'string' ? d.label : '',
    };
  } catch {
    return null;
  }
}

export async function addStoreMember(
  storeIdRaw: string,
  emailRaw: string,
  labelRaw: string,
  role: 'admin' | 'cashier',
): Promise<StoreMember> {
  const storeId = safeId(storeIdRaw);
  const email = emailRaw.trim().toLowerCase();
  const key = makeEmailKey(email);
  if (!email || !email.includes('@') || !key) {
    throw new Error('Alamat Gmail tidak valid.');
  }
  const label = trunc(labelRaw.trim() || email.split('@')[0], 80);
  const addedIso = new Date().toISOString();
  const memberRef = doc(db, 'stores', storeId, 'members', key);
  const dirRef = doc(db, 'memberDirectory', key);

  try {
    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      await setDoc(memberRef, {
        id: key,
        ownerId: storeId,
        email: trunc(email, 160),
        label,
        role,
        addedIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(memberRef, {
        label,
        role,
        updatedAt: serverTimestamp(),
      });
    }

    const dirSnap = await getDoc(dirRef);
    if (!dirSnap.exists()) {
      await setDoc(dirRef, {
        id: key,
        storeId,
        email: trunc(email, 160),
        label,
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(dirRef, {
        email: trunc(email, 160),
        label,
        role,
        updatedAt: serverTimestamp(),
      });
    }

    return { id: key, email, label, role, addedAt: addedIso };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `stores/${storeId}/members/${key}`);
  }
}

export async function removeStoreMember(storeIdRaw: string, memberIdRaw: string): Promise<void> {
  const storeId = safeId(storeIdRaw);
  const memberId = safeId(memberIdRaw);
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'members', memberId));
    await deleteDoc(doc(db, 'memberDirectory', memberId)).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `stores/${storeId}/members/${memberId}`);
  }
}

export async function setActiveCashierSessionInCloud(
  uid: string,
  session: ActiveCashierSession | null,
): Promise<void> {
  const path = `stores/${uid}/sessions/active_cashier`;
  const ref = doc(db, 'stores', safeId(uid), 'sessions', 'active_cashier');
  try {
    if (!session) {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          isActive: false,
          updatedAt: serverTimestamp(),
        });
      }
      return;
    }
    const snap = await getDoc(ref);
    const payload = {
      id: 'active_cashier',
      ownerId: safeId(uid),
      userId: trunc(session.userId, 128),
      username: trunc(session.username, 64),
      name: trunc(session.name, 120),
      deviceId: trunc(session.deviceId, 128),
      loggedInIso: trunc(session.loggedInAt || new Date().toISOString(), 40),
      isActive: true,
    };
    if (!snap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, {
        userId: payload.userId,
        username: payload.username,
        name: payload.name,
        deviceId: payload.deviceId,
        loggedInIso: payload.loggedInIso,
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function applyPlannedWriteSingle(storeId: string, item: PlannedSnapshotWrite): Promise<void> {
  const path = `stores/${storeId}/${item.op.col}/${item.op.id}`;
  const ref = doc(db, 'stores', storeId, item.op.col, item.op.id);
  try {
    if (item.action === 'create') {
      await setDoc(ref, {
        ...item.op.body,
        id: item.op.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (item.patch) {
      await updateDoc(ref, {
        ...item.patch,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      item.action === 'create' ? OperationType.CREATE : OperationType.UPDATE,
      path,
    );
  }
}

export async function uploadInitialStoreSnapshot(
  uid: string,
  email: string,
  data: AllAppData,
  options?: { includeArchivesAndBackups?: boolean },
): Promise<number> {
  const storeId = safeId(uid);
  // Always ensure root store document exists before subcollection writes (Master Gate!)
  await ensureStoreProfile(storeId, email, data.settings);

  const ops = buildSnapshotOperations(storeId, data);

  // Discover existing doc IDs per collection so existing documents use `updateDoc`
  // (preserving immutable `createdAt` / `ownerId` / `role`) instead of failing `batch.set`.
  const uniqueCols = Array.from(new Set<SnapshotColName>(ops.map((o) => o.col)));
  const existingIdsByCol: Partial<Record<SnapshotColName, Set<string>>> = {};
  const truncatedCols = new Set<SnapshotColName>();

  await Promise.all(
    uniqueCols.map(async (colName) => {
      const q = query(
        collection(db, 'stores', storeId, colName),
        where('ownerId', '==', storeId),
        limit(500),
      );
      try {
        const snap = await getDocs(q);
        const ids = new Set<string>();
        for (const d of snap.docs) ids.add(d.id);
        existingIdsByCol[colName] = ids;
        if (snap.size >= 500) truncatedCols.add(colName);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `stores/${storeId}/${colName}`);
      }
    }),
  );

  // For any collection with >= 500 remote docs, verify uncached IDs directly so we never
  // misclassify an existing document as a create.
  if (truncatedCols.size > 0) {
    await Promise.all(
      ops.map(async (op) => {
        if (!truncatedCols.has(op.col)) return;
        const set = existingIdsByCol[op.col];
        if (!set || set.has(op.id)) return;
        const ref = doc(db, 'stores', storeId, op.col, op.id);
        const snap = await getDoc(ref);
        if (snap.exists()) set.add(op.id);
      }),
    );
  }

  const { creates, updates } = planSnapshotWrites(ops, existingIdsByCol);
  const allPlanned: PlannedSnapshotWrite[] = [...creates, ...updates];

  let written = 0;
  // Keep batches <= 15 writes to stay comfortably inside Firestore's per-request rule lookup limit
  const CHUNK = 15;
  for (let i = 0; i < allPlanned.length; i += CHUNK) {
    const slice = allPlanned.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const item of slice) {
      const ref = doc(db, 'stores', storeId, item.op.col, item.op.id);
      if (item.action === 'create') {
        batch.set(ref, {
          ...item.op.body,
          id: item.op.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (item.patch) {
        batch.update(ref, {
          ...item.patch,
          updatedAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
      written += slice.length;
    } catch {
      // Fall back to single-document writes so valid records still sync and any rejected
      // document reports its exact Firestore path instead of a generic batch label.
      for (const item of slice) {
        await applyPlannedWriteSingle(storeId, item);
        written += 1;
      }
    }
  }

  if (options?.includeArchivesAndBackups !== false) {
    for (const arch of data.yearlyArchives) {
      await syncYearlyArchiveToCloud(storeId, arch);
      written += 1;
    }
    for (const bk of data.rotatingBackups) {
      await syncBackupMetaToCloud(storeId, {
        id: bk.id,
        slotNumber: bk.slotNumber,
        label: bk.label,
        reason: bk.reason,
        archivedYear: bk.archivedYear,
        createdAt: bk.createdAt,
        createdBy: bk.createdBy,
        sizeBytes: bk.sizeBytes,
        productCount: bk.productCount,
        txCount: bk.txCount,
        customerCount: bk.customerCount,
        archiveCount: bk.archiveCount,
        syncStatus: bk.syncStatus,
      });
      written += 1;
    }
  }

  await saveStoreSettingsToCloud(storeId, email, data.settings);
  return written;
}

export async function pushSyncQueueToCloud(
  uid: string,
  email: string,
  settings: StoreSettings,
  pendingItems: SyncQueueItem[],
  batchSize = 25,
): Promise<{ ok: boolean; syncedIds: string[]; error?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      syncedIds: [],
      error: 'Perangkat sedang offline. Data tetap aman di penyimpanan lokal.',
    };
  }
  await ensureStoreProfile(uid, email, settings);
  const batch = pendingItems.slice(0, batchSize);
  const syncedIds: string[] = [];

  for (const item of batch) {
    try {
      const ok = await pushEntityToCloud(uid, item.entityType, item.entityId, item.payload);
      if (ok) syncedIds.push(item.id);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        return {
          ok: false,
          syncedIds,
          error: 'Kuota harian Firestore tercapai. Akan direset pukul 00:00 Pacific.',
        };
      }
      return {
        ok: false,
        syncedIds,
        error: err instanceof Error ? err.message : 'Gagal mengirim sebagian antrean ke cloud.',
      };
    }
  }

  return { ok: true, syncedIds };
}

export interface RealtimeStoreCallbacks {
  onProducts?: (items: Product[]) => void;
  onTransactions?: (items: Transaction[]) => void;
  onCustomers?: (items: Customer[]) => void;
  onKasbonPayments?: (items: KasbonPayment[]) => void;
  onRestocks?: (items: RestockRecord[]) => void;
  onOpnames?: (items: StockOpnameRecord[]) => void;
  onCashEntries?: (items: CashEntry[]) => void;
  onShifts?: (items: Shift[]) => void;
  onCashiers?: (items: User[]) => void;
  onActiveCashierSession?: (session: ActiveCashierSession | null) => void;
  onYearlyArchives?: (items: YearlyArchive[]) => void;
  onBackupMetas?: (items: BackupSlotMeta[]) => void;
  onStoreMembers?: (items: StoreMember[]) => void;
  onSettings?: (partial: Partial<StoreSettings>) => void;
}

export function subscribeStoreRealtime(
  uid: string,
  cb: RealtimeStoreCallbacks,
): () => void {
  const storeId = safeId(uid);
  const unsubs: Unsubscribe[] = [];

  const bind = (
    colName: string,
    maxDocs: number,
    mapper: (docs: Array<Record<string, unknown>>) => void,
  ) => {
    const path = `stores/${storeId}/${colName}`;
    const q = query(
      collection(db, 'stores', storeId, colName),
      where('ownerId', '==', storeId),
      limit(maxDocs),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        mapper(rows);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    unsubs.push(unsub);
  };

  if (cb.onSettings) {
    const ref = doc(db, 'stores', storeId);
    unsubs.push(
      onSnapshot(
        ref,
        (snap) => {
          if (!snap.exists()) return;
          const d = snap.data();
          const logoVal = sanitizeLogoDataUrl(d.customLogoDataUrl);
          cb.onSettings?.({
            storeName: typeof d.storeName === 'string' ? d.storeName : undefined,
            storeAddress: typeof d.storeAddress === 'string' ? d.storeAddress : undefined,
            storePhone: typeof d.storePhone === 'string' ? d.storePhone : undefined,
            receiptFooter: typeof d.receiptFooter === 'string' ? d.receiptFooter : undefined,
            taxEnabled: typeof d.taxEnabled === 'boolean' ? d.taxEnabled : undefined,
            taxRate: typeof d.taxRate === 'number' ? d.taxRate : undefined,
            defaultPaperSize: d.defaultPaperSize,
            openingCashBalance: typeof d.openingCashBalance === 'number' ? d.openingCashBalance : undefined,
            openingBankBalance: typeof d.openingBankBalance === 'number' ? d.openingBankBalance : undefined,
            autoFocusScanner: typeof d.autoFocusScanner === 'boolean' ? d.autoFocusScanner : undefined,
            theme: d.theme === 'dark' || d.theme === 'light' ? d.theme : undefined,
            customLogoDataUrl: logoVal || undefined,
          });
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, `stores/${storeId}`);
        },
      ),
    );
  }

  if (cb.onProducts) {
    bind('products', 200, (rows) =>
      cb.onProducts?.(
        rows.map((d) => ({
          id: String(d.id),
          barcode: String(d.barcode || ''),
          name: String(d.name || ''),
          category: String(d.category || 'Umum'),
          unit: String(d.unit || 'Pcs'),
          costPrice: num(d.costPrice),
          sellPrice: num(d.sellPrice),
          stock: num(d.stock),
          minStock: num(d.minStock),
          expiryDate: d.expiryDate ? String(d.expiryDate) : undefined,
          tiers: Array.isArray(d.tiers) ? (d.tiers as Product['tiers']) : [],
          createdAt: String(d.createdIso || new Date().toISOString()),
          updatedAt: String(d.updatedIso || new Date().toISOString()),
        })),
      ),
    );
  }

  if (cb.onTransactions) {
    bind('transactions', 150, (rows) =>
      cb.onTransactions?.(
        rows
          .map((d) => ({
            id: String(d.id),
            invoiceNo: String(d.invoiceNo || ''),
            createdAt: String(d.txCreatedIso || new Date().toISOString()),
            userId: String(d.userId || ''),
            userName: String(d.userName || ''),
            userRole: (d.userRole === 'admin' ? 'admin' : 'cashier') as Transaction['userRole'],
            shiftId: d.shiftId ? String(d.shiftId) : undefined,
            customerId: d.customerId ? String(d.customerId) : undefined,
            customerName: d.customerName ? String(d.customerName) : undefined,
            items: Array.isArray(d.items) ? (d.items as Transaction['items']) : [],
            subtotal: num(d.subtotal),
            itemDiscountsTotal: num(d.itemDiscountsTotal),
            orderDiscountType: (d.orderDiscountType === 'percent' ? 'percent' : 'nominal') as Transaction['orderDiscountType'],
            orderDiscountValue: num(d.orderDiscountValue),
            orderDiscountAmount: num(d.orderDiscountAmount),
            taxEnabled: Boolean(d.taxEnabled),
            taxRate: num(d.taxRate),
            taxAmount: num(d.taxAmount),
            total: num(d.total),
            totalCogs: num(d.totalCogs),
            paymentMethod: String(d.paymentMethod || 'tunai') as Transaction['paymentMethod'],
            amountPaid: num(d.amountPaid),
            changeAmount: num(d.changeAmount),
            notes: d.notes ? String(d.notes) : undefined,
            syncStatus: 'synced' as const,
          }))
          .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)),
      ),
    );
  }

  if (cb.onCustomers) {
    bind('customers', 200, (rows) =>
      cb.onCustomers?.(
        rows.map((d) => ({
          id: String(d.id),
          name: String(d.name || ''),
          phone: String(d.phone || ''),
          address: String(d.address || ''),
          debtBalance: num(d.debtBalance),
          createdAt: String(d.createdIso || new Date().toISOString()),
          updatedAt: String(d.updatedIso || new Date().toISOString()),
        })),
      ),
    );
  }

  if (cb.onKasbonPayments) {
    bind('kasbonPayments', 100, (rows) =>
      cb.onKasbonPayments?.(
        rows
          .map((d) => ({
            id: String(d.id),
            customerId: String(d.customerId || ''),
            customerName: String(d.customerName || ''),
            amount: num(d.amount),
            paymentMethod: String(d.paymentMethod || 'tunai') as KasbonPayment['paymentMethod'],
            fundSource: String(d.fundSource || 'kas_laci') as KasbonPayment['fundSource'],
            notes: d.notes ? String(d.notes) : undefined,
            userId: String(d.userId || ''),
            userName: String(d.userName || ''),
            createdAt: String(d.createdIso || new Date().toISOString()),
            syncStatus: 'synced' as const,
          }))
          .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)),
      ),
    );
  }

  if (cb.onRestocks) {
    bind('restocks', 150, (rows) =>
      cb.onRestocks?.(
        rows
          .map((d) => ({
            id: String(d.id),
            invoiceRef: String(d.invoiceRef || ''),
            supplierName: String(d.supplierName || ''),
            productId: String(d.productId || ''),
            productName: String(d.productName || ''),
            qty: num(d.qty),
            unitCost: num(d.unitCost),
            totalCost: num(d.totalCost),
            costMethod: (d.costMethod === 'average' ? 'average' : 'latest') as RestockRecord['costMethod'],
            fundSource: String(d.fundSource || 'bank_qris') as RestockRecord['fundSource'],
            notes: d.notes ? String(d.notes) : undefined,
            userId: String(d.userId || ''),
            userName: String(d.userName || ''),
            createdAt: String(d.createdIso || new Date().toISOString()),
            syncStatus: 'synced' as const,
          }))
          .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)),
      ),
    );
  }

  if (cb.onOpnames) {
    bind('opnames', 100, (rows) =>
      cb.onOpnames?.(
        rows
          .map((d) => ({
            id: String(d.id),
            createdAt: String(d.createdIso || new Date().toISOString()),
            userId: String(d.userId || ''),
            userName: String(d.userName || ''),
            notes: d.notes ? String(d.notes) : undefined,
            items: Array.isArray(d.items) ? (d.items as StockOpnameRecord['items']) : [],
            totalDiffValue: num(d.totalDiffValue),
            syncStatus: 'synced' as const,
          }))
          .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)),
      ),
    );
  }

  if (cb.onCashEntries) {
    bind('cashEntries', 200, (rows) =>
      cb.onCashEntries?.(
        rows
          .map((d) => ({
            id: String(d.id),
            createdAt: String(d.createdIso || new Date().toISOString()),
            type: (d.type === 'out' ? 'out' : 'in') as CashEntry['type'],
            category: String(d.category || 'pemasukan_lain') as CashEntry['category'],
            fundSource: String(d.fundSource || 'kas_laci') as CashEntry['fundSource'],
            amount: num(d.amount),
            description: String(d.description || ''),
            referenceId: d.referenceId ? String(d.referenceId) : undefined,
            userId: String(d.userId || ''),
            userName: String(d.userName || ''),
            userRole: (d.userRole === 'admin' ? 'admin' : 'cashier') as CashEntry['userRole'],
            shiftId: d.shiftId ? String(d.shiftId) : undefined,
            syncStatus: 'synced' as const,
          }))
          .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)),
      ),
    );
  }

  if (cb.onShifts) {
    bind('shifts', 100, (rows) =>
      cb.onShifts?.(
        rows
          .map((d) => ({
            id: String(d.id),
            userId: String(d.userId || ''),
            userName: String(d.userName || ''),
            userRole: (d.userRole === 'admin' ? 'admin' : 'cashier') as Shift['userRole'],
            openedAt: String(d.openedAt || new Date().toISOString()),
            closedAt: d.closedAt ? String(d.closedAt) : undefined,
            openingCash: num(d.openingCash),
            expectedClosingCash: d.expectedClosingCash !== undefined ? num(d.expectedClosingCash) : undefined,
            actualClosingCash: d.actualClosingCash !== undefined ? num(d.actualClosingCash) : undefined,
            cashDifference: d.cashDifference !== undefined ? num(d.cashDifference) : undefined,
            notes: d.notes ? String(d.notes) : undefined,
            status: (d.status === 'closed' ? 'closed' : 'open') as Shift['status'],
            syncStatus: 'synced' as const,
          }))
          .sort((a, b) => (b.openedAt > a.openedAt ? 1 : -1)),
      ),
    );
  }

  if (cb.onCashiers) {
    bind('cashiers', 100, (rows) =>
      cb.onCashiers?.(
        rows.map((d) => ({
          id: String(d.id),
          username: String(d.username || ''),
          name: String(d.name || ''),
          role: (d.role === 'admin' ? 'admin' : 'cashier') as User['role'],
          passwordHash: String(d.passwordHash || ''),
          salt: String(d.salt || ''),
          isActive: Boolean(d.isActive),
          createdAt: String(d.createdIso || new Date().toISOString()),
        })),
      ),
    );
  }

  if (cb.onActiveCashierSession) {
    const sessRef = doc(db, 'stores', storeId, 'sessions', 'active_cashier');
    unsubs.push(
      onSnapshot(
        sessRef,
        (snap) => {
          if (!snap.exists()) {
            cb.onActiveCashierSession?.(null);
            return;
          }
          const d = snap.data();
          if (!d.isActive) {
            cb.onActiveCashierSession?.(null);
            return;
          }
          cb.onActiveCashierSession?.({
            userId: String(d.userId || ''),
            username: String(d.username || ''),
            name: String(d.name || ''),
            deviceId: String(d.deviceId || ''),
            loggedInAt: String(d.loggedInIso || new Date().toISOString()),
          });
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, `stores/${storeId}/sessions/active_cashier`);
        },
      ),
    );
  }

  if (cb.onYearlyArchives) {
    bind('archives', 50, (rows) =>
      cb.onYearlyArchives?.(
        rows
          .map((d) => ({
            id: String(d.id),
            year: num(d.year),
            archivedAt: String(d.archivedIso || new Date().toISOString()),
            archivedBy: String(d.archivedBy || 'ADMINISTRATOR'),
            txCount: num(d.txCount),
            restockCount: num(d.restockCount),
            cashEntryCount: num(d.cashEntryCount),
            opnameCount: num(d.opnameCount),
            shiftCount: num(d.shiftCount),
            auditCount: num(d.auditCount),
            totalOmzet: num(d.totalOmzet),
            totalCogs: num(d.totalCogs),
            grossProfit: num(d.grossProfit),
            totalPurchases: num(d.totalPurchases),
            totalCashIn: num(d.totalCashIn),
            totalCashOut: num(d.totalCashOut),
            totalOperationalExpense: num(d.totalOperationalExpense),
            totalOpnameLoss: num(d.totalOpnameLoss),
            netProfit: num(d.netProfit),
            cashDeltaDrawer: num(d.cashDeltaDrawer),
            cashDeltaBank: num(d.cashDeltaBank),
            paymentBreakdown: (d.paymentBreakdown as YearlyArchive['paymentBreakdown']) || {
              tunai: 0,
              qris: 0,
              debit: 0,
              transfer: 0,
              kasbon: 0,
            },
            topProducts: Array.isArray(d.topProducts) ? (d.topProducts as YearlyArchive['topProducts']) : [],
            bytesSaved: num(d.bytesSaved),
            syncStatus: 'synced' as const,
          }))
          .sort((a, b) => b.year - a.year),
      ),
    );
  }

  if (cb.onBackupMetas) {
    bind('backups', 3, (rows) =>
      cb.onBackupMetas?.(
        rows
          .map((d) => ({
            id: String(d.id),
            slotNumber: Math.min(3, Math.max(1, num(d.slotNumber, 1))) as 1 | 2 | 3,
            label: String(d.label || `Backup Slot ${d.slotNumber}`),
            reason: (d.reason === 'pre_archive' ? 'pre_archive' : 'manual') as BackupSlotMeta['reason'],
            archivedYear: d.archivedYear !== undefined ? num(d.archivedYear) : undefined,
            createdAt: String(d.createdIso || new Date().toISOString()),
            createdBy: String(d.createdBy || 'ADMINISTRATOR'),
            sizeBytes: num(d.sizeBytes),
            productCount: num(d.productCount),
            txCount: num(d.txCount),
            customerCount: num(d.customerCount),
            archiveCount: num(d.archiveCount),
            syncStatus: 'synced' as const,
          }))
          .sort((a, b) => a.slotNumber - b.slotNumber),
      ),
    );
  }

  if (cb.onStoreMembers) {
    bind('members', 50, (rows) =>
      cb.onStoreMembers?.(
        rows
          .map((d) => ({
            id: String(d.id),
            email: String(d.email || ''),
            label: String(d.label || ''),
            role: (d.role === 'admin' ? 'admin' : 'cashier') as StoreMember['role'],
            addedAt: String(d.addedIso || new Date().toISOString()),
          }))
          .sort((a, b) => a.email.localeCompare(b.email)),
      ),
    );
  }

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}
