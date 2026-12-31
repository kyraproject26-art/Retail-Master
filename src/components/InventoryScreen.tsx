import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  QrCode,
  Download,
  Upload,
  PackagePlus,
  ClipboardCheck,
  AlertTriangle,
  CalendarClock,
  FileSpreadsheet,
} from 'lucide-react';
import type {
  FundSource,
  Product,
  RestockRecord,
  StockOpnameRecord,
  UserRole,
} from '../types';
import {
  calculateMarginFromPrices,
  calculateRestockCost,
  computeOpnameItem,
  getExpiryStatus,
  isLowStock,
} from '../lib/inventory';
import {
  exportProductsTemplateExcel,
  exportProductsToExcel,
  parseProductsExcelBuffer,
} from '../lib/excel';
import { formatDateTime, formatRupiah } from '../lib/format';
import { ProductFormModal } from './ProductFormModal';
import { BarcodeModal } from './BarcodeModal';

interface Props {
  products: Product[];
  restocks: RestockRecord[];
  opnames: StockOpnameRecord[];
  userRole: UserRole;
  storeName: string;
  onSaveProduct: (data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>, existingId?: string) => void;
  onDeleteProduct: (id: string) => void;
  onImportProducts: (items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[]) => void;
  onRecordRestock: (payload: {
    productId: string;
    qty: number;
    unitCost: number;
    supplierName: string;
    invoiceRef: string;
    costMethod: 'latest' | 'average';
    fundSource: FundSource;
    notes?: string;
  }) => void;
  onRecordOpname: (payload: {
    items: Array<{ productId: string; physicalStock: number }>;
    notes?: string;
  }) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type InvTab = 'products' | 'restock' | 'opname';

export const InventoryScreen: React.FC<Props> = ({
  products,
  restocks,
  opnames,
  userRole,
  storeName,
  onSaveProduct,
  onDeleteProduct,
  onImportProducts,
  onRecordRestock,
  onRecordOpname,
  onToast,
}) => {
  const isAdmin = userRole === 'admin';
  const [subTab, setSubTab] = useState<InvTab>('products');
  const [search, setSearch] = useState('');
  const [filterAlert, setFilterAlert] = useState<'all' | 'low' | 'expiry'>('all');

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showProductForm, setShowProductForm] = useState(false);
  const [barcodeProduct, setBarcodeProduct] = useState<Product | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Restock form state
  const [rsProductId, setRsProductId] = useState(products[0]?.id ?? '');
  const [rsQty, setRsQty] = useState('10');
  const [rsUnitCost, setRsUnitCost] = useState(String(products[0]?.costPrice ?? 0));
  const [rsSupplier, setRsSupplier] = useState('');
  const [rsInvoice, setRsInvoice] = useState('');
  const [rsMethod, setRsMethod] = useState<'average' | 'latest'>('average');
  const [rsFund, setRsFund] = useState<FundSource>('kas_laci');
  const [rsNotes, setRsNotes] = useState('');

  // Opname state
  const [opnameDraft, setOpnameDraft] = useState<Record<string, string>>({});
  const [opnameNotes, setOpnameNotes] = useState('');

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category))).sort(),
    [products],
  );

  const lowCount = useMemo(() => products.filter(isLowStock).length, [products]);
  const expiryCount = useMemo(
    () =>
      products.filter((p) => {
        const s = getExpiryStatus(p.expiryDate);
        return s === 'expired' || s === 'expiring_soon';
      }).length,
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (filterAlert === 'low' && !isLowStock(p)) return false;
      if (filterAlert === 'expiry') {
        const s = getExpiryStatus(p.expiryDate);
        if (s !== 'expired' && s !== 'expiring_soon') return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, filterAlert]);

  const handleExportExcel = () => {
    exportProductsToExcel(products);
    onToast('Data produk berhasil diekspor ke file Excel (.xlsx).', 'success');
  };

  const handleDownloadTemplate = () => {
    exportProductsTemplateExcel();
    onToast('Template Excel impor produk berhasil diunduh.', 'info');
  };

  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const buffer = reader.result as ArrayBuffer;
        const parsed = parseProductsExcelBuffer(buffer);
        if (parsed.length === 0) {
          onToast('Tidak ada baris produk valid di file Excel.', 'error');
          return;
        }
        onImportProducts(parsed);
        onToast(`${parsed.length} produk berhasil diimpor dari Excel.`, 'success');
      } catch {
        onToast('Gagal membaca file Excel. Pastikan format .xlsx / .xls / .csv valid.', 'error');
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const selectedRestockProduct = products.find((p) => p.id === rsProductId) ?? products[0];
  const restockQtyNum = Math.max(0, Math.floor(Number(rsQty) || 0));
  const restockCostNum = Math.max(0, Number(rsUnitCost) || 0);
  const restockTotal = restockQtyNum * restockCostNum;
  const projectedCost = selectedRestockProduct
    ? calculateRestockCost(
        selectedRestockProduct.stock,
        selectedRestockProduct.costPrice,
        restockQtyNum,
        restockCostNum,
        rsMethod,
      )
    : 0;

  const handleRestockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRestockProduct) return;
    if (restockQtyNum <= 0) {
      onToast('Jumlah barang masuk harus lebih dari 0.', 'error');
      return;
    }
    onRecordRestock({
      productId: selectedRestockProduct.id,
      qty: restockQtyNum,
      unitCost: restockCostNum,
      supplierName: rsSupplier.trim() || 'Supplier Umum',
      invoiceRef: rsInvoice.trim() || `PO-${Date.now().toString().slice(-6)}`,
      costMethod: rsMethod,
      fundSource: rsFund,
      notes: rsNotes.trim() || undefined,
    });
    setRsSupplier('');
    setRsInvoice('');
    setRsNotes('');
  };

  const opnamePreviewItems = useMemo(() => {
    return products
      .filter((p) => opnameDraft[p.id] !== undefined && opnameDraft[p.id] !== '')
      .map((p) => computeOpnameItem(p, Number(opnameDraft[p.id])))
      .filter((i) => i.diffQty !== 0);
  }, [products, opnameDraft]);

  const opnameTotalDiff = opnamePreviewItems.reduce((sum, i) => sum + i.diffValue, 0);

  const handleOpnameSubmit = () => {
    if (opnamePreviewItems.length === 0) {
      onToast('Tidak ada selisih stok fisik yang dimasukkan.', 'info');
      return;
    }
    onRecordOpname({
      items: opnamePreviewItems.map((i) => ({ productId: i.productId, physicalStock: i.physicalStock })),
      notes: opnameNotes.trim() || undefined,
    });
    setOpnameDraft({});
    setOpnameNotes('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Produk, Stok &amp; Kulakan
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
            {products.length} SKU · {lowCount} stok menipis · {expiryCount} perlu cek kadaluarsa
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('products')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              subTab === 'products'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Daftar Produk
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setSubTab('restock')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  subTab === 'restock'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Kulakan / Restock
              </button>
              <button
                type="button"
                onClick={() => setSubTab('opname')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  subTab === 'opname'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Stock Opname
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub-tab 1: Product Directory */}
      {subTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, barcode, atau kategori..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setFilterAlert('all')}
                  className={`px-2.5 py-1 rounded text-xs font-medium ${
                    filterAlert === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Semua
                </button>
                <button
                  type="button"
                  onClick={() => setFilterAlert('low')}
                  className={`px-2.5 py-1 rounded text-xs font-medium ${
                    filterAlert === 'low' ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Menipis ({lowCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterAlert('expiry')}
                  className={`px-2.5 py-1 rounded text-xs font-medium ${
                    filterAlert === 'expiry' ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Kadaluarsa ({expiryCount})
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                    onChange={handleImportExcel}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    title="Unduh contoh format Excel"
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    <span className="hidden sm:inline">Template</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Impor Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-600/50 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(null);
                      setShowProductForm(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah Produk</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-sm border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/40">
                  <th className="py-3 px-4">Barang / Barcode</th>
                  <th className="py-3 px-3">Kategori</th>
                  {isAdmin && <th className="py-3 px-3 text-right">Harga Awal</th>}
                  <th className="py-3 px-3 text-right">Harga Jual</th>
                  {isAdmin && <th className="py-3 px-3 text-right">Margin</th>}
                  <th className="py-3 px-3 text-right">Stok</th>
                  <th className="py-3 px-3">Kadaluarsa</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 8 : 6} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      Tidak ada produk yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => {
                    const m = calculateMarginFromPrices(p.costPrice, p.sellPrice);
                    const low = isLowStock(p);
                    const exp = getExpiryStatus(p.expiryDate);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{p.name}</p>
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                            {p.barcode} · {p.unit}
                            {p.tiers.length > 0 && ` · ${p.tiers.length} tingkat grosir`}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300">
                          {p.category}
                        </td>
                        {isAdmin && (
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {formatRupiah(p.costPrice)}
                          </td>
                        )}
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                          {formatRupiah(p.sellPrice)}
                        </td>
                        {isAdmin && (
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                            <span className={m.marginAmount < 0 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-medium'}>
                              {formatRupiah(m.marginAmount)}
                              <span className="block text-[11px] opacity-80">{m.marginPercent}%</span>
                            </span>
                          </td>
                        )}
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <span className={`inline-flex items-center justify-end gap-1 ${low ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-slate-800 dark:text-slate-200'}`}>
                            {low && <AlertTriangle className="w-3.5 h-3.5" />}
                            {p.stock}
                          </span>
                          <span className="block text-[11px] text-slate-400">min {p.minStock}</span>
                        </td>
                        <td className="py-3 px-3 text-xs tabular-nums">
                          {!p.expiryDate ? (
                            <span className="text-slate-400">-</span>
                          ) : exp === 'expired' ? (
                            <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                              <CalendarClock className="w-3.5 h-3.5" />
                              {p.expiryDate} (Lewat)
                            </span>
                          ) : exp === 'expiring_soon' ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                              <CalendarClock className="w-3.5 h-3.5" />
                              {p.expiryDate} (&le;30 hr)
                            </span>
                          ) : (
                            <span className="text-slate-600 dark:text-slate-400">{p.expiryDate}</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setBarcodeProduct(p)}
                              aria-label={`Cetak barcode ${p.name}`}
                              title="Cetak Barcode / QR"
                              className="p-1.5 rounded-md text-slate-500 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <QrCode className="w-4 h-4" />
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingProduct(p);
                                    setShowProductForm(true);
                                  }}
                                  aria-label={`Edit ${p.name}`}
                                  title="Edit Produk"
                                  className="p-1.5 rounded-md text-slate-500 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteProduct(p.id)}
                                  aria-label={`Hapus ${p.name}`}
                                  title="Hapus Produk"
                                  className="p-1.5 rounded-md text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Restock / Kulakan */}
      {subTab === 'restock' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <form
            onSubmit={handleRestockSubmit}
            className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 self-start"
          >
            <div className="flex items-center gap-2">
              <PackagePlus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Catat Barang Masuk (Kulakan)
              </h2>
            </div>

            <div>
              <label htmlFor="rs-product" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Pilih Produk
              </label>
              <select
                id="rs-product"
                value={rsProductId}
                onChange={(e) => {
                  const id = e.target.value;
                  setRsProductId(id);
                  const found = products.find((p) => p.id === id);
                  if (found) setRsUnitCost(String(found.costPrice));
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Stok: {p.stock} {p.unit})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="rs-qty" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Qty Masuk
                </label>
                <input
                  id="rs-qty"
                  type="number"
                  min={1}
                  value={rsQty}
                  onChange={(e) => setRsQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="rs-cost" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Harga Beli / Unit (Rp)
                </label>
                <input
                  id="rs-cost"
                  type="number"
                  min={0}
                  value={rsUnitCost}
                  onChange={(e) => setRsUnitCost(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="rs-supplier" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nama Supplier
                </label>
                <input
                  id="rs-supplier"
                  type="text"
                  value={rsSupplier}
                  onChange={(e) => setRsSupplier(e.target.value)}
                  placeholder="mis. PT Indofood"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="rs-invoice" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  No. Nota / PO
                </label>
                <input
                  id="rs-invoice"
                  type="text"
                  value={rsInvoice}
                  onChange={(e) => setRsInvoice(e.target.value)}
                  placeholder="PO-001"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="rs-method" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Perbarui Modal
                </label>
                <select
                  id="rs-method"
                  value={rsMethod}
                  onChange={(e) => setRsMethod(e.target.value as 'average' | 'latest')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="average">Rata-rata Tertimbang</option>
                  <option value="latest">Harga Terbaru</option>
                </select>
              </div>
              <div>
                <label htmlFor="rs-fund" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Sumber Dana Kas
                </label>
                <select
                  id="rs-fund"
                  value={rsFund}
                  onChange={(e) => setRsFund(e.target.value as FundSource)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="kas_laci">Kas Laci Tunai</option>
                  <option value="bank_qris">Rekening Bank / QRIS</option>
                </select>
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Total Pengeluaran Kulakan</span>
                <span className="font-mono font-bold text-red-600 dark:text-red-400 tabular-nums">
                  {formatRupiah(restockTotal)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Proyeksi Harga Awal Baru</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatRupiah(projectedCost)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
            >
              Simpan Kulakan &amp; Catat Pengeluaran
            </button>
          </form>

          <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                Riwayat Kulakan / Restock ({restocks.length})
              </h3>
            </div>
            <table className="w-full text-sm border-collapse min-w-[540px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">Tanggal / Nota</th>
                  <th className="py-2.5 px-3">Produk &amp; Supplier</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-4 text-right">Total Biaya</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {restocks.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500 text-sm">
                      Belum ada catatan kulakan.
                    </td>
                  </tr>
                ) : (
                  restocks.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-mono font-medium text-slate-900 dark:text-white">{r.invoiceRef}</p>
                        <p className="text-slate-500">{formatDateTime(r.createdAt)}</p>
                      </td>
                      <td className="py-3 px-3 text-xs">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{r.productName}</p>
                        <p className="text-slate-500">{r.supplierName} · {r.fundSource === 'kas_laci' ? 'Kas Laci' : 'Bank/QRIS'}</p>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                        +{r.qty} @ {formatRupiah(r.unitCost)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-red-600 dark:text-red-400 text-xs">
                        -{formatRupiah(r.totalCost)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Stock Opname */}
      {subTab === 'opname' && isAdmin && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  Stock Opname (Penyesuaian Stok Fisik)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Isi jumlah fisik di rak toko untuk produk yang memiliki selisih. Nilai selisih otomatis tercatat ke Laporan Laba Rugi &amp; Audit Log.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`font-mono text-xs font-semibold tabular-nums ${opnameTotalDiff < 0 ? 'text-red-600 dark:text-red-400' : opnameTotalDiff > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                  {opnamePreviewItems.length} selisih ({formatRupiah(opnameTotalDiff)})
                </span>
                <button
                  type="button"
                  onClick={handleOpnameSubmit}
                  disabled={opnamePreviewItems.length === 0}
                  className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-45 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Terapkan Opname
                </button>
              </div>
            </div>

            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
              <input
                type="text"
                value={opnameNotes}
                onChange={(e) => setOpnameNotes(e.target.value)}
                placeholder="Catatan opname (mis. Cek fisik rak akhir bulan)..."
                aria-label="Catatan stock opname"
                className="w-full max-w-md rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
              />
            </div>

            <div className="overflow-x-auto max-h-[420px]">
              <table className="w-full text-sm border-collapse min-w-[640px]">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Produk</th>
                    <th className="py-2.5 px-3 text-right">Stok Sistem</th>
                    <th className="py-2.5 px-3 text-center">Stok Fisik</th>
                    <th className="py-2.5 px-3 text-right">Selisih Qty</th>
                    <th className="py-2.5 px-4 text-right">Dampak Modal (Rp)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {products.map((p) => {
                    const raw = opnameDraft[p.id];
                    const hasVal = raw !== undefined && raw !== '';
                    const computed = hasVal ? computeOpnameItem(p, Number(raw)) : null;
                    return (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{p.name}</p>
                          <p className="text-[11px] font-mono text-slate-400">{p.barcode} · Modal {formatRupiah(p.costPrice)}</p>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {p.stock} {p.unit}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="number"
                            min={0}
                            aria-label={`Stok fisik ${p.name}`}
                            value={raw ?? ''}
                            placeholder={String(p.stock)}
                            onChange={(e) =>
                              setOpnameDraft((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-center font-mono text-sm tabular-nums"
                          />
                        </td>
                        <td className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${!computed || computed.diffQty === 0 ? 'text-slate-400' : computed.diffQty < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          {computed ? `${computed.diffQty > 0 ? '+' : ''}${computed.diffQty}` : '0'}
                        </td>
                        <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${!computed || computed.diffValue === 0 ? 'text-slate-400' : computed.diffValue < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          {computed ? formatRupiah(computed.diffValue) : 'Rp 0'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {opnames.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white mb-3">
                Riwayat Stock Opname
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {opnames.map((o) => (
                  <div key={o.id} className="py-2.5 flex items-center justify-between text-xs gap-4">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {formatDateTime(o.createdAt)} · {o.userName}
                      </p>
                      <p className="text-slate-500">
                        {o.items.length} item disesuaikan{o.notes ? ` — ${o.notes}` : ''}
                      </p>
                    </div>
                    <span className={`font-mono font-semibold tabular-nums ${o.totalDiffValue < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {formatRupiah(o.totalDiffValue)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {showProductForm && (
        <ProductFormModal
          product={editingProduct}
          categories={categories}
          onSave={(data, id) => {
            onSaveProduct(data, id);
            setShowProductForm(false);
            setEditingProduct(null);
          }}
          onClose={() => {
            setShowProductForm(false);
            setEditingProduct(null);
          }}
        />
      )}

      {barcodeProduct && (
        <BarcodeModal
          product={barcodeProduct}
          storeName={storeName}
          onClose={() => setBarcodeProduct(null)}
        />
      )}
    </div>
  );
};
