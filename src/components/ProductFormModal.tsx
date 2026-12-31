import React, { useMemo, useState } from 'react';
import { X, Plus, Trash2, Calculator } from 'lucide-react';
import type { Product, TierPrice } from '../types';
import {
  calculateMarginFromPrices,
  calculatePriceFromMarginAmount,
  calculatePriceFromMarginPercent,
} from '../lib/inventory';
import { formatRupiah } from '../lib/format';

interface Props {
  product?: Product | null;
  categories: string[];
  onSave: (data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>, existingId?: string) => void;
  onClose: () => void;
}

const DEFAULT_UNITS = ['Pcs', 'Box', 'Kg', 'Renteng', 'Sak', 'Pouch', 'Botol', 'Kotak', 'Dus', 'Lusin'];

export const ProductFormModal: React.FC<Props> = ({ product, categories, onSave, onClose }) => {
  const initialMargin = calculateMarginFromPrices(product?.costPrice ?? 10000, product?.sellPrice ?? 12500);

  const [barcode, setBarcode] = useState(product?.barcode ?? '');
  const [name, setName] = useState(product?.name ?? '');
  const [category, setCategory] = useState(product?.category ?? (categories[0] || 'Sembako'));
  const [unit, setUnit] = useState(product?.unit ?? 'Pcs');
  const [costPrice, setCostPrice] = useState<string>(String(product?.costPrice ?? 0));
  const [sellPrice, setSellPrice] = useState<string>(String(product?.sellPrice ?? 0));
  const [marginRp, setMarginRp] = useState<string>(String(product ? initialMargin.marginAmount : 0));
  const [marginPct, setMarginPct] = useState<string>(String(product ? initialMargin.marginPercent : 0));
  const [stock, setStock] = useState<string>(String(product?.stock ?? 0));
  const [minStock, setMinStock] = useState<string>(String(product?.minStock ?? 5));
  const [expiryDate, setExpiryDate] = useState(product?.expiryDate ?? '');
  const [tiers, setTiers] = useState<TierPrice[]>(product?.tiers ?? []);
  const [error, setError] = useState('');

  const allCategoryOptions = useMemo(() => {
    const base = new Set(['Sembako', 'Minuman', 'Makanan Instan', 'Snack', 'Kebutuhan Rumah', 'Perawatan Diri', 'Umum', ...categories]);
    if (category) base.add(category);
    return Array.from(base);
  }, [categories, category]);

  const handleCostChange = (val: string) => {
    setCostPrice(val);
    const c = Number(val) || 0;
    const s = Number(sellPrice) || 0;
    const res = calculateMarginFromPrices(c, s);
    setMarginRp(String(res.marginAmount));
    setMarginPct(String(res.marginPercent));
  };

  const handleSellChange = (val: string) => {
    setSellPrice(val);
    const c = Number(costPrice) || 0;
    const s = Number(val) || 0;
    const res = calculateMarginFromPrices(c, s);
    setMarginRp(String(res.marginAmount));
    setMarginPct(String(res.marginPercent));
  };

  const handleMarginRpChange = (val: string) => {
    setMarginRp(val);
    const c = Number(costPrice) || 0;
    const m = Number(val) || 0;
    const res = calculatePriceFromMarginAmount(c, m);
    setSellPrice(String(res.sellPrice));
    setMarginPct(String(res.marginPercent));
  };

  const handleMarginPctChange = (val: string) => {
    setMarginPct(val);
    const c = Number(costPrice) || 0;
    const p = Number(val) || 0;
    const res = calculatePriceFromMarginPercent(c, p);
    setSellPrice(String(res.sellPrice));
    setMarginRp(String(res.marginAmount));
  };

  const addTier = () => {
    const lastQty = tiers.length > 0 ? tiers[tiers.length - 1].minQty + 5 : 6;
    const suggested = Math.max(Number(costPrice) || 0, Math.round((Number(sellPrice) || 0) * 0.92));
    setTiers((prev) => [...prev, { minQty: lastQty, price: suggested }]);
  };

  const updateTier = (idx: number, field: 'minQty' | 'price', val: string) => {
    setTiers((prev) =>
      prev.map((t, i) => (i === idx ? { ...t, [field]: Math.max(0, Number(val) || 0) } : t)),
    );
  };

  const removeTier = (idx: number) => {
    setTiers((prev) => prev.filter((_, i) => i !== idx));
  };

  const generateBarcode = () => {
    const code = `899${Math.floor(1000000000 + Math.random() * 8999999999)}`;
    setBarcode(code);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Nama barang wajib diisi.');
      return;
    }
    const cleanBarcode = barcode.trim() || `SKU-${Date.now().toString().slice(-6)}`;
    const c = Math.max(0, Number(costPrice) || 0);
    const s = Math.max(0, Number(sellPrice) || 0);
    if (s <= 0) {
      setError('Harga jual harus lebih besar dari Rp 0.');
      return;
    }
    const cleanTiers = tiers
      .filter((t) => t.minQty >= 2 && t.price >= 0)
      .sort((a, b) => a.minQty - b.minQty);

    onSave(
      {
        barcode: cleanBarcode,
        name: name.trim(),
        category: category.trim() || 'Umum',
        unit: unit.trim() || 'Pcs',
        costPrice: c,
        sellPrice: s,
        stock: Math.max(0, Math.floor(Number(stock) || 0)),
        minStock: Math.max(0, Math.floor(Number(minStock) || 0)),
        expiryDate: expiryDate || undefined,
        tiers: cleanTiers,
      },
      product?.id,
    );
  };

  const numCost = Number(costPrice) || 0;
  const numMarginRp = Number(marginRp) || 0;
  const isLoss = numMarginRp < 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={product ? 'Edit Produk' : 'Tambah Produk Baru'}
    >
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            {product ? 'Edit Produk' : 'Tambah Produk Baru'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form produk"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prd-barcode" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kode Barcode / SKU
              </label>
              <div className="flex gap-2">
                <input
                  id="prd-barcode"
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="8992761111011"
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <button
                  type="button"
                  onClick={generateBarcode}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Auto
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="prd-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Barang *
              </label>
              <input
                id="prd-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Tepung Terigu 1kg"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label htmlFor="prd-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kategori
              </label>
              <input
                id="prd-category"
                list="rm-category-list"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <datalist id="rm-category-list">
                {allCategoryOptions.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="prd-unit" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Satuan
              </label>
              <select
                id="prd-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {DEFAULT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Real-time two-way margin calculator */}
          <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/25 p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <h4 className="font-semibold text-sm text-slate-900 dark:text-white">
                  Kalkulator Harga &amp; Margin Dua Arah
                </h4>
              </div>
              <span className={`text-xs font-semibold tabular-nums ${isLoss ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                {isLoss ? 'Rugi ' : 'Untung '}
                {formatRupiah(numMarginRp)} ({marginPct}%)
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="prd-cost" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Harga Awal (Rp)
                </label>
                <input
                  id="prd-cost"
                  type="number"
                  min={0}
                  step="any"
                  value={costPrice}
                  onChange={(e) => handleCostChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label htmlFor="prd-sell" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Harga Jual (Rp)
                </label>
                <input
                  id="prd-sell"
                  type="number"
                  min={0}
                  step="any"
                  value={sellPrice}
                  onChange={(e) => handleSellChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label htmlFor="prd-margin-rp" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Margin (Rp)
                </label>
                <input
                  id="prd-margin-rp"
                  type="number"
                  step="any"
                  value={marginRp}
                  onChange={(e) => handleMarginRpChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label htmlFor="prd-margin-pct" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Margin (%)
                </label>
                <input
                  id="prd-margin-pct"
                  type="number"
                  step="any"
                  value={marginPct}
                  onChange={(e) => handleMarginPctChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>
            <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-400">
              Ubah Harga Jual untuk menghitung margin otomatis, atau isi target Margin (%) / Margin (Rp) untuk menentukan Harga Jual.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="prd-stock" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Stok Saat Ini
              </label>
              <input
                id="prd-stock"
                type="number"
                min={0}
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label htmlFor="prd-min-stock" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Batas Stok Minimum
              </label>
              <input
                id="prd-min-stock"
                type="number"
                min={0}
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label htmlFor="prd-expiry" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kadaluarsa (Opsional)
              </label>
              <input
                id="prd-expiry"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {/* Tiered Wholesale Pricing */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h4 className="font-semibold text-sm text-slate-900 dark:text-white">
                  Harga Grosir Bertingkat (Opsional)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Harga otomatis berubah di kasir saat jumlah beli mencapai batas minimum.
                </p>
              </div>
              <button
                type="button"
                onClick={addTier}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Tingkat</span>
              </button>
            </div>

            {tiers.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                Belum ada harga grosir. Produk akan selalu menggunakan harga eceran.
              </p>
            ) : (
              <div className="space-y-2">
                {tiers.map((t, idx) => {
                  const tm = calculateMarginFromPrices(numCost, t.price);
                  return (
                    <div key={idx} className="flex flex-wrap items-center gap-2.5">
                      <label className="text-xs text-slate-600 dark:text-slate-400">Min. Beli</label>
                      <input
                        type="number"
                        min={2}
                        aria-label={`Minimum qty grosir tingkat ${idx + 1}`}
                        value={t.minQty}
                        onChange={(e) => updateTier(idx, 'minQty', e.target.value)}
                        className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm font-mono tabular-nums"
                      />
                      <label className="text-xs text-slate-600 dark:text-slate-400">Harga Rp</label>
                      <input
                        type="number"
                        min={0}
                        aria-label={`Harga grosir tingkat ${idx + 1}`}
                        value={t.price}
                        onChange={(e) => updateTier(idx, 'price', e.target.value)}
                        className="w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm font-mono tabular-nums"
                      />
                      <span className={`text-xs font-mono tabular-nums ${tm.marginAmount < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                        Margin {formatRupiah(tm.marginAmount)} ({tm.marginPercent}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => removeTier(idx)}
                        aria-label={`Hapus tingkat grosir ${idx + 1}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 ml-auto"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {error && (
            <p className="text-sm text-red-600 dark:text-red-400 font-medium" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
            >
              {product ? 'Simpan Perubahan' : 'Tambahkan Produk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
