import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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

function sanitizeLogoDataUrl(val: unknown): string {
  if (typeof val === 'string' && val.startsWith('data:image/') && val.length <= 145000) {
    return val;
  }
  return '';
}

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function safeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned && ID_REGEX.test(cleaned) ? cleaned : 'doc_1';
}

function trunc(val: unknown, max: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.slice(0, max);
}

function num(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function nonNeg(val: unknown): number {
  return Math.max(0, num(val, 0));
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /quota exceeded/i.test(msg);
}

export async function ensureStoreProfile(
  uid: string,
  email: string,
  settings: StoreSettings,
): Promise<{ isNew: boolean; remoteSettings?: Partial<StoreSettings> }> {
  const path = `stores/${uid}`;
  const ref = doc(db, 'stores', safeId(uid));
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: safeId(uid),
        ownerEmail: trunc(email, 160, 'admin@local'),
        storeName: trunc(settings.storeName || 'Retail Master', 120),
        storeAddress: trunc(settings.storeAddress, 240),
        storePhone: trunc(settings.storePhone, 40),
        receiptFooter: trunc(settings.receiptFooter, 300),
        taxEnabled: Boolean(settings.taxEnabled),
        taxRate: Math.min(100, Math.max(0, num(settings.taxRate, 11))),
        defaultPaperSize: settings.defaultPaperSize,
        openingCashBalance: num(settings.openingCashBalance),
        openingBankBalance: num(settings.openingBankBalance),
        autoFocusScanner: Boolean(settings.autoFocusScanner),
        theme: settings.theme,
        customLogoDataUrl: sanitizeLogoDataUrl(settings.customLogoDataUrl),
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
  const path = `stores/${uid}`;
  const ref = doc(db, 'stores', safeId(uid));
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await ensureStoreProfile(uid, email, settings);
      return;
    }
    await updateDoc(ref, {
      ownerEmail: trunc(email, 160, 'admin@local'),
      storeName: trunc(settings.storeName || 'Retail Master', 120),
      storeAddress: trunc(settings.storeAddress, 240),
      storePhone: trunc(settings.storePhone, 40),
      receiptFooter: trunc(settings.receiptFooter, 300),
      taxEnabled: Boolean(settings.taxEnabled),
      taxRate: Math.min(100, Math.max(0, num(settings.taxRate, 11))),
      defaultPaperSize: settings.defaultPaperSize,
      openingCashBalance: num(settings.openingCashBalance),
      openingBankBalance: num(settings.openingBankBalance),
      autoFocusScanner: Boolean(settings.autoFocusScanner),
      theme: settings.theme,
      customLogoDataUrl: sanitizeLogoDataUrl(settings.customLogoDataUrl),
      initialized: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function mapProduct(uid: string, p: Product): Record<string, unknown> {
  const tiers = Array.isArray(p.tiers)
    ? p.tiers.slice(0, 10).map((t) => ({ minQty: Math.max(1, num(t.minQty, 1)), price: nonNeg(t.price) }))
    : [];
  return stripUndefined({
    id: safeId(p.id),
    ownerId: safeId(uid),
    barcode: trunc(p.barcode, 64),
    name: trunc(p.name, 160, 'Produk'),
    category: trunc(p.category, 80, 'Umum'),
    unit: trunc(p.unit, 40, 'Pcs'),
    costPrice: nonNeg(p.costPrice),
    sellPrice: nonNeg(p.sellPrice),
    stock: num(p.stock),
    minStock: num(p.minStock),
    expiryDate: p.expiryDate ? trunc(p.expiryDate, 20) : undefined,
    tiers,
    createdIso: trunc(p.createdAt || new Date().toISOString(), 40),
    updatedIso: trunc(p.updatedAt || new Date().toISOString(), 40),
  });
}

function mapTransaction(uid: string, tx: Transaction): Record<string, unknown> {
  const items = Array.isArray(tx.items)
    ? tx.items.slice(0, 100).map((it) => ({
        productId: trunc(it.productId, 128),
        barcode: trunc(it.barcode, 64),
        name: trunc(it.name, 160),
        unit: trunc(it.unit, 40),
        qty: num(it.qty),
        costPrice: nonNeg(it.costPrice),
        unitPrice: nonNeg(it.unitPrice),
        isWholesaleApplied: Boolean(it.isWholesaleApplied),
        itemDiscount: nonNeg(it.itemDiscount),
        subtotal: num(it.subtotal),
      }))
    : [];
  return stripUndefined({
    id: safeId(tx.id),
    ownerId: safeId(uid),
    invoiceNo: trunc(tx.invoiceNo, 64, 'INV'),
    txCreatedIso: trunc(tx.createdAt || new Date().toISOString(), 40),
    userId: trunc(tx.userId, 128),
    userName: trunc(tx.userName, 120),
    userRole: tx.userRole === 'admin' ? 'admin' : 'cashier',
    shiftId: tx.shiftId ? trunc(tx.shiftId, 128) : undefined,
    customerId: tx.customerId ? trunc(tx.customerId, 128) : undefined,
    customerName: tx.customerName ? trunc(tx.customerName, 120) : undefined,
    items,
    subtotal: num(tx.subtotal),
    itemDiscountsTotal: num(tx.itemDiscountsTotal),
    orderDiscountType: tx.orderDiscountType === 'percent' ? 'percent' : 'nominal',
    orderDiscountValue: num(tx.orderDiscountValue),
    orderDiscountAmount: num(tx.orderDiscountAmount),
    taxEnabled: Boolean(tx.taxEnabled),
    taxRate: num(tx.taxRate),
    taxAmount: num(tx.taxAmount),
    total: num(tx.total),
    totalCogs: num(tx.totalCogs),
    paymentMethod: tx.paymentMethod,
    amountPaid: num(tx.amountPaid),
    changeAmount: num(tx.changeAmount),
    notes: tx.notes ? trunc(tx.notes, 300) : undefined,
  });
}

function mapCustomer(uid: string, c: Customer): Record<string, unknown> {
  return stripUndefined({
    id: safeId(c.id),
    ownerId: safeId(uid),
    name: trunc(c.name, 120, 'Pelanggan'),
    phone: trunc(c.phone, 40),
    address: trunc(c.address, 240),
    debtBalance: num(c.debtBalance),
    createdIso: trunc(c.createdAt || new Date().toISOString(), 40),
    updatedIso: trunc(c.updatedAt || new Date().toISOString(), 40),
  });
}

function mapKasbonPayment(uid: string, kp: KasbonPayment): Record<string, unknown> {
  return stripUndefined({
    id: safeId(kp.id),
    ownerId: safeId(uid),
    customerId: trunc(kp.customerId, 128),
    customerName: trunc(kp.customerName, 120),
    amount: nonNeg(kp.amount),
    paymentMethod: kp.paymentMethod,
    fundSource: kp.fundSource,
    notes: kp.notes ? trunc(kp.notes, 300) : undefined,
    userId: trunc(kp.userId, 128),
    userName: trunc(kp.userName, 120),
    createdIso: trunc(kp.createdAt || new Date().toISOString(), 40),
  });
}

function mapRestock(uid: string, r: RestockRecord): Record<string, unknown> {
  return stripUndefined({
    id: safeId(r.id),
    ownerId: safeId(uid),
    invoiceRef: trunc(r.invoiceRef, 80),
    supplierName: trunc(r.supplierName, 160),
    productId: trunc(r.productId, 128),
    productName: trunc(r.productName, 160),
    qty: num(r.qty),
    unitCost: num(r.unitCost),
    totalCost: num(r.totalCost),
    costMethod: r.costMethod === 'average' ? 'average' : 'latest',
    fundSource: r.fundSource,
    notes: r.notes ? trunc(r.notes, 300) : undefined,
    userId: trunc(r.userId, 128),
    userName: trunc(r.userName, 120),
    createdIso: trunc(r.createdAt || new Date().toISOString(), 40),
  });
}

function mapOpname(uid: string, o: StockOpnameRecord): Record<string, unknown> {
  const items = Array.isArray(o.items) ? o.items.slice(0, 200) : [];
  return stripUndefined({
    id: safeId(o.id),
    ownerId: safeId(uid),
    createdIso: trunc(o.createdAt || new Date().toISOString(), 40),
    userId: trunc(o.userId, 128),
    userName: trunc(o.userName, 120),
    notes: o.notes ? trunc(o.notes, 300) : undefined,
    items,
    totalDiffValue: num(o.totalDiffValue),
  });
}

function mapCashEntry(uid: string, ce: CashEntry): Record<string, unknown> {
  return stripUndefined({
    id: safeId(ce.id),
    ownerId: safeId(uid),
    createdIso: trunc(ce.createdAt || new Date().toISOString(), 40),
    type: ce.type === 'out' ? 'out' : 'in',
    category: ce.category,
    fundSource: ce.fundSource,
    amount: nonNeg(ce.amount),
    description: trunc(ce.description, 240),
    referenceId: ce.referenceId ? trunc(ce.referenceId, 128) : undefined,
    userId: trunc(ce.userId, 128),
    userName: trunc(ce.userName, 120),
    userRole: ce.userRole === 'admin' ? 'admin' : 'cashier',
    shiftId: ce.shiftId ? trunc(ce.shiftId, 128) : undefined,
  });
}

function mapShift(uid: string, s: Shift): Record<string, unknown> {
  return stripUndefined({
    id: safeId(s.id),
    ownerId: safeId(uid),
    userId: trunc(s.userId, 128),
    userName: trunc(s.userName, 120),
    userRole: s.userRole === 'admin' ? 'admin' : 'cashier',
    openedAt: trunc(s.openedAt || new Date().toISOString(), 40),
    closedAt: s.closedAt ? trunc(s.closedAt, 40) : undefined,
    openingCash: num(s.openingCash),
    expectedClosingCash: s.expectedClosingCash !== undefined ? num(s.expectedClosingCash) : undefined,
    actualClosingCash: s.actualClosingCash !== undefined ? num(s.actualClosingCash) : undefined,
    cashDifference: s.cashDifference !== undefined ? num(s.cashDifference) : undefined,
    notes: s.notes ? trunc(s.notes, 300) : undefined,
    status: s.status === 'closed' ? 'closed' : 'open',
  });
}

function resolveEntityTarget(
  uid: string,
  entityType: SyncQueueItem['entityType'],
  payload: unknown,
): { col: string; data: Record<string, unknown>; updatableFields: string[] } | null {
  switch (entityType) {
    case 'product':
      return {
        col: 'products',
        data: mapProduct(uid, payload as Product),
        updatableFields: ['barcode', 'name', 'category', 'unit', 'costPrice', 'sellPrice', 'stock', 'minStock', 'expiryDate', 'tiers', 'updatedIso'],
      };
    case 'transaction':
      return {
        col: 'transactions',
        data: mapTransaction(uid, payload as Transaction),
        updatableFields: ['notes'],
      };
    case 'customer':
      return {
        col: 'customers',
        data: mapCustomer(uid, payload as Customer),
        updatableFields: ['name', 'phone', 'address', 'debtBalance', 'updatedIso'],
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
        updatableFields: ['closedAt', 'expectedClosingCash', 'actualClosingCash', 'cashDifference', 'notes', 'status'],
      };
    case 'user':
      return {
        col: 'cashiers',
        data: mapCashier(uid, payload as User),
        updatableFields: ['username', 'name', 'passwordHash', 'salt', 'isActive', 'updatedIso'],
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

function mapCashier(uid: string, u: User): Record<string, unknown> {
  return {
    id: safeId(u.id),
    ownerId: safeId(uid),
    username: trunc(u.username, 64, 'kasir'),
    name: trunc(u.name, 120, 'Kasir'),
    role: u.role === 'admin' ? 'admin' : 'cashier',
    passwordHash: trunc(u.passwordHash, 256),
    salt: trunc(u.salt, 128),
    isActive: Boolean(u.isActive),
    createdIso: trunc(u.createdAt || new Date().toISOString(), 40),
    updatedIso: trunc(new Date().toISOString(), 40),
  };
}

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

export async function uploadInitialStoreSnapshot(
  uid: string,
  email: string,
  data: AllAppData,
): Promise<number> {
  // Always ensure root store document exists before subcollection writes (Master Gate!)
  await ensureStoreProfile(uid, email, data.settings);

  const ops: Array<{ col: string; id: string; body: Record<string, unknown> }> = [];
  for (const p of data.products) ops.push({ col: 'products', id: safeId(p.id), body: mapProduct(uid, p) });
  for (const c of data.customers) ops.push({ col: 'customers', id: safeId(c.id), body: mapCustomer(uid, c) });
  for (const u of data.users) ops.push({ col: 'cashiers', id: safeId(u.id), body: mapCashier(uid, u) });
  for (const s of data.shifts) ops.push({ col: 'shifts', id: safeId(s.id), body: mapShift(uid, s) });
  for (const tx of data.transactions) ops.push({ col: 'transactions', id: safeId(tx.id), body: mapTransaction(uid, tx) });
  for (const kp of data.kasbonPayments) ops.push({ col: 'kasbonPayments', id: safeId(kp.id), body: mapKasbonPayment(uid, kp) });
  for (const r of data.restocks) ops.push({ col: 'restocks', id: safeId(r.id), body: mapRestock(uid, r) });
  for (const o of data.opnames) ops.push({ col: 'opnames', id: safeId(o.id), body: mapOpname(uid, o) });
  for (const ce of data.cashEntries) ops.push({ col: 'cashEntries', id: safeId(ce.id), body: mapCashEntry(uid, ce) });

  let written = 0;
  const CHUNK = 40;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const slice = ops.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const op of slice) {
      const ref = doc(db, 'stores', safeId(uid), op.col, op.id);
      batch.set(ref, {
        ...op.body,
        id: op.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      written += slice.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `stores/${uid}/initial_sync`);
    }
  }

  await saveStoreSettingsToCloud(uid, email, data.settings);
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
