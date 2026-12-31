import type {
  AuditLog,
  CashEntry,
  Customer,
  HoldCart,
  KasbonPayment,
  Product,
  RestockRecord,
  RotatingBackupRecord,
  Shift,
  StockOpnameRecord,
  StoreSettings,
  SyncQueueItem,
  Transaction,
  User,
  YearlyArchive,
} from '../types';
import { generateSalt, hashPassword } from './auth';

export const DB_NAME = 'RetailMasterDB';
export const DB_VERSION = 2;

export type StoreName =
  | 'users'
  | 'products'
  | 'transactions'
  | 'customers'
  | 'kasbonPayments'
  | 'restocks'
  | 'opnames'
  | 'cashEntries'
  | 'shifts'
  | 'auditLogs'
  | 'holdCarts'
  | 'syncQueue'
  | 'yearlyArchives'
  | 'rotatingBackups'
  | 'settings';

export const ALL_STORES: StoreName[] = [
  'users',
  'products',
  'transactions',
  'customers',
  'kasbonPayments',
  'restocks',
  'opnames',
  'cashEntries',
  'shifts',
  'auditLogs',
  'holdCarts',
  'syncQueue',
  'yearlyArchives',
  'rotatingBackups',
  'settings',
];

export const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'Retail Master Mart',
  storeAddress: 'Jl. Merdeka No. 48, Bandung',
  storePhone: '0812-3456-7890',
  receiptFooter: 'Terima kasih telah berbelanja! Barang yang sudah dibeli dapat ditukar maks. 3 hari dengan struk.',
  taxEnabled: false,
  taxRate: 11,
  defaultPaperSize: '58mm',
  openingCashBalance: 2500000,
  openingBankBalance: 8500000,
  syncEndpointUrl: '',
  syncApiToken: '',
  syncMode: 'firebase',
  autoFocusScanner: true,
  theme: 'light',
};

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const store of ALL_STORES) {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

export async function requestPersistentStorage(): Promise<{ supported: boolean; persisted: boolean }> {
  if (typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.persist) {
    return { supported: false, persisted: false };
  }
  try {
    const already = await navigator.storage.persisted();
    if (already) return { supported: true, persisted: true };
    const granted = await navigator.storage.persist();
    return { supported: true, persisted: granted };
  } catch {
    return { supported: true, persisted: false };
  }
}

export async function getAllFromStore<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

export async function putInStore<T>(storeName: StoreName, item: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function putManyInStore<T>(storeName: StoreName, items: T[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteFromStore(storeName: StoreName, id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteManyFromStore(storeName: StoreName, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearStore(storeName: StoreName): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadSettings(): Promise<StoreSettings> {
  const rows = await getAllFromStore<{ id: string } & StoreSettings>('settings');
  const main = rows.find((r) => r.id === 'main');
  if (!main) {
    await putInStore('settings', { id: 'main', ...DEFAULT_SETTINGS });
    return { ...DEFAULT_SETTINGS };
  }
  const { id: _id, ...rest } = main;
  return { ...DEFAULT_SETTINGS, ...rest };
}

export async function saveSettings(settings: StoreSettings): Promise<void> {
  await putInStore('settings', { id: 'main', ...settings });
}

export interface AllAppData {
  users: User[];
  products: Product[];
  transactions: Transaction[];
  customers: Customer[];
  kasbonPayments: KasbonPayment[];
  restocks: RestockRecord[];
  opnames: StockOpnameRecord[];
  cashEntries: CashEntry[];
  shifts: Shift[];
  auditLogs: AuditLog[];
  holdCarts: HoldCart[];
  syncQueue: SyncQueueItem[];
  yearlyArchives: YearlyArchive[];
  rotatingBackups: RotatingBackupRecord[];
  settings: StoreSettings;
}

async function migrateAdminDisplayNameIfNeeded(
  users: User[],
  transactions: Transaction[],
  cashEntries: CashEntry[],
  restocks: RestockRecord[],
  auditLogs: AuditLog[],
): Promise<void> {
  const LEGACY_NAMES = new Set(['budi santoso', 'budi']);
  const usersToFix = users.filter(
    (u) => u.role === 'admin' && LEGACY_NAMES.has(u.name.trim().toLowerCase()),
  );
  if (usersToFix.length > 0) {
    for (const u of usersToFix) {
      u.name = 'ADMINISTRATOR';
    }
    await putManyInStore('users', usersToFix);
  }

  const txToFix = transactions.filter((t) => LEGACY_NAMES.has(t.userName.trim().toLowerCase()));
  if (txToFix.length > 0) {
    for (const t of txToFix) t.userName = 'ADMINISTRATOR';
    await putManyInStore('transactions', txToFix);
  }

  const ceToFix = cashEntries.filter((c) => LEGACY_NAMES.has(c.userName.trim().toLowerCase()));
  if (ceToFix.length > 0) {
    for (const c of ceToFix) c.userName = 'ADMINISTRATOR';
    await putManyInStore('cashEntries', ceToFix);
  }

  const rstToFix = restocks.filter((r) => LEGACY_NAMES.has(r.userName.trim().toLowerCase()));
  if (rstToFix.length > 0) {
    for (const r of rstToFix) r.userName = 'ADMINISTRATOR';
    await putManyInStore('restocks', rstToFix);
  }

  const audToFix = auditLogs.filter((a) => LEGACY_NAMES.has(a.userName.trim().toLowerCase()));
  if (audToFix.length > 0) {
    for (const a of audToFix) a.userName = 'ADMINISTRATOR';
    await putManyInStore('auditLogs', audToFix);
  }
}

export async function loadAllData(): Promise<AllAppData> {
  await seedDatabaseIfEmpty();
  const [
    users,
    products,
    transactions,
    customers,
    kasbonPayments,
    restocks,
    opnames,
    cashEntries,
    shifts,
    auditLogs,
    holdCarts,
    syncQueue,
    yearlyArchives,
    rotatingBackups,
    settings,
  ] = await Promise.all([
    getAllFromStore<User>('users'),
    getAllFromStore<Product>('products'),
    getAllFromStore<Transaction>('transactions'),
    getAllFromStore<Customer>('customers'),
    getAllFromStore<KasbonPayment>('kasbonPayments'),
    getAllFromStore<RestockRecord>('restocks'),
    getAllFromStore<StockOpnameRecord>('opnames'),
    getAllFromStore<CashEntry>('cashEntries'),
    getAllFromStore<Shift>('shifts'),
    getAllFromStore<AuditLog>('auditLogs'),
    getAllFromStore<HoldCart>('holdCarts'),
    getAllFromStore<SyncQueueItem>('syncQueue'),
    getAllFromStore<YearlyArchive>('yearlyArchives'),
    getAllFromStore<RotatingBackupRecord>('rotatingBackups'),
    loadSettings(),
  ]);

  await migrateAdminDisplayNameIfNeeded(users, transactions, cashEntries, restocks, auditLogs);

  return {
    users,
    products,
    transactions,
    customers,
    kasbonPayments,
    restocks,
    opnames,
    cashEntries,
    shifts,
    auditLogs,
    holdCarts,
    syncQueue,
    yearlyArchives: yearlyArchives.sort((a, b) => b.year - a.year),
    rotatingBackups: rotatingBackups.sort((a, b) => a.slotNumber - b.slotNumber),
    settings,
  };
}

export async function exportFullBackupJson(): Promise<string> {
  const data = await loadAllData();
  // Exclude rotatingBackups inside the backup JSON so backups never recursively embed themselves
  const { rotatingBackups: _rb, ...cleanData } = data;
  const backup = {
    app: 'Retail Master',
    schemaVersion: DB_VERSION,
    exportedAt: new Date().toISOString(),
    data: cleanData,
  };
  return JSON.stringify(backup);
}

export async function restoreFullBackupJson(jsonText: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const parsed = JSON.parse(jsonText) as { app?: string; data?: Partial<AllAppData> };
    const d = parsed.data;
    if (!d || typeof d !== 'object') {
      return { ok: false, error: 'Format file backup JSON tidak valid.' };
    }
    const listMap: Array<[StoreName, unknown[] | undefined]> = [
      ['users', d.users],
      ['products', d.products],
      ['transactions', d.transactions],
      ['customers', d.customers],
      ['kasbonPayments', d.kasbonPayments],
      ['restocks', d.restocks],
      ['opnames', d.opnames],
      ['cashEntries', d.cashEntries],
      ['shifts', d.shifts],
      ['auditLogs', d.auditLogs],
      ['holdCarts', d.holdCarts],
      ['syncQueue', d.syncQueue],
      ['yearlyArchives', d.yearlyArchives],
    ];
    for (const [store, items] of listMap) {
      if (Array.isArray(items)) {
        await clearStore(store);
        await putManyInStore(store, items);
      }
    }
    if (d.settings && typeof d.settings === 'object') {
      await saveSettings({ ...DEFAULT_SETTINGS, ...d.settings });
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal membaca file backup JSON.',
    };
  }
}

function daysAgoIso(days: number, hour = 10, minute = 15): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function dateOffsetYmd(daysFromNow: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function seedDatabaseIfEmpty(): Promise<void> {
  const existingUsers = await getAllFromStore<User>('users');
  if (existingUsers.length > 0) return;

  const adminSalt = generateSalt();
  const adminHash = await hashPassword('admin123', adminSalt);
  const kasir1Salt = generateSalt();
  const kasir1Hash = await hashPassword('kasir123', kasir1Salt);
  const kasir2Salt = generateSalt();
  const kasir2Hash = await hashPassword('kasir123', kasir2Salt);

  const users: User[] = [
    {
      id: 'usr_admin',
      username: 'admin',
      name: 'ADMINISTRATOR',
      role: 'admin',
      passwordHash: adminHash,
      salt: adminSalt,
      isActive: true,
      createdAt: daysAgoIso(120, 8, 0),
    },
    {
      id: 'usr_kasir1',
      username: 'kasir1',
      name: 'Siti Rahma',
      role: 'cashier',
      passwordHash: kasir1Hash,
      salt: kasir1Salt,
      isActive: true,
      createdAt: daysAgoIso(90, 9, 0),
    },
    {
      id: 'usr_kasir2',
      username: 'kasir2',
      name: 'Andi Pratama',
      role: 'cashier',
      passwordHash: kasir2Hash,
      salt: kasir2Salt,
      isActive: true,
      createdAt: daysAgoIso(60, 9, 0),
    },
  ];

  const products: Product[] = [
    {
      id: 'prd_1',
      barcode: '8992761111011',
      name: 'Beras Pandan Wangi 5kg',
      category: 'Sembako',
      unit: 'Sak',
      costPrice: 64000,
      sellPrice: 74000,
      stock: 42,
      minStock: 10,
      tiers: [{ minQty: 5, price: 71000 }, { minQty: 10, price: 69000 }],
      createdAt: daysAgoIso(60),
      updatedAt: daysAgoIso(2),
    },
    {
      id: 'prd_2',
      barcode: '8992761111028',
      name: 'Minyak Goreng Bimoli 2L',
      category: 'Sembako',
      unit: 'Pouch',
      costPrice: 31500,
      sellPrice: 37000,
      stock: 36,
      minStock: 12,
      expiryDate: dateOffsetYmd(240),
      tiers: [{ minQty: 6, price: 35500 }, { minQty: 12, price: 34500 }],
      createdAt: daysAgoIso(60),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_3',
      barcode: '8998866200011',
      name: 'Gula Pasir Gulaku 1kg',
      category: 'Sembako',
      unit: 'Pcs',
      costPrice: 14500,
      sellPrice: 17500,
      stock: 65,
      minStock: 15,
      tiers: [{ minQty: 10, price: 16200 }],
      createdAt: daysAgoIso(60),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_4',
      barcode: '8992388121015',
      name: 'Indomie Goreng Original',
      category: 'Makanan Instan',
      unit: 'Pcs',
      costPrice: 2700,
      sellPrice: 3500,
      stock: 180,
      minStock: 40,
      expiryDate: dateOffsetYmd(120),
      tiers: [{ minQty: 10, price: 3200 }, { minQty: 40, price: 3000 }],
      createdAt: daysAgoIso(60),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_5',
      barcode: '8991002101122',
      name: 'Kopi Kapal Api Special 165g',
      category: 'Minuman',
      unit: 'Pcs',
      costPrice: 12000,
      sellPrice: 15000,
      stock: 28,
      minStock: 10,
      expiryDate: dateOffsetYmd(190),
      tiers: [{ minQty: 6, price: 14000 }],
      createdAt: daysAgoIso(60),
      updatedAt: daysAgoIso(3),
    },
    {
      id: 'prd_6',
      barcode: '8996001600123',
      name: 'Teh Botol Sosro Kotak 250ml',
      category: 'Minuman',
      unit: 'Pcs',
      costPrice: 3000,
      sellPrice: 4000,
      stock: 72,
      minStock: 24,
      expiryDate: dateOffsetYmd(22), // approaching expiry alert!
      tiers: [{ minQty: 12, price: 3600 }, { minQty: 24, price: 3400 }],
      createdAt: daysAgoIso(45),
      updatedAt: daysAgoIso(2),
    },
    {
      id: 'prd_7',
      barcode: '8992753111014',
      name: 'Aqua Botol 600ml',
      category: 'Minuman',
      unit: 'Botol',
      costPrice: 2400,
      sellPrice: 3500,
      stock: 96,
      minStock: 24,
      tiers: [{ minQty: 12, price: 3000 }, { minQty: 24, price: 2800 }],
      createdAt: daysAgoIso(45),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_8',
      barcode: '8999999555012',
      name: 'Susu UHT Ultra Milk Coklat 1L',
      category: 'Minuman',
      unit: 'Kotak',
      costPrice: 15500,
      sellPrice: 19500,
      stock: 6, // low stock alert!
      minStock: 10,
      expiryDate: dateOffsetYmd(14), // approaching expiry!
      tiers: [{ minQty: 6, price: 18500 }],
      createdAt: daysAgoIso(30),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_9',
      barcode: '8992745123411',
      name: 'Telur Ayam Negeri 1kg',
      category: 'Sembako',
      unit: 'Kg',
      costPrice: 24500,
      sellPrice: 29000,
      stock: 8, // low stock alert!
      minStock: 10,
      expiryDate: dateOffsetYmd(10),
      tiers: [{ minQty: 5, price: 27500 }],
      createdAt: daysAgoIso(15),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_10',
      barcode: '8999999111222',
      name: 'Sabun Cair Lifebuoy 450ml',
      category: 'Kebutuhan Rumah',
      unit: 'Pouch',
      costPrice: 21000,
      sellPrice: 26500,
      stock: 19,
      minStock: 8,
      tiers: [{ minQty: 6, price: 25000 }],
      createdAt: daysAgoIso(40),
      updatedAt: daysAgoIso(2),
    },
    {
      id: 'prd_11',
      barcode: '8999999333444',
      name: 'Rinso Anti Noda 770g',
      category: 'Kebutuhan Rumah',
      unit: 'Pcs',
      costPrice: 19500,
      sellPrice: 24000,
      stock: 22,
      minStock: 8,
      tiers: [{ minQty: 6, price: 22500 }],
      createdAt: daysAgoIso(40),
      updatedAt: daysAgoIso(2),
    },
    {
      id: 'prd_12',
      barcode: '8992775101018',
      name: 'Biskuit Roma Kelapa 300g',
      category: 'Snack',
      unit: 'Pcs',
      costPrice: 8200,
      sellPrice: 11000,
      stock: 34,
      minStock: 10,
      expiryDate: dateOffsetYmd(150),
      tiers: [{ minQty: 10, price: 9800 }],
      createdAt: daysAgoIso(40),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_13',
      barcode: '8992775102022',
      name: 'Chitato Sapi Panggang 68g',
      category: 'Snack',
      unit: 'Pcs',
      costPrice: 9000,
      sellPrice: 12000,
      stock: 25,
      minStock: 10,
      expiryDate: dateOffsetYmd(95),
      tiers: [{ minQty: 10, price: 10800 }],
      createdAt: daysAgoIso(35),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_14',
      barcode: '8992741100019',
      name: 'Tepung Terigu Segitiga Biru 1kg',
      category: 'Sembako',
      unit: 'Pcs',
      costPrice: 10000,
      sellPrice: 12500,
      stock: 48,
      minStock: 12,
      expiryDate: dateOffsetYmd(200),
      tiers: [{ minQty: 10, price: 11500 }],
      createdAt: daysAgoIso(30),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_15',
      barcode: '8999999777888',
      name: 'Pasta Gigi Pepsodent 190g',
      category: 'Perawatan Diri',
      unit: 'Pcs',
      costPrice: 11500,
      sellPrice: 15000,
      stock: 26,
      minStock: 8,
      tiers: [{ minQty: 6, price: 13800 }],
      createdAt: daysAgoIso(30),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'prd_16',
      barcode: '8999999888999',
      name: 'Sampo Sunsilk Black Shine 160ml',
      category: 'Perawatan Diri',
      unit: 'Botol',
      costPrice: 17000,
      sellPrice: 22000,
      stock: 4, // low stock!
      minStock: 8,
      tiers: [{ minQty: 6, price: 20500 }],
      createdAt: daysAgoIso(30),
      updatedAt: daysAgoIso(1),
    },
  ];

  const customers: Customer[] = [
    {
      id: 'cst_1',
      name: 'Warung Bu Ani',
      phone: '081398765432',
      address: 'Jl. Dipatiukur No. 12',
      debtBalance: 350000,
      createdAt: daysAgoIso(45),
      updatedAt: daysAgoIso(2),
    },
    {
      id: 'cst_2',
      name: 'Pak Hendra Wijaya',
      phone: '081223344556',
      address: 'Komp. Sukajadi Blok B-4',
      debtBalance: 125000,
      createdAt: daysAgoIso(30),
      updatedAt: daysAgoIso(4),
    },
    {
      id: 'cst_3',
      name: 'Kantin Maju Jaya',
      phone: '085611223344',
      address: 'Jl. Dago Asri No. 9',
      debtBalance: 0,
      createdAt: daysAgoIso(20),
      updatedAt: daysAgoIso(1),
    },
  ];

  const shifts: Shift[] = [
    {
      id: 'shf_seed_1',
      userId: 'usr_kasir1',
      userName: 'Siti Rahma',
      userRole: 'cashier',
      openedAt: daysAgoIso(1, 7, 30),
      closedAt: daysAgoIso(1, 16, 0),
      openingCash: 500000,
      expectedClosingCash: 865000,
      actualClosingCash: 865000,
      cashDifference: 0,
      notes: 'Shift kemarin klop',
      status: 'closed',
      syncStatus: 'synced',
    },
  ];

  const transactions: Transaction[] = [
    {
      id: 'tx_seed_1',
      invoiceNo: 'RM261229-1041',
      createdAt: daysAgoIso(1, 10, 20),
      userId: 'usr_kasir1',
      userName: 'Siti Rahma',
      userRole: 'cashier',
      shiftId: 'shf_seed_1',
      customerId: 'cst_3',
      customerName: 'Kantin Maju Jaya',
      items: [
        {
          productId: 'prd_4',
          barcode: '8992388121015',
          name: 'Indomie Goreng Original',
          unit: 'Pcs',
          qty: 40,
          costPrice: 2700,
          unitPrice: 3000,
          isWholesaleApplied: true,
          itemDiscount: 0,
          subtotal: 120000,
        },
        {
          productId: 'prd_2',
          barcode: '8992761111028',
          name: 'Minyak Goreng Bimoli 2L',
          unit: 'Pouch',
          qty: 4,
          costPrice: 31500,
          unitPrice: 37000,
          isWholesaleApplied: false,
          itemDiscount: 0,
          subtotal: 148000,
        },
      ],
      subtotal: 268000,
      itemDiscountsTotal: 0,
      orderDiscountType: 'nominal',
      orderDiscountValue: 0,
      orderDiscountAmount: 0,
      taxEnabled: false,
      taxRate: 11,
      taxAmount: 0,
      total: 268000,
      totalCogs: 234000,
      paymentMethod: 'tunai',
      amountPaid: 300000,
      changeAmount: 32000,
      syncStatus: 'synced',
      syncedAt: daysAgoIso(1, 16, 10),
    },
    {
      id: 'tx_seed_2',
      invoiceNo: 'RM261229-1088',
      createdAt: daysAgoIso(1, 13, 45),
      userId: 'usr_kasir1',
      userName: 'Siti Rahma',
      userRole: 'cashier',
      shiftId: 'shf_seed_1',
      items: [
        {
          productId: 'prd_1',
          barcode: '8992761111011',
          name: 'Beras Pandan Wangi 5kg',
          unit: 'Sak',
          qty: 2,
          costPrice: 64000,
          unitPrice: 74000,
          isWholesaleApplied: false,
          itemDiscount: 0,
          subtotal: 148000,
        },
        {
          productId: 'prd_5',
          barcode: '8991002101122',
          name: 'Kopi Kapal Api Special 165g',
          unit: 'Pcs',
          qty: 2,
          costPrice: 12000,
          unitPrice: 15000,
          isWholesaleApplied: false,
          itemDiscount: 0,
          subtotal: 30000,
        },
      ],
      subtotal: 178000,
      itemDiscountsTotal: 0,
      orderDiscountType: 'nominal',
      orderDiscountValue: 0,
      orderDiscountAmount: 0,
      taxEnabled: false,
      taxRate: 11,
      taxAmount: 0,
      total: 178000,
      totalCogs: 152000,
      paymentMethod: 'qris',
      amountPaid: 178000,
      changeAmount: 0,
      syncStatus: 'synced',
      syncedAt: daysAgoIso(1, 16, 10),
    },
    {
      id: 'tx_seed_3',
      invoiceNo: 'RM261230-2015',
      createdAt: daysAgoIso(0, 9, 15),
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      userRole: 'admin',
      customerId: 'cst_1',
      customerName: 'Warung Bu Ani',
      items: [
        {
          productId: 'prd_1',
          barcode: '8992761111011',
          name: 'Beras Pandan Wangi 5kg',
          unit: 'Sak',
          qty: 5,
          costPrice: 64000,
          unitPrice: 71000,
          isWholesaleApplied: true,
          itemDiscount: 0,
          subtotal: 355000,
        },
        {
          productId: 'prd_3',
          barcode: '8998866200011',
          name: 'Gula Pasir Gulaku 1kg',
          unit: 'Pcs',
          qty: 10,
          costPrice: 14500,
          unitPrice: 16200,
          isWholesaleApplied: true,
          itemDiscount: 0,
          subtotal: 162000,
        },
      ],
      subtotal: 517000,
      itemDiscountsTotal: 0,
      orderDiscountType: 'nominal',
      orderDiscountValue: 0,
      orderDiscountAmount: 0,
      taxEnabled: false,
      taxRate: 11,
      taxAmount: 0,
      total: 517000,
      totalCogs: 465000,
      paymentMethod: 'transfer',
      amountPaid: 517000,
      changeAmount: 0,
      syncStatus: 'pending',
    },
    {
      id: 'tx_seed_4',
      invoiceNo: 'RM261230-2044',
      createdAt: daysAgoIso(0, 11, 30),
      userId: 'usr_kasir2',
      userName: 'Andi Pratama',
      userRole: 'cashier',
      items: [
        {
          productId: 'prd_14',
          barcode: '8992741100019',
          name: 'Tepung Terigu Segitiga Biru 1kg',
          unit: 'Pcs',
          qty: 4,
          costPrice: 10000,
          unitPrice: 12500,
          isWholesaleApplied: false,
          itemDiscount: 0,
          subtotal: 50000,
        },
        {
          productId: 'prd_10',
          barcode: '8999999111222',
          name: 'Sabun Cair Lifebuoy 450ml',
          unit: 'Pouch',
          qty: 2,
          costPrice: 21000,
          unitPrice: 26500,
          isWholesaleApplied: false,
          itemDiscount: 0,
          subtotal: 53000,
        },
      ],
      subtotal: 103000,
      itemDiscountsTotal: 0,
      orderDiscountType: 'nominal',
      orderDiscountValue: 0,
      orderDiscountAmount: 0,
      taxEnabled: false,
      taxRate: 11,
      taxAmount: 0,
      total: 103000,
      totalCogs: 82000,
      paymentMethod: 'tunai',
      amountPaid: 110000,
      changeAmount: 7000,
      syncStatus: 'pending',
    },
    {
      id: 'tx_seed_5',
      invoiceNo: 'RM261215-0881',
      createdAt: daysAgoIso(15, 14, 10),
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      userRole: 'admin',
      items: [
        {
          productId: 'prd_2',
          barcode: '8992761111028',
          name: 'Minyak Goreng Bimoli 2L',
          unit: 'Pouch',
          qty: 12,
          costPrice: 31500,
          unitPrice: 34500,
          isWholesaleApplied: true,
          itemDiscount: 0,
          subtotal: 414000,
        },
      ],
      subtotal: 414000,
      itemDiscountsTotal: 0,
      orderDiscountType: 'nominal',
      orderDiscountValue: 0,
      orderDiscountAmount: 0,
      taxEnabled: false,
      taxRate: 11,
      taxAmount: 0,
      total: 414000,
      totalCogs: 378000,
      paymentMethod: 'tunai',
      amountPaid: 420000,
      changeAmount: 6000,
      syncStatus: 'synced',
    },
  ];

  const cashEntries: CashEntry[] = [
    {
      id: 'ce_hist_sep_in',
      createdAt: '2026-09-18T11:00:00.000Z',
      type: 'in',
      category: 'penjualan_tunai',
      fundSource: 'kas_laci',
      amount: 1240000,
      description: 'Akumulasi penjualan tunai September',
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      userRole: 'admin',
      syncStatus: 'synced',
    },
    {
      id: 'ce_hist_sep_out',
      createdAt: '2026-09-20T09:30:00.000Z',
      type: 'out',
      category: 'kulakan',
      fundSource: 'bank_qris',
      amount: 820000,
      description: 'Kulakan stok sembako September',
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      userRole: 'admin',
      syncStatus: 'synced',
    },
    {
      id: 'ce_hist_oct_in',
      createdAt: '2026-10-16T14:20:00.000Z',
      type: 'in',
      category: 'penjualan_nontunai',
      fundSource: 'bank_qris',
      amount: 1480000,
      description: 'Akumulasi penjualan Oktober',
      userId: 'usr_kasir1',
      userName: 'Siti Rahma',
      userRole: 'cashier',
      syncStatus: 'synced',
    },
    {
      id: 'ce_hist_oct_out',
      createdAt: '2026-10-19T10:15:00.000Z',
      type: 'out',
      category: 'kulakan',
      fundSource: 'bank_qris',
      amount: 910000,
      description: 'Kulakan stok bulanan Oktober',
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      userRole: 'admin',
      syncStatus: 'synced',
    },
    {
      id: 'ce_hist_nov_in',
      createdAt: '2026-11-15T15:00:00.000Z',
      type: 'in',
      category: 'penjualan_tunai',
      fundSource: 'kas_laci',
      amount: 1620000,
      description: 'Akumulasi penjualan November',
      userId: 'usr_kasir2',
      userName: 'Andi Pratama',
      userRole: 'cashier',
      syncStatus: 'synced',
    },
    {
      id: 'ce_hist_nov_out',
      createdAt: '2026-11-22T09:00:00.000Z',
      type: 'out',
      category: 'operasional_umum',
      fundSource: 'bank_qris',
      amount: 1050000,
      description: 'Kulakan & biaya operasional November',
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      userRole: 'admin',
      syncStatus: 'synced',
    },
    {
      id: 'ce_seed_1',
      createdAt: daysAgoIso(15, 14, 10),
      type: 'in',
      category: 'penjualan_tunai',
      fundSource: 'kas_laci',
      amount: 414000,
      description: 'Penjualan Tunai RM261215-0881',
      referenceId: 'tx_seed_5',
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      userRole: 'admin',
      syncStatus: 'synced',
    },
    {
      id: 'ce_seed_2',
      createdAt: daysAgoIso(5, 9, 0),
      type: 'out',
      category: 'kulakan',
      fundSource: 'bank_qris',
      amount: 640000,
      description: 'Kulakan Beras Pandan Wangi 5kg (10 Sak) — Distributor Sumber Pangan',
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      userRole: 'admin',
      syncStatus: 'synced',
    },
    {
      id: 'ce_seed_3',
      createdAt: daysAgoIso(1, 10, 20),
      type: 'in',
      category: 'penjualan_tunai',
      fundSource: 'kas_laci',
      amount: 268000,
      description: 'Penjualan Tunai RM261229-1041',
      referenceId: 'tx_seed_1',
      userId: 'usr_kasir1',
      userName: 'Siti Rahma',
      userRole: 'cashier',
      shiftId: 'shf_seed_1',
      syncStatus: 'synced',
    },
    {
      id: 'ce_seed_4',
      createdAt: daysAgoIso(1, 13, 45),
      type: 'in',
      category: 'penjualan_nontunai',
      fundSource: 'bank_qris',
      amount: 178000,
      description: 'Penjualan QRIS RM261229-1088',
      referenceId: 'tx_seed_2',
      userId: 'usr_kasir1',
      userName: 'Siti Rahma',
      userRole: 'cashier',
      shiftId: 'shf_seed_1',
      syncStatus: 'synced',
    },
    {
      id: 'ce_seed_5',
      createdAt: daysAgoIso(1, 15, 0),
      type: 'out',
      category: 'operasional_laci',
      fundSource: 'kas_laci',
      amount: 25000,
      description: 'Beli kantong plastik kresek & air galon',
      userId: 'usr_kasir1',
      userName: 'Siti Rahma',
      userRole: 'cashier',
      shiftId: 'shf_seed_1',
      syncStatus: 'synced',
    },
    {
      id: 'ce_seed_6',
      createdAt: daysAgoIso(0, 9, 15),
      type: 'in',
      category: 'penjualan_nontunai',
      fundSource: 'bank_qris',
      amount: 517000,
      description: 'Penjualan Transfer RM261230-2015',
      referenceId: 'tx_seed_3',
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      userRole: 'admin',
      syncStatus: 'pending',
    },
    {
      id: 'ce_seed_7',
      createdAt: daysAgoIso(0, 11, 30),
      type: 'in',
      category: 'penjualan_tunai',
      fundSource: 'kas_laci',
      amount: 103000,
      description: 'Penjualan Tunai RM261230-2044',
      referenceId: 'tx_seed_4',
      userId: 'usr_kasir2',
      userName: 'Andi Pratama',
      userRole: 'cashier',
      syncStatus: 'pending',
    },
  ];

  const restocks: RestockRecord[] = [
    {
      id: 'rst_seed_1',
      invoiceRef: 'PO-2026-1205',
      supplierName: 'Distributor Sumber Pangan',
      productId: 'prd_1',
      productName: 'Beras Pandan Wangi 5kg',
      qty: 10,
      unitCost: 64000,
      totalCost: 640000,
      costMethod: 'average',
      fundSource: 'bank_qris',
      notes: 'Pengiriman rutin awal minggu',
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      createdAt: daysAgoIso(5, 9, 0),
      syncStatus: 'synced',
    },
  ];

  const syncQueue: SyncQueueItem[] = [
    {
      id: 'sq_seed_1',
      entityType: 'transaction',
      entityId: 'tx_seed_3',
      payload: transactions[2],
      createdAt: daysAgoIso(0, 9, 15),
      attempts: 0,
      status: 'pending',
    },
    {
      id: 'sq_seed_2',
      entityType: 'transaction',
      entityId: 'tx_seed_4',
      payload: transactions[3],
      createdAt: daysAgoIso(0, 11, 30),
      attempts: 0,
      status: 'pending',
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 'aud_seed_1',
      createdAt: daysAgoIso(5, 9, 0),
      userId: 'usr_admin',
      userName: 'ADMINISTRATOR',
      action: 'RESTOCK_MASUK',
      module: 'Inventori',
      details: 'Restock 10 Sak Beras Pandan Wangi 5kg (Rp 640.000) dari Distributor Sumber Pangan',
    },
    {
      id: 'aud_seed_2',
      createdAt: daysAgoIso(1, 16, 0),
      userId: 'usr_kasir1',
      userName: 'Siti Rahma',
      action: 'TUTUP_SHIFT',
      module: 'Shift Kasir',
      details: 'Shift ditutup dengan selisih Rp 0 (Saldo akhir laci Rp 865.000)',
    },
  ];

  await Promise.all([
    putManyInStore('users', users),
    putManyInStore('products', products),
    putManyInStore('customers', customers),
    putManyInStore('shifts', shifts),
    putManyInStore('transactions', transactions),
    putManyInStore('cashEntries', cashEntries),
    putManyInStore('restocks', restocks),
    putManyInStore('syncQueue', syncQueue),
    putManyInStore('auditLogs', auditLogs),
    saveSettings(DEFAULT_SETTINGS),
  ]);
}
