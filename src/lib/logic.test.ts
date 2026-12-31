import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartTotals,
  createCartItem,
  resolveTierPrice,
  updateCartItemQty,
  validateCheckoutPayment,
} from './pos';
import {
  calculateMarginFromPrices,
  calculatePriceFromMarginAmount,
  calculatePriceFromMarginPercent,
  calculateRestockCost,
  computeOpnameItem,
  exportProductsToCsv,
  parseProductsCsv,
} from './inventory';
import {
  calculateCashPeriodSummary,
  calculateProfitLoss,
  calculatePurchaseRecap,
  calculateSalesRecap,
  calculateShiftExpectedCash,
  calculateUserPerformance,
} from './finance';
import { checkSyncWarning } from './sync';
import { canCreateAdmin } from './auth';
import {
  calculatePurchaseTotals,
  createPurchaseCartItem,
  validatePurchaseCheckout,
} from './purchase';
import * as XLSX from 'xlsx';
import {
  buildProductsWorkbook,
  buildPurchaseRecapWorkbook,
  buildSalesRecapWorkbook,
  parseProductsExcelBuffer,
} from './excel';
import { createHidScanDetector } from './devices';
import { checkCashierLoginAllowed } from './sessionLock';
import {
  computeYearlyArchivePreview,
  pruneArchivedYearFromDataset,
  selectBackupSlotToOverwrite,
} from './archive';
import {
  buildReceiptJpgFilename,
  buildWhatsAppCaption,
  formatFileSizeKb,
  getReceiptPaperSpec,
  wrapTextByChars,
} from './receiptImage';
import {
  mapFirebaseErrorToIndonesian,
  resolveFirebaseConfig,
} from './firebaseHelpers';
import {
  makeEmailKey,
  resolveActiveStoreId,
  verifyLogoPassword,
} from './securityHelpers';
import {
  buildSnapshotOperations,
  mapCashEntry,
  mapCashier,
  mapOpname,
  mapProduct,
  mapStoreProfileFields,
  mapTransaction,
  planSnapshotWrites,
} from './cloudSyncHelpers';
import type { ActiveCashierSession, CashEntry, Customer, Product, RestockRecord, Shift, StockOpnameRecord, StoreSettings, SyncQueueItem, Transaction, User } from '../types';

test('Two-way margin calculator matches user spec (Rp 10.000 -> Rp 12.500 = Rp 2.500 / 25%)', () => {
  const fromPrices = calculateMarginFromPrices(10000, 12500);
  assert.equal(fromPrices.marginAmount, 2500);
  assert.equal(fromPrices.marginPercent, 25);

  const fromPercent = calculatePriceFromMarginPercent(10000, 25);
  assert.equal(fromPercent.sellPrice, 12500);
  assert.equal(fromPercent.marginAmount, 2500);

  const fromAmount = calculatePriceFromMarginAmount(10000, 4000);
  assert.equal(fromAmount.sellPrice, 14000);
  assert.equal(fromAmount.marginPercent, 40);
});

test('Tiered wholesale pricing selects highest eligible tier automatically', () => {
  const tiers = [
    { minQty: 5, price: 71000 },
    { minQty: 10, price: 69000 },
  ];
  assert.equal(resolveTierPrice(74000, tiers, 2).unitPrice, 74000);
  assert.equal(resolveTierPrice(74000, tiers, 2).isWholesale, false);
  assert.equal(resolveTierPrice(74000, tiers, 6).unitPrice, 71000);
  assert.equal(resolveTierPrice(74000, tiers, 6).isWholesale, true);
  assert.equal(resolveTierPrice(74000, tiers, 12).unitPrice, 69000);
});

test('Cart totals compute item discount, order discount, PPN tax, and COGS accurately', () => {
  const product: Product = {
    id: 'p1',
    barcode: '123',
    name: 'Indomie',
    category: 'Makanan',
    unit: 'Pcs',
    costPrice: 2700,
    sellPrice: 3500,
    stock: 100,
    minStock: 10,
    tiers: [{ minQty: 10, price: 3200 }],
    createdAt: '',
    updatedAt: '',
  };
  let item = createCartItem(product, 10);
  assert.equal(item.appliedUnitPrice, 3200);
  assert.equal(item.isWholesaleApplied, true);
  item = { ...item, discountType: 'nominal', discountValue: 2000 }; // net = 30000
  const totals = calculateCartTotals([item], 'percent', 10, true, 11);
  // gross=32000, itemDisc=2000, after=30000, orderDisc=3000, taxable=27000, tax=2970, grand=29970
  assert.equal(totals.grossSubtotal, 32000);
  assert.equal(totals.itemDiscountsTotal, 2000);
  assert.equal(totals.orderDiscountAmount, 3000);
  assert.equal(totals.taxableAmount, 27000);
  assert.equal(totals.taxAmount, 2970);
  assert.equal(totals.grandTotal, 29970);
  assert.equal(totals.totalCogs, 27000);

  // Drop qty back below tier restores base retail price
  const single = updateCartItemQty(item, 3);
  assert.equal(single.appliedUnitPrice, 3500);
  assert.equal(single.isWholesaleApplied, false);
});

test('Checkout payment validation checks cash shortage and kasbon customer', () => {
  assert.equal(validateCheckoutPayment(50000, 'tunai', 40000, undefined, 1).valid, false);
  const okCash = validateCheckoutPayment(50000, 'tunai', 100000, undefined, 1);
  assert.equal(okCash.valid, true);
  assert.equal(okCash.changeAmount, 50000);
  assert.equal(validateCheckoutPayment(50000, 'kasbon', 0, undefined, 1).valid, false);
  assert.equal(validateCheckoutPayment(50000, 'kasbon', 10000, 'cst_1', 1).valid, true);
});

test('Restock weighted average & stock opname variance compute properly', () => {
  assert.equal(calculateRestockCost(10, 10000, 10, 12000, 'average'), 11000);
  assert.equal(calculateRestockCost(10, 10000, 10, 12000, 'latest'), 12000);

  const prod: Product = {
    id: 'p1', barcode: '123', name: 'Gula', category: 'Sembako', unit: 'Pcs',
    costPrice: 14000, sellPrice: 17000, stock: 20, minStock: 5, tiers: [], createdAt: '', updatedAt: '',
  };
  const op = computeOpnameItem(prod, 18);
  assert.equal(op.diffQty, -2);
  assert.equal(op.diffValue, -28000);
});

test('CSV export/import roundtrip preserves products and wholesale tiers', () => {
  const prods: Product[] = [
    {
      id: 'p1', barcode: '8991', name: 'Teh Botol, Kotak', category: 'Minuman', unit: 'Pcs',
      costPrice: 3000, sellPrice: 4000, stock: 50, minStock: 10, expiryDate: '2027-01-10',
      tiers: [{ minQty: 12, price: 3600 }], createdAt: '', updatedAt: '',
    },
  ];
  const csv = exportProductsToCsv(prods);
  const parsed = parseProductsCsv(csv);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'Teh Botol, Kotak');
  assert.equal(parsed[0].tiers[0].minQty, 12);
  assert.equal(parsed[0].tiers[0].price, 3600);
});

test('Unified cash ledger, P&L, user performance, and shift expected cash', () => {
  const cashEntries: CashEntry[] = [
    {
      id: 'c1', createdAt: '2026-12-29T10:00:00Z', type: 'in', category: 'penjualan_tunai',
      fundSource: 'kas_laci', amount: 100000, description: 'Sale', userId: 'u1', userName: 'ADMINISTRATOR', userRole: 'admin', syncStatus: 'synced',
    },
    {
      id: 'c2', createdAt: '2026-12-30T10:00:00Z', type: 'in', category: 'penjualan_nontunai',
      fundSource: 'bank_qris', amount: 250000, description: 'QRIS', userId: 'u2', userName: 'Siti', userRole: 'cashier', syncStatus: 'pending',
    },
    {
      id: 'c3', createdAt: '2026-12-30T12:00:00Z', type: 'out', category: 'operasional_laci',
      fundSource: 'kas_laci', amount: 30000, description: 'Plastik', userId: 'u2', userName: 'Siti', userRole: 'cashier', shiftId: 's1', syncStatus: 'pending',
    },
  ];

  const daily = calculateCashPeriodSummary(cashEntries, 'daily', '2026-12-30', 500000);
  assert.equal(daily.openingBalance, 600000);
  assert.equal(daily.totalInNonCash, 250000);
  assert.equal(daily.totalOutOperational, 30000);
  assert.equal(daily.netCashFlow, 220000);
  assert.equal(daily.closingBalance, 820000);

  const tx: Transaction[] = [
    {
      id: 't1', invoiceNo: 'RM-1', createdAt: '2026-12-30T10:00:00Z', userId: 'u2', userName: 'Siti',
      userRole: 'cashier', items: [], subtotal: 250000, itemDiscountsTotal: 0, orderDiscountType: 'nominal',
      orderDiscountValue: 0, orderDiscountAmount: 0, taxEnabled: false, taxRate: 11, taxAmount: 0,
      total: 250000, totalCogs: 180000, paymentMethod: 'qris', amountPaid: 250000, changeAmount: 0, syncStatus: 'pending',
    },
  ];
  const opnames: StockOpnameRecord[] = [
    {
      id: 'o1', createdAt: '2026-12-30T14:00:00Z', userId: 'u1', userName: 'ADMINISTRATOR', items: [],
      totalDiffValue: -10000, syncStatus: 'pending',
    },
  ];
  const pnl = calculateProfitLoss(tx, cashEntries, opnames, 'daily', '2026-12-30');
  assert.equal(pnl.grossProfit, 70000);
  assert.equal(pnl.operationalExpenses, 30000);
  assert.equal(pnl.opnameLoss, 10000);
  assert.equal(pnl.netProfit, 30000);

  const users: User[] = [
    { id: 'u1', username: 'admin', name: 'ADMINISTRATOR', role: 'admin', passwordHash: 'x', salt: 's', isActive: true, createdAt: '' },
    { id: 'u2', username: 'kasir1', name: 'Siti', role: 'cashier', passwordHash: 'x', salt: 's', isActive: true, createdAt: '' },
  ];
  assert.equal(canCreateAdmin(users), false);

  const shifts: Shift[] = [
    {
      id: 's1', userId: 'u2', userName: 'Siti', userRole: 'cashier', openedAt: '2026-12-30T08:00:00Z',
      closedAt: '2026-12-30T16:00:00Z', openingCash: 500000, actualClosingCash: 470000,
      expectedClosingCash: 470000, cashDifference: 0, status: 'closed', syncStatus: 'pending',
    },
  ];
  assert.equal(calculateShiftExpectedCash(shifts[0], cashEntries), 470000);

  const perf = calculateUserPerformance(users, tx, cashEntries, shifts, 'daily', '2026-12-30');
  assert.equal(perf[0].userName, 'Siti');
  assert.equal(perf[0].totalRevenue, 250000);
  assert.equal(perf[0].receiptCount, 1);
});

test('Sync warning triggers at >25 pending items or >=24 hours old', () => {
  const now = new Date('2026-12-30T12:00:00Z').getTime();
  const many: SyncQueueItem[] = Array.from({ length: 26 }, (_, i) => ({
    id: `q${i}`, entityType: 'transaction', entityId: `t${i}`, payload: {},
    createdAt: '2026-12-30T11:00:00Z', attempts: 0, status: 'pending',
  }));
  assert.equal(checkSyncWarning(many, now).shouldWarn, true);

  const old: SyncQueueItem[] = [
    {
      id: 'qold', entityType: 'transaction', entityId: 'told', payload: {},
      createdAt: '2026-12-29T10:00:00Z', attempts: 0, status: 'pending',
    },
  ];
  assert.equal(checkSyncWarning(old, now).shouldWarn, true);

  const fresh: SyncQueueItem[] = [
    {
      id: 'qnew', entityType: 'transaction', entityId: 'tnew', payload: {},
      createdAt: '2026-12-30T11:00:00Z', attempts: 0, status: 'pending',
    },
  ];
  assert.equal(checkSyncWarning(fresh, now).shouldWarn, false);
});

test('Purchase cart totals and checkout validation compute accurately', () => {
  const prod: Product = {
    id: 'p1', barcode: '8991', name: 'Minyak 2L', category: 'Sembako', unit: 'Pouch',
    costPrice: 31000, sellPrice: 37000, stock: 10, minStock: 5, tiers: [], createdAt: '', updatedAt: '',
  };
  const item = createPurchaseCartItem(prod, 10);
  const totals = calculatePurchaseTotals([item], 10000, 15000);
  assert.equal(totals.itemCount, 10);
  assert.equal(totals.subtotal, 310000);
  assert.equal(totals.discountAmount, 10000);
  assert.equal(totals.shippingCost, 15000);
  assert.equal(totals.grandTotal, 315000);

  assert.equal(validatePurchaseCheckout([], 'Distributor A').valid, false);
  assert.equal(validatePurchaseCheckout([item], '').valid, false);
  assert.equal(validatePurchaseCheckout([item], 'Distributor A').valid, true);
});

test('Sales and purchase recaps aggregate daily/monthly/yearly totals accurately', () => {
  const txs: Transaction[] = [
    {
      id: 't1', invoiceNo: 'RM-1', createdAt: '2026-12-30T10:00:00Z', userId: 'u1', userName: 'ADMINISTRATOR',
      userRole: 'admin',
      items: [{ productId: 'p1', barcode: '1', name: 'A', unit: 'Pcs', qty: 2, costPrice: 5000, unitPrice: 10000, isWholesaleApplied: false, itemDiscount: 0, subtotal: 20000 }],
      subtotal: 20000, itemDiscountsTotal: 0, orderDiscountType: 'nominal', orderDiscountValue: 0, orderDiscountAmount: 0,
      taxEnabled: false, taxRate: 11, taxAmount: 0, total: 20000, totalCogs: 10000,
      paymentMethod: 'tunai', amountPaid: 20000, changeAmount: 0, syncStatus: 'pending',
    },
    {
      id: 't2', invoiceNo: 'RM-2', createdAt: '2026-12-15T10:00:00Z', userId: 'u2', userName: 'Siti',
      userRole: 'cashier',
      items: [{ productId: 'p2', barcode: '2', name: 'B', unit: 'Pcs', qty: 1, costPrice: 20000, unitPrice: 30000, isWholesaleApplied: false, itemDiscount: 0, subtotal: 30000 }],
      subtotal: 30000, itemDiscountsTotal: 0, orderDiscountType: 'nominal', orderDiscountValue: 0, orderDiscountAmount: 0,
      taxEnabled: false, taxRate: 11, taxAmount: 0, total: 30000, totalCogs: 20000,
      paymentMethod: 'kasbon', amountPaid: 10000, changeAmount: 0, syncStatus: 'pending',
    },
  ];
  const dailySales = calculateSalesRecap(txs, 'daily', '2026-12-30');
  assert.equal(dailySales.receiptCount, 1);
  assert.equal(dailySales.totalOmzet, 20000);
  assert.equal(dailySales.totalProfit, 10000);
  assert.equal(dailySales.totalCash, 20000);

  const monthlySales = calculateSalesRecap(txs, 'monthly', '2026-12');
  assert.equal(monthlySales.receiptCount, 2);
  assert.equal(monthlySales.totalItemsSold, 3);
  assert.equal(monthlySales.totalCash, 30000);
  assert.equal(monthlySales.totalKasbon, 20000);

  const restocks: RestockRecord[] = [
    {
      id: 'r1', invoiceRef: 'PB-01', supplierName: 'PT A', productId: 'p1', productName: 'A',
      qty: 10, unitCost: 5000, totalCost: 50000, costMethod: 'average', fundSource: 'kas_laci',
      userId: 'u1', userName: 'ADMINISTRATOR', createdAt: '2026-12-30T08:00:00Z', syncStatus: 'pending',
    },
    {
      id: 'r2', invoiceRef: 'PB-01', supplierName: 'PT A', productId: 'p2', productName: 'B',
      qty: 5, unitCost: 20000, totalCost: 100000, costMethod: 'average', fundSource: 'bank_qris',
      userId: 'u1', userName: 'ADMINISTRATOR', createdAt: '2026-12-30T08:00:00Z', syncStatus: 'pending',
    },
  ];
  const buyRecap = calculatePurchaseRecap(restocks, 'yearly', '2026');
  assert.equal(buyRecap.invoiceCount, 1);
  assert.equal(buyRecap.recordCount, 2);
  assert.equal(buyRecap.totalUnits, 15);
  assert.equal(buyRecap.totalSpend, 150000);
  assert.equal(buyRecap.cashDrawerSpend, 50000);
  assert.equal(buyRecap.bankSpend, 100000);
});

test('Excel (.xlsx) export/import roundtrip preserves products, numbers, and wholesale tiers', () => {
  const sample: Product[] = [
    {
      id: 'p-xl-1',
      barcode: '8991002003004',
      name: 'Kopi Susu Kaleng 240ml',
      category: 'Minuman',
      unit: 'Kaleng',
      costPrice: 5500,
      sellPrice: 8000,
      stock: 40,
      minStock: 10,
      expiryDate: '2027-08-15',
      tiers: [{ minQty: 12, price: 7200 }],
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const wb = buildProductsWorkbook(sample);
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const parsed = parseProductsExcelBuffer(buf);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].barcode, '8991002003004');
  assert.equal(parsed[0].name, 'Kopi Susu Kaleng 240ml');
  assert.equal(parsed[0].costPrice, 5500);
  assert.equal(parsed[0].sellPrice, 8000);
  assert.equal(parsed[0].stock, 40);
  assert.equal(parsed[0].minStock, 10);
  assert.equal(parsed[0].expiryDate, '2027-08-15');
  assert.deepEqual(parsed[0].tiers, [{ minQty: 12, price: 7200 }]);

  const salesWb = buildSalesRecapWorkbook([]);
  assert.equal(salesWb.SheetNames[0], 'Rekap Penjualan');
  const buyWb = buildPurchaseRecapWorkbook([]);
  assert.equal(buyWb.SheetNames[0], 'Rekap Pembelian');
});

test('HID barcode scanner detector captures rapid bursts and ignores slow typing', () => {
  const detector = createHidScanDetector({ maxCharIntervalMs: 65, minLength: 4 });
  // Simulate slow human typing ("kopi" + Enter)
  assert.equal(detector.feed('k', 100), null);
  assert.equal(detector.feed('o', 260), null);
  assert.equal(detector.feed('p', 420), null);
  assert.equal(detector.feed('i', 580), null);
  assert.equal(detector.feed('Enter', 650), null);

  // Simulate rapid hardware scanner burst ("89912345" + Enter, 15ms intervals)
  let t = 1000;
  for (const ch of '89912345') {
    assert.equal(detector.feed(ch, t), null);
    t += 15;
  }
  assert.equal(detector.feed('Enter', t + 10), '89912345');
});

test('Single active cashier lock allows admin + 1 cashier and blocks a second cashier', () => {
  const admin = { id: 'u_admin', role: 'admin' as const, name: 'Admin Utama', username: 'admin' };
  const kasir1 = { id: 'u_k1', role: 'cashier' as const, name: 'Siti Rahma', username: 'kasir1' };
  const kasir2 = { id: 'u_k2', role: 'cashier' as const, name: 'Andi Pratama', username: 'kasir2' };

  // When no cashier is logged in, anyone may log in
  assert.equal(checkCashierLoginAllowed(kasir1, null).allowed, true);
  assert.equal(checkCashierLoginAllowed(admin, null).allowed, true);

  const activeSession: ActiveCashierSession = {
    userId: kasir1.id,
    username: kasir1.username,
    name: kasir1.name,
    loggedInAt: '2026-12-30T08:00:00Z',
    deviceId: 'dev_1',
  };

  // Admin may still log in concurrently
  assert.equal(checkCashierLoginAllowed(admin, activeSession).allowed, true);
  // Same active cashier may re-enter
  assert.equal(checkCashierLoginAllowed(kasir1, activeSession).allowed, true);
  // Different cashier MUST be blocked
  const blocked = checkCashierLoginAllowed(kasir2, activeSession);
  assert.equal(blocked.allowed, false);
  assert.match(blocked.reason || '', /Siti Rahma/);
});

test('Yearly archive summarizes totals, carries forward cash balances, and prunes only target year', () => {
  const settings: StoreSettings = {
    storeName: 'Test Store',
    storeAddress: '',
    storePhone: '',
    receiptFooter: '',
    taxEnabled: false,
    taxRate: 11,
    defaultPaperSize: '58mm',
    openingCashBalance: 1000000,
    openingBankBalance: 2000000,
    syncEndpointUrl: '',
    syncApiToken: '',
    syncMode: 'firebase',
    autoFocusScanner: true,
    theme: 'light',
  };
  const transactions: Transaction[] = [
    {
      id: 'tx2025', invoiceNo: 'RM-2025-1', createdAt: '2025-06-10T10:00:00Z',
      userId: 'u1', userName: 'ADMINISTRATOR', userRole: 'admin',
      items: [{ productId: 'p1', barcode: '1', name: 'Beras', unit: 'Sak', qty: 3, costPrice: 50000, unitPrice: 70000, isWholesaleApplied: false, itemDiscount: 0, subtotal: 210000 }],
      subtotal: 210000, itemDiscountsTotal: 0, orderDiscountType: 'nominal', orderDiscountValue: 0, orderDiscountAmount: 0,
      taxEnabled: false, taxRate: 11, taxAmount: 0, total: 210000, totalCogs: 150000,
      paymentMethod: 'tunai', amountPaid: 210000, changeAmount: 0, syncStatus: 'synced',
    },
    {
      id: 'tx2026', invoiceNo: 'RM-2026-1', createdAt: '2026-02-10T10:00:00Z',
      userId: 'u1', userName: 'ADMINISTRATOR', userRole: 'admin',
      items: [], subtotal: 100000, itemDiscountsTotal: 0, orderDiscountType: 'nominal', orderDiscountValue: 0, orderDiscountAmount: 0,
      taxEnabled: false, taxRate: 11, taxAmount: 0, total: 100000, totalCogs: 80000,
      paymentMethod: 'qris', amountPaid: 100000, changeAmount: 0, syncStatus: 'pending',
    },
  ];
  const cashEntries: CashEntry[] = [
    {
      id: 'ce2025_in', createdAt: '2025-06-10T10:00:00Z', type: 'in', category: 'penjualan_tunai',
      fundSource: 'kas_laci', amount: 210000, description: 'Sale', userId: 'u1', userName: 'ADMINISTRATOR', userRole: 'admin', syncStatus: 'synced',
    },
    {
      id: 'ce2025_out', createdAt: '2025-06-11T10:00:00Z', type: 'out', category: 'operasional_umum',
      fundSource: 'bank_qris', amount: 20000, description: 'Listrik', userId: 'u1', userName: 'ADMINISTRATOR', userRole: 'admin', syncStatus: 'synced',
    },
    {
      id: 'ce2026_in', createdAt: '2026-02-10T10:00:00Z', type: 'in', category: 'penjualan_nontunai',
      fundSource: 'bank_qris', amount: 100000, description: 'QRIS', userId: 'u1', userName: 'ADMINISTRATOR', userRole: 'admin', syncStatus: 'pending',
    },
  ];
  const ds = { transactions, restocks: [], cashEntries, kasbonPayments: [], opnames: [], shifts: [], auditLogs: [], settings };
  const preview = computeYearlyArchivePreview(2025, 'ADMINISTRATOR', ds, '2026-12-30T00:00:00Z');
  assert.equal(preview.summary.year, 2025);
  assert.equal(preview.summary.txCount, 1);
  assert.equal(preview.summary.totalOmzet, 210000);
  assert.equal(preview.summary.grossProfit, 60000);
  assert.equal(preview.summary.totalOperationalExpense, 20000);
  assert.equal(preview.summary.netProfit, 40000);
  assert.equal(preview.summary.cashDeltaDrawer, 210000);
  assert.equal(preview.summary.cashDeltaBank, -20000);
  assert.equal(preview.summary.topProducts[0].name, 'Beras');

  const pruned = pruneArchivedYearFromDataset(ds, preview);
  assert.equal(pruned.transactions.length, 1);
  assert.equal(pruned.transactions[0].id, 'tx2026');
  assert.equal(pruned.cashEntries.length, 1);
  assert.equal(pruned.cashEntries[0].id, 'ce2026_in');
  assert.equal(pruned.settings.openingCashBalance, 1210000);
  assert.equal(pruned.settings.openingBankBalance, 1980000);
});

test('Rotating backup selector enforces max 3 slots and always overwrites the oldest slot', () => {
  // Empty -> slot 1
  assert.equal(selectBackupSlotToOverwrite([]), 1);
  // Slot 1 exists -> slot 2
  assert.equal(selectBackupSlotToOverwrite([{ slotNumber: 1, createdAt: '2026-01-01T00:00:00Z' }]), 2);
  // Slots 1 & 2 exist -> slot 3
  assert.equal(
    selectBackupSlotToOverwrite([
      { slotNumber: 1, createdAt: '2026-01-01T00:00:00Z' },
      { slotNumber: 2, createdAt: '2026-02-01T00:00:00Z' },
    ]),
    3,
  );
  // All 3 full, slot 2 is oldest -> overwrite slot 2!
  assert.equal(
    selectBackupSlotToOverwrite([
      { slotNumber: 1, createdAt: '2026-03-01T00:00:00Z' },
      { slotNumber: 2, createdAt: '2026-01-15T00:00:00Z' },
      { slotNumber: 3, createdAt: '2026-02-10T00:00:00Z' },
    ]),
    2,
  );
});

test('Receipt JPG helpers sanitize filenames, format captions, and calculate paper specs', () => {
  assert.equal(buildReceiptJpgFilename('RM261231-1042'), 'struk-RM261231-1042.jpg');
  assert.equal(buildReceiptJpgFilename('INV / 01 : ABC'), 'struk-INV-01-ABC.jpg');
  assert.equal(formatFileSizeKb(512), '512 B');
  assert.equal(formatFileSizeKb(42500), '41.5 KB');
  assert.equal(getReceiptPaperSpec('58mm').isA4, false);
  assert.equal(getReceiptPaperSpec('80mm').width, 480);
  assert.equal(getReceiptPaperSpec('a4').isA4, true);
  assert.deepEqual(wrapTextByChars('Minyak Goreng Kemasan Premium 2 Liter', 16), [
    'Minyak Goreng',
    'Kemasan Premium',
    '2 Liter',
  ]);

  const tx: Transaction = {
    id: 't1', invoiceNo: 'RM261231-0009', createdAt: '2026-12-31T01:00:00Z',
    userId: 'u1', userName: 'ADMINISTRATOR', userRole: 'admin', items: [],
    subtotal: 50000, itemDiscountsTotal: 0, orderDiscountType: 'nominal',
    orderDiscountValue: 0, orderDiscountAmount: 0, taxEnabled: false, taxRate: 11, taxAmount: 0,
    total: 50000, totalCogs: 35000, paymentMethod: 'tunai', amountPaid: 50000, changeAmount: 0, syncStatus: 'synced',
  };
  const settings: StoreSettings = {
    storeName: 'Retail Master Mart', storeAddress: '', storePhone: '', receiptFooter: '',
    taxEnabled: false, taxRate: 11, defaultPaperSize: '58mm', openingCashBalance: 0,
    openingBankBalance: 0, syncEndpointUrl: '', syncApiToken: '', syncMode: 'firebase',
    autoFocusScanner: true, theme: 'light',
  };
  const caption = buildWhatsAppCaption(tx, settings);
  assert.match(caption, /RM261231-0009/);
  assert.match(caption, /JPG/);
});

test('Firebase Vercel resolver honors env overrides, handles (default) DB, and maps unauthorized-domain clearly', () => {
  const fallback = {
    projectId: 'proj-fallback',
    appId: 'app-fallback',
    apiKey: 'key-fallback',
    authDomain: 'proj-fallback.firebaseapp.com',
    firestoreDatabaseId: 'custom-db-id',
  };
  const fromJson = resolveFirebaseConfig({}, fallback);
  assert.equal(fromJson.projectId, 'proj-fallback');
  assert.equal(fromJson.firestoreDatabaseId, 'custom-db-id');
  assert.equal(fromJson.usingEnvOverride, false);
  assert.equal(fromJson.isConfigured, true);

  const fromEnv = resolveFirebaseConfig(
    {
      VITE_FIREBASE_PROJECT_ID: 'my-vercel-proj',
      VITE_FIREBASE_API_KEY: '  "my-key"  ',
      VITE_FIREBASE_AUTH_DOMAIN: 'my-vercel-proj.firebaseapp.com',
      VITE_FIREBASE_APP_ID: '1:123:web:abc',
      VITE_FIREBASE_DATABASE_ID: '(default)',
    },
    fallback,
  );
  assert.equal(fromEnv.projectId, 'my-vercel-proj');
  assert.equal(fromEnv.apiKey, 'my-key');
  assert.equal(fromEnv.firestoreDatabaseId, undefined);
  assert.equal(fromEnv.usingEnvOverride, true);
  assert.equal(fromEnv.isConfigured, true);

  const unauth = mapFirebaseErrorToIndonesian(
    { code: 'auth/unauthorized-domain', message: 'Firebase: Error (auth/unauthorized-domain).' },
    'retail-master.vercel.app',
  );
  assert.equal(unauth.isSilentCancel, false);
  assert.equal(unauth.code, 'auth/unauthorized-domain');
  assert.match(unauth.message, /retail-master\.vercel\.app/);
  assert.match(unauth.message, /Authorized domains/);

  const cancel = mapFirebaseErrorToIndonesian({ code: 'auth/popup-closed-by-user' });
  assert.equal(cancel.isSilentCancel, true);
});

test('Security helpers verify logo password hash, normalize emailKey, and resolve shared storeId', async () => {
  assert.equal(await verifyLogoPassword('Ade Nuriana'), true);
  assert.equal(await verifyLogoPassword('ade nuriana'), false);
  assert.equal(await verifyLogoPassword('Ade  Nuriana'), false);
  assert.equal(await verifyLogoPassword(''), false);

  assert.equal(makeEmailKey('Kasir.Toko1@Gmail.com'), 'kasir_toko1_gmail_com');
  assert.equal(makeEmailKey('  admin+hp@domain.co.id '), 'admin_hp_domain_co_id');

  assert.equal(resolveActiveStoreId('uid_own', null), 'uid_own');
  assert.equal(resolveActiveStoreId('uid_own', ''), 'uid_own');
  assert.equal(resolveActiveStoreId('uid_own', 'bad id!'), 'uid_own');
  assert.equal(resolveActiveStoreId('uid_own', 'store_owner_123'), 'store_owner_123');
});

test('Cloud sync helpers sanitize blank strings, short usernames, invalid enums, and opname undefined values', () => {
  const storeFields = mapStoreProfileFields('', {
    storeName: '   ',
    storeAddress: 'Jl. A',
    storePhone: '0812',
    receiptFooter: 'Thanks',
    taxEnabled: false,
    taxRate: 150,
    defaultPaperSize: 'weird' as StoreSettings['defaultPaperSize'],
    openingCashBalance: 0,
    openingBankBalance: 0,
    syncEndpointUrl: '',
    syncApiToken: '',
    syncMode: 'firebase',
    autoFocusScanner: true,
    theme: 'sepia' as StoreSettings['theme'],
  });
  assert.equal(storeFields.ownerEmail, 'admin@local');
  assert.equal(storeFields.storeName, 'Retail Master');
  assert.equal(storeFields.taxRate, 100);
  assert.equal(storeFields.defaultPaperSize, '58mm');
  assert.equal(storeFields.theme, 'light');

  const p = mapProduct('owner_1', {
    id: 'prd bad!',
    barcode: '123',
    name: '',
    category: '  ',
    unit: '',
    costPrice: -5,
    sellPrice: 1000,
    stock: 2,
    minStock: 1,
    tiers: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });
  assert.equal(p.id, 'prd_bad_');
  assert.equal(p.name, 'Produk');
  assert.equal(p.category, 'Umum');
  assert.equal(p.unit, 'Pcs');
  assert.equal(p.costPrice, 0);

  const cashierEmpty = mapCashier('owner_1', {
    id: 'u1',
    username: '',
    name: '   ',
    role: 'cashier',
    passwordHash: 'abc',
    salt: 'xyz',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  });
  assert.equal(cashierEmpty.username, 'kasir');
  assert.equal(cashierEmpty.name, 'Kasir');

  const cashierOneChar = mapCashier('owner_1', {
    id: 'u2',
    username: 'a',
    name: 'A',
    role: 'cashier',
    passwordHash: 'abc',
    salt: 'xyz',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  });
  assert.equal(String(cashierOneChar.username).length, 2);

  const ce = mapCashEntry('owner_1', {
    id: 'ce1',
    createdAt: '2026-01-01T00:00:00Z',
    type: 'out',
    category: 'unknown_cat' as CashEntry['category'],
    fundSource: 'unknown_src' as CashEntry['fundSource'],
    amount: 5000,
    description: 'Biaya',
    userId: 'u1',
    userName: 'Kasir',
    userRole: 'cashier',
    syncStatus: 'pending',
  });
  assert.equal(ce.category, 'operasional_umum');
  assert.equal(ce.fundSource, 'kas_laci');

  const tx = mapTransaction('owner_1', {
    id: 'tx1',
    invoiceNo: '',
    createdAt: '2026-01-01T00:00:00Z',
    userId: 'u1',
    userName: 'Kasir',
    userRole: 'cashier',
    items: [],
    subtotal: 0,
    itemDiscountsTotal: 0,
    orderDiscountType: 'nominal',
    orderDiscountValue: 0,
    orderDiscountAmount: 0,
    taxEnabled: false,
    taxRate: 0,
    taxAmount: 0,
    total: 0,
    totalCogs: 0,
    paymentMethod: 'crypto' as Transaction['paymentMethod'],
    amountPaid: 0,
    changeAmount: 0,
    syncStatus: 'pending',
  });
  assert.equal(tx.invoiceNo, 'INV');
  assert.equal(tx.paymentMethod, 'tunai');

  const opname = mapOpname('owner_1', {
    id: 'op1',
    createdAt: '2026-01-01T00:00:00Z',
    userId: 'u1',
    userName: 'Admin',
    items: [{ productId: 'p1', barcode: '899', productName: 'Item', systemStock: 5, physicalStock: 4, diffQty: -1, costPrice: 1000, diffValue: -1000, note: undefined } as unknown as StockOpnameRecord['items'][number]],
    totalDiffValue: -1000,
    syncStatus: 'pending',
  });
  const opItems = opname.items as Array<Record<string, unknown>>;
  assert.equal('note' in opItems[0], false);
});

test('planSnapshotWrites separates creates vs rule-safe updates and skips existing immutable docs', () => {
  const sampleProduct: Product = {
    id: 'prd_1',
    barcode: '899',
    name: 'Beras',
    category: 'Sembako',
    unit: 'Sak',
    costPrice: 60000,
    sellPrice: 70000,
    stock: 10,
    minStock: 2,
    tiers: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  };
  const newProduct: Product = { ...sampleProduct, id: 'prd_2', name: 'Gula' };
  const sampleCustomer: Customer = {
    id: 'cst_1',
    name: 'Bu Ani',
    phone: '081',
    address: 'Jl. B',
    debtBalance: 50000,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  };
  const sampleUser: User = {
    id: 'usr_kasir1',
    username: 'kasir1',
    name: 'Siti',
    role: 'cashier',
    passwordHash: 'h',
    salt: 's',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  };
  const existingTx: Transaction = {
    id: 'tx_1',
    invoiceNo: 'INV-1',
    createdAt: '2026-01-01T00:00:00Z',
    userId: 'usr_kasir1',
    userName: 'Siti',
    userRole: 'cashier',
    items: [],
    subtotal: 10000,
    itemDiscountsTotal: 0,
    orderDiscountType: 'nominal',
    orderDiscountValue: 0,
    orderDiscountAmount: 0,
    taxEnabled: false,
    taxRate: 0,
    taxAmount: 0,
    total: 10000,
    totalCogs: 8000,
    paymentMethod: 'tunai',
    amountPaid: 10000,
    changeAmount: 0,
    syncStatus: 'synced',
  };
  const existingCe: CashEntry = {
    id: 'ce_1',
    createdAt: '2026-01-01T00:00:00Z',
    type: 'in',
    category: 'penjualan_tunai',
    fundSource: 'kas_laci',
    amount: 10000,
    description: 'Penjualan',
    userId: 'usr_kasir1',
    userName: 'Siti',
    userRole: 'cashier',
    syncStatus: 'synced',
  };

  const ops = buildSnapshotOperations('owner_1', {
    products: [sampleProduct, newProduct],
    customers: [sampleCustomer],
    users: [sampleUser],
    shifts: [],
    transactions: [existingTx],
    kasbonPayments: [],
    restocks: [],
    opnames: [],
    cashEntries: [existingCe],
  });

  const plan = planSnapshotWrites(ops, {
    products: new Set(['prd_1']),
    customers: new Set(['cst_1']),
    cashiers: new Set(['usr_kasir1']),
    transactions: new Set(['tx_1']),
    cashEntries: new Set(['ce_1']),
  });

  assert.equal(plan.creates.length, 1);
  assert.equal(plan.creates[0].op.id, 'prd_2');

  assert.equal(plan.updates.length, 3);
  const cashierUpdate = plan.updates.find((u) => u.op.col === 'cashiers');
  assert.ok(cashierUpdate?.patch);
  assert.equal('createdAt' in cashierUpdate.patch, false);
  assert.equal('role' in cashierUpdate.patch, false);
  assert.equal('ownerId' in cashierUpdate.patch, false);
  assert.equal('id' in cashierUpdate.patch, false);

  const productUpdate = plan.updates.find((u) => u.op.col === 'products');
  assert.ok(productUpdate?.patch);
  assert.equal('createdAt' in productUpdate.patch, false);
  assert.equal('createdIso' in productUpdate.patch, false);

  // tx_1 without notes and append-only ce_1 are skipped cleanly
  assert.equal(plan.skipped, 2);
});
