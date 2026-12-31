import React from 'react';
import { X, RotateCcw, Trash2 } from 'lucide-react';
import type { HoldCart } from '../types';
import { formatDateTime, formatRupiah } from '../lib/format';
import { calculateCartTotals } from '../lib/pos';

interface Props {
  holdCarts: HoldCart[];
  taxEnabled: boolean;
  taxRate: number;
  onRestore: (hold: HoldCart) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export const HoldCartsModal: React.FC<Props> = ({
  holdCarts,
  taxEnabled,
  taxRate,
  onRestore,
  onDelete,
  onClose,
}) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print"
    role="dialog"
    aria-modal="true"
    aria-label="Daftar Transaksi Ditahan"
  >
    <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
          Transaksi Ditahan ({holdCarts.length})
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup daftar transaksi ditahan"
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
        {holdCarts.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Tidak ada keranjang belanja yang sedang ditahan.
          </p>
        ) : (
          holdCarts.map((h) => {
            const totals = calculateCartTotals(
              h.items,
              h.orderDiscountType,
              h.orderDiscountValue,
              taxEnabled,
              taxRate,
            );
            return (
              <div key={h.id} className="p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                    {h.label}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {totals.itemCount} item · {formatRupiah(totals.grandTotal)} · {formatDateTime(h.createdAt)}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                    Oleh {h.userName}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRestore(h)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Lanjutkan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(h.id)}
                    aria-label={`Hapus transaksi ditahan ${h.label}`}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  </div>
);
