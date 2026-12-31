import React, { useEffect, useRef, useState } from 'react';
import {
  Save,
  CloudUpload,
  Download,
  Upload,
  Copy,
  Check,
  Code2,
  Sun,
  Moon,
  ShieldCheck,
  KeyRound,
  Printer,
  Bluetooth,
  Usb,
  ScanLine,
  Unplug,
  Cloud,
  CheckCircle2,
  RefreshCw,
  Image as ImageIcon,
  RotateCcw,
  Lock,
  Eye,
  EyeOff,
  UserPlus,
  Trash2,
  Smartphone,
  X,
} from 'lucide-react';
import type { PrintPaperSize, StoreMember, StoreSettings, SyncQueueItem, UserRole } from '../types';
import type { HardwareDevicesState } from '../hooks/useHardwareDevices';
import { GOOGLE_APPS_SCRIPT_CODE } from '../lib/gas-template';
import { downloadTextFile, formatDateTime } from '../lib/format';
import { exportFullBackupJson, restoreFullBackupJson } from '../lib/db';
import { getAppLogoSrc, processLogoFile } from '../lib/logo';
import { activeFirebaseMeta } from '../lib/firebase';
import { verifyLogoPassword } from '../lib/securityHelpers';
import { PWAInstallButton } from './PWAInstallButton';

interface Props {
  settings: StoreSettings;
  syncQueue: SyncQueueItem[];
  storagePersisted: boolean | null;
  devices: HardwareDevicesState;
  cloudUserEmail: string | null;
  cloudStatus: 'idle' | 'connecting' | 'live' | 'error';
  cloudLastError?: string | null;
  storeMembers: StoreMember[];
  isStoreManager: boolean;
  linkedStoreLabel?: string | null;
  onConnectCloud: () => Promise<void>;
  onDisconnectCloud: () => Promise<void>;
  onFullUploadCloud: () => Promise<void>;
  onClearPendingQueue: () => Promise<void>;
  onAddStoreMember: (email: string, label: string, role: UserRole) => Promise<boolean>;
  onRemoveStoreMember: (memberId: string) => Promise<void>;
  onSaveSettings: (next: StoreSettings) => void;
  onRunBatchSync: () => Promise<void>;
  onRestoreComplete: () => Promise<void>;
  onChangeOwnPassword: (newPassword: string) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const SettingsScreen: React.FC<Props> = ({
  settings,
  syncQueue,
  storagePersisted,
  devices,
  cloudUserEmail,
  cloudStatus,
  cloudLastError,
  storeMembers,
  isStoreManager,
  linkedStoreLabel,
  onConnectCloud,
  onDisconnectCloud,
  onFullUploadCloud,
  onClearPendingQueue,
  onAddStoreMember,
  onRemoveStoreMember,
  onSaveSettings,
  onRunBatchSync,
  onRestoreComplete,
  onChangeOwnPassword,
  onToast,
}) => {
  const [form, setForm] = useState<StoreSettings>({ ...settings });
  const [syncing, setSyncing] = useState(false);
  const [copiedGas, setCopiedGas] = useState(false);
  const [showGasCode, setShowGasCode] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoAuthAction, setLogoAuthAction] = useState<'upload' | 'reset' | null>(null);
  const [logoAuthPassword, setLogoAuthPassword] = useState('');
  const [logoAuthShowPw, setLogoAuthShowPw] = useState(false);
  const [logoAuthError, setLogoAuthError] = useState('');
  const [logoAuthChecking, setLogoAuthChecking] = useState(false);

  const [memberEmail, setMemberEmail] = useState('');
  const [memberLabel, setMemberLabel] = useState('');
  const [memberRole, setMemberRole] = useState<UserRole>('cashier');
  const [memberSaving, setMemberSaving] = useState(false);

  const restoreRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const pendingCount = syncQueue.filter((q) => q.status !== 'synced').length;

  useEffect(() => {
    setForm((prev) =>
      prev.customLogoDataUrl === settings.customLogoDataUrl &&
      prev.theme === settings.theme &&
      prev.lastSyncAt === settings.lastSyncAt
        ? prev
        : {
            ...prev,
            customLogoDataUrl: settings.customLogoDataUrl,
            theme: settings.theme,
            lastSyncAt: settings.lastSyncAt,
          },
    );
  }, [settings.customLogoDataUrl, settings.theme, settings.lastSyncAt]);

  const openLogoAuth = (action: 'upload' | 'reset') => {
    setLogoAuthAction(action);
    setLogoAuthPassword('');
    setLogoAuthShowPw(false);
    setLogoAuthError('');
  };

  const closeLogoAuth = () => {
    setLogoAuthAction(null);
    setLogoAuthPassword('');
    setLogoAuthShowPw(false);
    setLogoAuthError('');
  };

  const handleConfirmLogoAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLogoAuthError('');
    if (!logoAuthPassword) {
      setLogoAuthError('Masukkan password otorisasi.');
      return;
    }
    setLogoAuthChecking(true);
    try {
      const ok = await verifyLogoPassword(logoAuthPassword);
      if (!ok) {
        setLogoAuthError('Password otorisasi salah.');
        return;
      }
      const action = logoAuthAction;
      closeLogoAuth();
      if (action === 'upload') {
        window.setTimeout(() => logoInputRef.current?.click(), 50);
      } else if (action === 'reset') {
        const next: StoreSettings = { ...form, customLogoDataUrl: undefined };
        setForm(next);
        onSaveSettings(next);
        onToast('Logo aplikasi dikembalikan ke ikon default.', 'info');
      }
    } catch {
      setLogoAuthError('Gagal memverifikasi password.');
    } finally {
      setLogoAuthChecking(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoUploading(true);
    try {
      const res = await processLogoFile(file);
      if (!res.ok || !res.dataUrl) {
        onToast(res.error || 'Gagal memproses file logo.', 'error');
        return;
      }
      const next: StoreSettings = { ...form, customLogoDataUrl: res.dataUrl };
      setForm(next);
      onSaveSettings(next);
      onToast('Logo aplikasi diperbarui di seluruh perangkat, login, ikon layar depan & struk.', 'success');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = memberEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      onToast('Masukkan alamat Gmail yang valid.', 'error');
      return;
    }
    setMemberSaving(true);
    try {
      const ok = await onAddStoreMember(cleanEmail, memberLabel.trim(), memberRole);
      if (ok) {
        setMemberEmail('');
        setMemberLabel('');
        setMemberRole('cashier');
      }
    } finally {
      setMemberSaving(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(form);
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      onSaveSettings(form);
      await onRunBatchSync();
    } finally {
      setSyncing(false);
    }
  };

  const handleBackup = async () => {
    const json = await exportFullBackupJson();
    downloadTextFile(
      `retail-master-backup-${new Date().toISOString().slice(0, 10)}.json`,
      json,
      'application/json',
    );
    onToast('Backup database JSON berhasil diunduh.', 'success');
  };

  const handleRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const res = await restoreFullBackupJson(String(reader.result || ''));
      if (!res.ok) {
        onToast(res.error || 'Gagal memulihkan backup.', 'error');
        return;
      }
      await onRestoreComplete();
      onToast('Database berhasil dipulihkan dari file backup JSON.', 'success');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const copyGas = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE);
      setCopiedGas(true);
      onToast('Kode Code.gs disalin ke clipboard.', 'success');
      window.setTimeout(() => setCopiedGas(false), 2000);
    } catch {
      onToast('Gagal menyalin otomatis. Silakan unduh file Code.gs.', 'info');
    }
  };

  const handleDownloadGas = () => {
    downloadTextFile('Code.gs', GOOGLE_APPS_SCRIPT_CODE, 'text/plain;charset=utf-8');
    onToast('File Code.gs berhasil diunduh.', 'success');
  };

  const handlePasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      onToast('Password baru minimal 6 karakter.', 'error');
      return;
    }
    onChangeOwnPassword(newPassword);
    setNewPassword('');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Pengaturan Toko, Sinkronisasi &amp; Backup
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Konfigurasi eksklusif Admin Utama untuk identitas toko, printer, Google Sheets, dan keamanan data.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => {
              const nextTheme: 'light' | 'dark' = form.theme === 'dark' ? 'light' : 'dark';
              setForm((prev) => ({ ...prev, theme: nextTheme }));
              onSaveSettings({ ...form, theme: nextTheme });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            {form.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{form.theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}</span>
          </button>
        </div>
      </div>

      {/* Custom App Logo & Icon Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <img
              src={getAppLogoSrc(form)}
              alt={`Logo ${form.storeName}`}
              className="w-16 h-16 rounded-xl object-cover bg-white border border-slate-200 dark:border-slate-700 shrink-0 shadow-xs"
            />
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>Logo &amp; Ikon Aplikasi (Seluruh Aplikasi)</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Otomatis tersinkronisasi ke semua HP/PC: layar login, sidebar, ikon tab browser, ikon layar depan (Add to Home Screen / Desktop), serta struk cetak.
              </p>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 flex items-center gap-1">
                <Lock className="w-3 h-3 shrink-0" />
                <span>Dilindungi password otorisasi · PNG, JPG, WebP, atau SVG (maks. 192×192 px).</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={handleLogoUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={logoUploading}
              onClick={() => openLogoAuth('upload')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{logoUploading ? 'Memproses...' : 'Ubah Logo Aplikasi'}</span>
            </button>
            {form.customLogoDataUrl && (
              <button
                type="button"
                onClick={() => openLogoAuth('reset')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Store & Printer Settings */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
      >
        <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
          Identitas Toko &amp; Preferensi Kasir
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="st-name" className="block text-xs font-medium mb-1">Nama Toko</label>
            <input
              id="st-name"
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="st-phone" className="block text-xs font-medium mb-1">Telepon / WhatsApp Toko</label>
            <input
              id="st-phone"
              value={form.storePhone}
              onChange={(e) => setForm({ ...form, storePhone: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="st-address" className="block text-xs font-medium mb-1">Alamat Toko</label>
            <input
              id="st-address"
              value={form.storeAddress}
              onChange={(e) => setForm({ ...form, storeAddress: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="st-footer" className="block text-xs font-medium mb-1">Catatan Kaki Struk</label>
            <input
              id="st-footer"
              value={form.receiptFooter}
              onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="st-paper" className="block text-xs font-medium mb-1">Ukuran Kertas Cetak Default</label>
            <select
              id="st-paper"
              value={form.defaultPaperSize}
              onChange={(e) => setForm({ ...form, defaultPaperSize: e.target.value as PrintPaperSize })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="58mm">Thermal 58mm</option>
              <option value="80mm">Thermal 80mm</option>
              <option value="a4">Invoice A4</option>
            </select>
          </div>
          <div>
            <label htmlFor="st-tax-rate" className="block text-xs font-medium mb-1">Tarif PPN Default (%)</label>
            <input
              id="st-tax-rate"
              type="number"
              min={0}
              max={100}
              step="0.1"
              value={form.taxRate}
              onChange={(e) => setForm({ ...form, taxRate: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="st-open-cash" className="block text-xs font-medium mb-1">Saldo Awal Kas Laci Historis (Rp)</label>
            <input
              id="st-open-cash"
              type="number"
              value={form.openingCashBalance}
              onChange={(e) => setForm({ ...form, openingCashBalance: Number(e.target.value) || 0 })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="st-open-bank" className="block text-xs font-medium mb-1">Saldo Awal Bank / QRIS Historis (Rp)</label>
            <input
              id="st-open-bank"
              type="number"
              value={form.openingBankBalance}
              onChange={(e) => setForm({ ...form, openingBankBalance: Number(e.target.value) || 0 })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 text-xs text-slate-700 dark:text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.taxEnabled}
              onChange={(e) => setForm({ ...form, taxEnabled: e.target.checked })}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Aktifkan PPN otomatis di layar kasir</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.autoFocusScanner}
              onChange={(e) => setForm({ ...form, autoFocusScanner: e.target.checked })}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Smart auto-focus barcode scanner fisik (USB/Bluetooth)</span>
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Pengaturan</span>
          </button>
        </div>
      </form>

      {/* Auto-Connect Hardware Devices (Printer USB/Bluetooth & Barcode Scanner) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
            <Printer className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            Perangkat Kasir Otomatis (Printer &amp; Scanner Barcode)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Pasangkan printer sekali saja; aplikasi akan mengingat dan menghubungkan kembali otomatis saat perangkat tercolok atau dinyalakan.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Printer className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                Printer Thermal
              </span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${devices.printerConnected ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                {devices.printerConnected ? 'Terhubung' : devices.printerInfo ? 'Tersimpan' : 'Belum Dipasang'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {devices.printerInfo
                ? `${devices.printerInfo.name} (${devices.printerInfo.type.toUpperCase()})`
                : 'Belum ada printer USB / Bluetooth tersimpan.'}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={async () => {
                  const res = await devices.pairUsb();
                  onToast(res.message, res.ok ? 'success' : 'info');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold"
              >
                <Usb className="w-3 h-3" />
                <span>Pasang USB</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await devices.pairBluetooth();
                  onToast(res.message, res.ok ? 'success' : 'info');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-teal-700/60 dark:border-teal-600 text-teal-800 dark:text-teal-300 text-[11px] font-semibold hover:bg-teal-50 dark:hover:bg-teal-950/40"
              >
                <Bluetooth className="w-3 h-3" />
                <span>Pasang Bluetooth</span>
              </button>
              {devices.printerInfo && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await devices.printDirect(
                        `${form.storeName}\n----------------------------\nTES CETAK PRINTER BERHASIL\n${formatDateTime(new Date().toISOString())}\n----------------------------`,
                      );
                      onToast(res.message, res.ok ? 'success' : 'info');
                    }}
                    className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Tes Cetak
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await devices.disconnectPrinter();
                      onToast('Printer dilepas.', 'info');
                    }}
                    title="Putus & hapus printer tersimpan"
                    className="p-1.5 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <ScanLine className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                Barcode Scanner (USB/BT)
              </span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${form.autoFocusScanner ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                {devices.scannerDetected ? 'Terdeteksi' : form.autoFocusScanner ? 'Auto-Siap' : 'Nonaktif'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Scanner fisik USB/Bluetooth tipe keyboard langsung terdeteksi otomatis di menu JUAL dan BELI tanpa perlu klik kolom pencarian terlebih dahulu.
            </p>
            {devices.lastScanAt && (
              <p className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                Scan terakhir: {formatDateTime(devices.lastScanAt)}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Cloud Sync: Firebase Live + Optional Code.gs / Supabase */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
              <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Sinkronisasi Cloud Live &amp; Lintas Perangkat
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Antrean lokal belum tersinkronisasi: <strong>{pendingCount}</strong>
              {settings.lastSyncAt ? ` · Sinkron terakhir: ${formatDateTime(settings.lastSyncAt)}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pendingCount > 0 && !cloudUserEmail && (
              <button
                type="button"
                onClick={async () => {
                  await onClearPendingQueue();
                }}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Bersihkan Antrean
              </button>
            )}
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <CloudUpload className="w-4 h-4" />
              <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}</span>
            </button>
          </div>
        </div>

        {/* Firebase Live Cloud Card */}
        <div className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cloudStatus === 'live' ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30' : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50'}`}>
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              {cloudStatus === 'live' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <Cloud className="w-4 h-4 text-slate-500 shrink-0" />
              )}
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                {cloudStatus === 'live'
                  ? 'Firebase Cloud Live Aktif'
                  : cloudStatus === 'connecting'
                    ? 'Menghubungkan ke Firebase Cloud...'
                    : 'Firebase Cloud Live Belum Terhubung'}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 break-words">
              {cloudUserEmail
                ? `Akun Admin Cloud: ${cloudUserEmail} — semua perubahan tersinkron otomatis ke semua perangkat.`
                : 'Masuk dengan akun Google Admin agar seluruh transaksi & produk dapat dibuka secara live di mana saja dan antrean lokal otomatis tersinkron.'}
            </p>
            {cloudLastError && (
              <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">{cloudLastError}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {cloudUserEmail ? (
              <>
                <button
                  type="button"
                  onClick={onFullUploadCloud}
                  disabled={syncing || cloudStatus === 'connecting'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-60"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Unggah Data Lokal</span>
                </button>
                <button
                  type="button"
                  onClick={onDisconnectCloud}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  Putus Cloud
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onConnectCloud}
                disabled={cloudStatus === 'connecting'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-60"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>Hubungkan Google Admin</span>
              </button>
            )}
          </div>
        </div>

        {/* Multi-device Gmail Access Management */}
        {cloudUserEmail && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  <span>Akun Gmail Multi-Perangkat (HP Kasir / Admin Lain)</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {linkedStoreLabel
                    ? `Perangkat ini terhubung ke toko bersama (${linkedStoreLabel}).`
                    : 'Daftarkan Gmail perangkat lain agar HP kasir atau laptop admin membuka database toko yang sama secara live & real-time.'}
                </p>
              </div>
            </div>

            {isStoreManager && (
              <form onSubmit={handleAddMemberSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="email"
                  required
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  placeholder="Email Gmail perangkat lain"
                  className="sm:col-span-5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={memberLabel}
                  onChange={(e) => setMemberLabel(e.target.value)}
                  placeholder="Label (mis. HP Kasir 1)"
                  className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
                <select
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value as UserRole)}
                  className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                >
                  <option value="cashier">Kasir</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="submit"
                  disabled={memberSaving}
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{memberSaving ? '...' : 'Tambah'}</span>
                </button>
              </form>
            )}

            {storeMembers.length === 0 ? (
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Belum ada perangkat Gmail lain yang didaftarkan. Perangkat lain juga dapat masuk dengan Gmail utama toko ini.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {storeMembers.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-slate-50/70 dark:bg-slate-900/50"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {m.label || m.email}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
                        {m.email}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          m.role === 'admin'
                            ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'
                            : 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                        }`}
                      >
                        {m.role === 'admin' ? 'Admin' : 'Kasir'}
                      </span>
                      {isStoreManager && (
                        <button
                          type="button"
                          onClick={() => void onRemoveStoreMember(m.id)}
                          aria-label={`Hapus akses ${m.email}`}
                          className="p-1 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Info domain & konfigurasi deploy GitHub / Vercel */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-4 py-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Domain Aktif &amp; Konfigurasi Deploy (GitHub / Vercel)
            </span>
            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              Project: {activeFirebaseMeta.projectId || '-'} · DB: {activeFirebaseMeta.firestoreDatabaseId}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span>Domain saat ini:</span>
            <code className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100">
              {activeFirebaseMeta.hostname || 'localhost'}
            </code>
            <button
              type="button"
              onClick={() => {
                if (activeFirebaseMeta.hostname) {
                  void navigator.clipboard?.writeText(activeFirebaseMeta.hostname);
                  onToast(`Domain "${activeFirebaseMeta.hostname}" disalin.`, 'success');
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
            >
              <Copy className="w-3 h-3" />
              <span>Salin Domain</span>
            </button>
          </div>
          <p className="leading-relaxed">
            Agar Firebase aktif di Vercel, pastikan domain Vercel ditambahkan ke{' '}
            <strong className="text-slate-800 dark:text-slate-200">
              Firebase Console → Authentication → Settings → Authorized domains
            </strong>
            {activeFirebaseMeta.usingEnvOverride
              ? ' (menggunakan VITE_FIREBASE_*).'
              : ' (menggunakan firebase-applet-config.json).'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div>
            <label htmlFor="sync-mode" className="block text-xs font-medium mb-1">Backend Target</label>
            <select
              id="sync-mode"
              value={form.syncMode}
              onChange={(e) => setForm({ ...form, syncMode: e.target.value as 'firebase' | 'gas' | 'supabase' })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="firebase">Firebase Cloud Live (Otomatis)</option>
              <option value="gas">Google Apps Script (Sheets)</option>
              <option value="supabase">Supabase REST API</option>
            </select>
          </div>
          {form.syncMode !== 'firebase' && (
            <>
              <div className="sm:col-span-2">
                <label htmlFor="sync-url" className="block text-xs font-medium mb-1">URL Web App / Endpoint</label>
                <input
                  id="sync-url"
                  type="url"
                  value={form.syncEndpointUrl}
                  onChange={(e) => setForm({ ...form, syncEndpointUrl: e.target.value })}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="sync-token" className="block text-xs font-medium mb-1">API Secret Token</label>
                <input
                  id="sync-token"
                  type="password"
                  value={form.syncApiToken}
                  onChange={(e) => setForm({ ...form, syncApiToken: e.target.value })}
                  placeholder="Masukkan token rahasia yang sama dengan Script Properties di Code.gs"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
            </>
          )}
        </div>

        {form.syncMode === 'gas' && (
          <>
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowGasCode((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>{showGasCode ? 'Sembunyikan Code.gs' : 'Lihat Code.gs'}</span>
              </button>
              <button
                type="button"
                onClick={copyGas}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {copiedGas ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedGas ? 'Tersalin' : 'Salin Code.gs'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadGas}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Code.gs</span>
              </button>
            </div>

            {showGasCode && (
              <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-[11px] font-mono overflow-x-auto max-h-80 leading-relaxed">
                {GOOGLE_APPS_SCRIPT_CODE}
              </pre>
            )}
          </>
        )}
      </div>

      {/* Backup JSON & Password */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            Backup &amp; Restore Lokal (.json)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Perlindungan Persistent Storage:{' '}
            <strong>
              {storagePersisted === true
                ? 'Aktif (Browser melindungi IndexedDB)'
                : storagePersisted === false
                  ? 'Mode standar (Disarankan rutin backup JSON)'
                  : 'Memeriksa...'}
            </strong>
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={handleBackup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Backup .json</span>
            </button>
            <input ref={restoreRef} type="file" accept=".json,application/json" onChange={handleRestore} className="hidden" />
            <button
              type="button"
              onClick={() => restoreRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Restore .json</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={handlePasswordChange}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
        >
          <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            Ubah Password Admin Utama
          </h2>
          <div>
            <label htmlFor="admin-new-pw" className="block text-xs font-medium mb-1">Password Baru (min. 6 karakter)</label>
            <input
              id="admin-new-pw"
              type="password"
              minLength={6}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Masukkan password baru yang kuat"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
          >
            Perbarui Password
          </button>
        </form>
      </div>

      {/* Password Authorization Modal for Logo Changes */}
      {logoAuthAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logo-auth-title"
        >
          <form
            onSubmit={handleConfirmLogoAuth}
            className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </span>
                <div>
                  <h3 id="logo-auth-title" className="font-display font-bold text-sm text-slate-900 dark:text-white">
                    {logoAuthAction === 'reset' ? 'Verifikasi Reset Logo' : 'Verifikasi Ubah Logo'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Masukkan password otorisasi untuk melanjutkan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeLogoAuth}
                aria-label="Tutup dialog"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label htmlFor="logo-auth-pw" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Password Otorisasi
              </label>
              <div className="relative">
                <input
                  id="logo-auth-pw"
                  type={logoAuthShowPw ? 'text' : 'password'}
                  autoFocus
                  autoComplete="off"
                  value={logoAuthPassword}
                  onChange={(e) => {
                    setLogoAuthPassword(e.target.value);
                    if (logoAuthError) setLogoAuthError('');
                  }}
                  placeholder="Masukkan password"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-9 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <button
                  type="button"
                  onClick={() => setLogoAuthShowPw((p) => !p)}
                  aria-label={logoAuthShowPw ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {logoAuthShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {logoAuthError && (
                <p className="mt-1.5 text-xs text-red-600 dark:text-red-400 font-medium" role="alert">
                  {logoAuthError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={closeLogoAuth}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={logoAuthChecking}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {logoAuthChecking ? 'Memeriksa...' : 'Verifikasi'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
