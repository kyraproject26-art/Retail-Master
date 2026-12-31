import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Camera,
  Plus,
  Minus,
  Trash2,
  PauseCircle,
  Clock,
  ShoppingCart,
  CreditCard,
  Banknote,
  QrCode,
  Building2,
  BookOpen,
  Save,
  Printer,
  ArrowRightLeft,
  ScanLine,
  CornerDownLeft,
  X,
  UserCheck,
  ReceiptText,
  Sparkles,
} from 'lucide-react';
import type {
  CartItem,
  Customer,
  DiscountType,
  HoldCart,
  PaymentMethod,
  Product,
  StoreSettings,
} from '../types';
import {
  calculateCartTotals,
  calculateItemDiscount,
  calculateItemNetSubtotal,
  createCartItem,
  updateCartItemQty,
  validateCheckoutPayment,
} from '../lib/pos';
import { createHidScanDetector } from '../lib/devices';
import { formatRupiah } from '../lib/format';
import { CameraScannerModal } from './CameraScannerModal';
import { HoldCartsModal } from './HoldCartsModal';

interface Props {
  products: Product[];
  customers: Customer[];
  holdCarts: HoldCart[];
  settings: StoreSettings;
  printerConnected?: boolean;
  printerName?: string;
  scannerDetected?: boolean;
  onScannerActivity?: () => void;
  onCompleteSale: (payload: {
    items: CartItem[];
    customerId?: string;
    orderDiscountType: DiscountType;
    orderDiscountValue: number;
    taxEnabled: boolean;
    taxRate: number;
    paymentMethod: PaymentMethod;
    amountPaid: number;
    notes?: string;
    printReceipt: boolean;
  }) => void;
  onHoldCart: (payload: {
    label: string;
    customerId?: string;
    items: CartItem[];
    orderDiscountType: DiscountType;
    orderDiscountValue: number;
  }) => void;
  onDeleteHoldCart: (id: string) => void;
  onSwitchToPurchase: () => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const MAX_RESULTS = 10;
const QUICK_CASH_AMOUNTS = [20000, 50000, 100000, 150000, 200000];

export const PosScreen: React.FC<Props> = ({
  products,
  customers,
  holdCarts,
  settings,
  printerConnected = false,
  printerName,
  scannerDetected = false,
  onScannerActivity,
  onCompleteSale,
  onHoldCart,
  onDeleteHoldCart,
  onSwitchToPurchase,
  onToast,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [orderDiscountType, setOrderDiscountType] = useState<DiscountType>('nominal');
  const [orderDiscountValue, setOrderDiscountValue] = useState<number>(0);
  const [taxEnabled, setTaxEnabled] = useState(settings.taxEnabled);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('tunai');
  const [amountPaidStr, setAmountPaidStr] = useState('');
  const [notes, setNotes] = useState('');
  const [showMobileCart, setShowMobileCart] = useState(false);

  const [showCamera, setShowCamera] = useState(false);
  const [showHolds, setShowHolds] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');

  const searchRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTaxEnabled(settings.taxEnabled);
  }, [settings.taxEnabled]);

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
    () =>
      calculateCartTotals(
        cart,
        orderDiscountType,
        orderDiscountValue,
        taxEnabled,
        settings.taxRate,
      ),
    [cart, orderDiscountType, orderDiscountValue, taxEnabled, settings.taxRate],
  );

  const parsedPaid = useMemo(() => {
    if (paymentMethod === 'qris' || paymentMethod === 'debit' || paymentMethod === 'transfer') {
      return totals.grandTotal;
    }
    return Math.max(0, Number(amountPaidStr) || 0);
  }, [paymentMethod, amountPaidStr, totals.grandTotal]);

  const changePreview = Math.max(0, parsedPaid - totals.grandTotal);
  const kasbonRemaining = Math.max(0, totals.grandTotal - parsedPaid);
  const isPaidShort =
    paymentMethod === 'tunai' && amountPaidStr !== '' && parsedPaid < totals.grandTotal;

  const addProductToCart = (product: Product) => {
    setCheckoutError('');
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id);
      if (idx >= 0) {
        const current = prev[idx];
        const updated = updateCartItemQty(current, current.qty + 1);
        if (updated.isWholesaleApplied && !current.isWholesaleApplied) {
          onToast(`Harga grosir aktif untuk ${product.name} (${formatRupiah(updated.appliedUnitPrice)}).`, 'info');
        }
        return prev.map((it, i) => (i === idx ? updated : it));
      }
      return [...prev, createCartItem(product, 1)];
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
      addProductToCart(exact);
      onToast(`Ditambahkan: ${exact.name}`, 'success');
      return;
    }
    if (searchResults.length > 0 && !fromScanner) {
      const chosen = searchResults[Math.min(highlightIdx, searchResults.length - 1)];
      addProductToCart(chosen);
      return;
    }
    const partialMatches = products.filter(
      (p) => p.barcode.toLowerCase().includes(code) || p.name.toLowerCase().includes(code),
    );
    if (partialMatches.length === 1) {
      addProductToCart(partialMatches[0]);
      onToast(`Ditambahkan: ${partialMatches[0].name}`, 'success');
      return;
    }
    if (partialMatches.length > 1) {
      setSearchInput(rawCode.trim());
      setDropdownOpen(true);
      return;
    }
    onToast(`Produk / kode "${rawCode}" tidak ditemukan.`, 'error');
  };

  // Global auto-focus & HID hardware barcode scanner listener
  useEffect(() => {
    if (!settings.autoFocusScanner) return;
    const detector = createHidScanDetector({ maxCharIntervalMs: 65, minLength: 4 });

    const handleKeyDown = (e: KeyboardEvent) => {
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

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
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

  const adjustQty = (productId: string, newQty: number) => {
    if (newQty <= 0) {
      setCart((prev) => prev.filter((i) => i.productId !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((i) => (i.productId === productId ? updateCartItemQty(i, newQty) : i)),
    );
  };

  const updateItemDiscount = (productId: string, type: DiscountType, value: number) => {
    setCart((prev) =>
      prev.map((i) =>
        i.productId === productId ? { ...i, discountType: type, discountValue: Math.max(0, value) } : i,
      ),
    );
  };

  const handleHoldCurrentCart = () => {
    if (cart.length === 0) {
      onToast('Transaksi masih kosong, tidak ada yang bisa ditahan.', 'info');
      return;
    }
    const cust = customers.find((c) => c.id === selectedCustomerId);
    const label = cust
      ? `Tahanan — ${cust.name}`
      : `Tahanan #${holdCarts.length + 1} (${cart[0].name.slice(0, 18)})`;
    onHoldCart({
      label,
      customerId: selectedCustomerId || undefined,
      items: cart,
      orderDiscountType,
      orderDiscountValue,
    });
    setCart([]);
    setOrderDiscountValue(0);
    setSelectedCustomerId('');
    setAmountPaidStr('');
    setNotes('');
    setCheckoutError('');
  };

  const handleRestoreHold = (hold: HoldCart) => {
    setCart(hold.items);
    setSelectedCustomerId(hold.customerId ?? '');
    setOrderDiscountType(hold.orderDiscountType);
    setOrderDiscountValue(hold.orderDiscountValue);
    onDeleteHoldCart(hold.id);
    setShowHolds(false);
    setShowMobileCart(true);
    onToast(`Transaksi "${hold.label}" dipulihkan.`, 'success');
  };

  const handleCheckout = (printReceipt: boolean) => {
    setCheckoutError('');
    const validation = validateCheckoutPayment(
      totals.grandTotal,
      paymentMethod,
      parsedPaid,
      selectedCustomerId || undefined,
      totals.itemCount,
    );
    if (!validation.valid) {
      setCheckoutError(validation.error || 'Pembayaran tidak valid.');
      return;
    }
    onCompleteSale({
      items: cart,
      customerId: selectedCustomerId || undefined,
      orderDiscountType,
      orderDiscountValue,
      taxEnabled,
      taxRate: settings.taxRate,
      paymentMethod,
      amountPaid: parsedPaid,
      notes: notes.trim() || undefined,
      printReceipt,
    });
    setCart([]);
    setOrderDiscountValue(0);
    setSelectedCustomerId('');
    setAmountPaidStr('');
    setNotes('');
    setPaymentMethod('tunai');
    setShowMobileCart(false);
    searchRef.current?.focus();
  };

  const paymentOptions: Array<{ id: PaymentMethod; label: string; desc: string; icon: React.ReactNode }> = [
    { id: 'tunai', label: 'Tunai', desc: 'Uang Kas', icon: <Banknote className="w-5 h-5" /> },
    { id: 'qris', label: 'QRIS', desc: 'Scan Instan', icon: <QrCode className="w-5 h-5" /> },
    { id: 'debit', label: 'Debit', desc: 'Mesin EDC', icon: <CreditCard className="w-5 h-5" /> },
    { id: 'transfer', label: 'Transfer', desc: 'Rekening Bank', icon: <Building2 className="w-5 h-5" /> },
    { id: 'kasbon', label: 'Kasbon', desc: 'Piutang', icon: <BookOpen className="w-5 h-5" /> },
  ];

  const totalDiscounts = totals.itemDiscountsTotal + totals.orderDiscountAmount;

  return (
    <div className="flex flex-col gap-2.5 lg:h-[calc(100vh-1.75rem)] lg:overflow-hidden">
      {/* Grand Mode Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-teal-900 via-teal-800 to-emerald-800 text-white shadow-sm shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white/15 border border-white/25 text-white text-[10px] font-bold tracking-widest uppercase shrink-0">
            <ShoppingCart className="w-3 h-3" />
            MODE JUAL
          </span>
          <span className="text-sm font-display font-bold tracking-tight truncate">
            Kasir Penjualan Profesional
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-300/30 text-[10px] font-semibold text-emerald-100 whitespace-nowrap shrink-0">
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
          onClick={onSwitchToPurchase}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold text-indigo-950 bg-indigo-50 hover:bg-white shadow-sm whitespace-nowrap shrink-0 transition-colors"
        >
          <ArrowRightLeft className="w-3.5 h-3.5" />
          <span>Pindah ke Mode BELI</span>
        </button>
      </div>

      {/* Full-Width Smart Search / Barcode Bar */}
      <div ref={searchBoxRef} className="relative shrink-0 z-20">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-teal-700 dark:text-teal-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onFocus={() => {
                if (searchQuery) setDropdownOpen(true);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="Scan barcode atau ketik nama / kode barang untuk menambahkan ke transaksi..."
              aria-label="Scan barcode atau ketik nama produk"
              autoComplete="off"
              className="w-full rounded-xl border-2 border-teal-600/60 dark:border-teal-500/70 bg-white dark:bg-slate-900 pl-10 pr-9 py-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-normal shadow-sm focus:outline-none focus:ring-4 focus:ring-teal-500/20 focus:border-teal-600 transition-all"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-slate-800 hover:border-teal-500/50 shadow-sm whitespace-nowrap shrink-0 transition-colors"
          >
            <Camera className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span className="hidden sm:inline">Scan Kamera</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHolds(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-slate-800 shadow-sm whitespace-nowrap shrink-0 transition-colors"
          >
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>Ditahan ({holdCarts.length})</span>
          </button>
        </div>

        {/* Instant Search Results Dropdown (NO stock counts shown) */}
        {dropdownOpen && searchQuery && (
          <div
            role="listbox"
            aria-label="Hasil pencarian produk"
            className="absolute left-0 right-0 mt-1.5 rounded-xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden max-h-80 overflow-y-auto"
          >
            {searchResults.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Tidak ada barang yang cocok dengan &ldquo;<span className="font-semibold text-slate-700 dark:text-slate-200">{searchInput}</span>&rdquo;.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {searchResults.map((p, idx) => {
                  const active = idx === highlightIdx;
                  const hasWholesale = (p.tiers || []).length > 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => addProductToCart(p)}
                      className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                        active
                          ? 'bg-teal-50 dark:bg-teal-950/60'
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
                        {hasWholesale && (
                          <span className="text-[10px] font-semibold text-teal-700 dark:text-teal-300 bg-teal-100/70 dark:bg-teal-900/50 px-1.5 py-0.5 rounded shrink-0 whitespace-nowrap">
                            Harga Grosir
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0 whitespace-nowrap">
                        <span className="font-mono font-bold text-sm text-teal-700 dark:text-teal-400 tabular-nums">
                          {formatRupiah(p.sellPrice)}
                          <span className="font-sans font-normal text-[10px] text-slate-500">/{p.unit}</span>
                        </span>
                        <CornerDownLeft className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Split Body: 1/3 Transaction Items (Left) | 2/3 Grand Payment Summary (Right) */}
      <div className="flex-1 flex flex-col lg:flex-row gap-3 min-h-0 lg:overflow-hidden">
        {/* LEFT (~1/3 width): Compact Daftar Item Transaksi */}
        <div
          className={`w-full lg:w-[34%] xl:w-[33%] shrink-0 flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden min-h-[240px] lg:h-full ${
            showMobileCart ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/60 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <ReceiptText className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <h2 className="font-display font-bold text-xs text-slate-900 dark:text-white truncate">
                Daftar Item
              </h2>
              <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-teal-100/80 dark:bg-teal-900/50 text-teal-800 dark:text-teal-300 tabular-nums shrink-0">
                {cart.length} · {totals.itemCount} unit
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleHoldCurrentCart}
                title="Tahan transaksi sementara"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                <span>Tahan</span>
              </button>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCart([]);
                    setOrderDiscountValue(0);
                    setCheckoutError('');
                    searchRef.current?.focus();
                  }}
                  title="Kosongkan daftar item"
                  className="p-1 rounded-md text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {cart.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200/80 dark:border-teal-800 flex items-center justify-center mb-3">
                <ScanLine className="w-6 h-6 text-teal-700 dark:text-teal-400" />
              </div>
              <p className="font-display font-bold text-xs text-slate-800 dark:text-slate-200">
                Daftar item masih kosong
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 max-w-[210px] leading-relaxed">
                Scan barcode atau ketik nama barang di kolom atas untuk memulai.
              </p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {cart.map((item, idx) => {
                const disc = calculateItemDiscount(item);
                const net = calculateItemNetSubtotal(item);
                return (
                  <div
                    key={item.productId}
                    className="px-3 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors space-y-1.5"
                  >
                    {/* Row 1: Index + Name + Subtotal */}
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
                          <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate">
                            {formatRupiah(item.appliedUnitPrice)}/{item.unit}
                            {item.isWholesaleApplied && (
                              <span className="ml-1 font-sans font-semibold text-teal-700 dark:text-teal-400">
                                · Grosir
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono font-bold text-xs text-slate-900 dark:text-white tabular-nums shrink-0 whitespace-nowrap">
                        {formatRupiah(net)}
                      </span>
                    </div>

                    {/* Row 2: Qty stepper + Compact Disc + Delete */}
                    <div className="flex items-center justify-between gap-1.5 pl-4">
                      <div className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                        <button
                          type="button"
                          onClick={() => adjustQty(item.productId, item.qty - 1)}
                          aria-label={`Kurangi jumlah ${item.name}`}
                          className="px-1.5 py-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-l-md"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          aria-label={`Jumlah ${item.name}`}
                          value={item.qty}
                          onChange={(e) => adjustQty(item.productId, Number(e.target.value) || 0)}
                          className="w-9 text-center text-[11px] font-mono font-bold tabular-nums bg-transparent focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => adjustQty(item.productId, item.qty + 1)}
                          aria-label={`Tambah jumlah ${item.name}`}
                          className="px-1.5 py-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-r-md"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <select
                          aria-label={`Jenis diskon ${item.name}`}
                          value={item.discountType}
                          onChange={(e) =>
                            updateItemDiscount(item.productId, e.target.value as DiscountType, item.discountValue)
                          }
                          className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-1 py-0.5 text-[10px]"
                        >
                          <option value="nominal">Rp</option>
                          <option value="percent">%</option>
                        </select>
                        <input
                          type="number"
                          min={0}
                          aria-label={`Nilai diskon ${item.name}`}
                          title="Diskon item"
                          value={item.discountValue || ''}
                          placeholder="0"
                          onChange={(e) =>
                            updateItemDiscount(item.productId, item.discountType, Number(e.target.value) || 0)
                          }
                          className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-transparent px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-right"
                        />
                        {disc > 0 && (
                          <span className="text-[10px] text-amber-700 dark:text-amber-400 font-mono">
                            -{formatRupiah(disc).replace('Rp ', '')}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => adjustQty(item.productId, 0)}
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

          {/* Compact footer subtotal on left list */}
          <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between text-[11px] shrink-0">
            <span className="text-slate-500 dark:text-slate-400">Subtotal Item</span>
            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
              {formatRupiah(totals.grossSubtotal)}
            </span>
          </div>
        </div>

        {/* Mobile Floating Toggle Bar */}
        {!showMobileCart && (
          <div className="lg:hidden sticky bottom-16 z-20">
            <button
              type="button"
              onClick={() => setShowMobileCart(true)}
              className="w-full flex items-center justify-between rounded-xl bg-gradient-to-r from-teal-800 to-emerald-700 text-white px-4 py-3 shadow-lg text-xs font-bold"
            >
              <span className="inline-flex items-center gap-2">
                <ShoppingCart className="w-4 h-4" />
                Ringkasan Pembayaran ({totals.itemCount} unit)
              </span>
              <span className="font-mono text-sm tabular-nums">{formatRupiah(totals.grandTotal)}</span>
            </button>
          </div>
        )}

        {/* RIGHT (~2/3 width): Grand Ringkasan Pembayaran Terminal */}
        <div
          className={`flex-1 min-w-0 flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-md overflow-hidden lg:h-full ${
            showMobileCart ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Panel Header */}
          <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-teal-50/50 dark:bg-teal-950/25 shrink-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                Ringkasan Pembayaran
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
            {/* HERO TOTAL AKHIR CARD */}
            <div className="rounded-2xl bg-gradient-to-br from-teal-900 via-teal-800 to-emerald-700 text-white p-4 xl:p-5 shadow-lg relative overflow-hidden">
              <div className="pointer-events-none absolute -right-10 -top-12 w-48 h-48 rounded-full bg-white/10 blur-2xl" />
              <div className="relative flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-200">
                    Total Tagihan Akhir
                  </p>
                  <p className="font-mono font-bold text-3xl sm:text-4xl xl:text-5xl tracking-tight tabular-nums mt-1 leading-none">
                    {formatRupiah(totals.grandTotal)}
                  </p>
                </div>

                <div className="rounded-xl bg-white/12 backdrop-blur-sm border border-white/20 px-4 py-2.5 min-w-[180px] text-right">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-100">
                    {paymentMethod === 'kasbon'
                      ? 'Sisa Kasbon Dicatat'
                      : isPaidShort
                        ? 'Kekurangan Bayar'
                        : 'Kembalian'}
                  </p>
                  <p
                    className={`font-mono font-bold text-xl xl:text-2xl tabular-nums mt-0.5 leading-tight ${
                      paymentMethod === 'kasbon' || isPaidShort
                        ? 'text-amber-300'
                        : 'text-emerald-200'
                    }`}
                  >
                    {paymentMethod === 'kasbon'
                      ? formatRupiah(kasbonRemaining)
                      : isPaidShort
                        ? formatRupiah(totals.grandTotal - parsedPaid)
                        : formatRupiah(changePreview)}
                  </p>
                </div>
              </div>

              {/* Compact Breakdown Strip */}
              <div className="relative mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-emerald-50/90 tabular-nums">
                <span>
                  Subtotal: <strong className="font-mono text-white">{formatRupiah(totals.grossSubtotal)}</strong>
                </span>
                <span>
                  Diskon:{' '}
                  <strong className="font-mono text-amber-200">
                    {totalDiscounts > 0 ? `-${formatRupiah(totalDiscounts)}` : 'Rp 0'}
                  </strong>
                </span>
                <span>
                  PPN ({settings.taxRate}%):{' '}
                  <strong className="font-mono text-white">
                    {taxEnabled ? formatRupiah(totals.taxAmount) : 'Nonaktif'}
                  </strong>
                </span>
                <span>
                  Barang: <strong className="font-mono text-white">{cart.length} jenis ({totals.itemCount} unit)</strong>
                </span>
              </div>
            </div>

            {/* 2-Column Customer, Tax, Order Discount & Notes */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2">
                <label htmlFor="pos-customer" className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  <UserCheck className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  <span>Pelanggan</span>
                </label>
                <select
                  id="pos-customer"
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="">Pelanggan Umum (Tanpa Akun)</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.debtBalance > 0 ? ` — Kasbon ${formatRupiah(c.debtBalance)}` : ''}
                    </option>
                  ))}
                </select>
                <input
                  id="pos-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan transaksi (opsional)..."
                  aria-label="Catatan transaksi"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2.5">
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Diskon Total &amp; Pajak
                </p>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Jenis diskon total"
                    value={orderDiscountType}
                    onChange={(e) => setOrderDiscountType(e.target.value as DiscountType)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold"
                  >
                    <option value="nominal">Rp</option>
                    <option value="percent">%</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    aria-label="Nilai diskon total"
                    value={orderDiscountValue || ''}
                    placeholder="Nominal diskon total"
                    onChange={(e) => setOrderDiscountValue(Math.max(0, Number(e.target.value) || 0))}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold tabular-nums text-right"
                  />
                </div>
                <label className="flex items-center justify-between cursor-pointer text-xs pt-0.5">
                  <span className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={taxEnabled}
                      onChange={(e) => setTaxEnabled(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    Aktifkan PPN {settings.taxRate}%
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-600 dark:text-slate-400">
                    {formatRupiah(totals.taxAmount)}
                  </span>
                </label>
              </div>
            </div>

            {/* Grand Payment Method Tiles */}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                Metode Pembayaran
              </p>
              <div className="grid grid-cols-5 gap-2">
                {paymentOptions.map((opt) => {
                  const active = paymentMethod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(opt.id);
                        setCheckoutError('');
                        if (opt.id === 'tunai') setAmountPaidStr('');
                      }}
                      className={`flex flex-col items-center justify-center gap-1 py-3 px-2 rounded-xl border-2 transition-all ${
                        active
                          ? 'bg-teal-700 border-teal-700 text-white shadow-md shadow-teal-700/20 scale-[1.01]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-teal-400 dark:hover:border-teal-600 hover:bg-teal-50/40 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      {opt.icon}
                      <span className="text-xs font-bold whitespace-nowrap">{opt.label}</span>
                      <span className={`text-[10px] whitespace-nowrap hidden xl:block ${active ? 'text-teal-100' : 'text-slate-400'}`}>
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Prominent Cash / Kasbon Input & Quick Cash Grid */}
            {(paymentMethod === 'tunai' || paymentMethod === 'kasbon') && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label htmlFor="pos-paid" className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {paymentMethod === 'kasbon' ? 'Uang Muka / DP Diterima (Rp)' : 'Uang Diterima Kasir (Rp)'}
                  </label>
                  <input
                    id="pos-paid"
                    type="number"
                    min={0}
                    value={amountPaidStr}
                    onChange={(e) => setAmountPaidStr(e.target.value)}
                    placeholder={paymentMethod === 'kasbon' ? '0' : String(totals.grandTotal)}
                    className="w-full sm:w-56 rounded-xl border-2 border-teal-500/50 dark:border-teal-600/60 bg-white dark:bg-slate-900 px-3.5 py-2 text-xl font-mono font-bold tabular-nums text-right text-slate-900 dark:text-white focus:outline-none focus:ring-4 focus:ring-teal-500/20"
                  />
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAmountPaidStr(String(totals.grandTotal))}
                    className="py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors"
                  >
                    Uang Pas
                  </button>
                  {QUICK_CASH_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setAmountPaidStr(String(amt))}
                      className="py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-teal-500 hover:bg-teal-50 dark:hover:bg-slate-800 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 tabular-nums transition-colors"
                    >
                      {amt.toLocaleString('id-ID')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {checkoutError && (
              <div
                className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 px-3.5 py-2 text-xs text-red-700 dark:text-red-300 font-semibold"
                role="alert"
              >
                {checkoutError}
              </div>
            )}
          </div>

          {/* Sticky Grand Dual Action Buttons */}
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 shrink-0">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleCheckout(false)}
                disabled={cart.length === 0}
                className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-teal-700 dark:border-teal-500 bg-white dark:bg-slate-900 hover:bg-teal-50 dark:hover:bg-teal-950/50 disabled:opacity-45 disabled:cursor-not-allowed text-teal-800 dark:text-teal-300 font-display font-bold py-3.5 px-4 text-sm transition-all shadow-sm whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Tanpa Struk</span>
              </button>
              <button
                type="button"
                onClick={() => handleCheckout(true)}
                disabled={cart.length === 0}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-700 to-emerald-700 hover:from-teal-800 hover:to-emerald-800 disabled:opacity-45 disabled:cursor-not-allowed text-white font-display font-bold py-3.5 px-4 text-sm transition-all shadow-lg shadow-teal-800/25 whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Bayar &amp; Cetak Struk</span>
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

      {showHolds && (
        <HoldCartsModal
          holdCarts={holdCarts}
          taxEnabled={taxEnabled}
          taxRate={settings.taxRate}
          onRestore={handleRestoreHold}
          onDelete={onDeleteHoldCart}
          onClose={() => setShowHolds(false)}
        />
      )}
    </div>
  );
};
