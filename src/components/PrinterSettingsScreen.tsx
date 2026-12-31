import React from 'react';
import { Printer, Usb, Bluetooth, ScanLine, Unplug, CheckCircle2, FileText } from 'lucide-react';
import type { PrintPaperSize, StoreSettings } from '../types';
import type { HardwareDevicesState } from '../hooks/useHardwareDevices';
import { formatDateTime } from '../lib/format';

interface Props {
  settings: StoreSettings;
  devices: HardwareDevicesState;
  onUpdateSettings: (partial: Partial<StoreSettings>) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const PrinterSettingsScreen: React.FC<Props> = ({
  settings,
  devices,
  onUpdateSettings,
  onToast,
}) => {
  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Printer className="w-5 h-5 text-teal-700 dark:text-teal-400" />
          Pengaturan Printer &amp; Scanner Kasir
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Hubungkan printer thermal USB/Bluetooth, atur ukuran kertas struk, dan cek koneksi barcode scanner meja kasir.
        </p>
      </div>

      {/* Printer Thermal Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Printer Struk Thermal
            </h2>
          </div>
          <span
            className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full ${
              devices.printerConnected
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {devices.printerConnected && <CheckCircle2 className="w-3.5 h-3.5" />}
            <span>
              {devices.printerConnected
                ? 'Terhubung Otomatis'
                : devices.printerInfo
                  ? 'Tersimpan (Siap)'
                  : 'Belum Dipasang'}
            </span>
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-400">
          {devices.printerInfo
            ? `Perangkat aktif: ${devices.printerInfo.name} (${devices.printerInfo.type.toUpperCase()})`
            : 'Pasangkan printer sekali saja. Saat dicolok atau dinyalakan ulang, aplikasi akan menghubungkan kembali secara otomatis.'}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const res = await devices.pairUsb();
              onToast(res.message, res.ok ? 'success' : 'info');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
          >
            <Usb className="w-4 h-4" />
            <span>Pasang Printer USB</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await devices.pairBluetooth();
              onToast(res.message, res.ok ? 'success' : 'info');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-teal-700/60 dark:border-teal-500 text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-xs font-semibold"
          >
            <Bluetooth className="w-4 h-4" />
            <span>Pasang Bluetooth</span>
          </button>
          {devices.printerInfo && (
            <>
              <button
                type="button"
                onClick={async () => {
                  const res = await devices.printDirect(
                    `${settings.storeName}\n----------------------------\nTES CETAK PRINTER KASIR\n${formatDateTime(new Date().toISOString())}\nStatus: BERHASIL\n----------------------------`,
                  );
                  onToast(res.message, res.ok ? 'success' : 'info');
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Tes Cetak Struk
              </button>
              <button
                type="button"
                onClick={async () => {
                  await devices.disconnectPrinter();
                  onToast('Koneksi printer dilepas.', 'info');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
              >
                <Unplug className="w-3.5 h-3.5" />
                <span>Putus</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Default Paper Size Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
          <FileText className="w-4 h-4 text-teal-700 dark:text-teal-400" />
          Ukuran Kertas Struk Default
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {([
            { id: '58mm', label: 'Thermal 58mm', desc: 'Printer kasir mini' },
            { id: '80mm', label: 'Thermal 80mm', desc: 'Printer kasir lebar' },
            { id: 'a4', label: 'Faktur A4', desc: 'Printer inkjet / laser' },
          ] as Array<{ id: PrintPaperSize; label: string; desc: string }>).map((opt) => {
            const active = settings.defaultPaperSize === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onUpdateSettings({ defaultPaperSize: opt.id });
                  onToast(`Ukuran kertas default diatur ke ${opt.label}.`, 'success');
                }}
                className={`text-left rounded-xl border-2 p-3.5 transition-colors ${
                  active
                    ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:border-teal-500'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <span className="block text-sm font-bold text-slate-900 dark:text-white">
                  {opt.label}
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {opt.desc}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Barcode Scanner Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
            <ScanLine className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            Barcode Scanner (USB / Bluetooth)
          </h2>
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
              devices.scannerDetected
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : settings.autoFocusScanner
                  ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {devices.scannerDetected
              ? 'Terdeteksi Aktif'
              : settings.autoFocusScanner
                ? 'Auto-Siap'
                : 'Nonaktif'}
          </span>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={settings.autoFocusScanner}
            onChange={(e) => {
              onUpdateSettings({ autoFocusScanner: e.target.checked });
              onToast(
                e.target.checked ? 'Smart auto-focus scanner diaktifkan.' : 'Auto-focus scanner dinonaktifkan.',
                'info',
              );
            }}
            className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
          />
          <span>
            <strong>Smart auto-focus scanner fisik:</strong> hasil scan barcode langsung masuk ke menu JUAL / BELI tanpa perlu klik kolom pencarian terlebih dahulu.
          </span>
        </label>

        {devices.lastScanAt && (
          <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
            Scan terakhir terdeteksi: {formatDateTime(devices.lastScanAt)}
          </p>
        )}
      </div>
    </div>
  );
};
