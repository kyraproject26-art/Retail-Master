import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag,
  Package,
  Users,
  BarChart3,
  Clock3,
  Settings,
  LogOut,
  Sun,
  Moon,
  AlertTriangle,
  WifiOff,
  CloudUpload,
  Cloud,
  CheckCircle2,
  Truck,
  Printer,
  Archive,
} from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import type {
  ActiveCashierSession,
  ActiveTab,
  AuditLog,
  CartItem,
  CashCategory,
  CashEntry,
  Customer,
  DiscountType,
  FundSource,
  HoldCart,
  KasbonPayment,
  PaymentMethod,
  Product,
  PurchaseCartItem,
  PurchaseInvoice,
  RestockRecord,
  RotatingBackupRecord,
  Shift,
  StockOpnameRecord,
  StoreMember,
  StoreSettings,
  SyncQueueItem,
  Transaction,
  User,
  UserRole,
  YearlyArchive,
} from './types';
import {
  DEFAULT_SETTINGS,
  deleteFromStore,
  deleteManyFromStore,
  exportFullBackupJson,
  loadAllData,
  putInStore,
  putManyInStore,
  requestPersistentStorage,
  restoreFullBackupJson,
  saveSettings,
} from './lib/db';
import {
  MAX_BACKUP_SLOTS,
  computeYearlyArchivePreview,
  estimateJsonBytes,
  pruneArchivedYearFromDataset,
  selectBackupSlotToOverwrite,
  stripBackupPayload,
} from './lib/archive';
import { generateId, generateInvoiceNo, formatRupiah } from './lib/format';
import { calculateCartTotals, calculateItemDiscount, calculateItemNetSubtotal } from './lib/pos';
import { calculateRestockCost, computeOpnameItem } from './lib/inventory';
import { calculatePurchaseTotals } from './lib/purchase';
import { calculateShiftExpectedCash } from './lib/finance';
import { generateSalt, hashPassword } from './lib/auth';
import { checkSyncWarning, pushBatchSync } from './lib/sync';
import { auth, mapFirebaseErrorToIndonesian, signInWithGoogleAdmin, signOutCloud } from './lib/firebase';
import {
  addStoreMember,
  deleteArchivedYearDocsFromCloud,
  deleteEntityFromCloud,
  ensureStoreProfile,
  isQuotaExceededError,
  lookupLinkedStoreIdForEmail,
  pushEntityToCloud,
  pushSyncQueueToCloud,
  removeStoreMember,
  saveStoreSettingsToCloud,
  setActiveCashierSessionInCloud,
  subscribeStoreRealtime,
  syncBackupMetaToCloud,
  syncYearlyArchiveToCloud,
  uploadInitialStoreSnapshot,
} from './lib/cloudSync';
import { applyGlobalAppLogo, getAppLogoSrc } from './lib/logo';
import { resolveActiveStoreId } from './lib/securityHelpers';
import {
  ACTIVE_CASHIER_STORAGE_KEY,
  checkCashierLoginAllowed,
  getOrCreateDeviceId,
  readLocalActiveCashier,
  writeLocalActiveCashier,
} from './lib/sessionLock';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useHardwareDevices } from './hooks/useHardwareDevices';
import { LoginScreen } from './components/LoginScreen';
import { PosScreen } from './components/PosScreen';
import { PurchaseScreen } from './components/PurchaseScreen';
import { InventoryScreen } from './components/InventoryScreen';
import { CustomersScreen } from './components/CustomersScreen';
import { FinanceScreen } from './components/FinanceScreen';
import { ShiftsAndUsersScreen } from './components/ShiftsAndUsersScreen';
import { PrinterSettingsScreen } from './components/PrinterSettingsScreen';
import { ArchiveAndBackupScreen } from './components/ArchiveAndBackupScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { ReceiptPrintModal } from './components/ReceiptPrintModal';
import { PurchasePrintModal } from './components/PurchasePrintModal';
import { ToastContainer, type ToastItem } from './components/ToastContainer';

export default function App() {
  const isOnline = useOnlineStatus();

  const [booted, setBooted] = useState(false);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('pos');

  const [users, setUsers] = useState<User[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [kasbonPayments, setKasbonPayments] = useState<KasbonPayment[]>([]);
  const [restocks, setRestocks] = useState<RestockRecord[]>([]);
  const [opnames, setOpnames] = useState<StockOpnameRecord[]>([]);
  const [cashEntries, setCashEntries] = useState<CashEntry[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [holdCarts, setHoldCarts] = useState<HoldCart[]>([]);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [yearlyArchives, setYearlyArchives] = useState<YearlyArchive[]>([]);
  const [rotatingBackups, setRotatingBackups] = useState<RotatingBackupRecord[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);

  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);
  const [purchaseInvoice, setPurchaseInvoice] = useState<PurchaseInvoice | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [syncingBanner, setSyncingBanner] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [cloudUser, setCloudUser] = useState<FirebaseUser | null>(null);
  const [cloudStatus, setCloudStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [cloudLastError, setCloudLastError] = useState<string | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
  const [storeMembers, setStoreMembers] = useState<StoreMember[]>([]);
  const [isStoreManager, setIsStoreManager] = useState(true);
  const [linkedStoreLabel, setLinkedStoreLabel] = useState<string | null>(null);
  const [activeCashierSession, setActiveCashierSession] = useState<ActiveCashierSession | null>(() =>
    readLocalActiveCashier(),
  );

  const addToast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = generateId('tst');
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const devices = useHardwareDevices(addToast);

  const applyThemeClass = useCallback((theme: 'light' | 'dark') => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('rm_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, []);

  const hydrate = useCallback(async () => {
    const data = await loadAllData();
    setUsers(data.users);
    setProducts(data.products);
    setTransactions(data.transactions);
    setCustomers(data.customers);
    setKasbonPayments(data.kasbonPayments);
    setRestocks(data.restocks);
    setOpnames(data.opnames);
    setCashEntries(data.cashEntries);
    setShifts(data.shifts);
    setAuditLogs(data.auditLogs);
    setHoldCarts(data.holdCarts);
    setSyncQueue(data.syncQueue);
    setYearlyArchives(data.yearlyArchives);
    setRotatingBackups(data.rotatingBackups);
    setSettings(data.settings);
    applyThemeClass(data.settings.theme);

    try {
      const savedUserId = sessionStorage.getItem('rm_session_user');
      if (savedUserId) {
        const found = data.users.find((u) => u.id === savedUserId && u.isActive);
        if (found) setCurrentUser(found);
      }
    } catch {
      // ignore sessionStorage error
    }
  }, [applyThemeClass]);

  useEffect(() => {
    let active = true;
    requestPersistentStorage().then((res) => {
      if (active) setStoragePersisted(res.persisted);
    });
    hydrate().finally(() => {
      if (active) setBooted(true);
    });
    return () => {
      active = false;
    };
  }, [hydrate]);

  // Apply custom logo & store name across favicon, apple-touch-icon, and dynamic PWA manifest
  useEffect(() => {
    applyGlobalAppLogo(settings.customLogoDataUrl, settings.storeName);
  }, [settings.customLogoDataUrl, settings.storeName]);

  // Keep active cashier lock synchronized across browser tabs in real time
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== ACTIVE_CASHIER_STORAGE_KEY) return;
      const next = readLocalActiveCashier();
      setActiveCashierSession(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const appendAudit = useCallback(
    async (action: string, module: string, details: string, actor?: User) => {
      const u = actor ?? currentUser;
      if (!u) return;
      const log: AuditLog = {
        id: generateId('aud'),
        createdAt: new Date().toISOString(),
        userId: u.id,
        userName: u.name,
        action,
        module,
        details,
      };
      await putInStore('auditLogs', log);
      setAuditLogs((prev) => [log, ...prev]);
    },
    [currentUser],
  );

  const cloudUid = cloudUser?.uid ?? null;
  const cloudEmail = cloudUser?.email ?? null;
  const cloudVerified = cloudUser?.emailVerified ?? false;
  const cloudTargetStoreId = activeStoreId || cloudUid;

  // Listen to Firebase Auth state changes (Auth Readiness Gate)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setCloudUser(fbUser);
      setAuthReady(true);
      if (!fbUser) {
        setCloudStatus('idle');
        setCloudLastError(null);
        setActiveStoreId(null);
        setStoreMembers([]);
        setIsStoreManager(true);
        setLinkedStoreLabel(null);
      }
    });
    return unsub;
  }, []);

  const markAllQueueSynced = useCallback(async () => {
    const all = await loadAllData();
    const pending = all.syncQueue.filter((q) => q.status !== 'synced');
    if (pending.length === 0) return;
    const synced = pending.map((q) => ({ ...q, status: 'synced' as const }));
    await putManyInStore('syncQueue', synced);
    setSyncQueue((prev) => prev.map((q) => (q.status !== 'synced' ? { ...q, status: 'synced' as const } : q)));
    const nextSettings: StoreSettings = { ...all.settings, lastSyncAt: new Date().toISOString(), syncMode: 'firebase' };
    await saveSettings(nextSettings);
    setSettings(nextSettings);
  }, []);

  // Connect live Firestore sync & drain pending queue whenever verified Google account is active
  useEffect(() => {
    if (!booted || !authReady || !cloudUid || !cloudVerified) return;
    let cancelled = false;
    let unsubLive: (() => void) | null = null;

    (async () => {
      setCloudStatus('connecting');
      setCloudLastError(null);
      try {
        const localData = await loadAllData();
        const email = cloudEmail || 'admin@local';

        // Check if this Gmail is linked to another device's shared store workspace
        const linked = await lookupLinkedStoreIdForEmail(email);
        if (cancelled) return;
        const targetStoreId = resolveActiveStoreId(cloudUid, linked?.storeId);
        const isLinkedMember = Boolean(linked && linked.storeId && linked.storeId !== cloudUid);
        const manager = !isLinkedMember || linked?.role === 'admin';

        setActiveStoreId(targetStoreId);
        setIsStoreManager(manager);
        setLinkedStoreLabel(isLinkedMember ? `${linked?.label || 'Toko Bersama'} (${linked?.role === 'admin' ? 'Admin' : 'Kasir'})` : null);

        let isNewStore = false;
        if (!isLinkedMember) {
          const ensured = await ensureStoreProfile(targetStoreId, email, localData.settings);
          if (cancelled) return;
          isNewStore = ensured.isNew;
        }

        if (isNewStore) {
          await uploadInitialStoreSnapshot(targetStoreId, email, localData);
          if (cancelled) return;
          await markAllQueueSynced();
          addToast('Sinkronisasi awal selesai — seluruh data lokal kini Live di cloud.', 'success');
        } else {
          const pending = localData.syncQueue.filter((q) => q.status !== 'synced');
          if (pending.length > 0 && !isLinkedMember) {
            const drained = await pushSyncQueueToCloud(targetStoreId, email, localData.settings, pending, 100);
            if (!cancelled && drained.syncedIds.length > 0) {
              const setIds = new Set(drained.syncedIds);
              const nextQ = localData.syncQueue.map((q) => (setIds.has(q.id) ? { ...q, status: 'synced' as const } : q));
              await putManyInStore('syncQueue', nextQ.filter((q) => setIds.has(q.id)));
              setSyncQueue(nextQ);
              const nextSettings: StoreSettings = { ...localData.settings, lastSyncAt: new Date().toISOString() };
              await saveSettings(nextSettings);
              setSettings(nextSettings);
              addToast(`${drained.syncedIds.length} data lokal otomatis tersinkron ke cloud.`, 'success');
            }
          }
        }

        if (cancelled) return;
        setCloudStatus('live');

        unsubLive = subscribeStoreRealtime(targetStoreId, {
          onProducts: (items) => {
            if (isNewStore && items.length === 0) return;
            setProducts(items);
            void putManyInStore('products', items);
          },
          onTransactions: (items) => {
            if (isNewStore && items.length === 0) return;
            setTransactions(items);
            void putManyInStore('transactions', items);
          },
          onCustomers: (items) => {
            if (isNewStore && items.length === 0) return;
            setCustomers(items);
            void putManyInStore('customers', items);
          },
          onKasbonPayments: (items) => {
            if (isNewStore && items.length === 0) return;
            setKasbonPayments(items);
            void putManyInStore('kasbonPayments', items);
          },
          onRestocks: (items) => {
            if (isNewStore && items.length === 0) return;
            setRestocks(items);
            void putManyInStore('restocks', items);
          },
          onOpnames: (items) => {
            if (isNewStore && items.length === 0) return;
            setOpnames(items);
            void putManyInStore('opnames', items);
          },
          onCashEntries: (items) => {
            if (isNewStore && items.length === 0) return;
            setCashEntries(items);
            void putManyInStore('cashEntries', items);
          },
          onShifts: (items) => {
            if (isNewStore && items.length === 0) return;
            setShifts(items);
            void putManyInStore('shifts', items);
          },
          onCashiers: (items) => {
            if (items.length === 0) return;
            setUsers((prev) => {
              const hasRemoteAdmin = items.some((u) => u.role === 'admin');
              if (hasRemoteAdmin) return items;
              const localAdmins = prev.filter((u) => u.role === 'admin');
              return [...localAdmins, ...items];
            });
            void putManyInStore('users', items);
          },
          onActiveCashierSession: (sess) => {
            setActiveCashierSession(sess);
            writeLocalActiveCashier(sess);
          },
          onYearlyArchives: (items) => {
            setYearlyArchives(items);
            void putManyInStore('yearlyArchives', items);
          },
          onBackupMetas: (metas) => {
            setRotatingBackups((prev) => {
              const prevMap = new Map(prev.map((b) => [b.id, b]));
              const merged = metas.map((m) => ({
                ...m,
                jsonPayload: prevMap.get(m.id)?.jsonPayload ?? '',
              }));
              return merged.sort((a, b) => a.slotNumber - b.slotNumber);
            });
          },
          onStoreMembers: manager ? (items) => setStoreMembers(items) : undefined,
          onSettings: (partial) => {
            setSettings((prev) => {
              const merged: StoreSettings = {
                ...prev,
                ...partial,
                customLogoDataUrl: 'customLogoDataUrl' in partial ? partial.customLogoDataUrl : prev.customLogoDataUrl,
              };
              applyThemeClass(merged.theme);
              void saveSettings(merged);
              return merged;
            });
          },
        });
      } catch (err) {
        if (cancelled) return;
        const mapped = mapFirebaseErrorToIndonesian(
          err,
          typeof window !== 'undefined' ? window.location.hostname : '',
        );
        setCloudStatus('error');
        setCloudLastError(mapped.message);
      }
    })();

    return () => {
      cancelled = true;
      if (unsubLive) unsubLive();
    };
  }, [booted, authReady, cloudUid, cloudVerified, cloudEmail, applyThemeClass, addToast, markAllQueueSynced]);

  // Auto-drain pending sync queue whenever device comes back online or regains focus
  useEffect(() => {
    if (!cloudTargetStoreId || !cloudVerified || cloudStatus !== 'live' || settings.syncMode !== 'firebase') {
      return;
    }
    let running = false;
    const drainNow = async () => {
      if (running || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      const latest = await loadAllData();
      const pending = latest.syncQueue.filter((q) => q.status !== 'synced');
      if (pending.length === 0) return;
      running = true;
      try {
        const res = await pushSyncQueueToCloud(
          cloudTargetStoreId,
          cloudEmail || 'admin@local',
          latest.settings,
          pending,
          50,
        );
        if (res.syncedIds.length > 0) {
          const syncedSet = new Set(res.syncedIds);
          const nextQ = latest.syncQueue.map((q) => (syncedSet.has(q.id) ? { ...q, status: 'synced' as const } : q));
          await putManyInStore('syncQueue', nextQ.filter((q) => syncedSet.has(q.id)));
          setSyncQueue(nextQ);
          const nextSettings: StoreSettings = { ...latest.settings, lastSyncAt: new Date().toISOString() };
          await saveSettings(nextSettings);
          setSettings(nextSettings);
        }
      } finally {
        running = false;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void drainNow();
    };
    window.addEventListener('online', drainNow);
    window.addEventListener('focus', drainNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', drainNow);
      window.removeEventListener('focus', drainNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [cloudTargetStoreId, cloudVerified, cloudStatus, cloudEmail, settings.syncMode]);

  const enqueueSync = useCallback(
    async (entityType: SyncQueueItem['entityType'], entityId: string, payload: unknown) => {
      let synced = false;
      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase' && (typeof navigator === 'undefined' || navigator.onLine)) {
        try {
          synced = await pushEntityToCloud(cloudTargetStoreId, entityType, entityId, payload);
        } catch {
          synced = false;
        }
      }
      const item: SyncQueueItem = {
        id: generateId('sq'),
        entityType,
        entityId,
        payload,
        createdAt: new Date().toISOString(),
        attempts: synced ? 1 : 0,
        status: synced ? 'synced' : 'pending',
      };
      await putInStore('syncQueue', item);
      setSyncQueue((prev) => [...prev, item]);
      if (synced) {
        const nextSettings: StoreSettings = { ...settings, lastSyncAt: new Date().toISOString() };
        setSettings(nextSettings);
        void saveSettings(nextSettings);
      }
    },
    [cloudTargetStoreId, cloudVerified, settings],
  );

  const handleGoogleCloudConnect = useCallback(async (autoLoginAdmin = false) => {
    setCloudLoading(true);
    setCloudLastError(null);
    try {
      const fbUser = await signInWithGoogleAdmin();
      if (!fbUser.emailVerified) {
        addToast('Akun Google harus terverifikasi untuk akses cloud.', 'error');
        return;
      }
      if (settings.syncMode !== 'firebase') {
        const next: StoreSettings = { ...settings, syncMode: 'firebase' };
        setSettings(next);
        await saveSettings(next);
      }
      if (autoLoginAdmin && !currentUser) {
        const adminAccount = users.find((u) => u.role === 'admin' && u.isActive) ?? users[0];
        if (adminAccount) {
          setCurrentUser(adminAccount);
          setActiveTab('pos');
          try {
            sessionStorage.setItem('rm_session_user', adminAccount.id);
          } catch {
            // ignore
          }
          addToast(`Login Admin Cloud aktif (${fbUser.email}).`, 'success');
        }
      } else {
        addToast(`Terhubung ke Firebase Cloud (${fbUser.email}).`, 'success');
      }
    } catch (err) {
      const mapped = mapFirebaseErrorToIndonesian(
        err,
        typeof window !== 'undefined' ? window.location.hostname : '',
      );
      if (!mapped.isSilentCancel) {
        setCloudStatus('error');
        setCloudLastError(mapped.message);
        addToast(mapped.message, 'error');
      }
    } finally {
      setCloudLoading(false);
    }
  }, [settings, currentUser, users, addToast]);

  const handleDisconnectCloud = useCallback(async () => {
    await signOutCloud();
    setCloudStatus('idle');
    setCloudLastError(null);
    addToast('Koneksi Firebase Cloud diputus. Aplikasi tetap jalan offline.', 'info');
  }, [addToast]);

  const handleFullUploadCloud = useCallback(async () => {
    if (!cloudTargetStoreId || !cloudEmail) return;
    if (!isStoreManager) {
      addToast('Unggah penuh ke cloud hanya dapat dijalankan oleh akun Admin.', 'error');
      return;
    }
    setSyncingBanner(true);
    setCloudStatus('connecting');
    setCloudLastError(null);
    try {
      const localData = await loadAllData();
      const count = await uploadInitialStoreSnapshot(cloudTargetStoreId, cloudEmail, localData);
      await markAllQueueSynced();
      setCloudStatus('live');
      setCloudLastError(null);
      addToast(`${count} data toko berhasil diunggah & disinkronkan ke cloud.`, 'success');
    } catch (err) {
      setCloudStatus('error');
      const mapped = mapFirebaseErrorToIndonesian(
        err,
        typeof window !== 'undefined' ? window.location.hostname : '',
      );
      const msg = isQuotaExceededError(err)
        ? 'Kuota harian Firestore tercapai.'
        : mapped.message || 'Gagal mengunggah data ke cloud.';
      setCloudLastError(msg);
      addToast(msg, 'error');
    } finally {
      setSyncingBanner(false);
    }
  }, [cloudTargetStoreId, cloudEmail, isStoreManager, markAllQueueSynced, addToast]);

  const handleAddStoreMember = useCallback(
    async (email: string, label: string, role: UserRole): Promise<boolean> => {
      if (!cloudTargetStoreId || !cloudVerified) {
        addToast('Hubungkan akun Google Admin terlebih dahulu.', 'error');
        return false;
      }
      try {
        const added = await addStoreMember(cloudTargetStoreId, email, label, role);
        setStoreMembers((prev) =>
          [...prev.filter((m) => m.id !== added.id), added].sort((a, b) => a.email.localeCompare(b.email)),
        );
        addToast(`Akses perangkat untuk ${added.email} berhasil ditambahkan.`, 'success');
        return true;
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Gagal menambah akses perangkat.', 'error');
        return false;
      }
    },
    [cloudTargetStoreId, cloudVerified, addToast],
  );

  const handleRemoveStoreMember = useCallback(
    async (memberId: string): Promise<void> => {
      if (!cloudTargetStoreId || !cloudVerified) return;
      try {
        await removeStoreMember(cloudTargetStoreId, memberId);
        setStoreMembers((prev) => prev.filter((m) => m.id !== memberId));
        addToast('Akses Gmail perangkat berhasil dihapus.', 'info');
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Gagal menghapus akses perangkat.', 'error');
      }
    },
    [cloudTargetStoreId, cloudVerified, addToast],
  );

  const handleClearPendingQueue = useCallback(async () => {
    await markAllQueueSynced();
    addToast('Antrean lokal ditandai bersih.', 'info');
  }, [markAllQueueSynced, addToast]);

  const handleCreateRotatingBackup = useCallback(
    async (reason: 'manual' | 'pre_archive', archivedYear?: number) => {
      const slotNumber = selectBackupSlotToOverwrite(rotatingBackups, MAX_BACKUP_SLOTS);
      const slotId = `slot_${slotNumber}`;
      const jsonPayload = await exportFullBackupJson();
      const sizeBytes = estimateJsonBytes(jsonPayload);
      const nowIso = new Date().toISOString();
      const isReplacing = rotatingBackups.some((b) => b.slotNumber === slotNumber);

      let synced = false;
      const record: RotatingBackupRecord = {
        id: slotId,
        slotNumber,
        label:
          reason === 'pre_archive' && archivedYear
            ? `Cadangan Pra-Arsip ${archivedYear}`
            : `Backup Manual ${nowIso.slice(0, 10)}`,
        reason,
        archivedYear,
        createdAt: nowIso,
        createdBy: currentUser?.name || 'ADMINISTRATOR',
        sizeBytes,
        productCount: products.length,
        txCount: transactions.length,
        customerCount: customers.length,
        archiveCount: yearlyArchives.length,
        syncStatus: 'pending',
        jsonPayload,
      };

      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase' && isStoreManager) {
        try {
          await syncBackupMetaToCloud(cloudTargetStoreId, stripBackupPayload(record));
          synced = true;
        } catch {
          synced = false;
        }
      }
      record.syncStatus = synced ? 'synced' : 'pending';

      await putInStore('rotatingBackups', record);
      setRotatingBackups((prev) =>
        [...prev.filter((b) => b.slotNumber !== slotNumber), record].sort(
          (a, b) => a.slotNumber - b.slotNumber,
        ),
      );
      await appendAudit(
        'BACKUP_SLOT',
        'Arsip & Backup',
        `${isReplacing ? 'Menimpa' : 'Menyimpan'} Backup Slot ${slotNumber} (${record.label})`,
      );
      addToast(
        isReplacing
          ? `Backup lama di Slot ${slotNumber} berhasil ditimpa dengan data terbaru.`
          : `Backup baru berhasil disimpan di Slot ${slotNumber}.`,
        'success',
      );
    },
    [
      rotatingBackups,
      currentUser,
      products.length,
      transactions.length,
      customers.length,
      yearlyArchives.length,
      cloudTargetStoreId,
      cloudVerified,
      isStoreManager,
      settings.syncMode,
      appendAudit,
      addToast,
    ],
  );

  const handleArchiveYear = useCallback(
    async (year: number, saveBackupFirst: boolean) => {
      if (!currentUser) return;
      if (saveBackupFirst) {
        await handleCreateRotatingBackup('pre_archive', year);
      }
      const dataset = {
        transactions,
        restocks,
        cashEntries,
        kasbonPayments,
        opnames,
        shifts,
        auditLogs,
        settings,
      };
      const preview = computeYearlyArchivePreview(year, currentUser.name, dataset);
      if (preview.totalRecords === 0) {
        addToast(`Tidak ada data transaksi untuk tahun ${year}.`, 'info');
        return;
      }

      let archiveSynced = false;
      const summary: YearlyArchive = { ...preview.summary, syncStatus: 'pending' };
      const pruned = pruneArchivedYearFromDataset(dataset, preview);

      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase' && isStoreManager) {
        try {
          await syncYearlyArchiveToCloud(cloudTargetStoreId, summary);
          await saveStoreSettingsToCloud(cloudTargetStoreId, cloudEmail || 'admin@local', pruned.settings);
          await deleteArchivedYearDocsFromCloud(cloudTargetStoreId, [
            { col: 'transactions', ids: preview.txIds },
            { col: 'restocks', ids: preview.restockIds },
            { col: 'cashEntries', ids: preview.cashEntryIds },
            { col: 'kasbonPayments', ids: preview.kasbonPaymentIds },
            { col: 'opnames', ids: preview.opnameIds },
            { col: 'shifts', ids: preview.shiftIds },
          ]);
          archiveSynced = true;
        } catch {
          archiveSynced = false;
        }
      }
      summary.syncStatus = archiveSynced ? 'synced' : 'pending';

      await putInStore('yearlyArchives', summary);
      await saveSettings(pruned.settings);
      await Promise.all([
        deleteManyFromStore('transactions', preview.txIds),
        deleteManyFromStore('restocks', preview.restockIds),
        deleteManyFromStore('cashEntries', preview.cashEntryIds),
        deleteManyFromStore('kasbonPayments', preview.kasbonPaymentIds),
        deleteManyFromStore('opnames', preview.opnameIds),
        deleteManyFromStore('shifts', preview.shiftIds),
        deleteManyFromStore('auditLogs', preview.auditIds),
      ]);

      setYearlyArchives((prev) =>
        [summary, ...prev.filter((a) => a.id !== summary.id)].sort((a, b) => b.year - a.year),
      );
      setTransactions(pruned.transactions);
      setRestocks(pruned.restocks);
      setCashEntries(pruned.cashEntries);
      setKasbonPayments(pruned.kasbonPayments);
      setOpnames(pruned.opnames);
      setShifts(pruned.shifts);
      setAuditLogs(pruned.auditLogs);
      setSettings(pruned.settings);

      await appendAudit(
        'ARSIP_TAHUNAN',
        'Arsip & Backup',
        `Mengarsipkan ${preview.totalRecords} data tahun ${year} (Omzet ${formatRupiah(summary.totalOmzet)})`,
      );
      addToast(
        archiveSynced
          ? `Data tahun ${year} diarsipkan & tersinkronisasi ke Cloud Live.`
          : `Data tahun ${year} berhasil diarsipkan secara lokal.`,
        'success',
      );
    },
    [
      currentUser,
      handleCreateRotatingBackup,
      transactions,
      restocks,
      cashEntries,
      kasbonPayments,
      opnames,
      shifts,
      auditLogs,
      settings,
      cloudTargetStoreId,
      cloudVerified,
      isStoreManager,
      cloudEmail,
      appendAudit,
      addToast,
    ],
  );

  const handleDeleteArchive = useCallback(
    async (archiveId: string) => {
      await deleteFromStore('yearlyArchives', archiveId);
      setYearlyArchives((prev) => prev.filter((a) => a.id !== archiveId));
      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase' && isStoreManager) {
        void deleteEntityFromCloud(cloudTargetStoreId, 'archives', archiveId).catch(() => undefined);
      }
      addToast('Arsip tahunan berhasil dihapus.', 'info');
    },
    [cloudTargetStoreId, cloudVerified, isStoreManager, settings.syncMode, addToast],
  );

  const handleRestoreRotatingBackup = useCallback(
    async (slot: RotatingBackupRecord) => {
      const res = await restoreFullBackupJson(slot.jsonPayload);
      if (!res.ok) {
        addToast(res.error || 'Gagal memulihkan backup.', 'error');
        return;
      }
      await hydrate();
      addToast(`Data berhasil dipulihkan dari Backup Slot ${slot.slotNumber}.`, 'success');
    },
    [hydrate, addToast],
  );

  const handleDeleteRotatingBackup = useCallback(
    async (slotId: string) => {
      await deleteFromStore('rotatingBackups', slotId);
      setRotatingBackups((prev) => prev.filter((b) => b.id !== slotId));
      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase' && isStoreManager) {
        void deleteEntityFromCloud(cloudTargetStoreId, 'backups', slotId).catch(() => undefined);
      }
      addToast('Slot backup berhasil dikosongkan.', 'info');
    },
    [cloudTargetStoreId, cloudVerified, isStoreManager, settings.syncMode, addToast],
  );

  // If the currently logged-in cashier gets forced out or deactivated remotely, end their local session
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'cashier') return;
    if (!activeCashierSession || activeCashierSession.userId !== currentUser.id) {
      setCurrentUser(null);
      setReceiptTx(null);
      setPurchaseInvoice(null);
      try {
        sessionStorage.removeItem('rm_session_user');
      } catch {
        // ignore
      }
      addToast('Sesi kasir telah diakhiri oleh Admin Utama.', 'info');
    }
  }, [activeCashierSession, currentUser, addToast]);

  const handleLogin = async (user: User) => {
    const lockCheck = checkCashierLoginAllowed(user, activeCashierSession);
    if (!lockCheck.allowed) {
      addToast(lockCheck.reason || 'Akun kasir lain sedang aktif login.', 'error');
      return;
    }
    if (user.role === 'cashier') {
      const nextSession: ActiveCashierSession = {
        userId: user.id,
        username: user.username,
        name: user.name,
        deviceId: getOrCreateDeviceId(),
        loggedInAt: new Date().toISOString(),
      };
      setActiveCashierSession(nextSession);
      writeLocalActiveCashier(nextSession);
      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase') {
        void setActiveCashierSessionInCloud(cloudTargetStoreId, nextSession).catch(() => undefined);
      }
    }
    setCurrentUser(user);
    setActiveTab('pos');
    try {
      sessionStorage.setItem('rm_session_user', user.id);
    } catch {
      // ignore
    }
    await appendAudit('LOGIN', 'Autentikasi', `Masuk sebagai ${user.role === 'admin' ? 'Admin Utama' : 'Kasir'}`, user);
    addToast(`Selamat datang, ${user.name}.`, 'success');
  };

  const handleLogout = async () => {
    const actor = currentUser;
    await appendAudit('LOGOUT', 'Autentikasi', 'Keluar dari sesi kasir');
    if (actor?.role === 'cashier' && activeCashierSession?.userId === actor.id) {
      setActiveCashierSession(null);
      writeLocalActiveCashier(null);
      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase') {
        void setActiveCashierSessionInCloud(cloudTargetStoreId, null).catch(() => undefined);
      }
    }
    setCurrentUser(null);
    setReceiptTx(null);
    setPurchaseInvoice(null);
    try {
      sessionStorage.removeItem('rm_session_user');
    } catch {
      // ignore
    }
  };

  const toggleTheme = async () => {
    const nextTheme: 'light' | 'dark' = settings.theme === 'dark' ? 'light' : 'dark';
    const next: StoreSettings = { ...settings, theme: nextTheme };
    setSettings(next);
    applyThemeClass(nextTheme);
    await saveSettings(next);
  };

  const activeShift = useMemo(
    () => (currentUser ? shifts.find((s) => s.status === 'open' && s.userId === currentUser.id) : undefined),
    [shifts, currentUser],
  );

  const syncAlert = useMemo(() => checkSyncWarning(syncQueue), [syncQueue]);

  // --- POS HANDLERS ---
  const handleCompleteSale = async (payload: {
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
  }) => {
    if (!currentUser) return;
    const now = new Date().toISOString();
    const totals = calculateCartTotals(
      payload.items,
      payload.orderDiscountType,
      payload.orderDiscountValue,
      payload.taxEnabled,
      payload.taxRate,
    );
    const customer = customers.find((c) => c.id === payload.customerId);
    const txId = generateId('tx');
    const invoiceNo = generateInvoiceNo();

    const changeAmount =
      payload.paymentMethod === 'tunai' || payload.paymentMethod === 'kasbon'
        ? Math.max(0, payload.amountPaid - totals.grandTotal)
        : 0;

    const tx: Transaction = {
      id: txId,
      invoiceNo,
      createdAt: now,
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      shiftId: activeShift?.id,
      customerId: customer?.id,
      customerName: customer?.name,
      items: payload.items.map((item) => ({
        productId: item.productId,
        barcode: item.barcode,
        name: item.name,
        unit: item.unit,
        qty: item.qty,
        costPrice: item.costPrice,
        unitPrice: item.appliedUnitPrice,
        isWholesaleApplied: item.isWholesaleApplied,
        itemDiscount: calculateItemDiscount(item),
        subtotal: calculateItemNetSubtotal(item),
      })),
      subtotal: totals.grossSubtotal,
      itemDiscountsTotal: totals.itemDiscountsTotal,
      orderDiscountType: payload.orderDiscountType,
      orderDiscountValue: payload.orderDiscountValue,
      orderDiscountAmount: totals.orderDiscountAmount,
      taxEnabled: payload.taxEnabled,
      taxRate: payload.taxRate,
      taxAmount: totals.taxAmount,
      total: totals.grandTotal,
      totalCogs: totals.totalCogs,
      paymentMethod: payload.paymentMethod,
      amountPaid: payload.amountPaid,
      changeAmount,
      notes: payload.notes,
      syncStatus: 'pending',
    };

    // Deduct stock
    const updatedProducts = products.map((p) => {
      const bought = payload.items.find((i) => i.productId === p.id);
      if (!bought) return p;
      return { ...p, stock: Math.max(0, p.stock - bought.qty), updatedAt: now };
    });

    await putInStore('transactions', tx);
    await putManyInStore('products', updatedProducts.filter((p) => payload.items.some((i) => i.productId === p.id)));
    await enqueueSync('transaction', tx.id, tx);

    setTransactions((prev) => [tx, ...prev]);
    setProducts(updatedProducts);

    // Record automatic cash entry
    const newCashEntries: CashEntry[] = [];
    if (payload.paymentMethod === 'kasbon') {
      const dp = Math.min(totals.grandTotal, Math.max(0, payload.amountPaid));
      const remaining = Math.max(0, totals.grandTotal - dp);
      if (dp > 0) {
        newCashEntries.push({
          id: generateId('ce'),
          createdAt: now,
          type: 'in',
          category: 'penjualan_tunai',
          fundSource: 'kas_laci',
          amount: dp,
          description: `DP Kasbon ${invoiceNo} (${customer?.name ?? ''})`,
          referenceId: txId,
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          shiftId: activeShift?.id,
          syncStatus: 'pending',
        });
      }
      if (customer && remaining > 0) {
        const updatedCustomer: Customer = {
          ...customer,
          debtBalance: customer.debtBalance + remaining,
          updatedAt: now,
        };
        await putInStore('customers', updatedCustomer);
        await enqueueSync('customer', updatedCustomer.id, updatedCustomer);
        setCustomers((prev) => prev.map((c) => (c.id === customer.id ? updatedCustomer : c)));
      }
    } else {
      const isCash = payload.paymentMethod === 'tunai';
      newCashEntries.push({
        id: generateId('ce'),
        createdAt: now,
        type: 'in',
        category: isCash ? 'penjualan_tunai' : 'penjualan_nontunai',
        fundSource: isCash ? 'kas_laci' : 'bank_qris',
        amount: totals.grandTotal,
        description: `Penjualan ${payload.paymentMethod.toUpperCase()} ${invoiceNo}`,
        referenceId: txId,
        userId: currentUser.id,
        userName: currentUser.name,
        userRole: currentUser.role,
        shiftId: activeShift?.id,
        syncStatus: 'pending',
      });
    }

    for (const ce of newCashEntries) {
      await putInStore('cashEntries', ce);
      await enqueueSync('cash_entry', ce.id, ce);
    }
    if (newCashEntries.length > 0) {
      setCashEntries((prev) => [...newCashEntries, ...prev]);
    }

    if (payload.printReceipt) {
      setReceiptTx(tx);
      addToast(`Transaksi ${invoiceNo} selesai (${formatRupiah(tx.total)}).`, 'success');
    } else {
      addToast(`Transaksi ${invoiceNo} disimpan tanpa cetak struk (${formatRupiah(tx.total)}).`, 'success');
    }
  };

  // --- PURCHASE (BELI / KULAKAN) HANDLER ---
  const handleCompletePurchase = async (payload: {
    items: PurchaseCartItem[];
    supplierName: string;
    invoiceRef: string;
    costMethod: 'latest' | 'average';
    fundSource: FundSource;
    discountAmount: number;
    shippingCost: number;
    notes?: string;
    printReceipt: boolean;
  }) => {
    if (!currentUser) return;
    const now = new Date().toISOString();
    const totals = calculatePurchaseTotals(payload.items, payload.discountAmount, payload.shippingCost);
    const updatedProductsMap = new Map<string, Product>();
    const newRestocks: RestockRecord[] = [];

    for (const item of payload.items) {
      const prod = products.find((p) => p.id === item.productId);
      if (!prod) continue;
      const newCost = calculateRestockCost(
        prod.stock,
        prod.costPrice,
        item.qty,
        item.unitCost,
        payload.costMethod,
      );
      const updatedProd: Product = {
        ...prod,
        stock: prod.stock + item.qty,
        costPrice: newCost,
        updatedAt: now,
      };
      updatedProductsMap.set(prod.id, updatedProd);
      const rec: RestockRecord = {
        id: generateId('rst'),
        invoiceRef: payload.invoiceRef,
        supplierName: payload.supplierName,
        productId: prod.id,
        productName: prod.name,
        qty: item.qty,
        unitCost: item.unitCost,
        totalCost: item.qty * item.unitCost,
        costMethod: payload.costMethod,
        fundSource: payload.fundSource,
        notes: payload.notes,
        userId: currentUser.id,
        userName: currentUser.name,
        createdAt: now,
        syncStatus: 'pending',
      };
      newRestocks.push(rec);
    }

    const updatedProductsList = Array.from(updatedProductsMap.values());
    const nextProducts = products.map((p) => updatedProductsMap.get(p.id) ?? p);

    const purchaseExpense: CashEntry = {
      id: generateId('ce'),
      createdAt: now,
      type: 'out',
      category: 'kulakan',
      fundSource: payload.fundSource,
      amount: totals.grandTotal,
      description: `Pembelian ${payload.invoiceRef} (${payload.items.length} item) — ${payload.supplierName}`,
      referenceId: payload.invoiceRef,
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      shiftId: activeShift?.id,
      syncStatus: 'pending',
    };

    if (updatedProductsList.length > 0) {
      await putManyInStore('products', updatedProductsList);
      for (const up of updatedProductsList) {
        await enqueueSync('product', up.id, up);
      }
    }
    if (newRestocks.length > 0) {
      await putManyInStore('restocks', newRestocks);
      for (const rec of newRestocks) {
        await enqueueSync('restock', rec.id, rec);
      }
    }
    await putInStore('cashEntries', purchaseExpense);
    await enqueueSync('cash_entry', purchaseExpense.id, purchaseExpense);

    setProducts(nextProducts);
    setRestocks((prev) => [...newRestocks, ...prev]);
    setCashEntries((prev) => [purchaseExpense, ...prev]);

    await appendAudit(
      'PEMBELIAN_STOK',
      'Pembelian',
      `Nota ${payload.invoiceRef} dari ${payload.supplierName} (${payload.items.length} item, ${formatRupiah(totals.grandTotal)})`,
    );

    if (payload.printReceipt) {
      setPurchaseInvoice({
        id: generateId('pinv'),
        invoiceRef: payload.invoiceRef,
        supplierName: payload.supplierName,
        createdAt: now,
        userName: currentUser.name,
        costMethod: payload.costMethod,
        fundSource: payload.fundSource,
        items: payload.items.map((i) => ({
          productId: i.productId,
          name: i.name,
          unit: i.unit,
          qty: i.qty,
          unitCost: i.unitCost,
          subtotal: i.qty * i.unitCost,
        })),
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        shippingCost: totals.shippingCost,
        total: totals.grandTotal,
        notes: payload.notes,
      });
      addToast(`Pembelian ${payload.invoiceRef} selesai (${formatRupiah(totals.grandTotal)}).`, 'success');
    } else {
      addToast(`Pembelian ${payload.invoiceRef} disimpan tanpa nota (${formatRupiah(totals.grandTotal)}).`, 'success');
    }
  };

  const handleHoldCart = async (payload: {
    label: string;
    customerId?: string;
    items: CartItem[];
    orderDiscountType: DiscountType;
    orderDiscountValue: number;
  }) => {
    if (!currentUser) return;
    const hold: HoldCart = {
      id: generateId('hld'),
      label: payload.label,
      createdAt: new Date().toISOString(),
      userId: currentUser.id,
      userName: currentUser.name,
      customerId: payload.customerId,
      items: payload.items,
      orderDiscountType: payload.orderDiscountType,
      orderDiscountValue: payload.orderDiscountValue,
    };
    await putInStore('holdCarts', hold);
    setHoldCarts((prev) => [hold, ...prev]);
    addToast(`Keranjang "${hold.label}" ditahan.`, 'info');
  };

  const handleDeleteHoldCart = async (id: string) => {
    await deleteFromStore('holdCarts', id);
    setHoldCarts((prev) => prev.filter((h) => h.id !== id));
  };

  // --- INVENTORY HANDLERS ---
  const handleSaveProduct = async (
    data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => {
    const now = new Date().toISOString();
    if (existingId) {
      const existing = products.find((p) => p.id === existingId);
      if (!existing) return;
      const updated: Product = { ...existing, ...data, updatedAt: now };
      await putInStore('products', updated);
      await enqueueSync('product', updated.id, updated);
      setProducts((prev) => prev.map((p) => (p.id === existingId ? updated : p)));
      await appendAudit('EDIT_PRODUK', 'Inventori', `Memperbarui ${updated.name} (Jual ${formatRupiah(updated.sellPrice)})`);
      addToast(`Produk "${updated.name}" diperbarui.`, 'success');
    } else {
      const created: Product = {
        id: generateId('prd'),
        ...data,
        createdAt: now,
        updatedAt: now,
      };
      await putInStore('products', created);
      await enqueueSync('product', created.id, created);
      setProducts((prev) => [created, ...prev]);
      await appendAudit('TAMBAH_PRODUK', 'Inventori', `Menambahkan ${created.name} (Stok ${created.stock})`);
      addToast(`Produk "${created.name}" ditambahkan.`, 'success');
    }
  };

  const handleDeleteProduct = async (id: string) => {
    const found = products.find((p) => p.id === id);
    await deleteFromStore('products', id);
    setProducts((prev) => prev.filter((p) => p.id !== id));
    if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase' && isStoreManager) {
      void deleteEntityFromCloud(cloudTargetStoreId, 'products', id).catch(() => undefined);
    }
    if (found) {
      await appendAudit('HAPUS_PRODUK', 'Inventori', `Menghapus produk ${found.name}`);
      addToast(`Produk "${found.name}" dihapus.`, 'info');
    }
  };

  const handleImportProducts = async (items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[]) => {
    const now = new Date().toISOString();
    const created: Product[] = items.map((it) => ({
      id: generateId('prd'),
      ...it,
      createdAt: now,
      updatedAt: now,
    }));
    await putManyInStore('products', created);
    setProducts((prev) => [...created, ...prev]);
    await appendAudit('IMPORT_EXCEL', 'Inventori', `Mengimpor ${created.length} produk dari file Excel`);
  };

  const handleRecordRestock = async (payload: {
    productId: string;
    qty: number;
    unitCost: number;
    supplierName: string;
    invoiceRef: string;
    costMethod: 'latest' | 'average';
    fundSource: FundSource;
    notes?: string;
  }) => {
    if (!currentUser) return;
    const prod = products.find((p) => p.id === payload.productId);
    if (!prod) return;
    const now = new Date().toISOString();
    const totalCost = payload.qty * payload.unitCost;
    const newCost = calculateRestockCost(prod.stock, prod.costPrice, payload.qty, payload.unitCost, payload.costMethod);
    const updatedProduct: Product = {
      ...prod,
      stock: prod.stock + payload.qty,
      costPrice: newCost,
      updatedAt: now,
    };

    const record: RestockRecord = {
      id: generateId('rst'),
      invoiceRef: payload.invoiceRef,
      supplierName: payload.supplierName,
      productId: prod.id,
      productName: prod.name,
      qty: payload.qty,
      unitCost: payload.unitCost,
      totalCost,
      costMethod: payload.costMethod,
      fundSource: payload.fundSource,
      notes: payload.notes,
      userId: currentUser.id,
      userName: currentUser.name,
      createdAt: now,
      syncStatus: 'pending',
    };

    const expense: CashEntry = {
      id: generateId('ce'),
      createdAt: now,
      type: 'out',
      category: 'kulakan',
      fundSource: payload.fundSource,
      amount: totalCost,
      description: `Kulakan ${prod.name} (${payload.qty} ${prod.unit}) — ${payload.supplierName}`,
      referenceId: record.id,
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      shiftId: activeShift?.id,
      syncStatus: 'pending',
    };

    await putInStore('products', updatedProduct);
    await putInStore('restocks', record);
    await putInStore('cashEntries', expense);
    await enqueueSync('product', updatedProduct.id, updatedProduct);
    await enqueueSync('restock', record.id, record);
    await enqueueSync('cash_entry', expense.id, expense);

    setProducts((prev) => prev.map((p) => (p.id === prod.id ? updatedProduct : p)));
    setRestocks((prev) => [record, ...prev]);
    setCashEntries((prev) => [expense, ...prev]);
    await appendAudit('RESTOCK_MASUK', 'Inventori', `Restock +${payload.qty} ${prod.name} (${formatRupiah(totalCost)})`);
    addToast(`Restock ${prod.name} tersimpan & otomatis tercatat di Buku Kas.`, 'success');
  };

  const handleRecordOpname = async (payload: {
    items: Array<{ productId: string; physicalStock: number }>;
    notes?: string;
  }) => {
    if (!currentUser) return;
    const now = new Date().toISOString();
    const computedItems = payload.items
      .map((entry) => {
        const prod = products.find((p) => p.id === entry.productId);
        return prod ? computeOpnameItem(prod, entry.physicalStock) : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null && x.diffQty !== 0);

    if (computedItems.length === 0) return;
    const totalDiffValue = computedItems.reduce((s, i) => s + i.diffValue, 0);

    const opname: StockOpnameRecord = {
      id: generateId('opn'),
      createdAt: now,
      userId: currentUser.id,
      userName: currentUser.name,
      notes: payload.notes,
      items: computedItems,
      totalDiffValue,
      syncStatus: 'pending',
    };

    const updatedProducts = products.map((p) => {
      const match = computedItems.find((ci) => ci.productId === p.id);
      if (!match) return p;
      return { ...p, stock: match.physicalStock, updatedAt: now };
    });

    await putInStore('opnames', opname);
    await putManyInStore('products', updatedProducts.filter((p) => computedItems.some((ci) => ci.productId === p.id)));
    await enqueueSync('opname', opname.id, opname);

    setOpnames((prev) => [opname, ...prev]);
    setProducts(updatedProducts);
    await appendAudit(
      'STOCK_OPNAME',
      'Inventori',
      `Penyesuaian ${computedItems.length} item dengan selisih nilai ${formatRupiah(totalDiffValue)}`,
    );
    addToast(`Stock Opname diterapkan (${computedItems.length} item).`, 'success');
  };

  // --- CUSTOMERS & KASBON ---
  const handleSaveCustomer = async (data: { name: string; phone: string; address: string }, existingId?: string) => {
    const now = new Date().toISOString();
    if (existingId) {
      const existing = customers.find((c) => c.id === existingId);
      if (!existing) return;
      const updated: Customer = { ...existing, ...data, updatedAt: now };
      await putInStore('customers', updated);
      await enqueueSync('customer', updated.id, updated);
      setCustomers((prev) => prev.map((c) => (c.id === existingId ? updated : c)));
      addToast(`Data pelanggan "${updated.name}" diperbarui.`, 'success');
    } else {
      const created: Customer = {
        id: generateId('cst'),
        ...data,
        debtBalance: 0,
        createdAt: now,
        updatedAt: now,
      };
      await putInStore('customers', created);
      await enqueueSync('customer', created.id, created);
      setCustomers((prev) => [created, ...prev]);
      addToast(`Pelanggan "${created.name}" ditambahkan.`, 'success');
    }
  };

  const handleDeleteCustomer = async (id: string) => {
    await deleteFromStore('customers', id);
    setCustomers((prev) => prev.filter((c) => c.id !== id));
    if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase' && isStoreManager) {
      void deleteEntityFromCloud(cloudTargetStoreId, 'customers', id).catch(() => undefined);
    }
    addToast('Pelanggan dihapus.', 'info');
  };

  const handlePayKasbon = async (payload: {
    customerId: string;
    amount: number;
    paymentMethod: 'tunai' | 'transfer' | 'qris';
    fundSource: FundSource;
    notes?: string;
  }) => {
    if (!currentUser) return;
    const customer = customers.find((c) => c.id === payload.customerId);
    if (!customer) return;
    const now = new Date().toISOString();
    const updatedCustomer: Customer = {
      ...customer,
      debtBalance: Math.max(0, customer.debtBalance - payload.amount),
      updatedAt: now,
    };

    const payment: KasbonPayment = {
      id: generateId('kbp'),
      customerId: customer.id,
      customerName: customer.name,
      amount: payload.amount,
      paymentMethod: payload.paymentMethod,
      fundSource: payload.fundSource,
      notes: payload.notes,
      userId: currentUser.id,
      userName: currentUser.name,
      createdAt: now,
      syncStatus: 'pending',
    };

    const income: CashEntry = {
      id: generateId('ce'),
      createdAt: now,
      type: 'in',
      category: 'pelunasan_kasbon',
      fundSource: payload.fundSource,
      amount: payload.amount,
      description: `Pelunasan kasbon ${customer.name} (${payload.paymentMethod.toUpperCase()})`,
      referenceId: payment.id,
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      shiftId: activeShift?.id,
      syncStatus: 'pending',
    };

    await putInStore('customers', updatedCustomer);
    await putInStore('kasbonPayments', payment);
    await putInStore('cashEntries', income);
    await enqueueSync('customer', updatedCustomer.id, updatedCustomer);
    await enqueueSync('kasbon_payment', payment.id, payment);
    await enqueueSync('cash_entry', income.id, income);

    setCustomers((prev) => prev.map((c) => (c.id === customer.id ? updatedCustomer : c)));
    setKasbonPayments((prev) => [payment, ...prev]);
    setCashEntries((prev) => [income, ...prev]);
    await appendAudit('BAYAR_KASBON', 'Kasbon', `${customer.name} membayar ${formatRupiah(payload.amount)}`);
    addToast(`Pembayaran kasbon ${formatRupiah(payload.amount)} masuk Buku Kas.`, 'success');
  };

  // --- CASH ENTRIES ---
  const handleAddCashEntry = async (payload: {
    type: 'in' | 'out';
    category: CashCategory;
    fundSource: FundSource;
    amount: number;
    description: string;
  }) => {
    if (!currentUser) return;
    const ce: CashEntry = {
      id: generateId('ce'),
      createdAt: new Date().toISOString(),
      ...payload,
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      shiftId: activeShift?.id,
      syncStatus: 'pending',
    };
    await putInStore('cashEntries', ce);
    await enqueueSync('cash_entry', ce.id, ce);
    setCashEntries((prev) => [ce, ...prev]);
    await appendAudit('KAS_MANUAL', 'Keuangan', `${ce.type === 'in' ? 'Masuk' : 'Keluar'} ${formatRupiah(ce.amount)} — ${ce.description}`);
    addToast('Catatan arus kas tersimpan.', 'success');
  };

  // --- SHIFTS & USERS ---
  const handleOpenShift = async (openingCash: number, notes?: string) => {
    if (!currentUser) return;
    const shift: Shift = {
      id: generateId('shf'),
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      openedAt: new Date().toISOString(),
      openingCash,
      notes,
      status: 'open',
      syncStatus: 'pending',
    };
    await putInStore('shifts', shift);
    await enqueueSync('shift', shift.id, shift);
    setShifts((prev) => [shift, ...prev]);
    await appendAudit('BUKA_SHIFT', 'Shift Kasir', `Modal awal laci ${formatRupiah(openingCash)}`);
    addToast('Shift kasir berhasil dibuka.', 'success');
  };

  const handleCloseShift = async (shiftId: string, actualClosingCash: number, notes?: string) => {
    const shift = shifts.find((s) => s.id === shiftId);
    if (!shift) return;
    const expected = calculateShiftExpectedCash(shift, cashEntries);
    const diff = actualClosingCash - expected;
    const closed: Shift = {
      ...shift,
      closedAt: new Date().toISOString(),
      expectedClosingCash: expected,
      actualClosingCash,
      cashDifference: diff,
      notes: notes ?? shift.notes,
      status: 'closed',
      syncStatus: 'pending',
    };
    await putInStore('shifts', closed);
    await enqueueSync('shift', closed.id, closed);
    setShifts((prev) => prev.map((s) => (s.id === shiftId ? closed : s)));
    await appendAudit('TUTUP_SHIFT', 'Shift Kasir', `Fisik ${formatRupiah(actualClosingCash)}, Selisih ${formatRupiah(diff)}`);
    addToast(`Shift ditutup. Selisih kas: ${formatRupiah(diff)}.`, 'success');
  };

  const handleCreateUser = async (payload: { username: string; name: string; password: string }) => {
    // Enforce strictly 1 Admin Utama: newly created users are always cashiers
    const salt = generateSalt();
    const passwordHash = await hashPassword(payload.password, salt);
    const newUser: User = {
      id: generateId('usr'),
      username: payload.username,
      name: payload.name,
      role: 'cashier',
      passwordHash,
      salt,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    await putInStore('users', newUser);
    setUsers((prev) => [...prev, newUser]);
    await enqueueSync('user', newUser.id, newUser);
    await appendAudit('TAMBAH_USER', 'Manajemen User', `Membuat akun kasir baru: ${newUser.name} (${newUser.username})`);
    addToast(`Akun kasir "${newUser.name}" berhasil dibuat.`, 'success');
  };

  const handleEditUser = async (userId: string, payload: { name: string; username: string }) => {
    const target = users.find((u) => u.id === userId);
    if (!target || target.role === 'admin') return;
    const cleanName = payload.name.trim();
    const cleanUsername = payload.username.trim().toLowerCase();
    if (!cleanName || !cleanUsername) {
      addToast('Nama dan username tidak boleh kosong.', 'error');
      return;
    }
    const duplicate = users.some(
      (u) => u.id !== userId && u.username.toLowerCase() === cleanUsername,
    );
    if (duplicate) {
      addToast(`Username "@${cleanUsername}" sudah digunakan akun lain.`, 'error');
      return;
    }
    const updated: User = { ...target, name: cleanName, username: cleanUsername };
    await putInStore('users', updated);
    setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
    if (activeCashierSession?.userId === userId) {
      const nextSession: ActiveCashierSession = {
        ...activeCashierSession,
        name: updated.name,
        username: updated.username,
      };
      setActiveCashierSession(nextSession);
      writeLocalActiveCashier(nextSession);
      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase') {
        void setActiveCashierSessionInCloud(cloudTargetStoreId, nextSession).catch(() => undefined);
      }
    }
    await enqueueSync('user', updated.id, updated);
    await appendAudit('EDIT_USER', 'Manajemen User', `Memperbarui akun kasir: ${updated.name} (@${updated.username})`);
    addToast(`Akun kasir "${updated.name}" berhasil diperbarui.`, 'success');
  };

  const handleDeleteUser = async (userId: string) => {
    const target = users.find((u) => u.id === userId);
    if (!target || target.role === 'admin') return;
    await deleteFromStore('users', userId);
    setUsers((prev) => prev.filter((u) => u.id !== userId));
    if (activeCashierSession?.userId === userId) {
      setActiveCashierSession(null);
      writeLocalActiveCashier(null);
      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase') {
        void setActiveCashierSessionInCloud(cloudTargetStoreId, null).catch(() => undefined);
      }
    }
    if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase') {
      void deleteEntityFromCloud(cloudTargetStoreId, 'cashiers', userId).catch(() => undefined);
    }
    await appendAudit('HAPUS_USER', 'Manajemen User', `Menghapus akun kasir: ${target.name} (@${target.username})`);
    addToast(`Akun kasir "${target.name}" berhasil dihapus.`, 'info');
  };

  const handleForceLogoutCashier = async () => {
    if (!activeCashierSession) return;
    const prevName = activeCashierSession.name;
    setActiveCashierSession(null);
    writeLocalActiveCashier(null);
    if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase') {
      void setActiveCashierSessionInCloud(cloudTargetStoreId, null).catch(() => undefined);
    }
    await appendAudit('PAKSA_LOGOUT_KASIR', 'Autentikasi', `Admin memaksa logout kasir aktif: ${prevName}`);
    addToast(`Sesi kasir "${prevName}" telah diakhiri.`, 'info');
  };

  const handleToggleUserActive = async (userId: string) => {
    const target = users.find((u) => u.id === userId);
    if (!target || target.role === 'admin') return;
    const updated = { ...target, isActive: !target.isActive };
    await putInStore('users', updated);
    setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
    if (!updated.isActive && activeCashierSession?.userId === userId) {
      setActiveCashierSession(null);
      writeLocalActiveCashier(null);
      if (cloudTargetStoreId && cloudVerified && settings.syncMode === 'firebase') {
        void setActiveCashierSessionInCloud(cloudTargetStoreId, null).catch(() => undefined);
      }
    }
    await enqueueSync('user', updated.id, updated);
    await appendAudit('STATUS_USER', 'Manajemen User', `${updated.name} -> ${updated.isActive ? 'Aktif' : 'Nonaktif'}`);
    addToast(`Akun ${updated.name} ${updated.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`, 'info');
  };

  const handleResetUserPassword = async (userId: string, newPassword: string) => {
    const target = users.find((u) => u.id === userId);
    if (!target) return;
    const salt = generateSalt();
    const passwordHash = await hashPassword(newPassword, salt);
    const updated = { ...target, salt, passwordHash };
    await putInStore('users', updated);
    setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
    if (currentUser?.id === userId) setCurrentUser(updated);
    // Sync password updates for BOTH Admin and Kasir across all devices
    await enqueueSync('user', updated.id, updated);
    await appendAudit('RESET_PASSWORD', 'Manajemen User', `Password diperbarui untuk ${updated.name}`);
    addToast(`Password ${updated.name} berhasil diperbarui.`, 'success');
  };

  // --- SETTINGS & SYNC ---
  const handleSaveSettings = async (next: StoreSettings) => {
    setSettings(next);
    applyThemeClass(next.theme);
    await saveSettings(next);
    if (cloudTargetStoreId && cloudVerified && next.syncMode === 'firebase' && isStoreManager) {
      void saveStoreSettingsToCloud(cloudTargetStoreId, cloudEmail || 'admin@local', next).catch(() => undefined);
    }
    addToast('Pengaturan toko berhasil disimpan.', 'success');
  };

  const handleRunBatchSync = async () => {
    if (settings.syncMode === 'firebase') {
      if (!cloudTargetStoreId || !cloudVerified) {
        await handleGoogleCloudConnect(false);
        return;
      }
      const pending = syncQueue.filter((q) => q.status !== 'synced');
      if (pending.length === 0) {
        await handleFullUploadCloud();
        return;
      }
      setSyncingBanner(true);
      try {
        const res = await pushSyncQueueToCloud(cloudTargetStoreId, cloudEmail || 'admin@local', settings, pending, 100);
        if (!res.ok) {
          addToast(res.error || 'Sinkronisasi cloud gagal.', 'error');
          return;
        }
        const syncedSet = new Set(res.syncedIds);
        const nextQueue = syncQueue.map((q) => (syncedSet.has(q.id) ? { ...q, status: 'synced' as const } : q));
        await putManyInStore('syncQueue', nextQueue.filter((q) => syncedSet.has(q.id)));
        setSyncQueue(nextQueue);
        const nextSettings = { ...settings, lastSyncAt: new Date().toISOString() };
        setSettings(nextSettings);
        await saveSettings(nextSettings);
        setCloudStatus('live');
        setCloudLastError(null);
        addToast(`${res.syncedIds.length} data berhasil disinkronkan ke Firebase Cloud.`, 'success');
      } finally {
        setSyncingBanner(false);
      }
      return;
    }

    const pending = syncQueue.filter((q) => q.status !== 'synced');
    if (pending.length === 0) {
      addToast('Semua data lokal sudah tersinkronisasi.', 'info');
      return;
    }
    setSyncingBanner(true);
    try {
      const res = await pushBatchSync(settings, pending, 25);
      if (!res.ok) {
        addToast(res.error || 'Sinkronisasi gagal.', 'error');
        return;
      }
      const syncedSet = new Set(res.syncedIds);
      const nextQueue = syncQueue.map((q) => (syncedSet.has(q.id) ? { ...q, status: 'synced' as const } : q));
      await putManyInStore('syncQueue', nextQueue.filter((q) => syncedSet.has(q.id)));
      setSyncQueue(nextQueue);
      const nextSettings = { ...settings, lastSyncAt: new Date().toISOString() };
      setSettings(nextSettings);
      await saveSettings(nextSettings);
      addToast(`${res.syncedIds.length} data berhasil disinkronkan ke cloud.`, 'success');
    } finally {
      setSyncingBanner(false);
    }
  };

  if (!booted) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm">
        Memuat database lokal Retail Master...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginScreen
          users={users}
          storeName={settings.storeName}
          logoSrc={getAppLogoSrc(settings)}
          activeCashierSession={activeCashierSession}
          onLoginSuccess={handleLogin}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const isAdmin = currentUser.role === 'admin';
  const appLogoSrc = getAppLogoSrc(settings);
  const navItems: Array<{
    id: ActiveTab;
    label: string;
    mobileLabel: string;
    icon: typeof ShoppingBag;
    accent?: 'teal' | 'indigo';
    adminOnly?: boolean;
  }> = [
    { id: 'pos', label: 'JUAL (Kasir)', mobileLabel: 'Jual', icon: ShoppingBag, accent: 'teal' },
    { id: 'purchase', label: 'BELI (Kulakan)', mobileLabel: 'Beli', icon: Truck, accent: 'indigo' },
    { id: 'inventory', label: 'Produk & Stok', mobileLabel: 'Produk', icon: Package },
    { id: 'customers', label: 'Kasbon', mobileLabel: 'Kasbon', icon: Users },
    { id: 'finance', label: 'Buku Kas', mobileLabel: 'Buku', icon: BarChart3 },
    { id: 'shifts', label: isAdmin ? 'Shift & User' : 'Shift Kasir', mobileLabel: 'Shift', icon: Clock3 },
    { id: 'printer', label: 'Printer & Scanner', mobileLabel: 'Printer', icon: Printer },
    { id: 'archives', label: 'Arsip Tahunan', mobileLabel: 'Arsip', icon: Archive, adminOnly: true },
    { id: 'settings', label: 'Pengaturan', mobileLabel: 'Atur', icon: Settings, adminOnly: true },
  ];

  const visibleNav = navItems.filter((n) => !n.adminOnly || isAdmin);
  const receiptCustomerPhone = receiptTx?.customerId
    ? customers.find((c) => c.id === receiptTx.customerId)?.phone ?? ''
    : '';

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar — Compact width for single-screen density */}
      <aside className="hidden md:flex md:w-48 lg:w-52 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 no-print sticky top-0 h-screen">
        <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <img
            src={appLogoSrc}
            alt={settings.storeName}
            className="w-7 h-7 rounded-lg shrink-0 object-cover bg-white border border-slate-200 dark:border-slate-700"
          />
          <div className="min-w-0">
            <span className="font-display font-bold text-sm text-slate-900 dark:text-white block leading-tight truncate">
              Retail Master
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
              {settings.storeName}
            </span>
          </div>
        </div>

        <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto" aria-label="Navigasi Utama">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const activeStyle =
              item.accent === 'indigo'
                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 font-semibold'
                : 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-semibold';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? activeStyle
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
          {isAdmin ? (
            <button
              type="button"
              onClick={() => (cloudStatus === 'live' ? setActiveTab('settings') : handleGoogleCloudConnect(false))}
              className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-colors ${
                cloudStatus === 'live'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
              }`}
              title={cloudEmail ? `Terhubung: ${cloudEmail}` : 'Hubungkan akun Google Admin untuk sync live'}
            >
              {cloudStatus === 'live' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Cloud className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">
                {cloudStatus === 'live'
                  ? 'Cloud Live Aktif'
                  : cloudStatus === 'connecting'
                    ? 'Menghubungkan...'
                    : 'Hubungkan Cloud'}
              </span>
            </button>
          ) : (
            <div
              className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[10px] font-semibold ${
                cloudStatus === 'live'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
              title={
                cloudStatus === 'live'
                  ? 'Semua transaksi kasir tersinkron otomatis ke database cloud'
                  : 'Mode Lokal — otomatis tersinkron saat Cloud Admin aktif'
              }
            >
              {cloudStatus === 'live' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Cloud className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">
                {cloudStatus === 'live' ? 'Auto-Sync Cloud Aktif' : 'Sync Otomatis Lokal'}
              </span>
            </div>
          )}
          <div className="px-1.5">
            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{currentUser.name}</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {isAdmin ? 'Admin Utama' : 'Kasir'} · {activeShift ? 'Shift Aktif' : 'Belum Shift'}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ubah tema terang atau gelap"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{settings.theme === 'dark' ? 'Terang' : 'Gelap'}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar dari akun"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 no-print">
        {/* Mobile Top Bar */}
        <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={appLogoSrc}
              alt={settings.storeName}
              className="w-6 h-6 rounded-md object-cover bg-white border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <span className="font-display font-bold text-base text-slate-900 dark:text-white whitespace-nowrap truncate">
              Retail Master
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('printer')}
              aria-label="Printer & Scanner"
              className={`p-1.5 rounded-lg ${activeTab === 'printer' ? 'text-teal-700 dark:text-teal-400' : 'text-slate-600 dark:text-slate-300'}`}
            >
              <Printer className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('shifts')}
              aria-label="Shift Kasir"
              className={`p-1.5 rounded-lg ${activeTab === 'shifts' ? 'text-teal-700 dark:text-teal-400' : 'text-slate-600 dark:text-slate-300'}`}
            >
              <Clock3 className="w-4 h-4" />
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                aria-label="Pengaturan Toko"
                className={`p-1.5 rounded-lg ${activeTab === 'settings' ? 'text-teal-700 dark:text-teal-400' : 'text-slate-600 dark:text-slate-300'}`}
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300"
            >
              {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar"
              className="p-2 rounded-lg text-red-600 dark:text-red-400"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Sync Warning Banner (>24h or >25 unsynced) */}
        {syncAlert.shouldWarn && (
          <div
            role="alert"
            className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-300 dark:border-amber-800 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200"
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{syncAlert.reason}</span>
            </div>
            {isAdmin && (
              <div className="flex flex-wrap items-center gap-1.5">
                {!cloudUid && (
                  <button
                    type="button"
                    onClick={handleClearPendingQueue}
                    className="px-2.5 py-1 rounded-md border border-amber-400/80 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 font-medium whitespace-nowrap shrink-0"
                  >
                    Tandai Bersih
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRunBatchSync}
                  disabled={syncingBanner || cloudLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold whitespace-nowrap shrink-0"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  <span>
                    {syncingBanner || cloudLoading
                      ? 'Menyinkronkan...'
                      : settings.syncMode === 'firebase' && !cloudUid
                        ? 'Aktifkan Cloud Live'
                        : 'Sinkronkan Sekarang'}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Offline Connectivity Banner */}
        {!isOnline && (
          <div className="bg-slate-900 text-white px-4 py-1.5 text-xs flex items-center justify-center gap-2">
            <WifiOff className="w-3.5 h-3.5" />
            <span>Mode Offline aktif — transaksi tetap tersimpan aman di IndexedDB lokal.</span>
          </div>
        )}

        <main className="flex-1 p-2.5 sm:p-3 lg:p-3.5 pb-16 md:pb-3 max-w-[1680px] w-full mx-auto">
          {activeTab === 'pos' && (
            <PosScreen
              products={products}
              customers={customers}
              holdCarts={holdCarts}
              settings={settings}
              printerConnected={devices.printerConnected}
              printerName={devices.printerInfo?.name}
              scannerDetected={devices.scannerDetected}
              onScannerActivity={devices.markScannerActive}
              onCompleteSale={handleCompleteSale}
              onHoldCart={handleHoldCart}
              onDeleteHoldCart={handleDeleteHoldCart}
              onSwitchToPurchase={() => setActiveTab('purchase')}
              onToast={addToast}
            />
          )}

          {activeTab === 'purchase' && (
            <PurchaseScreen
              products={products}
              restocks={restocks}
              settings={settings}
              printerConnected={devices.printerConnected}
              printerName={devices.printerInfo?.name}
              scannerDetected={devices.scannerDetected}
              onScannerActivity={devices.markScannerActive}
              onCompletePurchase={handleCompletePurchase}
              onSwitchToPos={() => setActiveTab('pos')}
              onToast={addToast}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryScreen
              products={products}
              restocks={restocks}
              opnames={opnames}
              userRole={currentUser.role}
              storeName={settings.storeName}
              onSaveProduct={handleSaveProduct}
              onDeleteProduct={handleDeleteProduct}
              onImportProducts={handleImportProducts}
              onRecordRestock={handleRecordRestock}
              onRecordOpname={handleRecordOpname}
              onToast={addToast}
            />
          )}

          {activeTab === 'customers' && (
            <CustomersScreen
              customers={customers}
              kasbonPayments={kasbonPayments}
              onSaveCustomer={handleSaveCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onPayKasbon={handlePayKasbon}
            />
          )}

          {activeTab === 'finance' && (
            <FinanceScreen
              currentUser={currentUser}
              users={users}
              transactions={transactions}
              restocks={restocks}
              cashEntries={cashEntries}
              opnames={opnames}
              shifts={shifts}
              auditLogs={auditLogs}
              settings={settings}
              onAddCashEntry={handleAddCashEntry}
              onReprintTransaction={(tx) => setReceiptTx(tx)}
              onToast={addToast}
            />
          )}

          {activeTab === 'shifts' && (
            <ShiftsAndUsersScreen
              currentUser={currentUser}
              users={users}
              shifts={shifts}
              cashEntries={cashEntries}
              activeCashierSession={activeCashierSession}
              onOpenShift={handleOpenShift}
              onCloseShift={handleCloseShift}
              onCreateUser={handleCreateUser}
              onEditUser={handleEditUser}
              onDeleteUser={handleDeleteUser}
              onForceLogoutCashier={handleForceLogoutCashier}
              onToggleUserActive={handleToggleUserActive}
              onResetUserPassword={handleResetUserPassword}
            />
          )}

          {activeTab === 'printer' && (
            <PrinterSettingsScreen
              settings={settings}
              devices={devices}
              onUpdateSettings={(partial) => void handleSaveSettings({ ...settings, ...partial })}
              onToast={addToast}
            />
          )}

          {activeTab === 'archives' && isAdmin && (
            <ArchiveAndBackupScreen
              adminName={currentUser.name}
              settings={settings}
              transactions={transactions}
              restocks={restocks}
              cashEntries={cashEntries}
              kasbonPayments={kasbonPayments}
              opnames={opnames}
              shifts={shifts}
              auditLogs={auditLogs}
              yearlyArchives={yearlyArchives}
              rotatingBackups={rotatingBackups}
              productCount={products.length}
              customerCount={customers.length}
              cloudStatus={cloudStatus}
              onArchiveYear={handleArchiveYear}
              onDeleteArchive={handleDeleteArchive}
              onCreateRotatingBackup={handleCreateRotatingBackup}
              onRestoreRotatingBackup={handleRestoreRotatingBackup}
              onDeleteRotatingBackup={handleDeleteRotatingBackup}
              onToast={addToast}
            />
          )}

          {activeTab === 'settings' && isAdmin && (
            <SettingsScreen
              settings={settings}
              syncQueue={syncQueue}
              storagePersisted={storagePersisted}
              devices={devices}
              cloudUserEmail={cloudEmail}
              cloudStatus={cloudStatus}
              cloudLastError={cloudLastError}
              storeMembers={storeMembers}
              isStoreManager={isStoreManager}
              linkedStoreLabel={linkedStoreLabel}
              onConnectCloud={() => handleGoogleCloudConnect(false)}
              onDisconnectCloud={handleDisconnectCloud}
              onFullUploadCloud={handleFullUploadCloud}
              onClearPendingQueue={handleClearPendingQueue}
              onAddStoreMember={handleAddStoreMember}
              onRemoveStoreMember={handleRemoveStoreMember}
              onSaveSettings={handleSaveSettings}
              onRunBatchSync={handleRunBatchSync}
              onRestoreComplete={hydrate}
              onChangeOwnPassword={(pw) => handleResetUserPassword(currentUser.id, pw)}
              onToast={addToast}
            />
          )}
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-around px-1 py-1.5"
          aria-label="Navigasi Mobile"
        >
          {visibleNav.slice(0, 5).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-md text-[10px] font-medium min-w-[56px] ${
                  active
                    ? item.accent === 'indigo'
                      ? 'text-indigo-700 dark:text-indigo-400'
                      : 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-[60px]">{item.mobileLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Receipt Print & WhatsApp Modal */}
      {receiptTx && (
        <ReceiptPrintModal
          transaction={receiptTx}
          settings={settings}
          defaultCustomerPhone={receiptCustomerPhone}
          printerConnected={devices.printerConnected}
          printerName={devices.printerInfo?.name}
          onDirectPrint={devices.printDirect}
          onClose={() => setReceiptTx(null)}
          onToast={addToast}
        />
      )}

      {/* Purchase Invoice Print Modal */}
      {purchaseInvoice && (
        <PurchasePrintModal
          invoice={purchaseInvoice}
          settings={settings}
          onClose={() => setPurchaseInvoice(null)}
        />
      )}

      {/* Hidden Print Target Container */}
      <div id="print-portal" />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
