import { useCallback, useEffect, useState } from 'react';
import {
  autoReconnectSavedPrinter,
  disconnectSavedPrinter,
  loadSavedPrinter,
  pairBluetoothPrinter,
  pairUsbPrinter,
  printEscPosText,
  subscribeUsbHotplug,
  type SavedPrinterInfo,
} from '../lib/devices';

export interface HardwareDevicesState {
  printerConnected: boolean;
  printerInfo: SavedPrinterInfo | null;
  scannerDetected: boolean;
  lastScanAt: string | null;
  pairUsb: () => Promise<{ ok: boolean; message: string }>;
  pairBluetooth: () => Promise<{ ok: boolean; message: string }>;
  disconnectPrinter: () => Promise<void>;
  reconnectPrinter: () => Promise<boolean>;
  printDirect: (text: string) => Promise<{ ok: boolean; message: string }>;
  markScannerActive: () => void;
}

export function useHardwareDevices(
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void,
): HardwareDevicesState {
  const [printerInfo, setPrinterInfo] = useState<SavedPrinterInfo | null>(() => loadSavedPrinter());
  const [printerConnected, setPrinterConnected] = useState(false);
  const [scannerDetected, setScannerDetected] = useState(false);
  const [lastScanAt, setLastScanAt] = useState<string | null>(null);

  const reconnectPrinter = useCallback(async (): Promise<boolean> => {
    const res = await autoReconnectSavedPrinter();
    setPrinterConnected(res.connected);
    if (res.info) setPrinterInfo(res.info);
    return res.connected;
  }, []);

  useEffect(() => {
    let mounted = true;
    autoReconnectSavedPrinter().then((res) => {
      if (!mounted) return;
      setPrinterConnected(res.connected);
      if (res.info) setPrinterInfo(res.info);
      if (res.connected && res.info) {
        onNotify?.(`Printer "${res.info.name}" terhubung otomatis.`, 'success');
      }
    });

    const unsub = subscribeUsbHotplug({
      onConnected: (info) => {
        if (!mounted) return;
        setPrinterInfo(info);
        setPrinterConnected(true);
        onNotify?.(`Perangkat USB "${info.name}" terhubung otomatis.`, 'success');
      },
      onDisconnected: () => {
        if (!mounted) return;
        setPrinterConnected(false);
        onNotify?.('Printer USB terputus.', 'info');
      },
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, [onNotify]);

  const pairUsb = useCallback(async () => {
    const res = await pairUsbPrinter();
    if (res.ok && res.info) {
      setPrinterInfo(res.info);
      setPrinterConnected(true);
    }
    return { ok: res.ok, message: res.message };
  }, []);

  const pairBluetooth = useCallback(async () => {
    const res = await pairBluetoothPrinter();
    if (res.ok && res.info) {
      setPrinterInfo(res.info);
      setPrinterConnected(true);
    }
    return { ok: res.ok, message: res.message };
  }, []);

  const disconnectPrinter = useCallback(async () => {
    await disconnectSavedPrinter();
    setPrinterConnected(false);
    setPrinterInfo(null);
  }, []);

  const printDirect = useCallback(async (text: string) => {
    const res = await printEscPosText(text);
    if (res.ok) setPrinterConnected(true);
    return { ok: res.ok, message: res.message };
  }, []);

  const markScannerActive = useCallback(() => {
    setScannerDetected(true);
    setLastScanAt(new Date().toISOString());
  }, []);

  return {
    printerConnected,
    printerInfo,
    scannerDetected,
    lastScanAt,
    pairUsb,
    pairBluetooth,
    disconnectPrinter,
    reconnectPrinter,
    printDirect,
    markScannerActive,
  };
}
