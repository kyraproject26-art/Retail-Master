import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, MessageCircle, Bluetooth, X, Download, Image as ImageIcon, ExternalLink, FileText } from 'lucide-react';
import type { PrintPaperSize, StoreSettings, Transaction } from '../types';
import { formatDateTime, formatRupiah } from '../lib/format';
import {
  buildWhatsAppReceiptText,
  buildWhatsAppUrl,
  printViaWebBluetooth,
  triggerBrowserPrint,
} from '../lib/hardware';
import {
  buildWhatsAppCaption,
  canNativeShareJpgFile,
  downloadReceiptJpg,
  formatFileSizeKb,
  renderReceiptToJpg,
  type RenderedReceiptJpg,
} from '../lib/receiptImage';

interface Props {
  transaction: Transaction;
  settings: StoreSettings;
  defaultCustomerPhone?: string;
  printerConnected?: boolean;
  printerName?: string;
  onDirectPrint?: (text: string) => Promise<{ ok: boolean; message: string }>;
  onClose: () => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const ReceiptContent: React.FC<{
  tx: Transaction;
  settings: StoreSettings;
  paper: PrintPaperSize;
}> = ({ tx, settings, paper }) => {
  if (paper === 'a4') {
    return (
      <div className="bg-white text-slate-900 p-8 max-w-2xl mx-auto text-xs leading-relaxed">
        <div className="flex justify-between items-start border-b-2 border-slate-900 pb-4 mb-5">
          <div className="flex items-start gap-3">
            {settings.customLogoDataUrl && (
              <img
                src={settings.customLogoDataUrl}
                alt={settings.storeName}
                className="w-12 h-12 rounded-lg object-contain shrink-0"
              />
            )}
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">{settings.storeName}</h2>
              <p className="text-slate-600">{settings.storeAddress}</p>
              {settings.storePhone && <p className="text-slate-600">Telp/WA: {settings.storePhone}</p>}
            </div>
          </div>
          <div className="text-right">
            <p className="font-display text-lg font-bold text-slate-900">FAKTUR PENJUALAN</p>
            <p className="font-mono text-slate-700 mt-1">{tx.invoiceNo}</p>
            <p className="text-slate-600">{formatDateTime(tx.createdAt)}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 mb-5 text-xs">
          <div>
            <p className="text-slate-500">Pelanggan</p>
            <p className="font-semibold text-slate-900">{tx.customerName || 'Pelanggan Umum'}</p>
          </div>
          <div className="text-right">
            <p className="text-slate-500">Petugas / Kasir</p>
            <p className="font-semibold text-slate-900">{tx.userName}</p>
          </div>
        </div>

        <table className="w-full border-collapse mb-5">
          <thead>
            <tr className="border-y border-slate-900 text-left">
              <th className="py-2 font-semibold">Nama Barang</th>
              <th className="py-2 text-right font-semibold">Qty</th>
              <th className="py-2 text-right font-semibold">Harga</th>
              <th className="py-2 text-right font-semibold">Diskon</th>
              <th className="py-2 text-right font-semibold">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {tx.items.map((item, idx) => (
              <tr key={`${item.productId}-${idx}`} className="border-b border-slate-200">
                <td className="py-2">
                  {item.name}
                  {item.isWholesaleApplied && <span className="ml-1 text-[10px] text-slate-600">(Grosir)</span>}
                </td>
                <td className="py-2 text-right font-mono tabular-nums">
                  {item.qty} {item.unit}
                </td>
                <td className="py-2 text-right font-mono tabular-nums">{formatRupiah(item.unitPrice)}</td>
                <td className="py-2 text-right font-mono tabular-nums">
                  {item.itemDiscount > 0 ? `-${formatRupiah(item.itemDiscount)}` : '-'}
                </td>
                <td className="py-2 text-right font-mono tabular-nums font-medium">{formatRupiah(item.subtotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-end">
          <div className="w-64 space-y-1.5 font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Subtotal</span>
              <span>{formatRupiah(tx.subtotal)}</span>
            </div>
            {tx.itemDiscountsTotal > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">Diskon Item</span>
                <span>-{formatRupiah(tx.itemDiscountsTotal)}</span>
              </div>
            )}
            {tx.orderDiscountAmount > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">Diskon Total</span>
                <span>-{formatRupiah(tx.orderDiscountAmount)}</span>
              </div>
            )}
            {tx.taxEnabled && tx.taxAmount > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">PPN ({tx.taxRate}%)</span>
                <span>{formatRupiah(tx.taxAmount)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-900 pt-2 text-sm font-bold">
              <span className="font-sans">Total</span>
              <span>{formatRupiah(tx.total)}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span className="font-sans">Metode</span>
              <span className="uppercase font-sans font-medium">{tx.paymentMethod}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span className="font-sans">Dibayar</span>
              <span>{formatRupiah(tx.amountPaid)}</span>
            </div>
            {tx.paymentMethod === 'kasbon' ? (
              <div className="flex justify-between font-semibold text-red-700">
                <span className="font-sans">Sisa Kasbon</span>
                <span>{formatRupiah(Math.max(0, tx.total - tx.amountPaid))}</span>
              </div>
            ) : (
              <div className="flex justify-between text-slate-700">
                <span className="font-sans">Kembali</span>
                <span>{formatRupiah(tx.changeAmount)}</span>
              </div>
            )}
          </div>
        </div>

        <div className="mt-10 pt-4 border-t border-slate-200 grid grid-cols-2 gap-8 text-center text-[11px] text-slate-600">
          <div>
            <p className="mb-12">Penerima,</p>
            <p className="font-semibold text-slate-900">({tx.customerName || '________________'})</p>
          </div>
          <div>
            <p className="mb-12">Hormat Kami,</p>
            <p className="font-semibold text-slate-900">({tx.userName})</p>
          </div>
        </div>
        {settings.receiptFooter && (
          <p className="mt-6 text-center text-[11px] text-slate-500">{settings.receiptFooter}</p>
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
        <p className="font-bold text-sm">{settings.storeName}</p>
        <p className="text-[10px]">{settings.storeAddress}</p>
        {settings.storePhone && <p className="text-[10px]">Telp: {settings.storePhone}</p>}
      </div>

      <div className="text-[10px] space-y-0.5 border-b border-dashed border-black pb-2 mb-2">
        <div className="flex justify-between">
          <span>No</span>
          <span>{tx.invoiceNo}</span>
        </div>
        <div className="flex justify-between">
          <span>Tgl</span>
          <span>{formatDateTime(tx.createdAt)}</span>
        </div>
        <div className="flex justify-between">
          <span>Kasir</span>
          <span>{tx.userName}</span>
        </div>
        {tx.customerName && (
          <div className="flex justify-between">
            <span>Plg</span>
            <span className="truncate max-w-[60%] text-right">{tx.customerName}</span>
          </div>
        )}
      </div>

      <div className="space-y-1.5 border-b border-dashed border-black pb-2 mb-2">
        {tx.items.map((item, idx) => (
          <div key={`${item.productId}-${idx}`}>
            <p className="font-medium break-words">
              {item.name}
              {item.isWholesaleApplied ? ' *Grosir' : ''}
            </p>
            <div className="flex justify-between tabular-nums">
              <span>
                {item.qty} x {formatRupiah(item.unitPrice)}
              </span>
              <span>{formatRupiah(item.subtotal)}</span>
            </div>
            {item.itemDiscount > 0 && (
              <div className="flex justify-between text-[10px]">
                <span>Diskon item</span>
                <span>-{formatRupiah(item.itemDiscount)}</span>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="space-y-0.5 tabular-nums border-b border-dashed border-black pb-2 mb-2">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatRupiah(tx.subtotal)}</span>
        </div>
        {tx.itemDiscountsTotal > 0 && (
          <div className="flex justify-between">
            <span>Diskon Item</span>
            <span>-{formatRupiah(tx.itemDiscountsTotal)}</span>
          </div>
        )}
        {tx.orderDiscountAmount > 0 && (
          <div className="flex justify-between">
            <span>Diskon Total</span>
            <span>-{formatRupiah(tx.orderDiscountAmount)}</span>
          </div>
        )}
        {tx.taxEnabled && tx.taxAmount > 0 && (
          <div className="flex justify-between">
            <span>PPN {tx.taxRate}%</span>
            <span>{formatRupiah(tx.taxAmount)}</span>
          </div>
        )}
        <div className="flex justify-between font-bold text-sm pt-1">
          <span>TOTAL</span>
          <span>{formatRupiah(tx.total)}</span>
        </div>
        <div className="flex justify-between pt-0.5">
          <span>Bayar ({tx.paymentMethod.toUpperCase()})</span>
          <span>{formatRupiah(tx.amountPaid)}</span>
        </div>
        {tx.paymentMethod === 'kasbon' ? (
          <div className="flex justify-between font-bold">
            <span>Sisa Kasbon</span>
            <span>{formatRupiah(Math.max(0, tx.total - tx.amountPaid))}</span>
          </div>
        ) : (
          <div className="flex justify-between">
            <span>Kembali</span>
            <span>{formatRupiah(tx.changeAmount)}</span>
          </div>
        )}
      </div>

      {settings.receiptFooter && (
        <p className="text-center text-[10px] leading-tight pt-1">{settings.receiptFooter}</p>
      )}
    </div>
  );
};

export const ReceiptPrintModal: React.FC<Props> = ({
  transaction,
  settings,
  defaultCustomerPhone = '',
  printerConnected = false,
  printerName,
  onDirectPrint,
  onClose,
  onToast,
}) => {
  const [paper, setPaper] = useState<PrintPaperSize>(settings.defaultPaperSize);
  const [previewMode, setPreviewMode] = useState<'html' | 'jpg'>('html');
  const [waPhone, setWaPhone] = useState(defaultCustomerPhone);
  const [printingBt, setPrintingBt] = useState(false);
  const [jpgState, setJpgState] = useState<{
    loading: boolean;
    data: RenderedReceiptJpg | null;
    error: string | null;
  }>({ loading: true, data: null, error: null });
  const [sendingWa, setSendingWa] = useState(false);
  const [waNotice, setWaNotice] = useState<{
    filename: string;
    sizeBytes: number;
    waUrl: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setJpgState({ loading: true, data: null, error: null });
    setWaNotice(null);

    renderReceiptToJpg(transaction, settings, paper, 0.92)
      .then((res) => {
        if (!cancelled) {
          setJpgState({ loading: false, data: res, error: null });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setJpgState({
            loading: false,
            data: null,
            error: err instanceof Error ? err.message : 'Gagal membuat gambar struk JPG.',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [transaction, settings, paper]);

  const handleBluetoothPrint = async () => {
    setPrintingBt(true);
    try {
      if (printerConnected && onDirectPrint) {
        const text = buildWhatsAppReceiptText(transaction, settings).replace(/\*/g, '');
        const res = await onDirectPrint(text);
        onToast(res.message, res.ok ? 'success' : 'info');
        if (res.ok) return;
      }
      const res = await printViaWebBluetooth(transaction, settings);
      onToast(res.message, res.ok ? 'success' : 'info');
    } finally {
      setPrintingBt(false);
    }
  };

  const ensureJpg = async (): Promise<RenderedReceiptJpg> => {
    if (jpgState.data) return jpgState.data;
    const rendered = await renderReceiptToJpg(transaction, settings, paper, 0.92);
    setJpgState({ loading: false, data: rendered, error: null });
    return rendered;
  };

  const handleDownloadJpg = async () => {
    try {
      const rendered = await ensureJpg();
      downloadReceiptJpg(rendered.blob, rendered.filename);
      onToast(`Gambar struk ${rendered.filename} (${formatFileSizeKb(rendered.sizeBytes)}) berhasil diunduh.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengunduh gambar struk JPG.', 'error');
    }
  };

  const shortCaption = buildWhatsAppCaption(transaction, settings);
  const shortWaUrl = buildWhatsAppUrl(waPhone, shortCaption);

  const handleSendWhatsAppJpg = async () => {
    setSendingWa(true);
    try {
      const rendered = await ensureJpg();
      const jpgFile = new File([rendered.blob], rendered.filename, { type: 'image/jpeg' });

      if (canNativeShareJpgFile(jpgFile)) {
        try {
          await navigator.share({
            files: [jpgFile],
            title: rendered.filename,
            text: shortCaption,
          });
          onToast(`Gambar struk JPG (${rendered.filename}) siap dikirim ke WhatsApp.`, 'success');
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
          // Fall through to download + chat link if native share fails
        }
      }

      downloadReceiptJpg(rendered.blob, rendered.filename);
      setWaNotice({
        filename: rendered.filename,
        sizeBytes: rendered.sizeBytes,
        waUrl: shortWaUrl,
      });
      setPreviewMode('jpg');
      onToast(`Struk JPG (${rendered.filename}) diunduh. Lampirkan file tersebut di chat WhatsApp.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyiapkan gambar struk JPG.', 'error');
    } finally {
      setSendingWa(false);
    }
  };

  const portalRoot = document.getElementById('print-portal');
  const printClass =
    paper === '58mm' ? 'print-58mm' : paper === '80mm' ? 'print-80mm' : 'print-a4';

  return (
    <>
      {portalRoot &&
        createPortal(
          <div className={printClass}>
            <ReceiptContent tx={transaction} settings={settings} paper={paper} />
          </div>,
          portalRoot,
        )}

      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print"
        role="dialog"
        aria-modal="true"
        aria-label="Cetak Struk Transaksi"
      >
        <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Struk &amp; Nota Transaksi
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {transaction.invoiceNo} · {formatRupiah(transaction.total)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal struk"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg" role="tablist" aria-label="Ukuran Kertas">
                {(['58mm', '80mm', 'a4'] as PrintPaperSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    role="tab"
                    aria-selected={paper === sz}
                    onClick={() => setPaper(sz)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      paper === sz
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {sz === 'a4' ? 'Invoice A4' : `Thermal ${sz}`}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg" role="tablist" aria-label="Mode Pratinjau">
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewMode === 'html'}
                  onClick={() => setPreviewMode('html')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    previewMode === 'html'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Struk</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewMode === 'jpg'}
                  onClick={() => setPreviewMode('jpg')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    previewMode === 'jpg'
                      ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Gambar JPG</span>
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBluetoothPrint}
                disabled={printingBt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                <span>
                  {printingBt
                    ? 'Mencetak...'
                    : printerConnected
                      ? printerName
                        ? `Langsung (${printerName.slice(0, 12)})`
                        : 'Cetak Langsung'
                      : 'Bluetooth'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => triggerBrowserPrint()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Struk</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto bg-slate-100 dark:bg-slate-950 p-5">
            {previewMode === 'jpg' ? (
              <div className="flex flex-col items-center gap-2.5">
                {jpgState.loading && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-10">
                    Menyiapkan gambar struk berformat JPG...
                  </p>
                )}
                {jpgState.error && (
                  <p className="text-xs text-red-600 dark:text-red-400 py-6">{jpgState.error}</p>
                )}
                {jpgState.data && (
                  <>
                    <div className="border border-slate-200 dark:border-slate-800 shadow-sm bg-white overflow-hidden">
                      <img
                        src={jpgState.data.dataUrl}
                        alt={`Pratinjau ${jpgState.data.filename}`}
                        className="block max-w-full h-auto mx-auto"
                        style={{ maxWidth: paper === 'a4' ? '100%' : paper === '80mm' ? '340px' : '270px' }}
                      />
                    </div>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {jpgState.data.filename} · JPEG · {jpgState.data.width}×{jpgState.data.height}px · {formatFileSizeKb(jpgState.data.sizeBytes)}
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 shadow-sm overflow-x-auto bg-white">
                <ReceiptContent tx={transaction} settings={settings} paper={paper} />
              </div>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            {waNotice && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                    {waNotice.filename} ({formatFileSizeKb(waNotice.sizeBytes)}) telah diunduh
                  </p>
                  <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                    Buka chat WhatsApp lalu lampirkan gambar JPG yang baru diunduh.
                  </p>
                </div>
                <a
                  href={waNotice.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold px-3 py-1.5 whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Chat WA</span>
                </a>
              </div>
            )}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <label htmlFor="wa-phone-input" className="sr-only">Nomor WhatsApp pelanggan</label>
              <input
                id="wa-phone-input"
                type="tel"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                placeholder="Nomor WA pelanggan (opsional, mis. 0812...)"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={handleDownloadJpg}
                disabled={jpgState.loading}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold px-3 py-2 text-xs whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>Unduh JPG</span>
              </button>
              <button
                type="button"
                onClick={handleSendWhatsAppJpg}
                disabled={sendingWa || jpgState.loading}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2 text-sm whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{sendingWa ? 'Menyiapkan JPG...' : 'Kirim JPG ke WA'}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {jpgState.data
                ? `Format WhatsApp: Gambar JPG (${jpgState.data.filename} · ${formatFileSizeKb(jpgState.data.sizeBytes)}). Di HP langsung terlampir ke WA; di PC otomatis terunduh untuk dilampirkan.`
                : 'Format WhatsApp: Gambar struk berformat JPG (bukan teks biasa).'}
            </p>
          </div>
        </div>
      </div>
    </>
  );
};
