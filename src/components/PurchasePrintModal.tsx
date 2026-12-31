import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import type { PrintPaperSize, PurchaseInvoice, StoreSettings } from '../types';
import { formatDateTime, formatRupiah } from '../lib/format';
import { triggerBrowserPrint } from '../lib/hardware';

interface Props {
  invoice: PurchaseInvoice;
  settings: StoreSettings;
  onClose: () => void;
}

const PurchaseReceiptContent: React.FC<{
  inv: PurchaseInvoice;
  settings: StoreSettings;
  paper: PrintPaperSize;
}> = ({ inv, settings, paper }) => {
  const fundLabel = inv.fundSource === 'kas_laci' ? 'Kas Laci Tunai' : 'Transfer / Rekening Bank';
  const methodLabel = inv.costMethod === 'average' ? 'Rata-Rata Tertimbang' : 'Harga Terbaru';

  if (paper === 'a4') {
    return (
      <div className="bg-white text-slate-900 p-7 max-w-2xl mx-auto text-xs leading-relaxed">
        <div className="flex justify-between items-start border-b-2 border-slate-900 pb-4 mb-4">
          <div className="flex items-start gap-3">
            {settings.customLogoDataUrl && (
              <img
                src={settings.customLogoDataUrl}
                alt={settings.storeName}
                className="w-12 h-12 rounded-lg object-contain shrink-0"
              />
            )}
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">{settings.storeName}</h2>
              <p className="text-slate-600">{settings.storeAddress}</p>
              {settings.storePhone && <p className="text-slate-600">Telp/WA: {settings.storePhone}</p>}
            </div>
          </div>
          <div className="text-right">
            <p className="font-display text-base font-bold text-indigo-800">NOTA PEMBELIAN / KULAKAN</p>
            <p className="font-mono text-slate-700 mt-0.5">{inv.invoiceRef}</p>
            <p className="text-slate-600">{formatDateTime(inv.createdAt)}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 mb-4 text-xs">
          <div>
            <p className="text-slate-500">Supplier / Distributor</p>
            <p className="font-semibold text-slate-900">{inv.supplierName}</p>
            <p className="text-slate-500 mt-1">Metode HPP: <span className="text-slate-800">{methodLabel}</span></p>
          </div>
          <div className="text-right">
            <p className="text-slate-500">Petugas Penerima</p>
            <p className="font-semibold text-slate-900">{inv.userName}</p>
            <p className="text-slate-500 mt-1">Sumber Dana: <span className="text-slate-800">{fundLabel}</span></p>
          </div>
        </div>

        <table className="w-full border-collapse mb-4">
          <thead>
            <tr className="border-y border-slate-900 text-left">
              <th className="py-1.5 font-semibold">Nama Barang</th>
              <th className="py-1.5 text-right font-semibold">Qty</th>
              <th className="py-1.5 text-right font-semibold">Harga Beli</th>
              <th className="py-1.5 text-right font-semibold">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {inv.items.map((item, idx) => (
              <tr key={`${item.productId}-${idx}`} className="border-b border-slate-200">
                <td className="py-1.5">{item.name}</td>
                <td className="py-1.5 text-right font-mono tabular-nums">{item.qty} {item.unit}</td>
                <td className="py-1.5 text-right font-mono tabular-nums">{formatRupiah(item.unitCost)}</td>
                <td className="py-1.5 text-right font-mono tabular-nums font-medium">{formatRupiah(item.subtotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-end">
          <div className="w-60 space-y-1 font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Subtotal</span>
              <span>{formatRupiah(inv.subtotal)}</span>
            </div>
            {inv.discountAmount > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">Diskon Supplier</span>
                <span>-{formatRupiah(inv.discountAmount)}</span>
              </div>
            )}
            {inv.shippingCost > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">Biaya Kirim</span>
                <span>+{formatRupiah(inv.shippingCost)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-900 pt-1.5 text-sm font-bold">
              <span className="font-sans">Total Beli</span>
              <span>{formatRupiah(inv.total)}</span>
            </div>
          </div>
        </div>

        {inv.notes && (
          <p className="mt-4 text-[11px] text-slate-600 border-t border-slate-200 pt-2">
            Catatan: {inv.notes}
          </p>
        )}
      </div>
    );
  }

  const widthClass = paper === '58mm' ? 'w-[220px] text-[11px]' : 'w-[300px] text-xs';
  return (
    <div className={`bg-white text-black font-mono mx-auto p-3 leading-snug ${widthClass}`}>
      <div className="text-center border-b border-dashed border-black pb-2 mb-2">
        {settings.customLogoDataUrl && (
          <img
            src={settings.customLogoDataUrl}
            alt={settings.storeName}
            className="w-10 h-10 mx-auto mb-1 object-contain"
          />
        )}
        <p className="font-bold text-sm">NOTA PEMBELIAN</p>
        <p className="text-[10px]">{settings.storeName}</p>
      </div>
      <div className="text-[10px] space-y-0.5 border-b border-dashed border-black pb-2 mb-2">
        <div className="flex justify-between"><span>No</span><span>{inv.invoiceRef}</span></div>
        <div className="flex justify-between"><span>Tgl</span><span>{formatDateTime(inv.createdAt)}</span></div>
        <div className="flex justify-between gap-2"><span>Supplier</span><span className="text-right break-words max-w-[68%]">{inv.supplierName}</span></div>
        <div className="flex justify-between"><span>Petugas</span><span>{inv.userName}</span></div>
        <div className="flex justify-between"><span>Bayar</span><span>{fundLabel}</span></div>
      </div>
      <div className="space-y-1.5 border-b border-dashed border-black pb-2 mb-2">
        {inv.items.map((item, idx) => (
          <div key={`${item.productId}-${idx}`}>
            <p className="font-medium break-words">{item.name}</p>
            <div className="flex justify-between tabular-nums">
              <span>{item.qty} x {formatRupiah(item.unitCost)}</span>
              <span>{formatRupiah(item.subtotal)}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-0.5 tabular-nums">
        <div className="flex justify-between"><span>Subtotal</span><span>{formatRupiah(inv.subtotal)}</span></div>
        {inv.discountAmount > 0 && (
          <div className="flex justify-between"><span>Diskon</span><span>-{formatRupiah(inv.discountAmount)}</span></div>
        )}
        {inv.shippingCost > 0 && (
          <div className="flex justify-between"><span>Ongkir</span><span>+{formatRupiah(inv.shippingCost)}</span></div>
        )}
        <div className="flex justify-between font-bold text-sm pt-1">
          <span>TOTAL BELI</span>
          <span>{formatRupiah(inv.total)}</span>
        </div>
      </div>
    </div>
  );
};

export const PurchasePrintModal: React.FC<Props> = ({ invoice, settings, onClose }) => {
  const [paper, setPaper] = useState<PrintPaperSize>(settings.defaultPaperSize);
  const portalRoot = document.getElementById('print-portal');
  const printClass = paper === '58mm' ? 'print-58mm' : paper === '80mm' ? 'print-80mm' : 'print-a4';

  return (
    <>
      {portalRoot &&
        createPortal(
          <div className={printClass}>
            <PurchaseReceiptContent inv={invoice} settings={settings} paper={paper} />
          </div>,
          portalRoot,
        )}

      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print"
        role="dialog"
        aria-modal="true"
        aria-label="Cetak Nota Pembelian"
      >
        <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                Nota Pembelian / Kulakan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {invoice.invoiceRef} · {invoice.supplierName} · {formatRupiah(invoice.total)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal nota pembelian"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/40">
            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg" role="tablist" aria-label="Ukuran Kertas">
              {(['58mm', '80mm', 'a4'] as PrintPaperSize[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  role="tab"
                  aria-selected={paper === sz}
                  onClick={() => setPaper(sz)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    paper === sz
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {sz === 'a4' ? 'Faktur A4' : `Thermal ${sz}`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Selesai
              </button>
              <button
                type="button"
                onClick={() => triggerBrowserPrint()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Nota</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto bg-slate-100 dark:bg-slate-950 p-4">
            <div className="border border-slate-200 dark:border-slate-800 shadow-sm overflow-x-auto bg-white">
              <PurchaseReceiptContent inv={invoice} settings={settings} paper={paper} />
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
