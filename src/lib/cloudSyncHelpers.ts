import type {
  CashEntry,
  Customer,
  KasbonPayment,
  Product,
  RestockRecord,
  Shift,
  StockOpnameRecord,
  StoreSettings,
  Transaction,
  User,
} from '../types';

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const ALLOWED_PAPER_SIZES = ['58mm', '80mm', 'a4'] as const;
export const ALLOWED_THEMES = ['light', 'dark'] as const;
export const ALLOWED_TX_PAYMENT_METHODS = ['tunai', 'qris', 'debit', 'transfer', 'kasbon'] as const;
export const ALLOWED_KASBON_PAYMENT_METHODS = ['tunai', 'transfer', 'qris'] as const;
export const ALLOWED_FUND_SOURCES = ['kas_laci', 'bank_qris'] as const;
export const ALLOWED_CASH_CATEGORIES = [
  'penjualan_tunai',
  'penjualan_nontunai',
  'pelunasan_kasbon',
  'pemasukan_lain',
  'kulakan',
  'retur',
  'operasional_laci',
  'operasional_umum',
] as const;

export function safeId(raw: string): string {
  const cleaned = String(raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned && ID_REGEX.test(cleaned) ? cleaned : 'doc_1';
}

export function trunc(val: unknown, max: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.slice(0, max);
}

/**
 * Guarantees a non-empty trimmed string within [1, max] chars so Firestore
 * minLength rules never fail on blank/whitespace inputs.
 */
export function nonEmptyTrunc(val: unknown, max: number, fallback: string): string {
  const raw = typeof val === 'string' ? val.trim() : '';
  const chosen = raw.length > 0 ? raw : fallback;
  return chosen.slice(0, max);
}

export function sanitizeEmail(val: unknown, fallback = 'admin@local'): string {
  const raw = typeof val === 'string' ? val.trim() : '';
  const chosen = raw.length >= 3 ? raw : fallback;
  return chosen.slice(0, 160);
}

export function sanitizeUsername(val: unknown, fallback = 'kasir'): string {
  const raw = typeof val === 'string' ? val.trim() : '';
  if (raw.length >= 2) return raw.slice(0, 64);
  if (raw.length === 1) return `${raw}_`.slice(0, 64);
  return fallback.slice(0, 64);
}

export function num(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function nonNeg(val: unknown): number {
  return Math.max(0, num(val, 0));
}

export function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export function sanitizeLogoDataUrl(val: unknown): string {
  if (typeof val === 'string' && val.startsWith('data:image/') && val.length <= 145000) {
    return val;
  }
  return '';
}

function pickEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}

export function sanitizePaperSize(val: unknown): '58mm' | '80mm' | 'a4' {
  return pickEnum(val, ALLOWED_PAPER_SIZES, '58mm');
}

export function sanitizeTheme(val: unknown): 'light' | 'dark' {
  return pickEnum(val, ALLOWED_THEMES, 'light');
}

export function mapStoreProfileFields(email: string, settings: StoreSettings): Record<string, unknown> {
  return {
    ownerEmail: sanitizeEmail(email),
    storeName: nonEmptyTrunc(settings.storeName, 120, 'Retail Master'),
    storeAddress: trunc(settings.storeAddress, 240),
    storePhone: trunc(settings.storePhone, 40),
    receiptFooter: trunc(settings.receiptFooter, 300),
    taxEnabled: Boolean(settings.taxEnabled),
    taxRate: Math.min(100, Math.max(0, num(settings.taxRate, 11))),
    defaultPaperSize: sanitizePaperSize(settings.defaultPaperSize),
    openingCashBalance: num(settings.openingCashBalance),
    openingBankBalance: num(settings.openingBankBalance),
    autoFocusScanner: Boolean(settings.autoFocusScanner),
    theme: sanitizeTheme(settings.theme),
    customLogoDataUrl: sanitizeLogoDataUrl(settings.customLogoDataUrl),
  };
}

export function mapProduct(uid: string, p: Product): Record<string, unknown> {
  const tiers = Array.isArray(p.tiers)
    ? p.tiers.slice(0, 10).map((t) => ({ minQty: Math.max(1, num(t.minQty, 1)), price: nonNeg(t.price) }))
    : [];
  return stripUndefined({
    id: safeId(p.id),
    ownerId: safeId(uid),
    barcode: trunc(p.barcode, 64),
    name: nonEmptyTrunc(p.name, 160, 'Produk'),
    category: nonEmptyTrunc(p.category, 80, 'Umum'),
    unit: nonEmptyTrunc(p.unit, 40, 'Pcs'),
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

export function mapTransaction(uid: string, tx: Transaction): Record<string, unknown> {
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
    invoiceNo: nonEmptyTrunc(tx.invoiceNo, 64, 'INV'),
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
    paymentMethod: pickEnum(tx.paymentMethod, ALLOWED_TX_PAYMENT_METHODS, 'tunai'),
    amountPaid: num(tx.amountPaid),
    changeAmount: num(tx.changeAmount),
    notes: tx.notes ? trunc(tx.notes, 300) : undefined,
  });
}

export function mapCustomer(uid: string, c: Customer): Record<string, unknown> {
  return stripUndefined({
    id: safeId(c.id),
    ownerId: safeId(uid),
    name: nonEmptyTrunc(c.name, 120, 'Pelanggan'),
    phone: trunc(c.phone, 40),
    address: trunc(c.address, 240),
    debtBalance: num(c.debtBalance),
    createdIso: trunc(c.createdAt || new Date().toISOString(), 40),
    updatedIso: trunc(c.updatedAt || new Date().toISOString(), 40),
  });
}

export function mapKasbonPayment(uid: string, kp: KasbonPayment): Record<string, unknown> {
  return stripUndefined({
    id: safeId(kp.id),
    ownerId: safeId(uid),
    customerId: trunc(kp.customerId, 128),
    customerName: trunc(kp.customerName, 120),
    amount: nonNeg(kp.amount),
    paymentMethod: pickEnum(kp.paymentMethod, ALLOWED_KASBON_PAYMENT_METHODS, 'tunai'),
    fundSource: pickEnum(kp.fundSource, ALLOWED_FUND_SOURCES, 'kas_laci'),
    notes: kp.notes ? trunc(kp.notes, 300) : undefined,
    userId: trunc(kp.userId, 128),
    userName: trunc(kp.userName, 120),
    createdIso: trunc(kp.createdAt || new Date().toISOString(), 40),
  });
}

export function mapRestock(uid: string, r: RestockRecord): Record<string, unknown> {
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
    fundSource: pickEnum(r.fundSource, ALLOWED_FUND_SOURCES, 'bank_qris'),
    notes: r.notes ? trunc(r.notes, 300) : undefined,
    userId: trunc(r.userId, 128),
    userName: trunc(r.userName, 120),
    createdIso: trunc(r.createdAt || new Date().toISOString(), 40),
  });
}

export function mapOpname(uid: string, o: StockOpnameRecord): Record<string, unknown> {
  const items = Array.isArray(o.items)
    ? o.items
        .slice(0, 200)
        .filter((it): it is StockOpnameRecord['items'][number] => Boolean(it && typeof it === 'object' && !Array.isArray(it)))
        .map((it) => stripUndefined({ ...(it as unknown as Record<string, unknown>) }))
    : [];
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

export function mapCashEntry(uid: string, ce: CashEntry): Record<string, unknown> {
  const type = ce.type === 'out' ? 'out' : 'in';
  const fallbackCategory = type === 'out' ? 'operasional_umum' : 'pemasukan_lain';
  return stripUndefined({
    id: safeId(ce.id),
    ownerId: safeId(uid),
    createdIso: trunc(ce.createdAt || new Date().toISOString(), 40),
    type,
    category: pickEnum(ce.category, ALLOWED_CASH_CATEGORIES, fallbackCategory),
    fundSource: pickEnum(ce.fundSource, ALLOWED_FUND_SOURCES, 'kas_laci'),
    amount: nonNeg(ce.amount),
    description: trunc(ce.description, 240),
    referenceId: ce.referenceId ? trunc(ce.referenceId, 128) : undefined,
    userId: trunc(ce.userId, 128),
    userName: trunc(ce.userName, 120),
    userRole: ce.userRole === 'admin' ? 'admin' : 'cashier',
    shiftId: ce.shiftId ? trunc(ce.shiftId, 128) : undefined,
  });
}

export function mapShift(uid: string, s: Shift): Record<string, unknown> {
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

export function mapCashier(uid: string, u: User): Record<string, unknown> {
  return {
    id: safeId(u.id),
    ownerId: safeId(uid),
    username: sanitizeUsername(u.username),
    name: nonEmptyTrunc(u.name, 120, 'Kasir'),
    role: u.role === 'admin' ? 'admin' : 'cashier',
    passwordHash: trunc(u.passwordHash, 256),
    salt: trunc(u.salt, 128),
    isActive: Boolean(u.isActive),
    createdIso: trunc(u.createdAt || new Date().toISOString(), 40),
    updatedIso: trunc(new Date().toISOString(), 40),
  };
}

export type SnapshotColName =
  | 'products'
  | 'customers'
  | 'cashiers'
  | 'shifts'
  | 'transactions'
  | 'kasbonPayments'
  | 'restocks'
  | 'opnames'
  | 'cashEntries';

export interface SnapshotOp {
  col: SnapshotColName;
  id: string;
  body: Record<string, unknown>;
  updatableFields: readonly string[];
  updateStrategy: 'mutable' | 'tx_notes' | 'skip_existing';
}

export interface SnapshotDataInput {
  products: Product[];
  customers: Customer[];
  users: User[];
  shifts: Shift[];
  transactions: Transaction[];
  kasbonPayments: KasbonPayment[];
  restocks: RestockRecord[];
  opnames: StockOpnameRecord[];
  cashEntries: CashEntry[];
}

export const PRODUCT_UPDATABLE_FIELDS = [
  'barcode', 'name', 'category', 'unit', 'costPrice', 'sellPrice',
  'stock', 'minStock', 'expiryDate', 'tiers', 'updatedIso',
] as const;
export const CUSTOMER_UPDATABLE_FIELDS = ['name', 'phone', 'address', 'debtBalance', 'updatedIso'] as const;
export const CASHIER_UPDATABLE_FIELDS = ['username', 'name', 'passwordHash', 'salt', 'isActive', 'updatedIso'] as const;
export const SHIFT_UPDATABLE_FIELDS = [
  'closedAt', 'expectedClosingCash', 'actualClosingCash', 'cashDifference', 'notes', 'status',
] as const;
export const TX_UPDATABLE_FIELDS = ['notes'] as const;

export function buildSnapshotOperations(uid: string, data: SnapshotDataInput): SnapshotOp[] {
  const ops: SnapshotOp[] = [];
  for (const p of data.products) {
    ops.push({
      col: 'products',
      id: safeId(p.id),
      body: mapProduct(uid, p),
      updatableFields: PRODUCT_UPDATABLE_FIELDS,
      updateStrategy: 'mutable',
    });
  }
  for (const c of data.customers) {
    ops.push({
      col: 'customers',
      id: safeId(c.id),
      body: mapCustomer(uid, c),
      updatableFields: CUSTOMER_UPDATABLE_FIELDS,
      updateStrategy: 'mutable',
    });
  }
  for (const u of data.users) {
    ops.push({
      col: 'cashiers',
      id: safeId(u.id),
      body: mapCashier(uid, u),
      updatableFields: CASHIER_UPDATABLE_FIELDS,
      updateStrategy: 'mutable',
    });
  }
  for (const s of data.shifts) {
    ops.push({
      col: 'shifts',
      id: safeId(s.id),
      body: mapShift(uid, s),
      updatableFields: SHIFT_UPDATABLE_FIELDS,
      updateStrategy: 'mutable',
    });
  }
  for (const tx of data.transactions) {
    ops.push({
      col: 'transactions',
      id: safeId(tx.id),
      body: mapTransaction(uid, tx),
      updatableFields: TX_UPDATABLE_FIELDS,
      updateStrategy: 'tx_notes',
    });
  }
  for (const kp of data.kasbonPayments) {
    ops.push({
      col: 'kasbonPayments',
      id: safeId(kp.id),
      body: mapKasbonPayment(uid, kp),
      updatableFields: [],
      updateStrategy: 'skip_existing',
    });
  }
  for (const r of data.restocks) {
    ops.push({
      col: 'restocks',
      id: safeId(r.id),
      body: mapRestock(uid, r),
      updatableFields: [],
      updateStrategy: 'skip_existing',
    });
  }
  for (const o of data.opnames) {
    ops.push({
      col: 'opnames',
      id: safeId(o.id),
      body: mapOpname(uid, o),
      updatableFields: [],
      updateStrategy: 'skip_existing',
    });
  }
  for (const ce of data.cashEntries) {
    ops.push({
      col: 'cashEntries',
      id: safeId(ce.id),
      body: mapCashEntry(uid, ce),
      updatableFields: [],
      updateStrategy: 'skip_existing',
    });
  }
  return ops;
}

export interface PlannedSnapshotWrite {
  op: SnapshotOp;
  action: 'create' | 'update';
  /** Patch fields for update (excludes createdAt, id, ownerId, role). */
  patch?: Record<string, unknown>;
}

/**
 * Splits snapshot operations into rule-safe `create` vs `update` writes based on
 * which document IDs already exist in Firestore, preventing `createdAt` overwrite
 * and `affectedKeys` permission-denied failures.
 */
export function planSnapshotWrites(
  ops: SnapshotOp[],
  existingIdsByCol: Partial<Record<SnapshotColName, ReadonlySet<string>>>,
): { creates: PlannedSnapshotWrite[]; updates: PlannedSnapshotWrite[]; skipped: number } {
  const creates: PlannedSnapshotWrite[] = [];
  const updates: PlannedSnapshotWrite[] = [];
  let skipped = 0;

  for (const op of ops) {
    const exists = existingIdsByCol[op.col]?.has(op.id) ?? false;
    if (!exists) {
      creates.push({ op, action: 'create' });
      continue;
    }

    if (op.updateStrategy === 'skip_existing') {
      skipped += 1;
      continue;
    }

    const patch: Record<string, unknown> = {};
    for (const field of op.updatableFields) {
      if (op.body[field] !== undefined) {
        patch[field] = op.body[field];
      }
    }

    if (op.updateStrategy === 'tx_notes' && typeof patch.notes !== 'string') {
      skipped += 1;
      continue;
    }

    if (Object.keys(patch).length === 0) {
      skipped += 1;
      continue;
    }

    updates.push({ op, action: 'update', patch });
  }

  return { creates, updates, skipped };
}
