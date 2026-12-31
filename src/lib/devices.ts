export type PrinterConnectionType = 'usb' | 'bluetooth';

export interface SavedPrinterInfo {
  type: PrinterConnectionType;
  name: string;
  vendorId?: number;
  productId?: number;
  bluetoothId?: string;
}

export interface HidScanDetectorOptions {
  /** Max milliseconds between consecutive characters from a hardware barcode scanner */
  maxCharIntervalMs?: number;
  /** Minimum barcode string length to trigger scan callback */
  minLength?: number;
}

const STORAGE_KEY = 'rm_paired_printer';
const BLE_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];

// Minimal WebUSB / WebBluetooth structural types to avoid global DOM lib dependency
interface UsbEndpoint {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: string;
}
interface UsbAlternate {
  interfaceClass: number;
  endpoints: UsbEndpoint[];
}
interface UsbInterface {
  interfaceNumber: number;
  alternates: UsbAlternate[];
}
interface UsbConfiguration {
  configurationValue: number;
  interfaces: UsbInterface[];
}
interface UsbDeviceLike {
  productName?: string;
  manufacturerName?: string;
  vendorId: number;
  productId: number;
  opened: boolean;
  configuration?: UsbConfiguration | null;
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (num: number) => Promise<void>;
  claimInterface: (num: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<unknown>;
}

interface BleCharacteristicLike {
  properties: { write?: boolean; writeWithoutResponse?: boolean };
  writeValue: (data: BufferSource) => Promise<void>;
}
interface BleServiceLike {
  getCharacteristics: () => Promise<BleCharacteristicLike[]>;
}
interface BleGattServerLike {
  connected: boolean;
  connect: () => Promise<BleGattServerLike>;
  getPrimaryServices: () => Promise<BleServiceLike[]>;
}
interface BleDeviceLike {
  id: string;
  name?: string;
  gatt?: BleGattServerLike;
  addEventListener?: (event: string, cb: () => void) => void;
}

function getUsbApi(): {
  getDevices: () => Promise<UsbDeviceLike[]>;
  requestDevice: (opts: { filters: unknown[] }) => Promise<UsbDeviceLike>;
  addEventListener: (ev: string, cb: (e: { device: UsbDeviceLike }) => void) => void;
  removeEventListener: (ev: string, cb: (e: { device: UsbDeviceLike }) => void) => void;
} | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as unknown as { usb?: ReturnType<typeof getUsbApi> }).usb ?? null;
}

function getBluetoothApi(): {
  getDevices?: () => Promise<BleDeviceLike[]>;
  requestDevice: (opts: unknown) => Promise<BleDeviceLike>;
} | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as unknown as { bluetooth?: ReturnType<typeof getBluetoothApi> }).bluetooth ?? null;
}

export function loadSavedPrinter(): SavedPrinterInfo | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedPrinterInfo;
    if (parsed && (parsed.type === 'usb' || parsed.type === 'bluetooth') && parsed.name) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function savePrinterInfo(info: SavedPrinterInfo | null): void {
  try {
    if (!info) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(info));
    }
  } catch {
    // ignore storage quota errors
  }
}

// Active live device handles cached in module scope
let activeUsbDevice: UsbDeviceLike | null = null;
let activeUsbOutEndpoint: number | null = null;
let activeBleDevice: BleDeviceLike | null = null;
let activeBleChar: BleCharacteristicLike | null = null;

async function openUsbPrinter(device: UsbDeviceLike): Promise<number> {
  if (!device.opened) {
    await device.open();
  }
  if (!device.configuration) {
    await device.selectConfiguration(1);
  }
  const config = device.configuration;
  if (!config) throw new Error('Konfigurasi USB printer tidak tersedia.');

  let selectedInterface = -1;
  let outEndpoint = -1;
  for (const iface of config.interfaces) {
    for (const alt of iface.alternates) {
      const out = alt.endpoints.find((ep) => ep.direction === 'out' && ep.type === 'bulk');
      if (out) {
        selectedInterface = iface.interfaceNumber;
        outEndpoint = out.endpointNumber;
        if (alt.interfaceClass === 7) break; // Prefer USB Printer Class 7
      }
    }
    if (selectedInterface >= 0 && outEndpoint >= 0) break;
  }
  if (selectedInterface < 0 || outEndpoint < 0) {
    throw new Error('Endpoint cetak ESC/POS tidak ditemukan pada perangkat USB.');
  }
  await device.claimInterface(selectedInterface);
  return outEndpoint;
}

async function openBlePrinter(device: BleDeviceLike): Promise<BleCharacteristicLike> {
  if (!device.gatt) throw new Error('Perangkat Bluetooth tidak mendukung GATT.');
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const services = await server.getPrimaryServices();
  for (const s of services) {
    const chars = await s.getCharacteristics();
    for (const c of chars) {
      if (c.properties.write || c.properties.writeWithoutResponse) {
        return c;
      }
    }
  }
  throw new Error('Karakteristik tulis ESC/POS tidak ditemukan pada printer Bluetooth.');
}

export async function pairUsbPrinter(): Promise<{ ok: boolean; info?: SavedPrinterInfo; message: string }> {
  const usb = getUsbApi();
  if (!usb) {
    return { ok: false, message: 'Browser ini belum mendukung WebUSB. Gunakan browser Chrome/Edge atau cetak dialog print.' };
  }
  try {
    const device = await usb.requestDevice({ filters: [] });
    const endpoint = await openUsbPrinter(device);
    activeUsbDevice = device;
    activeUsbOutEndpoint = endpoint;
    const info: SavedPrinterInfo = {
      type: 'usb',
      name: device.productName || `USB Printer (${device.vendorId.toString(16)})`,
      vendorId: device.vendorId,
      productId: device.productId,
    };
    savePrinterInfo(info);
    return { ok: true, info, message: `Printer USB "${info.name}" terhubung otomatis.` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Pemasangan printer USB dibatalkan.' };
  }
}

export async function pairBluetoothPrinter(): Promise<{ ok: boolean; info?: SavedPrinterInfo; message: string }> {
  const bt = getBluetoothApi();
  if (!bt) {
    return { ok: false, message: 'Browser ini belum mendukung Web Bluetooth. Gunakan Chrome/Edge atau cetak dialog print.' };
  }
  try {
    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_PRINTER_SERVICES,
    });
    const writable = await openBlePrinter(device);
    activeBleDevice = device;
    activeBleChar = writable;
    const info: SavedPrinterInfo = {
      type: 'bluetooth',
      name: device.name || 'Printer Thermal Bluetooth',
      bluetoothId: device.id,
    };
    savePrinterInfo(info);
    return { ok: true, info, message: `Printer Bluetooth "${info.name}" terhubung otomatis.` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Pemasangan printer Bluetooth dibatalkan.' };
  }
}

/** Silently attempts to reconnect previously authorized USB or Bluetooth printers without user prompts. */
export async function autoReconnectSavedPrinter(): Promise<{
  connected: boolean;
  info: SavedPrinterInfo | null;
}> {
  const saved = loadSavedPrinter();

  // 1. Try WebUSB authorized devices first
  const usb = getUsbApi();
  if (usb) {
    try {
      const devices = await usb.getDevices();
      const target =
        (saved?.type === 'usb'
          ? devices.find((d) => d.vendorId === saved.vendorId && d.productId === saved.productId)
          : undefined) ?? devices[0];
      if (target) {
        const endpoint = await openUsbPrinter(target);
        activeUsbDevice = target;
        activeUsbOutEndpoint = endpoint;
        const info: SavedPrinterInfo = {
          type: 'usb',
          name: target.productName || saved?.name || 'USB Printer Thermal',
          vendorId: target.vendorId,
          productId: target.productId,
        };
        savePrinterInfo(info);
        return { connected: true, info };
      }
    } catch {
      // silent fallback
    }
  }

  // 2. Try Web Bluetooth authorized devices if supported (Chrome/Edge)
  const bt = getBluetoothApi();
  if (bt?.getDevices) {
    try {
      const devices = await bt.getDevices();
      const target =
        (saved?.type === 'bluetooth'
          ? devices.find((d) => (saved.bluetoothId && d.id === saved.bluetoothId) || d.name === saved.name)
          : undefined) ?? devices[0];
      if (target) {
        const writable = await openBlePrinter(target);
        activeBleDevice = target;
        activeBleChar = writable;
        const info: SavedPrinterInfo = {
          type: 'bluetooth',
          name: target.name || saved?.name || 'Printer Thermal Bluetooth',
          bluetoothId: target.id,
        };
        savePrinterInfo(info);
        return { connected: true, info };
      }
    } catch {
      // silent fallback
    }
  }

  return { connected: false, info: saved };
}

export async function disconnectSavedPrinter(): Promise<void> {
  if (activeUsbDevice?.opened) {
    try {
      await activeUsbDevice.close();
    } catch {
      // ignore
    }
  }
  activeUsbDevice = null;
  activeUsbOutEndpoint = null;
  activeBleDevice = null;
  activeBleChar = null;
  savePrinterInfo(null);
}

export function subscribeUsbHotplug(callbacks: {
  onConnected: (info: SavedPrinterInfo) => void;
  onDisconnected: () => void;
}): () => void {
  const usb = getUsbApi();
  if (!usb) return () => undefined;

  const handleConnect = async (ev: { device: UsbDeviceLike }) => {
    try {
      const endpoint = await openUsbPrinter(ev.device);
      activeUsbDevice = ev.device;
      activeUsbOutEndpoint = endpoint;
      const info: SavedPrinterInfo = {
        type: 'usb',
        name: ev.device.productName || `USB Printer (${ev.device.vendorId.toString(16)})`,
        vendorId: ev.device.vendorId,
        productId: ev.device.productId,
      };
      savePrinterInfo(info);
      callbacks.onConnected(info);
    } catch {
      // Device could be a scanner/HID rather than a WebUSB printer
    }
  };

  const handleDisconnect = (ev: { device: UsbDeviceLike }) => {
    if (
      activeUsbDevice &&
      ev.device.vendorId === activeUsbDevice.vendorId &&
      ev.device.productId === activeUsbDevice.productId
    ) {
      activeUsbDevice = null;
      activeUsbOutEndpoint = null;
      callbacks.onDisconnected();
    }
  };

  usb.addEventListener('connect', handleConnect);
  usb.addEventListener('disconnect', handleDisconnect);
  return () => {
    usb.removeEventListener('connect', handleConnect);
    usb.removeEventListener('disconnect', handleDisconnect);
  };
}

export async function printEscPosText(text: string): Promise<{ ok: boolean; via?: PrinterConnectionType; message: string }> {
  const encoder = new TextEncoder();
  const initBytes = new Uint8Array([0x1b, 0x40]); // ESC @ initialize
  const payload = encoder.encode(`${text}\n\n\n`);
  const cutBytes = new Uint8Array([0x1d, 0x56, 0x41, 0x03]); // GS V A 3 partial cut

  // Try live USB printer first
  if (activeUsbDevice && activeUsbOutEndpoint !== null) {
    try {
      if (!activeUsbDevice.opened) {
        activeUsbOutEndpoint = await openUsbPrinter(activeUsbDevice);
      }
      await activeUsbDevice.transferOut(activeUsbOutEndpoint, initBytes);
      await activeUsbDevice.transferOut(activeUsbOutEndpoint, payload);
      await activeUsbDevice.transferOut(activeUsbOutEndpoint, cutBytes);
      return { ok: true, via: 'usb', message: 'Berhasil dicetak ke printer thermal USB.' };
    } catch {
      // fallback to reconnect below
    }
  }

  // Try live BLE printer
  if (activeBleChar || activeBleDevice) {
    try {
      const char = activeBleChar ?? (activeBleDevice ? await openBlePrinter(activeBleDevice) : null);
      if (char) {
        activeBleChar = char;
        await char.writeValue(initBytes);
        for (let i = 0; i < payload.length; i += 200) {
          await char.writeValue(payload.slice(i, i + 200));
        }
        return { ok: true, via: 'bluetooth', message: 'Berhasil dicetak ke printer thermal Bluetooth.' };
      }
    } catch {
      // fallback to reconnect below
    }
  }

  // Try silent auto-reconnect once before giving up
  const reconn = await autoReconnectSavedPrinter();
  if (reconn.connected) {
    if (activeUsbDevice && activeUsbOutEndpoint !== null) {
      await activeUsbDevice.transferOut(activeUsbOutEndpoint, initBytes);
      await activeUsbDevice.transferOut(activeUsbOutEndpoint, payload);
      await activeUsbDevice.transferOut(activeUsbOutEndpoint, cutBytes);
      return { ok: true, via: 'usb', message: `Tercetak otomatis ke ${reconn.info?.name}.` };
    }
    if (activeBleChar) {
      await activeBleChar.writeValue(initBytes);
      for (let i = 0; i < payload.length; i += 200) {
        await activeBleChar.writeValue(payload.slice(i, i + 200));
      }
      return { ok: true, via: 'bluetooth', message: `Tercetak otomatis ke ${reconn.info?.name}.` };
    }
  }

  return { ok: false, message: 'Printer thermal belum terhubung. Menggunakan dialog print browser.' };
}

export function isPrinterConnectedNow(): boolean {
  return Boolean((activeUsbDevice && activeUsbDevice.opened) || activeBleChar);
}

/**
 * Pure keystroke-timing detector for USB/Bluetooth HID Barcode Scanners.
 * Hardware scanners emit characters in rapid bursts (<65ms apart) ending with Enter.
 */
export function createHidScanDetector(options: HidScanDetectorOptions = {}) {
  const maxCharIntervalMs = options.maxCharIntervalMs ?? 65;
  const minLength = options.minLength ?? 4;

  let buffer = '';
  let lastTs = 0;

  return {
    feed(key: string, timestampMs: number): string | null {
      if (key === 'Enter') {
        const result = buffer.length >= minLength && timestampMs - lastTs <= 200 ? buffer : null;
        buffer = '';
        lastTs = 0;
        return result;
      }
      if (key.length !== 1) return null;
      if (lastTs === 0 || timestampMs - lastTs <= maxCharIntervalMs) {
        buffer += key;
      } else {
        buffer = key;
      }
      lastTs = timestampMs;
      return null;
    },
    reset(): void {
      buffer = '';
      lastTs = 0;
    },
  };
}
