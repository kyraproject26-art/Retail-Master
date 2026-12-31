import type {
  CashEntry,
  RestockRecord,
  Shift,
  StockOpnameRecord,
  Transaction,
  User,
} from '../types';
import {
  escapeCsvCell,
  getMonthLabel,
  toLocalDateKey,
  toLocalMonthKey,
  toLocalYearKey,
} from './format';

export type PeriodMode = 'daily' | 'monthly' | 'yearly';

export interface PeriodSummary {
  openingBalance: number;
  totalInCash: number;
  totalInNonCash: number;
  totalIn: number;
  totalOutRestock: number;
  totalOutOperational: number;
  totalOutReturn: number;
  totalOutCashDrawer: number;
  totalOutBank: number;
  totalOut: number;
  netCashFlow: number;
  closingBalance: number;
  entries: CashEntry[];
}

export interface ProfitLossSummary {
  revenue: number;
  totalCogs: number;
  grossProfit: number;
  operationalExpenses: number;
  opnameLoss: number; // positive number representing net loss from opname minus (or negative for surplus)
  netProfit: number;
  grossMarginPercent: number;
  netMarginPercent: number;
  transactionCount: number;
}

export interface UserPerformanceRow {
  userId: string;
  userName: string;
  userRole: string;
  receiptCount: number;
  totalRevenue: number;
  cashIn: number;
  nonCashIn: number;
  kasbonTotal: number;
  shiftVariance: number;
}

export interface MonthlyChartPoint {
  month: string;
  monthIndex: number;
  income: number;
  expense: number;
  net: number;
  revenue: number;
  profit: number;
}

export function matchesPeriod(iso: string, mode: PeriodMode, periodKey: string): boolean {
  if (mode === 'daily') return toLocalDateKey(iso) === periodKey;
  if (mode === 'monthly') return toLocalMonthKey(iso) === periodKey;
  return toLocalYearKey(iso) === periodKey;
}

export function isBeforePeriod(iso: string, mode: PeriodMode, periodKey: string): boolean {
  if (mode === 'daily') return toLocalDateKey(iso) < periodKey;
  if (mode === 'monthly') return toLocalMonthKey(iso) < periodKey;
  return toLocalYearKey(iso) < periodKey;
}

export function calculateCashPeriodSummary(
  allEntries: CashEntry[],
  mode: PeriodMode,
  periodKey: string,
  baseOpeningBalance: number,
): PeriodSummary {
  let priorDelta = 0;
  const entries: CashEntry[] = [];

  for (const e of allEntries) {
    if (isBeforePeriod(e.createdAt, mode, periodKey)) {
      priorDelta += e.type === 'in' ? e.amount : -e.amount;
    } else if (matchesPeriod(e.createdAt, mode, periodKey)) {
      entries.push(e);
    }
  }

  entries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  let totalInCash = 0;
  let totalInNonCash = 0;
  let totalOutRestock = 0;
  let totalOutOperational = 0;
  let totalOutReturn = 0;
  let totalOutCashDrawer = 0;
  let totalOutBank = 0;

  for (const e of entries) {
    if (e.type === 'in') {
      if (e.fundSource === 'kas_laci') totalInCash += e.amount;
      else totalInNonCash += e.amount;
    } else {
      if (e.category === 'kulakan') totalOutRestock += e.amount;
      else if (e.category === 'retur') totalOutReturn += e.amount;
      else totalOutOperational += e.amount;

      if (e.fundSource === 'kas_laci') totalOutCashDrawer += e.amount;
      else totalOutBank += e.amount;
    }
  }

  const openingBalance = baseOpeningBalance + priorDelta;
  const totalIn = totalInCash + totalInNonCash;
  const totalOut = totalOutRestock + totalOutOperational + totalOutReturn;
  const netCashFlow = totalIn - totalOut;
  const closingBalance = openingBalance + netCashFlow;

  return {
    openingBalance,
    totalInCash,
    totalInNonCash,
    totalIn,
    totalOutRestock,
    totalOutOperational,
    totalOutReturn,
    totalOutCashDrawer,
    totalOutBank,
    totalOut,
    netCashFlow,
    closingBalance,
    entries,
  };
}

export function calculateProfitLoss(
  transactions: Transaction[],
  cashEntries: CashEntry[],
  opnames: StockOpnameRecord[],
  mode: PeriodMode,
  periodKey: string,
): ProfitLossSummary {
  const periodTx = transactions.filter((t) => matchesPeriod(t.createdAt, mode, periodKey));
  const periodCash = cashEntries.filter((e) => matchesPeriod(e.createdAt, mode, periodKey));
  const periodOpnames = opnames.filter((o) => matchesPeriod(o.createdAt, mode, periodKey));

  // Exclude tax from revenue for clean accounting P&L
  const revenue = periodTx.reduce((sum, t) => sum + (t.total - (t.taxAmount || 0)), 0);
  const totalCogs = periodTx.reduce((sum, t) => sum + (t.totalCogs || 0), 0);
  const grossProfit = revenue - totalCogs;

  const operationalExpenses = periodCash
    .filter((e) => e.type === 'out' && (e.category === 'operasional_laci' || e.category === 'operasional_umum' || e.category === 'retur'))
    .reduce((sum, e) => sum + e.amount, 0);

  // Stock opname: negative diffValue = inventory shrinkage/loss
  const opnameDelta = periodOpnames.reduce((sum, o) => sum + o.totalDiffValue, 0);
  const opnameLoss = opnameDelta < 0 ? Math.abs(opnameDelta) : -opnameDelta;

  const netProfit = grossProfit - operationalExpenses - opnameLoss;
  const grossMarginPercent = revenue > 0 ? Math.round((grossProfit / revenue) * 1000) / 10 : 0;
  const netMarginPercent = revenue > 0 ? Math.round((netProfit / revenue) * 1000) / 10 : 0;

  return {
    revenue,
    totalCogs,
    grossProfit,
    operationalExpenses,
    opnameLoss,
    netProfit,
    grossMarginPercent,
    netMarginPercent,
    transactionCount: periodTx.length,
  };
}

export function calculateUserPerformance(
  users: User[],
  transactions: Transaction[],
  cashEntries: CashEntry[],
  shifts: Shift[],
  mode: PeriodMode,
  periodKey: string,
): UserPerformanceRow[] {
  const map = new Map<string, UserPerformanceRow>();

  for (const u of users) {
    map.set(u.id, {
      userId: u.id,
      userName: u.name,
      userRole: u.role === 'admin' ? 'Admin Utama' : 'Kasir',
      receiptCount: 0,
      totalRevenue: 0,
      cashIn: 0,
      nonCashIn: 0,
      kasbonTotal: 0,
      shiftVariance: 0,
    });
  }

  const ensureRow = (id: string, name: string, role: string): UserPerformanceRow => {
    let row = map.get(id);
    if (!row) {
      row = {
        userId: id,
        userName: name,
        userRole: role === 'admin' ? 'Admin Utama' : 'Kasir',
        receiptCount: 0,
        totalRevenue: 0,
        cashIn: 0,
        nonCashIn: 0,
        kasbonTotal: 0,
        shiftVariance: 0,
      };
      map.set(id, row);
    }
    return row;
  };

  for (const tx of transactions) {
    if (!matchesPeriod(tx.createdAt, mode, periodKey)) continue;
    const row = ensureRow(tx.userId, tx.userName, tx.userRole);
    row.receiptCount += 1;
    row.totalRevenue += tx.total;
    if (tx.paymentMethod === 'kasbon') {
      const dp = Math.min(tx.total, Math.max(0, tx.amountPaid));
      row.cashIn += dp;
      row.kasbonTotal += Math.max(0, tx.total - dp);
    }
  }

  for (const e of cashEntries) {
    if (!matchesPeriod(e.createdAt, mode, periodKey)) continue;
    if (e.type !== 'in') continue;
    if (e.category === 'penjualan_tunai' || e.category === 'penjualan_nontunai' || e.category === 'pelunasan_kasbon') {
      const row = ensureRow(e.userId, e.userName, e.userRole);
      if (e.category !== 'pelunasan_kasbon') {
        if (e.fundSource === 'kas_laci') row.cashIn += e.amount;
        else row.nonCashIn += e.amount;
      } else {
        if (e.fundSource === 'kas_laci') row.cashIn += e.amount;
        else row.nonCashIn += e.amount;
      }
    }
  }

  for (const sh of shifts) {
    if (sh.status !== 'closed' || !sh.closedAt) continue;
    if (!matchesPeriod(sh.closedAt, mode, periodKey)) continue;
    const row = ensureRow(sh.userId, sh.userName, sh.userRole);
    row.shiftVariance += sh.cashDifference ?? 0;
  }

  return Array.from(map.values()).sort((a, b) => b.totalRevenue - a.totalRevenue);
}

export function buildYearlyChartData(
  transactions: Transaction[],
  cashEntries: CashEntry[],
  opnames: StockOpnameRecord[],
  yearKey: string,
): MonthlyChartPoint[] {
  return Array.from({ length: 12 }, (_, idx) => {
    const mKey = `${yearKey}-${String(idx + 1).padStart(2, '0')}`;
    const summary = calculateCashPeriodSummary(cashEntries, 'monthly', mKey, 0);
    const pnl = calculateProfitLoss(transactions, cashEntries, opnames, 'monthly', mKey);
    return {
      month: getMonthLabel(idx),
      monthIndex: idx,
      income: summary.totalIn,
      expense: summary.totalOut,
      net: summary.netCashFlow,
      revenue: pnl.revenue,
      profit: pnl.netProfit,
    };
  });
}

export interface ProductSalesRank {
  productId: string;
  name: string;
  qtySold: number;
  revenue: number;
  profit: number;
}

export function rankProductsBySales(
  transactions: Transaction[],
  mode: PeriodMode,
  periodKey: string,
): { topSelling: ProductSalesRank[]; slowMoving: ProductSalesRank[] } {
  const map = new Map<string, ProductSalesRank>();
  for (const tx of transactions) {
    if (!matchesPeriod(tx.createdAt, mode, periodKey)) continue;
    for (const item of tx.items) {
      const existing = map.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        qtySold: 0,
        revenue: 0,
        profit: 0,
      };
      existing.qtySold += item.qty;
      existing.revenue += item.subtotal;
      existing.profit += item.subtotal - item.costPrice * item.qty;
      map.set(item.productId, existing);
    }
  }
  const all = Array.from(map.values());
  const topSelling = [...all].sort((a, b) => b.qtySold - a.qtySold).slice(0, 6);
  const slowMoving = [...all].sort((a, b) => a.qtySold - b.qtySold).slice(0, 6);
  return { topSelling, slowMoving };
}

export function calculateShiftExpectedCash(
  shift: Shift,
  cashEntries: CashEntry[],
): number {
  const shiftEntries = cashEntries.filter(
    (e) => e.shiftId === shift.id && e.fundSource === 'kas_laci',
  );
  let delta = 0;
  for (const e of shiftEntries) {
    delta += e.type === 'in' ? e.amount : -e.amount;
  }
  return shift.openingCash + delta;
}

export function exportCashEntriesToCsv(entries: CashEntry[]): string {
  const header = ['Tanggal', 'Jenis', 'Kategori', 'Sumber Dana', 'Nominal', 'Keterangan', 'Petugas', 'Referensi'].join(',');
  const rows = entries.map((e) =>
    [
      escapeCsvCell(e.createdAt),
      e.type === 'in' ? 'Masuk' : 'Keluar',
      escapeCsvCell(e.category),
      e.fundSource === 'kas_laci' ? 'Kas Laci Tunai' : 'Bank / QRIS',
      e.amount,
      escapeCsvCell(e.description),
      escapeCsvCell(e.userName),
      escapeCsvCell(e.referenceId ?? ''),
    ].join(','),
  );
  return [header, ...rows].join('\n');
}

export interface SalesRecapSummary {
  receiptCount: number;
  totalItemsSold: number;
  totalOmzet: number;
  totalCash: number;
  totalNonCash: number;
  totalKasbon: number;
  totalProfit: number;
  avgReceipt: number;
  transactions: Transaction[];
}

export function calculateSalesRecap(
  transactions: Transaction[],
  mode: PeriodMode,
  periodKey: string,
  userFilter = 'all',
): SalesRecapSummary {
  const filtered = transactions
    .filter((t) => {
      if (!matchesPeriod(t.createdAt, mode, periodKey)) return false;
      if (userFilter !== 'all' && t.userId !== userFilter) return false;
      return true;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  let totalItemsSold = 0;
  let totalOmzet = 0;
  let totalCash = 0;
  let totalNonCash = 0;
  let totalKasbon = 0;
  let totalProfit = 0;

  for (const tx of filtered) {
    totalOmzet += tx.total;
    totalProfit += (tx.total - (tx.taxAmount || 0)) - (tx.totalCogs || 0);
    for (const it of tx.items) {
      totalItemsSold += it.qty;
    }
    if (tx.paymentMethod === 'tunai') {
      totalCash += tx.total;
    } else if (tx.paymentMethod === 'kasbon') {
      const dp = Math.min(tx.total, Math.max(0, tx.amountPaid));
      totalCash += dp;
      totalKasbon += Math.max(0, tx.total - dp);
    } else {
      totalNonCash += tx.total;
    }
  }

  return {
    receiptCount: filtered.length,
    totalItemsSold,
    totalOmzet,
    totalCash,
    totalNonCash,
    totalKasbon,
    totalProfit,
    avgReceipt: filtered.length > 0 ? Math.round(totalOmzet / filtered.length) : 0,
    transactions: filtered,
  };
}

export interface PurchaseRecapSummary {
  invoiceCount: number;
  recordCount: number;
  totalUnits: number;
  totalSpend: number;
  cashDrawerSpend: number;
  bankSpend: number;
  records: RestockRecord[];
}

export function calculatePurchaseRecap(
  restocks: RestockRecord[],
  mode: PeriodMode,
  periodKey: string,
  userFilter = 'all',
): PurchaseRecapSummary {
  const filtered = restocks
    .filter((r) => {
      if (!matchesPeriod(r.createdAt, mode, periodKey)) return false;
      if (userFilter !== 'all' && r.userId !== userFilter) return false;
      return true;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const invoiceSet = new Set<string>();
  let totalUnits = 0;
  let totalSpend = 0;
  let cashDrawerSpend = 0;
  let bankSpend = 0;

  for (const rec of filtered) {
    invoiceSet.add(rec.invoiceRef || rec.id);
    totalUnits += rec.qty;
    totalSpend += rec.totalCost;
    if (rec.fundSource === 'kas_laci') {
      cashDrawerSpend += rec.totalCost;
    } else {
      bankSpend += rec.totalCost;
    }
  }

  return {
    invoiceCount: invoiceSet.size,
    recordCount: filtered.length,
    totalUnits,
    totalSpend,
    cashDrawerSpend,
    bankSpend,
    records: filtered,
  };
}

export function exportSalesRecapCsv(transactions: Transaction[]): string {
  const header = ['Waktu', 'No Struk', 'Pelanggan', 'Kasir', 'Metode', 'Total Item', 'Diskon', 'PPN', 'Total Akhir'].join(',');
  const rows = transactions.map((t) => {
    const qty = t.items.reduce((s, i) => s + i.qty, 0);
    return [
      escapeCsvCell(t.createdAt),
      escapeCsvCell(t.invoiceNo),
      escapeCsvCell(t.customerName || 'Umum'),
      escapeCsvCell(t.userName),
      escapeCsvCell(t.paymentMethod.toUpperCase()),
      qty,
      t.itemDiscountsTotal + t.orderDiscountAmount,
      t.taxAmount,
      t.total,
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

export function exportPurchaseRecapCsv(records: RestockRecord[]): string {
  const header = ['Waktu', 'No Nota', 'Supplier', 'Nama Barang', 'Qty', 'Harga Beli', 'Total', 'Metode HPP', 'Sumber Dana', 'Petugas'].join(',');
  const rows = records.map((r) =>
    [
      escapeCsvCell(r.createdAt),
      escapeCsvCell(r.invoiceRef),
      escapeCsvCell(r.supplierName),
      escapeCsvCell(r.productName),
      r.qty,
      r.unitCost,
      r.totalCost,
      r.costMethod === 'average' ? 'Rata-Rata' : 'Terbaru',
      r.fundSource === 'kas_laci' ? 'Kas Laci Tunai' : 'Transfer / Bank',
      escapeCsvCell(r.userName),
    ].join(','),
  );
  return [header, ...rows].join('\n');
}
