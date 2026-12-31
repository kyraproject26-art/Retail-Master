import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X, Keyboard } from 'lucide-react';

interface Props {
  onDetected: (code: string) => void;
  onClose: () => void;
}

export const CameraScannerModal: React.FC<Props> = ({ onDetected, onClose }) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [error, setError] = useState('');
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    const regionId = 'rm-camera-qr-region';
    let mounted = true;
    const qr = new Html5Qrcode(regionId);
    scannerRef.current = qr;

    qr.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 250, height: 150 } },
      (decodedText) => {
        if (!mounted) return;
        const clean = decodedText.trim();
        if (clean) {
          qr.stop().catch(() => {});
          onDetected(clean);
        }
      },
      () => {},
    ).catch((err) => {
      if (!mounted) return;
      setError(
        err instanceof Error
          ? `Kamera tidak tersedia atau izin ditolak (${err.message}). Anda tetap dapat memasukkan barcode secara manual di bawah.`
          : 'Kamera tidak tersedia. Gunakan scanner USB atau input manual di bawah.',
      );
    });

    return () => {
      mounted = false;
      if (scannerRef.current && scannerRef.current.isScanning) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, [onDetected]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    onDetected(manualCode.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Scan Barcode dan QR dengan Kamera"
    >
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Scan Kamera Barcode / QR
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup scanner kamera"
            className="p-1 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-lg overflow-hidden bg-slate-950 min-h-[240px] flex items-center justify-center">
            <div id="rm-camera-qr-region" className="w-full" />
          </div>

          {error && (
            <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <form onSubmit={handleManualSubmit} className="space-y-2">
            <label htmlFor="manual-barcode-input" className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
              <Keyboard className="w-3.5 h-3.5" />
              <span>Input kode barcode manual (EAN-13 / Code-128 / QR):</span>
            </label>
            <div className="flex gap-2">
              <input
                id="manual-barcode-input"
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="mis. 8992388121015"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold whitespace-nowrap shrink-0"
              >
                Cari
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
