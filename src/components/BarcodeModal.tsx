import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { Printer, X } from 'lucide-react';
import type { Product } from '../types';
import { formatRupiah } from '../lib/format';
import { triggerBrowserPrint } from '../lib/hardware';

interface Props {
  product: Product;
  storeName: string;
  onClose: () => void;
}

const SingleBarcodeSvg: React.FC<{ value: string }> = ({ value }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    if (!svgRef.current) return;
    try {
      const isEan13 = /^\d{12,13}$/.test(value);
      JsBarcode(svgRef.current, value, {
        format: isEan13 ? 'EAN13' : 'CODE128',
        width: 1.5,
        height: 44,
        displayValue: true,
        fontSize: 11,
        margin: 4,
      });
    } catch {
      try {
        JsBarcode(svgRef.current, value, {
          format: 'CODE128',
          width: 1.4,
          height: 44,
          displayValue: true,
          fontSize: 11,
          margin: 4,
        });
      } catch {
        // Fallback silently if barcode string is unencodable
      }
    }
  }, [value]);
  return <svg ref={svgRef} className="max-w-full h-auto mx-auto" />;
};

const LabelCard: React.FC<{
  product: Product;
  storeName: string;
  mode: 'barcode' | 'qr';
  qrDataUrl: string;
}> = ({ product, storeName, mode, qrDataUrl }) => (
  <div className="border border-dashed border-slate-400 p-2.5 text-center bg-white text-black rounded flex flex-col items-center justify-between break-inside-avoid">
    <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-700 truncate w-full">
      {storeName}
    </p>
    <p className="text-[11px] font-semibold leading-tight mt-0.5 line-clamp-2">
      {product.name}
    </p>
    <div className="my-1.5 flex items-center justify-center">
      {mode === 'barcode' ? (
        <SingleBarcodeSvg value={product.barcode} />
      ) : qrDataUrl ? (
        <img src={qrDataUrl} alt={`QR ${product.barcode}`} className="w-20 h-20 object-contain" />
      ) : null}
    </div>
    <p className="font-mono font-bold text-sm leading-none">
      {formatRupiah(product.sellPrice)}
    </p>
    {mode === 'qr' && (
      <p className="font-mono text-[9px] text-slate-600 mt-0.5">{product.barcode}</p>
    )}
  </div>
);

export const BarcodeModal: React.FC<Props> = ({ product, storeName, onClose }) => {
  const [mode, setMode] = useState<'barcode' | 'qr'>('barcode');
  const [copies, setCopies] = useState(6);
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    QRCode.toDataURL(product.barcode, { width: 160, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [product.barcode]);

  const portalRoot = document.getElementById('print-portal');
  const items = Array.from({ length: Math.max(1, Math.min(48, copies)) });

  return (
    <>
      {portalRoot &&
        createPortal(
          <div className="print-labels">
            <div className="grid grid-cols-3 gap-3">
              {items.map((_, i) => (
                <LabelCard key={i} product={product} storeName={storeName} mode={mode} qrDataUrl={qrDataUrl} />
              ))}
            </div>
          </div>,
          portalRoot,
        )}

      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print"
        role="dialog"
        aria-modal="true"
        aria-label="Cetak Label Barcode dan QR"
      >
        <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Label Barcode &amp; QR Code
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{product.name}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup generator barcode"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMode('barcode')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    mode === 'barcode'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Barcode (EAN / 128)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('qr')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    mode === 'qr'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  QR Code
                </button>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="label-copies" className="text-xs text-slate-600 dark:text-slate-400">
                  Jumlah Stiker
                </label>
                <input
                  id="label-copies"
                  type="number"
                  min={1}
                  max={48}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Math.min(48, Number(e.target.value) || 1)))}
                  className="w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="bg-slate-100 dark:bg-slate-950 p-6 rounded-xl flex justify-center">
              <div className="w-56">
                <LabelCard product={product} storeName={storeName} mode={mode} qrDataUrl={qrDataUrl} />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => triggerBrowserPrint()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak {copies} Stiker</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
