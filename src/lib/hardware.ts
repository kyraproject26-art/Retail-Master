import type { StoreSettings, Transaction } from '../types';
import { formatDateTime, formatRupiah } from './format';

export function buildWhatsAppReceiptText(tx: Transaction, settings: StoreSettings): string {
  const lines: string[] = [
    `*${settings.storeName}*`,
    settings.storeAddress,
    settings.storePhone ? `Telp: ${settings.storePhone}` : '',
    '----------------------------',
    `No: ${tx.invoiceNo}`,
    `Tgl: ${formatDateTime(tx.createdAt)}`,
    `Kasir: ${tx.userName}`,
    tx.customerName ? `Pelanggan: ${tx.customerName}` : '',
    '----------------------------',
  ].filter(Boolean);

  for (const item of tx.items) {
    const label = item.isWholesaleApplied ? `${item.name} (Grosir)` : item.name;
    lines.push(`${label}`);
    lines.push(`  ${item.qty} x ${formatRupiah(item.unitPrice)} = ${formatRupiah(item.subtotal)}`);
    if (item.itemDiscount > 0) {
      lines.push(`  (Diskon item: -${formatRupiah(item.itemDiscount)})`);
    }
  }

  lines.push('----------------------------');
  lines.push(`Subtotal: ${formatRupiah(tx.subtotal)}`);
  if (tx.itemDiscountsTotal > 0) {
    lines.push(`Diskon Item: -${formatRupiah(tx.itemDiscountsTotal)}`);
  }
  if (tx.orderDiscountAmount > 0) {
    lines.push(`Diskon Total: -${formatRupiah(tx.orderDiscountAmount)}`);
  }
  if (tx.taxEnabled && tx.taxAmount > 0) {
    lines.push(`PPN (${tx.taxRate}%): ${formatRupiah(tx.taxAmount)}`);
  }
  lines.push(`*TOTAL: ${formatRupiah(tx.total)}*`);
  lines.push(`Metode: ${tx.paymentMethod.toUpperCase()}`);
  lines.push(`Bayar: ${formatRupiah(tx.amountPaid)}`);
  if (tx.paymentMethod === 'kasbon') {
    const sisa = Math.max(0, tx.total - tx.amountPaid);
    lines.push(`Sisa Kasbon: ${formatRupiah(sisa)}`);
  } else if (tx.changeAmount > 0) {
    lines.push(`Kembali: ${formatRupiah(tx.changeAmount)}`);
  }
  lines.push('----------------------------');
  if (settings.receiptFooter) lines.push(settings.receiptFooter);
  return lines.join('\n');
}

export function normalizePhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return `62${digits}`;
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const cleaned = normalizePhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(message);
  return cleaned ? `https://wa.me/${cleaned}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

/**
 * Attempt printing plain ESC/POS text via Web Bluetooth thermal printer.
 * Falls back gracefully with a clear Indonesian status message if unsupported.
 */
export async function printViaWebBluetooth(
  tx: Transaction,
  settings: StoreSettings,
): Promise<{ ok: boolean; message: string }> {
  const nav = navigator as unknown as {
    bluetooth?: {
      requestDevice: (opts: unknown) => Promise<{
        gatt?: {
          connect: () => Promise<{
            getPrimaryServices: () => Promise<Array<{
              getCharacteristics: () => Promise<Array<{
                properties: { write?: boolean; writeWithoutResponse?: boolean };
                writeValue: (data: BufferSource) => Promise<void>;
              }>>;
            }>>;
          }>;
        };
      }>;
    };
  };

  if (!nav.bluetooth) {
    return {
      ok: false,
      message: 'Browser ini tidak mendukung Web Bluetooth. Gunakan tombol Cetak (Dialog Print) untuk printer thermal.',
    };
  }

  try {
    const device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [
        '000018f0-0000-1000-8000-00805f9b34fb',
        '49535343-fe7d-4ae5-8fa9-9fafd205e455',
      ],
    });
    const server = await device.gatt?.connect();
    if (!server) throw new Error('Tidak dapat terhubung ke GATT server printer.');
    const services = await server.getPrimaryServices();
    let writableChar: { writeValue: (data: BufferSource) => Promise<void> } | null = null;
    for (const s of services) {
      const chars = await s.getCharacteristics();
      for (const c of chars) {
        if (c.properties.write || c.properties.writeWithoutResponse) {
          writableChar = c;
          break;
        }
      }
      if (writableChar) break;
    }
    if (!writableChar) throw new Error('Karakteristik tulis ESC/POS tidak ditemukan pada perangkat.');

    const text = buildWhatsAppReceiptText(tx, settings).replace(/\*/g, '') + '\n\n\n';
    const encoder = new TextEncoder();
    const initBytes = new Uint8Array([0x1b, 0x40]); // ESC @ initialize
    const payload = encoder.encode(text);
    await writableChar.writeValue(initBytes);
    // Send in 200-byte chunks for BLE compatibility
    for (let i = 0; i < payload.length; i += 200) {
      await writableChar.writeValue(payload.slice(i, i + 200));
    }
    return { ok: true, message: 'Struk berhasil dikirim ke printer thermal Bluetooth.' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Koneksi printer Bluetooth dibatalkan atau gagal.',
    };
  }
}

export function triggerBrowserPrint(): void {
  window.print();
}
