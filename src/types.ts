export type UserRole = 'admin' | 'cashier';

export type PaymentMethod = 'tunai' | 'qris' | 'debit' | 'transfer' | 'kasbon';

export type FundSource = 'kas_laci' | 'bank_qris';

export type DiscountType = 'nominal' | 'percent';

export type PrintPaperSize = '58mm' | '80mm' | 'a4';

export type ActiveTab =
  | 'pos'
  | 'purchase'
  | 'inventory'
  | 'customers'
  | 'finance'
  | 'shifts'
  | 'printer'
  | 'archives'
  | 'settings';

export type SyncStatus = 'pending' | 'synced' | 'failed';

export interface User {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  passwordHash: string;
  salt: string;
  isActive: boolean;
  createdAt: string;
}

export interface TierPrice {
  minQty: number;
  price: number;
}

export interface Product {
  id: string;
  barcode: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number; // Harga Awal (Modal)
  sellPrice: number; // Harga Jual Eceran
  stock: number;
  minStock: number;
  expiryDate?: string; // YYYY-MM-DD optional
  tiers: TierPrice[]; // Harga grosir bertingkat
  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  productId: string;
  barcode: string;
  name: string;
  unit: string;
  qty: number;
  baseSellPrice: number;
  costPrice: number;
  appliedUnitPrice: number;
  isWholesaleApplied: boolean;
  discountType: DiscountType;
  discountValue: number;
  tiers: TierPrice[];
}

export interface TransactionItem {
  productId: string;
  barcode: string;
  name: string;
  unit: string;
  qty: number;
  costPrice: number;
  unitPrice: number;
  isWholesaleApplied: boolean;
  itemDiscount: number;
  subtotal: number;
}

export interface Transaction {
  id: string;
  invoiceNo: string;
  createdAt: string; // ISO
  userId: string;
  userName: string;
  userRole: UserRole;
  shiftId?: string;
  customerId?: string;
  customerName?: string;
  items: TransactionItem[];
  subtotal: number;
  itemDiscountsTotal: number;
  orderDiscountType: DiscountType;
  orderDiscountValue: number;
  orderDiscountAmount: number;
  taxEnabled: boolean;
  taxRate: number;
  taxAmount: number;
  total: number;
  totalCogs: number; // Total HPP / Modal
  paymentMethod: PaymentMethod;
  amountPaid: number;
  changeAmount: number;
  notes?: string;
  syncStatus: SyncStatus;
  syncedAt?: string;
}

export interface HoldCart {
  id: string;
  label: string;
  createdAt: string;
  userId: string;
  userName: string;
  customerId?: string;
  items: CartItem[];
  orderDiscountType: DiscountType;
  orderDiscountValue: number;
  notes?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  debtBalance: number;
  createdAt: string;
  updatedAt: string;
}

export interface KasbonPayment {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentMethod: 'tunai' | 'transfer' | 'qris';
  fundSource: FundSource;
  notes?: string;
  userId: string;
  userName: string;
  createdAt: string;
  syncStatus: SyncStatus;
}

export interface RestockRecord {
  id: string;
  invoiceRef: string;
  supplierName: string;
  productId: string;
  productName: string;
  qty: number;
  unitCost: number;
  totalCost: number;
  costMethod: 'latest' | 'average';
  fundSource: FundSource;
  notes?: string;
  userId: string;
  userName: string;
  createdAt: string;
  syncStatus: SyncStatus;
}

export interface PurchaseCartItem {
  productId: string;
  barcode: string;
  name: string;
  unit: string;
  currentStock: number;
  currentCostPrice: number;
  sellPrice: number;
  qty: number;
  unitCost: number;
}

export interface PurchaseInvoice {
  id: string;
  invoiceRef: string;
  supplierName: string;
  createdAt: string;
  userName: string;
  costMethod: 'latest' | 'average';
  fundSource: FundSource;
  items: Array<{
    productId: string;
    name: string;
    unit: string;
    qty: number;
    unitCost: number;
    subtotal: number;
  }>;
  subtotal: number;
  discountAmount: number;
  shippingCost: number;
  total: number;
  notes?: string;
}

export interface StockOpnameItem {
  productId: string;
  barcode: string;
  productName: string;
  systemStock: number;
  physicalStock: number;
  diffQty: number;
  costPrice: number;
  diffValue: number; // diffQty * costPrice
}

export interface StockOpnameRecord {
  id: string;
  createdAt: string;
  userId: string;
  userName: string;
  notes?: string;
  items: StockOpnameItem[];
  totalDiffValue: number; // negative = loss, positive = surplus
  syncStatus: SyncStatus;
}

export type CashCategory =
  | 'penjualan_tunai'
  | 'penjualan_nontunai'
  | 'pelunasan_kasbon'
  | 'pemasukan_lain'
  | 'kulakan'
  | 'retur'
  | 'operasional_laci'
  | 'operasional_umum';

export interface CashEntry {
  id: string;
  createdAt: string;
  type: 'in' | 'out';
  category: CashCategory;
  fundSource: FundSource;
  amount: number;
  description: string;
  referenceId?: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  shiftId?: string;
  syncStatus: SyncStatus;
}

export interface Shift {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  openedAt: string;
  closedAt?: string;
  openingCash: number;
  expectedClosingCash?: number;
  actualClosingCash?: number;
  cashDifference?: number;
  notes?: string;
  status: 'open' | 'closed';
  syncStatus: SyncStatus;
}

export interface AuditLog {
  id: string;
  createdAt: string;
  userId: string;
  userName: string;
  action: string;
  module: string;
  details: string;
}

export interface SyncQueueItem {
  id: string;
  entityType: 'transaction' | 'cash_entry' | 'restock' | 'opname' | 'kasbon_payment' | 'shift' | 'product' | 'customer' | 'user';
  entityId: string;
  payload: unknown;
  createdAt: string;
  attempts: number;
  status: SyncStatus;
  lastError?: string;
}

export interface StoreMember {
  id: string; // emailKey
  email: string;
  label: string;
  role: UserRole;
  addedAt: string;
}

export interface StoreSettings {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  receiptFooter: string;
  taxEnabled: boolean;
  taxRate: number; // percent
  defaultPaperSize: PrintPaperSize;
  openingCashBalance: number; // Saldo awal kas laci historis
  openingBankBalance: number; // Saldo awal bank/QRIS historis
  syncEndpointUrl: string;
  syncApiToken: string;
  syncMode: 'firebase' | 'gas' | 'supabase';
  lastSyncAt?: string;
  autoFocusScanner: boolean;
  theme: 'light' | 'dark';
  customLogoDataUrl?: string;
}

export interface ActiveCashierSession {
  userId: string;
  username: string;
  name: string;
  loggedInAt: string;
  deviceId: string;
}

export interface YearlyArchiveTopProduct {
  productId: string;
  name: string;
  qtySold: number;
  revenue: number;
}

export interface YearlyArchivePaymentBreakdown {
  tunai: number;
  qris: number;
  debit: number;
  transfer: number;
  kasbon: number;
}

export interface YearlyArchive {
  id: string; // arch_YYYY
  year: number;
  archivedAt: string; // ISO
  archivedBy: string;
  txCount: number;
  restockCount: number;
  cashEntryCount: number;
  opnameCount: number;
  shiftCount: number;
  auditCount: number;
  totalOmzet: number;
  totalCogs: number;
  grossProfit: number;
  totalPurchases: number;
  totalCashIn: number;
  totalCashOut: number;
  totalOperationalExpense: number;
  totalOpnameLoss: number;
  netProfit: number;
  cashDeltaDrawer: number;
  cashDeltaBank: number;
  paymentBreakdown: YearlyArchivePaymentBreakdown;
  topProducts: YearlyArchiveTopProduct[];
  bytesSaved: number;
  syncStatus: SyncStatus;
}

export interface BackupSlotMeta {
  id: string; // slot_1 | slot_2 | slot_3
  slotNumber: 1 | 2 | 3;
  label: string;
  reason: 'manual' | 'pre_archive';
  archivedYear?: number;
  createdAt: string; // ISO
  createdBy: string;
  sizeBytes: number;
  productCount: number;
  txCount: number;
  customerCount: number;
  archiveCount: number;
  syncStatus: SyncStatus;
}

export interface RotatingBackupRecord extends BackupSlotMeta {
  jsonPayload: string;
}

