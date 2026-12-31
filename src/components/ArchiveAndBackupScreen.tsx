import React, { useMemo, useState } from 'react';
import {
  Archive,
  Cloud,
  CheckCircle2,
  Download,
  HardDrive,
  RotateCcw,
  Trash2,
  AlertTriangle,
  Eye,
  X,
  DatabaseBackup,
} from 'lucide-react';
import type {
  AuditLog,
  CashEntry,
  KasbonPayment,
  RestockRecord,
  RotatingBackupRecord,
  Shift,
  StockOpnameRecord,
  StoreSettings,
  Transaction,
  YearlyArchive,
} from '../types';
import {
  MAX_BACKUP_SLOTS,
  computeYearlyArchivePreview,
  estimateJsonBytes,
  extractAvailableYears,
  formatByteSize,
  selectBackupSlotToOverwrite,
} from '../lib/archive';
import { downloadTextFile, formatDateTime, formatRupiah } from '../lib/format';

interface Props {
  adminName: string;
  settings: StoreSettings;
  transactions: Transaction[];
  restocks: RestockRecord[];
  cashEntries: CashEntry[];
  kasbonPayments: KasbonPayment[];
  opnames: StockOpnameRecord[];
  shifts: Shift[];
  auditLogs: AuditLog[];
  yearlyArchives: YearlyArchive[];
  rotatingBackups: RotatingBackupRecord[];
  productCount: number;
  customerCount: number;
  cloudStatus: 'idle' | 'connecting' | 'live' | 'error';
  onArchiveYear: (year: number, saveBackupFirst: boolean) => Promise<void>;
  onDeleteArchive: (archiveId: string) => Promise<void>;
  onCreateRotatingBackup: (reason: 'manual' | 'pre_archive', archivedYear?: number) => Promise<void>;
  onRestoreRotatingBackup: (slot: RotatingBackupRecord) => Promise<void>;
  onDeleteRotatingBackup: (slotId: string) => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const ArchiveAndBackupScreen: React.FC<Props> = ({
  adminName,
  settings,
  transactions,
  restocks,
  cashEntries,
  kasbonPayments,
  opnames,
  shifts,
  auditLogs,
  yearlyArchives,
  rotatingBackups,
  productCount,
  customerCount,
  cloudStatus,
  onArchiveYear,
  onDeleteArchive,
  onCreateRotatingBackup,
  onRestoreRotatingBackup,
  onDeleteRotatingBackup,
  onToast,
}) => {
  const dataset = useMemo(
    () => ({
      transactions,
      restocks,
      cashEntries,
      kasbonPayments,
      opnames,
      shifts,
      auditLogs,
      settings,
    }),
    [transactions, restocks, cashEntries, kasbonPayments, opnames, shifts, auditLogs, settings],
  );

  const availableYears = useMemo(() => extractAvailableYears(dataset), [dataset]);
  const currentYear = new Date().getFullYear();

  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const older = availableYears.find((y) => y < currentYear);
    return older ?? availableYears[0] ?? currentYear;
  });
  const [saveBackupBeforeArchive, setSaveBackupBeforeArchive] = useState(true);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [detailArchive, setDetailArchive] = useState<YearlyArchive | null>(null);
  const [deleteArchiveTarget, setDeleteArchiveTarget] = useState<YearlyArchive | null>(null);
  const [restoreBackupTarget, setRestoreBackupTarget] = useState<RotatingBackupRecord | null>(null);
  const [deleteBackupTarget, setDeleteBackupTarget] = useState<RotatingBackupRecord | null>(null);
  const [creatingBackup, setCreatingBackup] = useState(false);

  const activeBytes = useMemo(() => estimateJsonBytes(dataset), [dataset]);
  const totalActiveRecords =
    transactions.length +
    restocks.length +
    cashEntries.length +
    kasbonPayments.length +
    opnames.length +
    shifts.length +
    auditLogs.length;

  const preview = useMemo(
    () => computeYearlyArchivePreview(selectedYear, adminName, dataset),
    [selectedYear, adminName, dataset],
  );

  const nextOverwriteSlot = useMemo(
    () => selectBackupSlotToOverwrite(rotatingBackups, MAX_BACKUP_SLOTS),
    [rotatingBackups],
  );

  const slots: Array<{ slotNumber: 1 | 2 | 3; record?: RotatingBackupRecord }> = [1, 2, 3].map((n) => ({
    slotNumber: n as 1 | 2 | 3,
    record: rotatingBackups.find((b) => b.slotNumber === n),
  }));

  const newestCreatedAt = useMemo(() => {
    if (rotatingBackups.length === 0) return null;
    return rotatingBackups.reduce((max, b) => (b.createdAt > max ? b.createdAt : max), '');
  }, [rotatingBackups]);

  const handleConfirmArchive = async () => {
    setArchiving(true);
    try {
      await onArchiveYear(selectedYear, saveBackupBeforeArchive);
      setConfirmArchiveOpen(false);
    } finally {
      setArchiving(false);
    }
  };

  const handleDownloadArchiveSummary = (arch: YearlyArchive) => {
    downloadTextFile(
      `arsip-tahunan-${arch.year}.json`,
      JSON.stringify({ app: 'Retail Master', type: 'yearly_archive', archive: arch }, null, 2),
      'application/json',
    );
    onToast(`Ringkasan arsip tahun ${arch.year} berhasil diunduh.`, 'success');
  };

  const handleDownloadBackupSlot = (slot: RotatingBackupRecord) => {
    if (!slot.jsonPayload) {
      onToast('Isi file backup hanya tersedia di perangkat pembuat backup.', 'info');
      return;
    }
    downloadTextFile(
      `retail-master-slot${slot.slotNumber}-${slot.createdAt.slice(0, 10)}.json`,
      slot.jsonPayload,
      'application/json',
    );
    onToast(`Backup Slot ${slot.slotNumber} berhasil diunduh.`, 'success');
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Archive className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <span>Arsip Tahunan &amp; Backup Berputar</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Ringkas dan arsipkan data transaksi tahunan langsung ke database agar aplikasi tetap cepat &amp; hemat penyimpanan bertahun-tahun.
          </p>
        </div>
        <div
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
            cloudStatus === 'live'
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
          }`}
        >
          {cloudStatus === 'live' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Cloud className="w-3.5 h-3.5" />}
          <span>{cloudStatus === 'live' ? 'Tersinkron Cloud Live' : 'Mode Lokal (Sync saat Cloud aktif)'}</span>
        </div>
      </div>

      {/* Compact Storage Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Data Aktif Berjalan</p>
          <p className="font-display text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {totalActiveRecords.toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Estimasi {formatByteSize(activeBytes)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Master Data Tetap Aman</p>
          <p className="font-display text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {productCount} / {customerCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Produk / Pelanggan &amp; Kasbon
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Tahun Diarsipkan</p>
          <p className="font-display text-xl font-bold text-teal-700 dark:text-teal-400 tabular-nums mt-1">
            {yearlyArchives.length}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Ringkasan ringkas permanen
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Slot Backup Terpakai</p>
          <p className="font-display text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {rotatingBackups.length} / {MAX_BACKUP_SLOTS}
          </p>
          <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
            Otomatis timpa terlama
          </p>
        </div>
      </div>

      {/* Yearly Archive Action Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>Arsipkan Data Tahunan</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Rekap tahunan disimpan ringkas di database lokal &amp; cloud; saldo kas bersih diteruskan otomatis ke saldo awal periode berikutnya.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="archive-year-select" className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Pilih Tahun:
            </label>
            <select
              id="archive-year-select"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono font-semibold"
            >
              {(availableYears.length > 0 ? availableYears : [currentYear]).map((y) => (
                <option key={y} value={y}>
                  {y} {y === currentYear ? '(Tahun Berjalan)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Live Preview Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-4 text-xs">
          <div>
            <p className="text-slate-500 dark:text-slate-400">Record Dipadatkan</p>
            <p className="font-mono font-bold text-slate-900 dark:text-white text-sm mt-0.5 tabular-nums">
              {preview.totalRecords} baris
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {preview.summary.txCount} jual · {preview.summary.restockCount} beli · {preview.summary.cashEntryCount} kas
            </p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-slate-400">Total Omzet {selectedYear}</p>
            <p className="font-mono font-bold text-slate-900 dark:text-white text-sm mt-0.5 tabular-nums">
              {formatRupiah(preview.summary.totalOmzet)}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Laba Kotor {formatRupiah(preview.summary.grossProfit)}
            </p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-slate-400">Laba Bersih Estimasi</p>
            <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400 text-sm mt-0.5 tabular-nums">
              {formatRupiah(preview.summary.netProfit)}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Beban Ops. {formatRupiah(preview.summary.totalOperationalExpense)}
            </p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-slate-400">Estimasi Hemat Ruang</p>
            <p className="font-mono font-bold text-teal-700 dark:text-teal-400 text-sm mt-0.5 tabular-nums">
              {formatByteSize(preview.summary.bytesSaved)}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Saldo Kas +{formatRupiah(preview.summary.cashDeltaDrawer)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={saveBackupBeforeArchive}
              onChange={(e) => setSaveBackupBeforeArchive(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>
              Simpan cadangan ke <strong>Slot {nextOverwriteSlot}</strong> (maks. 3 slot berputar) sebelum mengarsipkan
            </span>
          </label>
          <button
            type="button"
            disabled={preview.totalRecords === 0 || archiving}
            onClick={() => setConfirmArchiveOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
          >
            <Archive className="w-4 h-4" />
            <span>Arsipkan Tahun {selectedYear}</span>
          </button>
        </div>

        {selectedYear === currentYear && preview.totalRecords > 0 && (
          <p className="text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Perhatian: Tahun {currentYear} adalah tahun berjalan. Mengarsipkan akan meringkas &amp; memindahkan transaksi tahun ini ke daftar arsip.
            </span>
          </p>
        )}
      </div>

      {/* Stored Yearly Archives Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Daftar Arsip Tahunan ({yearlyArchives.length})
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Data ringkas permanen — tetap tersimpan hemat memori
          </span>
        </div>
        {yearlyArchives.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada arsip tahunan yang dibuat. Pilih tahun di atas lalu klik <strong>Arsipkan Tahun</strong> saat tutup buku.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Tahun</th>
                  <th className="px-4 py-2.5 font-semibold">Ringkasan Record</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Omzet</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Laba Bersih</th>
                  <th className="px-4 py-2.5 font-semibold">Sinkron</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {yearlyArchives.map((arch) => (
                  <tr key={arch.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                      {arch.year}
                      <span className="block text-[10px] font-sans font-normal text-slate-400">
                        {formatDateTime(arch.archivedAt)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 tabular-nums">
                      {arch.txCount} jual · {arch.restockCount} beli · {arch.cashEntryCount} kas
                      <span className="block text-[10px] text-teal-700 dark:text-teal-400">
                        Hemat {formatByteSize(arch.bytesSaved)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      {formatRupiah(arch.totalOmzet)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatRupiah(arch.netProfit)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          arch.syncStatus === 'synced'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {arch.syncStatus === 'synced' ? 'Cloud Live' : 'Lokal'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailArchive(arch)}
                          title="Lihat detail ringkasan"
                          className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadArchiveSummary(arch)}
                          title="Unduh ringkasan JSON"
                          className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-teal-700 dark:text-teal-400"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteArchiveTarget(arch)}
                          title="Hapus arsip tahunan"
                          className="p-1.5 rounded-md border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Strict Max-3 Rotating Backups */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
              <DatabaseBackup className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>File Backup Berputar (Maksimal 3 Slot)</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Sistem tidak pernah menumpuk file backup. Backup ke-4 dan seterusnya otomatis menimpa slot paling lama ({rotatingBackups.length === MAX_BACKUP_SLOTS ? `berikutnya menimpa Slot ${nextOverwriteSlot}` : `berikutnya mengisi Slot ${nextOverwriteSlot}`}).
            </p>
          </div>
          <button
            type="button"
            disabled={creatingBackup}
            onClick={async () => {
              setCreatingBackup(true);
              try {
                await onCreateRotatingBackup('manual');
              } finally {
                setCreatingBackup(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
          >
            <DatabaseBackup className="w-3.5 h-3.5" />
            <span>
              {creatingBackup
                ? 'Menyimpan...'
                : rotatingBackups.length === MAX_BACKUP_SLOTS
                  ? `Backup Baru (Timpa Slot ${nextOverwriteSlot})`
                  : `Buat Backup (Slot ${nextOverwriteSlot})`}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {slots.map(({ slotNumber, record }) => {
            const isNext = slotNumber === nextOverwriteSlot;
            const isNewest = record && newestCreatedAt === record.createdAt;
            return (
              <div
                key={slotNumber}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                  record
                    ? isNext && rotatingBackups.length === MAX_BACKUP_SLOTS
                      ? 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50'
                    : 'border-dashed border-slate-300 dark:border-slate-700 bg-transparent'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                      SLOT {slotNumber}
                    </span>
                    {!record ? (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">
                        Kosong
                      </span>
                    ) : isNext && rotatingBackups.length === MAX_BACKUP_SLOTS ? (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200">
                        Terlama · Timpa Next
                      </span>
                    ) : isNewest ? (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                        Terbaru
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        Tersimpan
                      </span>
                    )}
                  </div>

                  {record ? (
                    <>
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {record.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatDateTime(record.createdAt)} · {record.createdBy}
                      </p>
                      <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatByteSize(record.sizeBytes)} · {record.productCount} prd · {record.txCount} trx
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-slate-400 dark:text-slate-500 py-3">
                      Slot siap digunakan untuk backup manual atau pra-arsip.
                    </p>
                  )}
                </div>

                {record && (
                  <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200/80 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => handleDownloadBackupSlot(record)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-white dark:hover:bg-slate-800"
                    >
                      <Download className="w-3 h-3" />
                      <span>Unduh</span>
                    </button>
                    <button
                      type="button"
                      disabled={!record.jsonPayload}
                      onClick={() => setRestoreBackupTarget(record)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-teal-600/50 text-teal-800 dark:text-teal-300 text-[11px] font-semibold hover:bg-teal-50 dark:hover:bg-teal-950/40 disabled:opacity-40"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Pulihkan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteBackupTarget(record)}
                      title="Hapus slot backup"
                      className="p-1.5 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Confirm Archive Modal */}
      {confirmArchiveOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Konfirmasi Arsip Tahun {selectedYear}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmArchiveOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Sebanyak <strong>{preview.totalRecords} data</strong> tahun {selectedYear} akan diringkas menjadi 1 arsip permanen ({formatByteSize(preview.summary.bytesSaved)} dihemat), saldo kas bersih akan diteruskan ke saldo awal berjalan, dan master produk/pelanggan/kasbon tetap utuh.
              {saveBackupBeforeArchive ? ` Backup otomatis akan disimpan ke Slot ${nextOverwriteSlot}.` : ''}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmArchiveOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={archiving}
                onClick={handleConfirmArchive}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {archiving ? 'Mengarsipkan...' : `Ya, Arsipkan ${selectedYear}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive Detail Modal */}
      {detailArchive && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                  Detail Arsip Tahunan {detailArchive.year}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Diarsipkan {formatDateTime(detailArchive.archivedAt)} oleh {detailArchive.archivedBy}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailArchive(null)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
                <p className="text-slate-500">Total Omzet</p>
                <p className="font-mono font-bold text-sm mt-0.5">{formatRupiah(detailArchive.totalOmzet)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
                <p className="text-slate-500">Laba Bersih</p>
                <p className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400 mt-0.5">{formatRupiah(detailArchive.netProfit)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
                <p className="text-slate-500">Total Pembelian / Kulakan</p>
                <p className="font-mono font-semibold mt-0.5">{formatRupiah(detailArchive.totalPurchases)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
                <p className="text-slate-500">Beban Operasional</p>
                <p className="font-mono font-semibold mt-0.5">{formatRupiah(detailArchive.totalOperationalExpense)}</p>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="font-semibold text-slate-700 dark:text-slate-200">Rincian Metode Pembayaran</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {Object.entries(detailArchive.paymentBreakdown).map(([k, v]) => (
                  <div key={k} className="rounded-md border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                    <span className="uppercase text-[10px] text-slate-500">{k}</span>
                    <span className="block font-mono font-semibold">{formatRupiah(v)}</span>
                  </div>
                ))}
              </div>
            </div>

            {detailArchive.topProducts.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <p className="font-semibold text-slate-700 dark:text-slate-200">Produk Terlaris ({detailArchive.topProducts.length})</p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                  {detailArchive.topProducts.map((p) => (
                    <div key={p.productId} className="flex items-center justify-between px-3 py-1.5">
                      <span className="truncate pr-2">{p.name}</span>
                      <span className="font-mono whitespace-nowrap shrink-0 text-slate-600 dark:text-slate-300">
                        {p.qtySold}x · {formatRupiah(p.revenue)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Archive Confirm Modal */}
      {deleteArchiveTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xl">
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Hapus Arsip Tahun {deleteArchiveTarget.year}?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Ringkasan arsip tahun {deleteArchiveTarget.year} akan dihapus dari penyimpanan lokal dan cloud.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteArchiveTarget(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteArchive(deleteArchiveTarget.id);
                  setDeleteArchiveTarget(null);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Rotating Backup Confirm Modal */}
      {restoreBackupTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xl">
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Pulihkan Backup Slot {restoreBackupTarget.slotNumber}?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Seluruh data aktif lokal akan diganti dengan isi backup dari {formatDateTime(restoreBackupTarget.createdAt)}.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreBackupTarget(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onRestoreRotatingBackup(restoreBackupTarget);
                  setRestoreBackupTarget(null);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
              >
                Ya, Pulihkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Rotating Backup Confirm Modal */}
      {deleteBackupTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xl">
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Hapus Backup Slot {deleteBackupTarget.slotNumber}?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              File backup pada Slot {deleteBackupTarget.slotNumber} akan dihapus permanen untuk mengosongkan ruang penyimpanan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteBackupTarget(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteRotatingBackup(deleteBackupTarget.id);
                  setDeleteBackupTarget(null);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
