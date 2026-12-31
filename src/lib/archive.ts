import type {
  AuditLog,
  BackupSlotMeta,
  CashEntry,
  KasbonPayment,
  RestockRecord,
  RotatingBackupRecord,
  Shift,
  StockOpnameRecord,
  StoreSettings,
  Transaction,
  YearlyArchive,
  YearlyArchivePaymentBreakdown,
} from '../types';

export const MAX_BACKUP_SLOTS = 3;

export interface ArchivableDataset {
  transactions: Transaction[];
  restocks: RestockRecord[];
  cashEntries: CashEntry[];
  kasbonPayments: KasbonPayment[];
  opnames: StockOpnameRecord[];
  shifts: Shift[];
  auditLogs: AuditLog[];
  settings: StoreSettings;
}

export function getIsoYear(iso?: string): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const match = iso.match(/^(\d{4})-/);
  if (match) {
    const y = Number(match[1]);
    return Number.isFinite(y) ? y : null;
  }
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.getFullYear();
}

export function estimateJsonBytes(value: unknown): number {
  try {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    return new TextEncoder().encode(str).length;
  } catch {
    return 0;
  }
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractAvailableYears(
  data: Pick<ArchivableDataset, 'transactions' | 'restocks' | 'cashEntries' | 'opnames' | 'shifts' | 'auditLogs'>,
): number[] {
  const years = new Set<number>();
  const addIso = (iso?: string) => {
    const y = getIsoYear(iso);
    if (y && y >= 2000 && y <= 2100) years.add(y);
  };
  for (const t of data.transactions) addIso(t.createdAt);
  for (const r of data.restocks) addIso(r.createdAt);
  for (const c of data.cashEntries) addIso(c.createdAt);
  for (const o of data.opnames) addIso(o.createdAt);
  for (const s of data.shifts) addIso(s.openedAt);
  for (const a of data.auditLogs) addIso(a.createdAt);
  return Array.from(years).sort((a, b) => a - b);
}

export interface YearArchivePreview {
  summary: YearlyArchive;
  txIds: string[];
  restockIds: string[];
  cashEntryIds: string[];
  kasbonPaymentIds: string[];
  opnameIds: string[];
  shiftIds: string[];
  auditIds: string[];
  totalRecords: number;
}

export function computeYearlyArchivePreview(
  year: number,
  archivedBy: string,
  data: ArchivableDataset,
  nowIso = new Date().toISOString(),
): YearArchivePreview {
  const txs = data.transactions.filter((t) => getIsoYear(t.createdAt) === year);
  const restocks = data.restocks.filter((r) => getIsoYear(r.createdAt) === year);
  const cashEntries = data.cashEntries.filter((c) => getIsoYear(c.createdAt) === year);
  const kasbonPayments = data.kasbonPayments.filter((k) => getIsoYear(k.createdAt) === year);
  const opnames = data.opnames.filter((o) => getIsoYear(o.createdAt) === year);
  const shifts = data.shifts.filter((s) => s.status === 'closed' && getIsoYear(s.openedAt) === year);
  const audits = data.auditLogs.filter((a) => getIsoYear(a.createdAt) === year);

  const paymentBreakdown: YearlyArchivePaymentBreakdown = {
    tunai: 0,
    qris: 0,
    debit: 0,
    transfer: 0,
    kasbon: 0,
  };
  const productAgg = new Map<string, { productId: string; name: string; qtySold: number; revenue: number }>();

  let totalOmzet = 0;
  let totalCogs = 0;
  for (const tx of txs) {
    totalOmzet += tx.total;
    totalCogs += tx.totalCogs;
    if (tx.paymentMethod in paymentBreakdown) {
      paymentBreakdown[tx.paymentMethod] += tx.total;
    }
    for (const item of tx.items) {
      const prev = productAgg.get(item.productId);
      if (prev) {
        prev.qtySold += item.qty;
        prev.revenue += item.subtotal;
      } else {
        productAgg.set(item.productId, {
          productId: item.productId,
          name: item.name,
          qtySold: item.qty,
          revenue: item.subtotal,
        });
      }
    }
  }

  const topProducts = Array.from(productAgg.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  let totalCashIn = 0;
  let totalCashOut = 0;
  let totalOperationalExpense = 0;
  let cashDeltaDrawer = 0;
  let cashDeltaBank = 0;

  for (const ce of cashEntries) {
    if (ce.type === 'in') {
      totalCashIn += ce.amount;
      if (ce.fundSource === 'kas_laci') cashDeltaDrawer += ce.amount;
      else cashDeltaBank += ce.amount;
    } else {
      totalCashOut += ce.amount;
      if (ce.fundSource === 'kas_laci') cashDeltaDrawer -= ce.amount;
      else cashDeltaBank -= ce.amount;
      if (ce.category === 'operasional_laci' || ce.category === 'operasional_umum') {
        totalOperationalExpense += ce.amount;
      }
    }
  }

  const totalPurchases = restocks.reduce((sum, r) => sum + r.totalCost, 0);
  const totalOpnameLoss = opnames.reduce((sum, o) => sum + (o.totalDiffValue < 0 ? Math.abs(o.totalDiffValue) : 0), 0);
  const grossProfit = totalOmzet - totalCogs;
  const netProfit = grossProfit - totalOperationalExpense - totalOpnameLoss;

  const bytesSaved = estimateJsonBytes({
    txs,
    restocks,
    cashEntries,
    kasbonPayments,
    opnames,
    shifts,
    audits,
  });

  const summary: YearlyArchive = {
    id: `arch_${year}`,
    year,
    archivedAt: nowIso,
    archivedBy: archivedBy || 'ADMINISTRATOR',
    txCount: txs.length,
    restockCount: restocks.length,
    cashEntryCount: cashEntries.length,
    opnameCount: opnames.length,
    shiftCount: shifts.length,
    auditCount: audits.length,
    totalOmzet,
    totalCogs,
    grossProfit,
    totalPurchases,
    totalCashIn,
    totalCashOut,
    totalOperationalExpense,
    totalOpnameLoss,
    netProfit,
    cashDeltaDrawer,
    cashDeltaBank,
    paymentBreakdown,
    topProducts,
    bytesSaved,
    syncStatus: 'pending',
  };

  const totalRecords =
    txs.length +
    restocks.length +
    cashEntries.length +
    kasbonPayments.length +
    opnames.length +
    shifts.length +
    audits.length;

  return {
    summary,
    txIds: txs.map((t) => t.id),
    restockIds: restocks.map((r) => r.id),
    cashEntryIds: cashEntries.map((c) => c.id),
    kasbonPaymentIds: kasbonPayments.map((k) => k.id),
    opnameIds: opnames.map((o) => o.id),
    shiftIds: shifts.map((s) => s.id),
    auditIds: audits.map((a) => a.id),
    totalRecords,
  };
}

export function pruneArchivedYearFromDataset(
  data: ArchivableDataset,
  preview: YearArchivePreview,
): ArchivableDataset {
  const txSet = new Set(preview.txIds);
  const restockSet = new Set(preview.restockIds);
  const cashSet = new Set(preview.cashEntryIds);
  const kasbonSet = new Set(preview.kasbonPaymentIds);
  const opnameSet = new Set(preview.opnameIds);
  const shiftSet = new Set(preview.shiftIds);
  const auditSet = new Set(preview.auditIds);

  return {
    transactions: data.transactions.filter((t) => !txSet.has(t.id)),
    restocks: data.restocks.filter((r) => !restockSet.has(r.id)),
    cashEntries: data.cashEntries.filter((c) => !cashSet.has(c.id)),
    kasbonPayments: data.kasbonPayments.filter((k) => !kasbonSet.has(k.id)),
    opnames: data.opnames.filter((o) => !opnameSet.has(o.id)),
    shifts: data.shifts.filter((s) => !shiftSet.has(s.id)),
    auditLogs: data.auditLogs.filter((a) => !auditSet.has(a.id)),
    // Carry forward net cash deltas into opening balances so running ledger stays 100% accurate
    settings: {
      ...data.settings,
      openingCashBalance: data.settings.openingCashBalance + preview.summary.cashDeltaDrawer,
      openingBankBalance: data.settings.openingBankBalance + preview.summary.cashDeltaBank,
    },
  };
}

/**
 * Strictly limits backups to MAX_BACKUP_SLOTS (3).
 * Returns the first unused slot number (1..3); when all 3 slots are occupied,
 * returns the slot with the oldest `createdAt` timestamp so it gets overwritten.
 */
export function selectBackupSlotToOverwrite(
  existing: Array<Pick<BackupSlotMeta, 'slotNumber' | 'createdAt'>>,
  maxSlots = MAX_BACKUP_SLOTS,
): 1 | 2 | 3 {
  const occupied = new Map<number, string>();
  for (const b of existing) {
    if (b.slotNumber >= 1 && b.slotNumber <= maxSlots) {
      const prev = occupied.get(b.slotNumber);
      if (!prev || b.createdAt > prev) {
        occupied.set(b.slotNumber, b.createdAt);
      }
    }
  }

  for (let slot = 1; slot <= maxSlots; slot += 1) {
    if (!occupied.has(slot)) {
      return slot as 1 | 2 | 3;
    }
  }

  let oldestSlot = 1;
  let oldestTime = occupied.get(1) ?? '';
  for (let slot = 2; slot <= maxSlots; slot += 1) {
    const t = occupied.get(slot) ?? '';
    if (t < oldestTime) {
      oldestTime = t;
      oldestSlot = slot;
    }
  }
  return oldestSlot as 1 | 2 | 3;
}

export function stripBackupPayload(record: RotatingBackupRecord): BackupSlotMeta {
  const { jsonPayload: _payload, ...meta } = record;
  return meta;
}
