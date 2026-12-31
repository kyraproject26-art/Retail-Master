import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Plus,
  Download,
  Printer,
  RotateCcw,
  X,
  TrendingUp,
  TrendingDown,
  ShoppingCart,
  Truck,
} from 'lucide-react';
import type {
  AuditLog,
  CashCategory,
  CashEntry,
  FundSource,
  RestockRecord,
  Shift,
  StockOpnameRecord,
  StoreSettings,
  Transaction,
  User,
} from '../types';
import {
  buildYearlyChartData,
  calculateCashPeriodSummary,
  calculateProfitLoss,
  calculatePurchaseRecap,
  calculateSalesRecap,
  calculateUserPerformance,
  rankProductsBySales,
  type PeriodMode,
} from '../lib/finance';
import {
  exportCashLedgerToExcel,
  exportPurchaseRecapToExcel,
  exportSalesRecapToExcel,
} from '../lib/excel';
import {
  formatDateTime,
  formatRupiah,
  getFullMonthLabel,
  toLocalDateKey,
  toLocalMonthKey,
  toLocalYearKey,
} from '../lib/format';
import { triggerBrowserPrint } from '../lib/hardware';

interface Props {
  currentUser: User;
  users: User[];
  transactions: Transaction[];
  restocks: RestockRecord[];
  cashEntries: CashEntry[];
  opnames: StockOpnameRecord[];
  shifts: Shift[];
  auditLogs: AuditLog[];
  settings: StoreSettings;
  onAddCashEntry: (payload: {
    type: 'in' | 'out';
    category: CashCategory;
    fundSource: FundSource;
    amount: number;
    description: string;
  }) => void;
  onReprintTransaction: (tx: Transaction) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type FinSubTab = 'cash' | 'sales' | 'purchases' | 'users' | 'pnl' | 'audit';

const CATEGORY_LABELS: Record<CashCategory, string> = {
  penjualan_tunai: 'Penjualan Tunai',
  penjualan_nontunai: 'Penjualan Non-Tunai',
  pelunasan_kasbon: 'Pelunasan Kasbon',
  pemasukan_lain: 'Pemasukan Lain',
  kulakan: 'Kulakan / Beli',
  retur: 'Retur Pelanggan',
  operasional_laci: 'Op. Laci Kasir',
  operasional_umum: 'Op. Umum',
};

const PERIOD_LABEL: Record<PeriodMode, string> = {
  daily: 'HARIAN',
  monthly: 'BULANAN',
  yearly: 'TAHUNAN',
};

export const FinanceScreen: React.FC<Props> = ({
  currentUser,
  users,
  transactions,
  restocks,
  cashEntries,
  opnames,
  shifts,
  auditLogs,
  settings,
  onAddCashEntry,
  onReprintTransaction,
  onToast,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const [subTab, setSubTab] = useState<FinSubTab>('cash');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('daily');

  const todayKey = toLocalDateKey(new Date());
  const thisMonthKey = toLocalMonthKey(new Date());
  const thisYearKey = toLocalYearKey(new Date());

  const [dateKey, setDateKey] = useState(todayKey);
  const [monthKey, setMonthKey] = useState(thisMonthKey);
  const [yearKey, setYearKey] = useState(thisYearKey);

  const [userFilter, setUserFilter] = useState('all');
  const [salesSearch, setSalesSearch] = useState('');
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [printReportActive, setPrintReportActive] = useState(false);

  // Manual cash entry modal
  const [showCashModal, setShowCashModal] = useState(false);
  const [entryType, setEntryType] = useState<'in' | 'out'>('out');
  const [entryCategory, setEntryCategory] = useState<CashCategory>('operasional_laci');
  const [entryFund, setEntryFund] = useState<FundSource>('kas_laci');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDesc, setEntryDesc] = useState('');

  const activePeriodKey =
    periodMode === 'daily' ? dateKey : periodMode === 'monthly' ? monthKey : yearKey;

  const activePeriodLabel =
    periodMode === 'daily'
      ? dateKey
      : periodMode === 'monthly'
        ? getFullMonthLabel(monthKey)
        : `Tahun ${yearKey}`;

  const baseOpeningTotal = settings.openingCashBalance + settings.openingBankBalance;

  const cashSummary = useMemo(
    () => calculateCashPeriodSummary(cashEntries, periodMode, activePeriodKey, baseOpeningTotal),
    [cashEntries, periodMode, activePeriodKey, baseOpeningTotal],
  );

  const salesRecap = useMemo(
    () => calculateSalesRecap(transactions, periodMode, activePeriodKey, userFilter),
    [transactions, periodMode, activePeriodKey, userFilter],
  );

  const purchaseRecap = useMemo(
    () => calculatePurchaseRecap(restocks, periodMode, activePeriodKey, userFilter),
    [restocks, periodMode, activePeriodKey, userFilter],
  );

  const pnl = useMemo(
    () => calculateProfitLoss(transactions, cashEntries, opnames, periodMode, activePeriodKey),
    [transactions, cashEntries, opnames, periodMode, activePeriodKey],
  );

  const userPerformance = useMemo(
    () => calculateUserPerformance(users, transactions, cashEntries, shifts, periodMode, activePeriodKey),
    [users, transactions, cashEntries, shifts, periodMode, activePeriodKey],
  );

  const yearlyChart = useMemo(
    () => buildYearlyChartData(transactions, cashEntries, opnames, yearKey),
    [transactions, cashEntries, opnames, yearKey],
  );

  const productRank = useMemo(
    () => rankProductsBySales(transactions, periodMode, activePeriodKey),
    [transactions, periodMode, activePeriodKey],
  );

  const visibleCashEntries = useMemo(() => {
    if (userFilter === 'all') return cashSummary.entries;
    return cashSummary.entries.filter((e) => e.userId === userFilter);
  }, [cashSummary.entries, userFilter]);

  const filteredSalesRows = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    if (!q) return salesRecap.transactions;
    return salesRecap.transactions.filter(
      (t) =>
        t.invoiceNo.toLowerCase().includes(q) ||
        (t.customerName || '').toLowerCase().includes(q) ||
        t.userName.toLowerCase().includes(q),
    );
  }, [salesRecap.transactions, salesSearch]);

  const filteredPurchaseRows = useMemo(() => {
    const q = purchaseSearch.trim().toLowerCase();
    if (!q) return purchaseRecap.records;
    return purchaseRecap.records.filter(
      (r) =>
        r.invoiceRef.toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        r.productName.toLowerCase().includes(q) ||
        r.userName.toLowerCase().includes(q),
    );
  }, [purchaseRecap.records, purchaseSearch]);

  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.max(0, Number(entryAmount) || 0);
    if (amt <= 0 || !entryDesc.trim()) return;
    onAddCashEntry({
      type: entryType,
      category: entryCategory,
      fundSource: entryFund,
      amount: amt,
      description: entryDesc.trim(),
    });
    setShowCashModal(false);
    setEntryAmount('');
    setEntryDesc('');
  };

  const handleExportCashExcel = () => {
    exportCashLedgerToExcel(visibleCashEntries, activePeriodKey);
    onToast('Buku kas berhasil diekspor ke Excel (.xlsx).', 'success');
  };

  const handleExportSalesExcel = () => {
    exportSalesRecapToExcel(filteredSalesRows, activePeriodKey);
    onToast('Rekap penjualan berhasil diekspor ke Excel (.xlsx).', 'success');
  };

  const handleExportPurchaseExcel = () => {
    exportPurchaseRecapToExcel(filteredPurchaseRows, activePeriodKey);
    onToast('Rekap pembelian berhasil diekspor ke Excel (.xlsx).', 'success');
  };

  const handlePrintRecap = () => {
    setPrintReportActive(true);
    window.setTimeout(() => {
      triggerBrowserPrint();
      window.setTimeout(() => setPrintReportActive(false), 300);
    }, 80);
  };

  const portalRoot = document.getElementById('print-portal');

  const tabs: Array<{ id: FinSubTab; label: string; accent?: 'teal' | 'indigo'; adminOnly?: boolean }> = [
    { id: 'cash', label: 'Buku Kas' },
    { id: 'sales', label: 'Rekap Penjualan', accent: 'teal' },
    { id: 'purchases', label: 'Rekap Pembelian', accent: 'indigo' },
    { id: 'users', label: 'Performa User', adminOnly: true },
    { id: 'pnl', label: 'Laba Rugi & Grafik', adminOnly: true },
    { id: 'audit', label: 'Log Audit', adminOnly: true },
  ];

  const availableTabs = tabs.filter((t) => !t.adminOnly || isAdmin);

  return (
    <div className="space-y-3">
      {/* Dynamic Thermal Recap Print Portal */}
      {printReportActive &&
        portalRoot &&
        createPortal(
          <div className="print-80mm font-mono text-[11px] text-black bg-white p-3">
            <div className="text-center border-b border-dashed border-black pb-2 mb-2">
              <p className="font-bold text-xs">{settings.storeName}</p>
              <p className="text-[10px]">
                {subTab === 'sales'
                  ? `REKAP PENJUALAN ${PERIOD_LABEL[periodMode]}`
                  : subTab === 'purchases'
                    ? `REKAP PEMBELIAN ${PERIOD_LABEL[periodMode]}`
                    : `REKAP TUTUP KAS ${PERIOD_LABEL[periodMode]}`}
              </p>
              <p className="text-[10px]">{activePeriodLabel}</p>
            </div>

            {subTab === 'sales' ? (
              <div className="space-y-1 border-b border-dashed border-black pb-2 mb-2 tabular-nums">
                <div className="flex justify-between"><span>Jml Struk</span><span>{salesRecap.receiptCount}</span></div>
                <div className="flex justify-between"><span>Unit Terjual</span><span>{salesRecap.totalItemsSold}</span></div>
                <div className="flex justify-between"><span>Tunai</span><span>{formatRupiah(salesRecap.totalCash)}</span></div>
                <div className="flex justify-between"><span>Non-Tunai</span><span>{formatRupiah(salesRecap.totalNonCash)}</span></div>
                <div className="flex justify-between"><span>Kasbon</span><span>{formatRupiah(salesRecap.totalKasbon)}</span></div>
                <div className="flex justify-between font-bold text-xs pt-1">
                  <span>TOTAL OMZET</span><span>{formatRupiah(salesRecap.totalOmzet)}</span>
                </div>
                {isAdmin && (
                  <div className="flex justify-between"><span>Laba Kotor</span><span>{formatRupiah(salesRecap.totalProfit)}</span></div>
                )}
              </div>
            ) : subTab === 'purchases' ? (
              <div className="space-y-1 border-b border-dashed border-black pb-2 mb-2 tabular-nums">
                <div className="flex justify-between"><span>Jml Nota</span><span>{purchaseRecap.invoiceCount}</span></div>
                <div className="flex justify-between"><span>Unit Dibeli</span><span>{purchaseRecap.totalUnits}</span></div>
                <div className="flex justify-between"><span>Kas Laci</span><span>{formatRupiah(purchaseRecap.cashDrawerSpend)}</span></div>
                <div className="flex justify-between"><span>Transfer/Bank</span><span>{formatRupiah(purchaseRecap.bankSpend)}</span></div>
                <div className="flex justify-between font-bold text-xs pt-1">
                  <span>TOTAL BELI</span><span>{formatRupiah(purchaseRecap.totalSpend)}</span>
                </div>
              </div>
            ) : (
              <div className="space-y-1 border-b border-dashed border-black pb-2 mb-2 tabular-nums">
                <div className="flex justify-between"><span>Saldo Awal</span><span>{formatRupiah(cashSummary.openingBalance)}</span></div>
                <div className="flex justify-between"><span>Masuk Tunai</span><span>{formatRupiah(cashSummary.totalInCash)}</span></div>
                <div className="flex justify-between"><span>Masuk Bank/QRIS</span><span>{formatRupiah(cashSummary.totalInNonCash)}</span></div>
                <div className="flex justify-between font-bold"><span>Total Masuk</span><span>{formatRupiah(cashSummary.totalIn)}</span></div>
                <div className="flex justify-between"><span>Keluar Kulakan</span><span>-{formatRupiah(cashSummary.totalOutRestock)}</span></div>
                <div className="flex justify-between"><span>Keluar Op.</span><span>-{formatRupiah(cashSummary.totalOutOperational)}</span></div>
                <div className="flex justify-between font-bold"><span>Arus Kas Bersih</span><span>{formatRupiah(cashSummary.netCashFlow)}</span></div>
                <div className="flex justify-between font-bold text-xs pt-1">
                  <span>SALDO AKHIR</span><span>{formatRupiah(cashSummary.closingBalance)}</span>
                </div>
              </div>
            )}
            <p className="text-center text-[10px]">Dicetak oleh {currentUser.name}</p>
          </div>,
          portalRoot,
        )}

      {/* Compact Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight truncate">
            Buku Kas &amp; Rekap Laporan
          </h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            Rekap terpisah arus kas, penjualan, dan pembelian harian, bulanan &amp; tahunan.
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handlePrintRecap}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak Rekap</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEntryType('out');
              setEntryCategory(isAdmin ? 'operasional_umum' : 'operasional_laci');
              setEntryFund('kas_laci');
              setShowCashModal(true);
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Kas Manual</span>
          </button>
        </div>
      </div>

      {/* Compact Single-Row Period Filter + Sub-Tabs Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2">
        <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md shrink-0">
          {([
            { id: 'daily', label: 'Harian' },
            { id: 'monthly', label: 'Bulanan' },
            { id: 'yearly', label: 'Tahunan' },
          ] as Array<{ id: PeriodMode; label: string }>).map((pm) => (
            <button
              key={pm.id}
              type="button"
              onClick={() => setPeriodMode(pm.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                periodMode === pm.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {pm.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {periodMode === 'daily' && (
            <input
              type="date"
              aria-label="Pilih tanggal laporan"
              value={dateKey}
              onChange={(e) => setDateKey(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-[11px]"
            />
          )}
          {periodMode === 'monthly' && (
            <input
              type="month"
              aria-label="Pilih bulan laporan"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-[11px]"
            />
          )}
          {periodMode === 'yearly' && (
            <select
              aria-label="Pilih tahun laporan"
              value={yearKey}
              onChange={(e) => setYearKey(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-[11px] font-mono"
            >
              {Array.from(new Set([String(Number(thisYearKey) - 2), String(Number(thisYearKey) - 1), thisYearKey])).map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          )}

          {isAdmin && (
            <select
              aria-label="Filter berdasarkan petugas"
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-[11px]"
            >
              <option value="all">Semua Petugas</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role === 'admin' ? 'Admin' : 'Kasir'})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Separated Report Menu Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {availableTabs.map((t) => {
          const active = subTab === t.id;
          const activeClass =
            t.accent === 'indigo'
              ? 'border-indigo-700 text-indigo-700 dark:border-indigo-400 dark:text-indigo-400'
              : 'border-teal-700 text-teal-700 dark:border-teal-400 dark:text-teal-400';
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                active
                  ? activeClass
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.id === 'sales' && <ShoppingCart className="w-3 h-3" />}
              {t.id === 'purchases' && <Truck className="w-3 h-3" />}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: BUKU KAS */}
      {subTab === 'cash' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Saldo Awal</p>
              <p className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums whitespace-nowrap mt-0.5">
                {formatRupiah(cashSummary.openingBalance)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Pemasukan</p>
              <p className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap mt-0.5">
                +{formatRupiah(cashSummary.totalIn)}
              </p>
              <p className="text-[10px] text-slate-500 font-mono tabular-nums whitespace-nowrap truncate">
                T {formatRupiah(cashSummary.totalInCash).replace('Rp ', '')} · NT {formatRupiah(cashSummary.totalInNonCash).replace('Rp ', '')}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Pengeluaran</p>
              <p className="font-mono font-bold text-sm text-red-600 dark:text-red-400 tabular-nums whitespace-nowrap mt-0.5">
                -{formatRupiah(cashSummary.totalOut)}
              </p>
              <p className="text-[10px] text-slate-500 font-mono tabular-nums whitespace-nowrap truncate">
                Beli {formatRupiah(cashSummary.totalOutRestock).replace('Rp ', '')} · Op {formatRupiah(cashSummary.totalOutOperational).replace('Rp ', '')}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Arus Kas Bersih</p>
              <p className={`font-mono font-bold text-sm tabular-nums whitespace-nowrap mt-0.5 ${cashSummary.netCashFlow < 0 ? 'text-red-600 dark:text-red-400' : 'text-teal-700 dark:text-teal-400'}`}>
                {formatRupiah(cashSummary.netCashFlow)}
              </p>
              <p className="text-[10px] text-slate-500 whitespace-nowrap truncate">{activePeriodLabel}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 col-span-2 sm:col-span-1">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Saldo Akhir</p>
              <p className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums whitespace-nowrap mt-0.5">
                {formatRupiah(cashSummary.closingBalance)}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h2 className="font-display font-semibold text-xs text-slate-900 dark:text-white truncate">
                Jurnal Arus Kas — {activePeriodLabel} ({visibleCashEntries.length})
              </h2>
              <button
                type="button"
                onClick={handleExportCashExcel}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-600/50 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-950/70 whitespace-nowrap shrink-0"
              >
                <Download className="w-3 h-3" />
                <span>Excel</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[10px] text-slate-500 bg-slate-50 dark:bg-slate-950/40 whitespace-nowrap">
                    <th className="py-1.5 px-3">Waktu</th>
                    <th className="py-1.5 px-2.5">Kategori</th>
                    <th className="py-1.5 px-2.5">Keterangan</th>
                    <th className="py-1.5 px-2.5">Sumber Dana</th>
                    <th className="py-1.5 px-2.5">Petugas</th>
                    <th className="py-1.5 px-3 text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleCashEntries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                        Belum ada arus kas pada periode {activePeriodLabel}.
                      </td>
                    </tr>
                  ) : (
                    visibleCashEntries.map((e) => (
                      <tr key={e.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 whitespace-nowrap">
                        <td className="py-1.5 px-3 text-slate-500 font-mono">{formatDateTime(e.createdAt)}</td>
                        <td className="py-1.5 px-2.5 font-medium text-slate-900 dark:text-slate-100">{CATEGORY_LABELS[e.category]}</td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300 max-w-[260px] truncate" title={e.description}>{e.description}</td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">{e.fundSource === 'kas_laci' ? 'Kas Laci' : 'Bank/QRIS'}</td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">{e.userName}</td>
                        <td className={`py-1.5 px-3 text-right font-mono font-semibold tabular-nums ${e.type === 'in' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                          {e.type === 'in' ? '+' : '-'}{formatRupiah(e.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: REKAP PENJUALAN (HARIAN / BULANAN / TAHUNAN) */}
      {subTab === 'sales' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            <div className="rounded-lg border border-teal-200/80 dark:border-teal-900 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Total Omzet ({PERIOD_LABEL[periodMode]})</p>
              <p className="font-mono font-bold text-sm text-teal-700 dark:text-teal-400 tabular-nums whitespace-nowrap mt-0.5">
                {formatRupiah(salesRecap.totalOmzet)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Struk &amp; Unit Terjual</p>
              <p className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums whitespace-nowrap mt-0.5">
                {salesRecap.receiptCount} struk · {salesRecap.totalItemsSold} unit
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Penjualan Tunai</p>
              <p className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap mt-0.5">
                {formatRupiah(salesRecap.totalCash)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Non-Tunai / QRIS</p>
              <p className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums whitespace-nowrap mt-0.5">
                {formatRupiah(salesRecap.totalNonCash)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 col-span-2 sm:col-span-1">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {isAdmin ? 'Laba Kotor' : 'Piutang Kasbon'}
              </p>
              <p className="font-mono font-bold text-sm text-amber-700 dark:text-amber-400 tabular-nums whitespace-nowrap mt-0.5">
                {formatRupiah(isAdmin ? salesRecap.totalProfit : salesRecap.totalKasbon)}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="font-display font-semibold text-xs text-slate-900 dark:text-white whitespace-nowrap">
                  Rekap Penjualan {PERIOD_LABEL[periodMode]} — {activePeriodLabel}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={salesSearch}
                  onChange={(e) => setSalesSearch(e.target.value)}
                  placeholder="Cari struk / pelanggan..."
                  className="w-52 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                />
                <button
                  type="button"
                  onClick={handleExportSalesExcel}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-600/50 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-950/70 whitespace-nowrap"
                >
                  <Download className="w-3 h-3" />
                  <span>Excel</span>
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[10px] text-slate-500 bg-slate-50 dark:bg-slate-950/40 whitespace-nowrap">
                    <th className="py-1.5 px-3">Waktu</th>
                    <th className="py-1.5 px-2.5">No. Struk</th>
                    <th className="py-1.5 px-2.5">Pelanggan</th>
                    <th className="py-1.5 px-2.5">Kasir</th>
                    <th className="py-1.5 px-2.5">Metode</th>
                    <th className="py-1.5 px-2.5 text-right">Item</th>
                    <th className="py-1.5 px-2.5 text-right">Total</th>
                    <th className="py-1.5 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSalesRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                        Belum ada penjualan pada periode {activePeriodLabel}.
                      </td>
                    </tr>
                  ) : (
                    filteredSalesRows.map((tx) => {
                      const qty = tx.items.reduce((s, i) => s + i.qty, 0);
                      return (
                        <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 whitespace-nowrap">
                          <td className="py-1.5 px-3 font-mono text-slate-500">{formatDateTime(tx.createdAt)}</td>
                          <td className="py-1.5 px-2.5 font-mono font-semibold text-teal-800 dark:text-teal-300">{tx.invoiceNo}</td>
                          <td className="py-1.5 px-2.5 text-slate-700 dark:text-slate-300 truncate max-w-[140px]">{tx.customerName || 'Umum'}</td>
                          <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">{tx.userName}</td>
                          <td className="py-1.5 px-2.5 uppercase font-medium text-slate-700 dark:text-slate-200">{tx.paymentMethod}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{qty}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatRupiah(tx.total)}
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => onReprintTransaction(tx)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <RotateCcw className="w-2.5 h-2.5" />
                              <span>Cetak</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: REKAP PEMBELIAN / KULAKAN (HARIAN / BULANAN / TAHUNAN) */}
      {subTab === 'purchases' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-lg border border-indigo-200/80 dark:border-indigo-900 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Total Belanja ({PERIOD_LABEL[periodMode]})</p>
              <p className="font-mono font-bold text-sm text-indigo-700 dark:text-indigo-400 tabular-nums whitespace-nowrap mt-0.5">
                {formatRupiah(purchaseRecap.totalSpend)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Nota &amp; Unit Masuk</p>
              <p className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums whitespace-nowrap mt-0.5">
                {purchaseRecap.invoiceCount} nota · {purchaseRecap.totalUnits} unit
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Sumber Kas Laci</p>
              <p className="font-mono font-bold text-sm text-red-600 dark:text-red-400 tabular-nums whitespace-nowrap mt-0.5">
                {formatRupiah(purchaseRecap.cashDrawerSpend)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Sumber Transfer / Bank</p>
              <p className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums whitespace-nowrap mt-0.5">
                {formatRupiah(purchaseRecap.bankSpend)}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display font-semibold text-xs text-slate-900 dark:text-white whitespace-nowrap">
                Rekap Pembelian {PERIOD_LABEL[periodMode]} — {activePeriodLabel}
              </h2>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={purchaseSearch}
                  onChange={(e) => setPurchaseSearch(e.target.value)}
                  placeholder="Cari nota / supplier..."
                  className="w-52 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                />
                <button
                  type="button"
                  onClick={handleExportPurchaseExcel}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-600/50 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-950/70 whitespace-nowrap"
                >
                  <Download className="w-3 h-3" />
                  <span>Excel</span>
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse min-w-[740px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[10px] text-slate-500 bg-slate-50 dark:bg-slate-950/40 whitespace-nowrap">
                    <th className="py-1.5 px-3">Waktu</th>
                    <th className="py-1.5 px-2.5">No. Nota</th>
                    <th className="py-1.5 px-2.5">Supplier</th>
                    <th className="py-1.5 px-2.5">Barang</th>
                    <th className="py-1.5 px-2.5 text-right">Qty</th>
                    <th className="py-1.5 px-2.5 text-right">Hrg Beli</th>
                    <th className="py-1.5 px-2.5 text-right">Total</th>
                    <th className="py-1.5 px-2.5">Dana</th>
                    <th className="py-1.5 px-3">Petugas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredPurchaseRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-xs text-slate-500">
                        Belum ada pembelian / kulakan pada periode {activePeriodLabel}.
                      </td>
                    </tr>
                  ) : (
                    filteredPurchaseRows.map((rec) => (
                      <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 whitespace-nowrap">
                        <td className="py-1.5 px-3 font-mono text-slate-500">{formatDateTime(rec.createdAt)}</td>
                        <td className="py-1.5 px-2.5 font-mono font-semibold text-indigo-700 dark:text-indigo-300">{rec.invoiceRef}</td>
                        <td className="py-1.5 px-2.5 text-slate-700 dark:text-slate-200 max-w-[140px] truncate" title={rec.supplierName}>{rec.supplierName}</td>
                        <td className="py-1.5 px-2.5 font-medium text-slate-900 dark:text-white max-w-[170px] truncate" title={rec.productName}>{rec.productName}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{rec.qty}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{formatRupiah(rec.unitCost)}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
                          {formatRupiah(rec.totalCost)}
                        </td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">{rec.fundSource === 'kas_laci' ? 'Kas Laci' : 'Bank'}</td>
                        <td className="py-1.5 px-3 text-slate-600 dark:text-slate-300">{rec.userName}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PERFORMA USER */}
      {subTab === 'users' && isAdmin && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display font-semibold text-xs text-slate-900 dark:text-white">
              Performa Per Akun User — {activePeriodLabel}
            </h2>
          </div>
          <table className="w-full text-[11px] border-collapse min-w-[660px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[10px] text-slate-500 bg-slate-50 dark:bg-slate-950/40 whitespace-nowrap">
                <th className="py-1.5 px-3">Petugas</th>
                <th className="py-1.5 px-2.5">Role</th>
                <th className="py-1.5 px-2.5 text-right">Struk</th>
                <th className="py-1.5 px-2.5 text-right">Omzet</th>
                <th className="py-1.5 px-2.5 text-right">Tunai</th>
                <th className="py-1.5 px-2.5 text-right">Non-Tunai</th>
                <th className="py-1.5 px-2.5 text-right">Kasbon</th>
                <th className="py-1.5 px-3 text-right">Selisih Shift</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 whitespace-nowrap">
              {userPerformance.map((row) => (
                <tr key={row.userId}>
                  <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">{row.userName}</td>
                  <td className="py-2 px-2.5 text-slate-500">{row.userRole}</td>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums">{row.receiptCount}</td>
                  <td className="py-2 px-2.5 text-right font-mono font-semibold tabular-nums">{formatRupiah(row.totalRevenue)}</td>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatRupiah(row.cashIn)}</td>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400">{formatRupiah(row.nonCashIn)}</td>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatRupiah(row.kasbonTotal)}</td>
                  <td className={`py-2 px-3 text-right font-mono font-semibold tabular-nums ${row.shiftVariance < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-300'}`}>
                    {formatRupiah(row.shiftVariance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 5: LABA RUGI & GRAFIK */}
      {subTab === 'pnl' && isAdmin && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2">
              <h2 className="font-display font-semibold text-xs text-slate-900 dark:text-white">
                Laba Rugi — {activePeriodLabel}
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="py-1.5 flex justify-between gap-2 whitespace-nowrap">
                  <span className="text-slate-600 dark:text-slate-400">Omzet ({pnl.transactionCount} struk)</span>
                  <span className="font-mono font-semibold tabular-nums">{formatRupiah(pnl.revenue)}</span>
                </div>
                <div className="py-1.5 flex justify-between gap-2 whitespace-nowrap">
                  <span className="text-slate-600 dark:text-slate-400">HPP Barang Terjual</span>
                  <span className="font-mono tabular-nums text-red-600 dark:text-red-400">-{formatRupiah(pnl.totalCogs)}</span>
                </div>
                <div className="py-1.5 flex justify-between gap-2 font-semibold whitespace-nowrap">
                  <span>Laba Kotor ({pnl.grossMarginPercent}%)</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatRupiah(pnl.grossProfit)}</span>
                </div>
                <div className="py-1.5 flex justify-between gap-2 whitespace-nowrap">
                  <span className="text-slate-600 dark:text-slate-400">Biaya Operasional &amp; Retur</span>
                  <span className="font-mono tabular-nums text-red-600 dark:text-red-400">-{formatRupiah(pnl.operationalExpenses)}</span>
                </div>
                <div className="py-1.5 flex justify-between gap-2 whitespace-nowrap">
                  <span className="text-slate-600 dark:text-slate-400">Selisih Stock Opname</span>
                  <span className={`font-mono tabular-nums ${pnl.opnameLoss > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {pnl.opnameLoss > 0 ? `-${formatRupiah(pnl.opnameLoss)}` : `+${formatRupiah(Math.abs(pnl.opnameLoss))}`}
                  </span>
                </div>
                <div className="pt-2 flex justify-between items-baseline whitespace-nowrap">
                  <span className="font-display font-bold text-xs">Laba Bersih ({pnl.netMarginPercent}%)</span>
                  <span className={`font-mono font-bold text-base tabular-nums ${pnl.netProfit < 0 ? 'text-red-600 dark:text-red-400' : 'text-teal-700 dark:text-teal-400'}`}>
                    {formatRupiah(pnl.netProfit)}
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
              <h2 className="font-display font-semibold text-xs text-slate-900 dark:text-white mb-2">
                Grafik Arus Kas Bulanan ({yearKey})
              </h2>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={yearlyChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                    <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <Tooltip formatter={(value) => formatRupiah(Number(value ?? 0))} />
                    <Bar dataKey="income" name="Pemasukan" fill="#0F766E" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="expense" name="Pengeluaran" fill="#DC2626" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
              <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-white flex items-center gap-1.5 mb-2">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                Produk Terlaris
              </h3>
              {productRank.topSelling.length === 0 ? (
                <p className="text-[11px] text-slate-500">Belum ada penjualan pada periode ini.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                  {productRank.topSelling.map((p) => (
                    <div key={p.productId} className="py-1.5 flex justify-between gap-2 whitespace-nowrap">
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">{p.name}</span>
                      <span className="font-mono tabular-nums shrink-0 text-emerald-700 dark:text-emerald-400">
                        {p.qtySold} unit · {formatRupiah(p.revenue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
              <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-white flex items-center gap-1.5 mb-2">
                <TrendingDown className="w-3.5 h-3.5 text-amber-600" />
                Produk Kurang Laku
              </h3>
              {productRank.slowMoving.length === 0 ? (
                <p className="text-[11px] text-slate-500">Belum ada penjualan pada periode ini.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                  {productRank.slowMoving.map((p) => (
                    <div key={p.productId} className="py-1.5 flex justify-between gap-2 whitespace-nowrap">
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">{p.name}</span>
                      <span className="font-mono tabular-nums shrink-0 text-amber-700 dark:text-amber-400">
                        {p.qtySold} unit · {formatRupiah(p.revenue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: LOG AUDIT */}
      {subTab === 'audit' && isAdmin && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display font-semibold text-xs text-slate-900 dark:text-white">
              Log Audit Aktivitas ({auditLogs.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[10px] text-slate-500 bg-slate-50 dark:bg-slate-950/40 whitespace-nowrap">
                  <th className="py-1.5 px-3">Waktu</th>
                  <th className="py-1.5 px-2.5">Modul / Aksi</th>
                  <th className="py-1.5 px-2.5">Detail</th>
                  <th className="py-1.5 px-3">Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 whitespace-nowrap">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-500">Belum ada log audit.</td>
                  </tr>
                ) : (
                  [...auditLogs]
                    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                    .map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-1.5 px-3 font-mono text-slate-500">{formatDateTime(log.createdAt)}</td>
                        <td className="py-1.5 px-2.5 font-medium text-slate-900 dark:text-slate-100">{log.module} · {log.action}</td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300 max-w-[340px] truncate" title={log.details}>{log.details}</td>
                        <td className="py-1.5 px-3 text-slate-600 dark:text-slate-300">{log.userName}</td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manual Cash Entry Modal */}
      {showCashModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleAddEntry} className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-sm">Catat Arus Kas Manual</h3>
              <button type="button" onClick={() => setShowCashModal(false)} aria-label="Tutup modal kas manual">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setEntryType('in');
                  setEntryCategory('pemasukan_lain');
                }}
                className={`py-1.5 rounded-lg text-xs font-semibold border ${
                  entryType === 'in'
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                Pemasukan Lain
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryType('out');
                  setEntryCategory('operasional_laci');
                }}
                className={`py-1.5 rounded-lg text-xs font-semibold border ${
                  entryType === 'out'
                    ? 'bg-red-600 border-red-600 text-white'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                Pengeluaran / Biaya
              </button>
            </div>
            <div>
              <label htmlFor="ce-cat" className="block text-[11px] font-medium mb-1">Kategori</label>
              <select
                id="ce-cat"
                value={entryCategory}
                onChange={(e) => setEntryCategory(e.target.value as CashCategory)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                {entryType === 'in' ? (
                  <option value="pemasukan_lain">Pemasukan Lain-lain</option>
                ) : (
                  <>
                    <option value="operasional_laci">Operasional Laci Kasir (Plastik, Galon, dll)</option>
                    <option value="operasional_umum">Operasional Umum (Listrik, Gaji, Sewa)</option>
                    <option value="retur">Retur / Pengembalian Uang Pelanggan</option>
                  </>
                )}
              </select>
            </div>
            <div>
              <label htmlFor="ce-fund" className="block text-[11px] font-medium mb-1">Sumber Dana</label>
              <select
                id="ce-fund"
                value={entryFund}
                onChange={(e) => setEntryFund(e.target.value as FundSource)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                <option value="kas_laci">Kas Laci Tunai</option>
                <option value="bank_qris">Rekening Bank / QRIS</option>
              </select>
            </div>
            <div>
              <label htmlFor="ce-amt" className="block text-[11px] font-medium mb-1">Nominal (Rp)</label>
              <input id="ce-amt" type="number" min={1} required value={entryAmount} onChange={(e) => setEntryAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono tabular-nums" />
            </div>
            <div>
              <label htmlFor="ce-desc" className="block text-[11px] font-medium mb-1">Keterangan *</label>
              <input id="ce-desc" required value={entryDesc} onChange={(e) => setEntryDesc(e.target.value)} placeholder="mis. Beli plastik & galon" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs" />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowCashModal(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs">Batal</button>
              <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold">Simpan Catatan</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
