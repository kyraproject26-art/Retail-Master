import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Camera,
  Plus,
  Minus,
  Trash2,
  Truck,
  Banknote,
  Building2,
  Printer,
  Save,
  ArrowRightLeft,
  ScanLine,
  CornerDownLeft,
  X,
  ReceiptText,
  Sparkles,
} from 'lucide-react';
import type {
  FundSource,
  Product,
  PurchaseCartItem,
  RestockRecord,
  StoreSettings,
} from '../types';
import {
  calculatePurchaseItemSubtotal,
  calculatePurchaseTotals,
  createPurchaseCartItem,
  generatePurchaseRef,
  validatePurchaseCheckout,
} from '../lib/purchase';
import { createHidScanDetector } from '../lib/devices';
import { formatRupiah } from '../lib/format';
import { CameraScannerModal } from './CameraScannerModal';

interface Props {
  products: Product[];
  restocks: RestockRecord[];
  settings: StoreSettings;
  printerConnected?: boolean;
  printerName?: string;
  scannerDetected?: boolean;
  onScannerActivity?: () => void;
  onCompletePurchase: (payload: {
    items: PurchaseCartItem[];
    supplierName: string;
    invoiceRef: string;
    costMethod: 'latest' | 'average';
    fundSource: FundSource;
    discountAmount: number;
    shippingCost: number;
    notes?: string;
    printReceipt: boolean;
  }) => void;
  onSwitchToPos: () => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const MAX_RESULTS = 10;

export const PurchaseScreen: React.FC<Props> = ({
  products,
  restocks,
  settings,
  printerConnected = false,
  printerName,
  scannerDetected = false,
  onScannerActivity,
  onCompletePurchase,
  onSwitchToPos,
  onToast,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [cart, setCart] = useState<PurchaseCartItem[]>([]);
  const [supplierName, setSupplierName] = useState('');
  const [invoiceRef, setInvoiceRef] = useState(() => generatePurchaseRef());
  const [costMethod, setCostMethod] = useState<'latest' | 'average'>('average');
  const [fundSource, setFundSource] = useState<FundSource>('bank_qris');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [shippingCost, setShippingCost] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [showMobileCart, setShowMobileCart] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const searchRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (settings.autoFocusScanner) {
      searchRef.current?.focus();
    }
  }, [settings.autoFocusScanner]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const supplierSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const r of restocks) {
      if (r.supplierName?.trim()) set.add(r.supplierName.trim());
    }
    return Array.from(set).slice(0, 8);
  }, [restocks]);

  const searchQuery = searchInput.trim().toLowerCase();

  const searchResults = useMemo(() => {
    if (!searchQuery) return [];
    const exactOrPrefix: Product[] = [];
    const partial: Product[] = [];
    for (const p of products) {
      const code = p.barcode.toLowerCase();
      const name = p.name.toLowerCase();
      if (code === searchQuery || code.startsWith(searchQuery) || name.startsWith(searchQuery)) {
        exactOrPrefix.push(p);
      } else if (code.includes(searchQuery) || name.includes(searchQuery)) {
        partial.push(p);
      }
    }
    return [...exactOrPrefix, ...partial].slice(0, MAX_RESULTS);
  }, [products, searchQuery]);

  useEffect(() => {
    setHighlightIdx(0);
    setDropdownOpen(Boolean(searchQuery));
  }, [searchQuery]);

  const totals = useMemo(
    () => calculatePurchaseTotals(cart, discountAmount, shippingCost),
    [cart, discountAmount, shippingCost],
  );

  const addProduct = (product: Product) => {
    setErrorMsg('');
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id);
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, qty: it.qty + 1 } : it));
      }
      return [...prev, createPurchaseCartItem(product, 1)];
    });
    setSearchInput('');
    setDropdownOpen(false);
    searchRef.current?.focus();
  };

  const handleBarcodeMatch = (rawCode: string, fromScanner = false) => {
    const code = rawCode.trim().toLowerCase();
    if (!code) return;
    if (fromScanner) onScannerActivity?.();

    const exact = products.find((p) => p.barcode.toLowerCase() === code);
    if (exact) {
      addProduct(exact);
      onToast(`Ditambahkan ke daftar beli: ${exact.name}`, 'success');
      return;
    }
    if (searchResults.length > 0 && !fromScanner) {
      addProduct(searchResults[Math.min(highlightIdx, searchResults.length - 1)]);
      return;
    }
    const partialMatches = products.filter(
      (p) => p.barcode.toLowerCase().includes(code) || p.name.toLowerCase().includes(code),
    );
    if (partialMatches.length === 1) {
      addProduct(partialMatches[0]);
      onToast(`Ditambahkan ke daftar beli: ${partialMatches[0].name}`, 'success');
      return;
    }
    if (partialMatches.length > 1) {
      setSearchInput(rawCode.trim());
      setDropdownOpen(true);
      return;
    }
    onToast(`Produk / kode "${rawCode}" tidak ditemukan.`, 'error');
  };

  // Global HID hardware barcode scanner listener
  useEffect(() => {
    if (!settings.autoFocusScanner) return;
    const detector = createHidScanDetector({ maxCharIntervalMs: 65, minLength: 4 });

    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const inOtherField =
        target !== searchRef.current &&
        (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable);

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (inOtherField) {
        const scanned = detector.feed(e.key, e.timeStamp);
        if (scanned) {
          e.preventDefault();
          handleBarcodeMatch(scanned, true);
        }
        return;
      }

      if (target !== searchRef.current && e.key.length === 1 && searchRef.current) {
        searchRef.current.focus();
      }
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && searchResults.length > 0) {
      e.preventDefault();
      setDropdownOpen(true);
      setHighlightIdx((i) => Math.min(searchResults.length - 1, i + 1));
      return;
    }
    if (e.key === 'ArrowUp' && searchResults.length > 0) {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === 'Escape') {
      setDropdownOpen(false);
      setSearchInput('');
      return;
    }
    if (e.key === 'Enter' && searchInput.trim()) {
      e.preventDefault();
      handleBarcodeMatch(searchInput, false);
    }
  };

  const updateQty = (productId: string, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((i) => i.productId !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, qty: Math.floor(qty) } : i)),
    );
  };

  const updateUnitCost = (productId: string, unitCost: number) => {
    setCart((prev) =>
      prev.map((i) =>
        i.productId === productId ? { ...i, unitCost: Math.max(0, Math.round(unitCost)) } : i,
      ),
    );
  };

  const handleSubmit = (printReceipt: boolean) => {
    setErrorMsg('');
    const validation = validatePurchaseCheckout(cart, supplierName);
    if (!validation.valid) {
      setErrorMsg(validation.error || 'Data pembelian belum lengkap.');
      return;
    }
    onCompletePurchase({
      items: cart,
      supplierName: supplierName.trim(),
      invoiceRef: invoiceRef.trim() || generatePurchaseRef(),
      costMethod,
      fundSource,
      discountAmount: Math.max(0, discountAmount || 0),
      shippingCost: Math.max(0, shippingCost || 0),
      notes: notes.trim() || undefined,
      printReceipt,
    });
    setCart([]);
    setDiscountAmount(0);
    setShippingCost(0);
    setNotes('');
    setInvoiceRef(generatePurchaseRef());
    setShowMobileCart(false);
    searchRef.current?.focus();
  };

  return (
    <div className="flex flex-col gap-2.5 lg:h-[calc(100vh-1.75rem)] lg:overflow-hidden">
      {/* Grand Mode Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-950 via-indigo-800 to-slate-800 text-white shadow-sm shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white/15 border border-white/25 text-white text-[10px] font-bold tracking-widest uppercase shrink-0">
            <Truck className="w-3 h-3" />
            MODE BELI
          </span>
          <span className="text-sm font-display font-bold tracking-tight truncate">
            Pembelian &amp; Kulakan Supplier
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-400/20 border border-indigo-300/30 text-[10px] font-semibold text-indigo-100 whitespace-nowrap shrink-0">
            <ScanLine className="w-3 h-3" />
            {scannerDetected ? 'Scanner Terhubung' : 'Scanner Auto-Siap'}
          </span>
          {printerConnected && (
            <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 border border-white/20 text-[10px] font-semibold text-white whitespace-nowrap shrink-0" title={printerName}>
              <Printer className="w-3 h-3" />
              {printerName ? printerName.slice(0, 14) : 'Printer Siap'}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onSwitchToPos}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold text-teal-950 bg-teal-50 hover:bg-white shadow-sm whitespace-nowrap shrink-0 transition-colors"
        >
          <ArrowRightLeft className="w-3.5 h-3.5" />
          <span>Pindah ke Mode JUAL</span>
        </button>
      </div>

      {/* Full-Width Smart Search / Barcode Bar */}
      <div ref={searchBoxRef} className="relative shrink-0 z-20">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-indigo-700 dark:text-indigo-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onFocus={() => {
                if (searchQuery) setDropdownOpen(true);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="Scan barcode atau ketik nama / kode barang yang akan dibeli..."
              aria-label="Scan barcode atau cari barang pembelian"
              autoComplete="off"
              className="w-full rounded-xl border-2 border-indigo-600/60 dark:border-indigo-500/70 bg-white dark:bg-slate-900 pl-10 pr-9 py-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-normal shadow-sm focus:outline-none focus:ring-4 focus:ring-indigo-500/20 focus:border-indigo-600 transition-all"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Bersihkan pencarian"
                onClick={() => {
                  setSearchInput('');
                  setDropdownOpen(false);
                  searchRef.current?.focus();
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowCamera(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-slate-800 shadow-sm whitespace-nowrap shrink-0 transition-colors"
          >
            <Camera className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
            <span className="hidden sm:inline">Scan Kamera</span>
          </button>
        </div>

        {/* Instant Search Results Dropdown (NO stock counts shown) */}
        {dropdownOpen && searchQuery && (
          <div
            role="listbox"
            aria-label="Hasil pencarian barang pembelian"
            className="absolute left-0 right-0 mt-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden max-h-80 overflow-y-auto"
          >
            {searchResults.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Tidak ada barang yang cocok dengan &ldquo;<span className="font-semibold text-slate-700 dark:text-slate-200">{searchInput}</span>&rdquo;.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {searchResults.map((p, idx) => {
                  const active = idx === highlightIdx;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => addProduct(p)}
                      className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                        active
                          ? 'bg-indigo-50 dark:bg-indigo-950/60'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-[10px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded shrink-0 whitespace-nowrap">
                          {p.barcode}
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {p.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 whitespace-nowrap">
                        <span className="font-mono font-bold text-sm text-indigo-700 dark:text-indigo-400 tabular-nums">
                          {formatRupiah(p.costPrice)}
                          <span className="font-sans font-normal text-[10px] text-slate-500">/{p.unit}</span>
                        </span>
                        <CornerDownLeft className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Split Body: 1/3 Purchase Item List (Left) | 2/3 Grand Summary Panel (Right) */}
      <div className="flex-1 flex flex-col lg:flex-row gap-3 min-h-0 lg:overflow-hidden">
        {/* LEFT (~1/3 width): Compact Daftar Item Pembelian */}
        <div
          className={`w-full lg:w-[34%] xl:w-[33%] shrink-0 flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden min-h-[240px] lg:h-full ${
            showMobileCart ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/60 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <ReceiptText className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
              <h2 className="font-display font-bold text-xs text-slate-900 dark:text-white truncate">
                Daftar Item Beli
              </h2>
              <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-100/80 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-300 tabular-nums shrink-0">
                {cart.length} · {totals.itemCount} unit
              </span>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setErrorMsg('');
                  searchRef.current?.focus();
                }}
                title="Kosongkan daftar pembelian"
                className="p-1 rounded-md text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800 flex items-center justify-center mb-3">
                <ScanLine className="w-6 h-6 text-indigo-700 dark:text-indigo-400" />
              </div>
              <p className="font-display font-bold text-xs text-slate-800 dark:text-slate-200">
                Daftar beli masih kosong
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 max-w-[210px] leading-relaxed">
                Scan barcode atau ketik nama barang di kolom atas untuk membuat nota kulakan.
              </p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {cart.map((item, idx) => {
                const sub = calculatePurchaseItemSubtotal(item);
                return (
                  <div
                    key={item.productId}
                    className="px-3 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex items-start gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-slate-400 mt-0.5 shrink-0">
                          {idx + 1}.
                        </span>
                        <div className="min-w-0">
                          <p
                            className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate leading-tight"
                            title={item.name}
                          >
                            {item.name}
                          </p>
                          <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {item.barcode} · {item.unit}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono font-bold text-xs text-indigo-700 dark:text-indigo-300 tabular-nums shrink-0 whitespace-nowrap">
                        {formatRupiah(sub)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 pl-4">
                      <div className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                        <button
                          type="button"
                          onClick={() => updateQty(item.productId, item.qty - 1)}
                          aria-label={`Kurangi qty ${item.name}`}
                          className="px-1.5 py-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-l-md"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          aria-label={`Qty beli ${item.name}`}
                          value={item.qty}
                          onChange={(e) => updateQty(item.productId, Number(e.target.value) || 0)}
                          className="w-10 text-center text-[11px] font-mono font-bold tabular-nums bg-transparent focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => updateQty(item.productId, item.qty + 1)}
                          aria-label={`Tambah qty ${item.name}`}
                          className="px-1.5 py-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-r-md"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-slate-400">Rp</span>
                        <input
                          type="number"
                          min={0}
                          aria-label={`Harga beli ${item.name}`}
                          value={item.unitCost}
                          onChange={(e) => updateUnitCost(item.productId, Number(e.target.value) || 0)}
                          className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-[11px] font-mono font-bold tabular-nums text-right"
                        />
                        <button
                          type="button"
                          onClick={() => updateQty(item.productId, 0)}
                          aria-label={`Hapus ${item.name}`}
                          className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between text-[11px] shrink-0">
            <span className="text-slate-500 dark:text-slate-400">Subtotal Item</span>
            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
              {formatRupiah(totals.subtotal)}
            </span>
          </div>
        </div>

        {/* Mobile Floating Purchase Toggle */}
        {!showMobileCart && (
          <div className="lg:hidden sticky bottom-16 z-20">
            <button
              type="button"
              onClick={() => setShowMobileCart(true)}
              className="w-full flex items-center justify-between rounded-xl bg-gradient-to-r from-indigo-900 to-indigo-700 text-white px-4 py-3 shadow-lg text-xs font-bold"
            >
              <span className="inline-flex items-center gap-2">
                <Truck className="w-4 h-4" />
                Ringkasan Pembelian ({totals.itemCount} unit)
              </span>
              <span className="font-mono text-sm tabular-nums">{formatRupiah(totals.grandTotal)}</span>
            </button>
          </div>
        )}

        {/* RIGHT (~2/3 width): Grand Ringkasan Pembelian Terminal */}
        <div
          className={`flex-1 min-w-0 flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-md overflow-hidden lg:h-full ${
            showMobileCart ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-indigo-50/50 dark:bg-indigo-950/25 shrink-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
              <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                Ringkasan Pembelian
              </h2>
            </div>
            {showMobileCart && (
              <button
                type="button"
                onClick={() => setShowMobileCart(false)}
                className="lg:hidden px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-300 dark:border-slate-700"
              >
                Lihat Item
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 xl:p-5 space-y-4">
            {/* HERO TOTAL PEMBELIAN CARD */}
            <div className="rounded-2xl bg-gradient-to-br from-indigo-950 via-indigo-800 to-slate-800 text-white p-4 xl:p-5 shadow-lg relative overflow-hidden">
              <div className="pointer-events-none absolute -right-10 -top-12 w-48 h-48 rounded-full bg-indigo-300/15 blur-2xl" />
              <div className="relative flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-indigo-200">
                    Total Nota Pembelian
                  </p>
                  <p className="font-mono font-bold text-3xl sm:text-4xl xl:text-5xl tracking-tight tabular-nums mt-1 leading-none">
                    {formatRupiah(totals.grandTotal)}
                  </p>
                </div>
                <div className="rounded-xl bg-white/12 backdrop-blur-sm border border-white/20 px-4 py-2.5 min-w-[180px] text-right">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-200">
                    Sumber Dana
                  </p>
                  <p className="font-display font-bold text-lg text-white mt-0.5 leading-tight">
                    {fundSource === 'kas_laci' ? 'Kas Laci Tunai' : 'Transfer / Bank'}
                  </p>
                </div>
              </div>

              <div className="relative mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-indigo-100/90 tabular-nums">
                <span>
                  Subtotal: <strong className="font-mono text-white">{formatRupiah(totals.subtotal)}</strong>
                </span>
                <span>
                  Diskon Supplier:{' '}
                  <strong className="font-mono text-amber-200">
                    {totals.discountAmount > 0 ? `-${formatRupiah(totals.discountAmount)}` : 'Rp 0'}
                  </strong>
                </span>
                <span>
                  Ongkir: <strong className="font-mono text-white">{formatRupiah(totals.shippingCost)}</strong>
                </span>
                <span>
                  Barang: <strong className="font-mono text-white">{cart.length} jenis ({totals.itemCount} unit)</strong>
                </span>
              </div>
            </div>

            {/* Supplier & Nota Details */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2">
                <label htmlFor="buy-supplier" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Nama Supplier *
                </label>
                <input
                  id="buy-supplier"
                  type="text"
                  list="rm-suppliers"
                  value={supplierName}
                  onChange={(e) => {
                    setSupplierName(e.target.value);
                    setErrorMsg('');
                  }}
                  placeholder="mis. PT Indofood / Distributor Sumber Pangan"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <datalist id="rm-suppliers">
                  {supplierSuggestions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                <input
                  id="buy-ref"
                  type="text"
                  value={invoiceRef}
                  onChange={(e) => setInvoiceRef(e.target.value)}
                  placeholder="No. Nota / PO Supplier"
                  aria-label="No. Nota / PO Supplier"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono"
                />
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2">
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Potongan, Ongkir &amp; Metode HPP
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="buy-disc" className="block text-[10px] text-slate-500 mb-0.5">Diskon Supplier</label>
                    <input
                      id="buy-disc"
                      type="number"
                      min={0}
                      value={discountAmount || ''}
                      placeholder="0"
                      onChange={(e) => setDiscountAmount(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono font-bold tabular-nums text-right"
                    />
                  </div>
                  <div>
                    <label htmlFor="buy-ship" className="block text-[10px] text-slate-500 mb-0.5">Ongkir</label>
                    <input
                      id="buy-ship"
                      type="number"
                      min={0}
                      value={shippingCost || ''}
                      placeholder="0"
                      onChange={(e) => setShippingCost(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono font-bold tabular-nums text-right"
                    />
                  </div>
                </div>
                <select
                  id="buy-hpp"
                  aria-label="Metode Update HPP"
                  value={costMethod}
                  onChange={(e) => setCostMethod(e.target.value as 'latest' | 'average')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="average">HPP Rata-Rata Tertimbang</option>
                  <option value="latest">HPP Harga Beli Terbaru</option>
                </select>
              </div>
            </div>

            {/* Grand Fund Source Tiles */}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                Sumber Dana Pembelian
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setFundSource('kas_laci')}
                  className={`flex items-center justify-center gap-3 py-4 px-4 rounded-xl border-2 transition-all ${
                    fundSource === 'kas_laci'
                      ? 'bg-indigo-700 border-indigo-700 text-white shadow-md shadow-indigo-700/25'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                  }`}
                >
                  <Banknote className="w-5 h-5" />
                  <div className="text-left">
                    <p className="text-xs font-bold">Kas Laci Tunai</p>
                    <p className={`text-[10px] ${fundSource === 'kas_laci' ? 'text-indigo-200' : 'text-slate-400'}`}>
                      Potong saldo kas kasir
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setFundSource('bank_qris')}
                  className={`flex items-center justify-center gap-3 py-4 px-4 rounded-xl border-2 transition-all ${
                    fundSource === 'bank_qris'
                      ? 'bg-indigo-700 border-indigo-700 text-white shadow-md shadow-indigo-700/25'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                  }`}
                >
                  <Building2 className="w-5 h-5" />
                  <div className="text-left">
                    <p className="text-xs font-bold">Transfer / Bank</p>
                    <p className={`text-[10px] ${fundSource === 'bank_qris' ? 'text-indigo-200' : 'text-slate-400'}`}>
                      Rekening operasional toko
                    </p>
                  </div>
                </button>
              </div>
            </div>

            <div>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan pembelian / nomor surat jalan (opsional)..."
                aria-label="Catatan pembelian"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-3.5 py-2 text-xs"
              />
            </div>

            {errorMsg && (
              <div
                className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 px-3.5 py-2 text-xs text-red-700 dark:text-red-300 font-semibold"
                role="alert"
              >
                {errorMsg}
              </div>
            )}
          </div>

          {/* Sticky Grand Dual Action Buttons */}
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 shrink-0">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleSubmit(false)}
                disabled={cart.length === 0}
                className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-indigo-700 dark:border-indigo-500 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 disabled:opacity-45 disabled:cursor-not-allowed text-indigo-800 dark:text-indigo-300 font-display font-bold py-3.5 px-4 text-sm transition-all shadow-sm whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Tanpa Nota</span>
              </button>
              <button
                type="button"
                onClick={() => handleSubmit(true)}
                disabled={cart.length === 0}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-800 to-indigo-700 hover:from-indigo-900 hover:to-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed text-white font-display font-bold py-3.5 px-4 text-sm transition-all shadow-lg shadow-indigo-900/25 whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Simpan &amp; Cetak Nota</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {showCamera && (
        <CameraScannerModal
          onDetected={(code) => {
            setShowCamera(false);
            handleBarcodeMatch(code, true);
          }}
          onClose={() => setShowCamera(false)}
        />
      )}
    </div>
  );
};
