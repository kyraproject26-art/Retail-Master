import type { PrintPaperSize, StoreSettings, Transaction } from '../types';
import { formatDateTime, formatRupiah } from './format';

export interface ReceiptPaperSpec {
  width: number;
  scale: number;
  padding: number;
  fontSize: number;
  lineHeight: number;
  maxChars: number;
  isA4: boolean;
}

export interface RenderedReceiptJpg {
  blob: Blob;
  dataUrl: string;
  filename: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export function buildReceiptJpgFilename(invoiceNo: string): string {
  const safe = (invoiceNo || 'transaksi')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `struk-${safe || 'transaksi'}.jpg`;
}

export function buildWhatsAppCaption(tx: Transaction, settings: StoreSettings): string {
  return `Struk transaksi ${tx.invoiceNo} — ${settings.storeName} (${formatRupiah(tx.total)}). Terlampir gambar struk (JPG).`;
}

export function formatFileSizeKb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  return kb >= 100 ? `${Math.round(kb)} KB` : `${kb.toFixed(1)} KB`;
}

export function getReceiptPaperSpec(paper: PrintPaperSize): ReceiptPaperSpec {
  if (paper === 'a4') {
    return {
      width: 794,
      scale: 2,
      padding: 48,
      fontSize: 13,
      lineHeight: 20,
      maxChars: 72,
      isA4: true,
    };
  }
  if (paper === '80mm') {
    return {
      width: 480,
      scale: 2,
      padding: 28,
      fontSize: 14,
      lineHeight: 21,
      maxChars: 42,
      isA4: false,
    };
  }
  return {
    width: 384,
    scale: 2,
    padding: 24,
    fontSize: 13,
    lineHeight: 19,
    maxChars: 33,
    isA4: false,
  };
}

export function wrapTextByChars(text: string, maxChars: number): string[] {
  const normalized = (text || '').trim();
  if (!normalized) return [];
  const limit = Math.max(8, maxChars);
  const words = normalized.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > limit) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += limit) {
        lines.push(word.slice(i, i + limit));
      }
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= limit) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), 1500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function wrapTextByCanvasWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const normalized = (text || '').trim();
  if (!normalized) return [];
  const words = normalized.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  color = '#1E293B',
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawThermalPass(
  ctx: CanvasRenderingContext2D,
  tx: Transaction,
  settings: StoreSettings,
  spec: ReceiptPaperSpec,
  logoImg: HTMLImageElement | null,
  draw: boolean,
): number {
  const monoFont = "'JetBrains Mono', ui-monospace, 'Courier New', monospace";
  const contentWidth = spec.width - spec.padding * 2;
  const xLeft = spec.padding;
  const xRight = spec.width - spec.padding;
  const xCenter = spec.width / 2;
  let y = spec.padding;

  // Optional store logo
  if (logoImg) {
    const size = spec.width >= 480 ? 56 : 48;
    if (draw) {
      ctx.drawImage(logoImg, xCenter - size / 2, y, size, size);
    }
    y += size + 10;
  }

  // Header
  ctx.font = `700 ${spec.fontSize + 4}px ${monoFont}`;
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  for (const line of wrapTextByCanvasWidth(ctx, settings.storeName || 'Retail Master', contentWidth)) {
    if (draw) ctx.fillText(line, xCenter, y + spec.fontSize + 1);
    y += spec.lineHeight + 3;
  }

  ctx.font = `400 ${spec.fontSize - 2}px ${monoFont}`;
  ctx.fillStyle = '#1E293B';
  if (settings.storeAddress) {
    for (const line of wrapTextByCanvasWidth(ctx, settings.storeAddress, contentWidth)) {
      if (draw) ctx.fillText(line, xCenter, y + spec.fontSize - 2);
      y += spec.lineHeight - 4;
    }
  }
  if (settings.storePhone) {
    if (draw) ctx.fillText(`Telp: ${settings.storePhone}`, xCenter, y + spec.fontSize - 2);
    y += spec.lineHeight - 4;
  }

  y += 6;
  if (draw) drawDashedLine(ctx, xLeft, xRight, y);
  y += 12;

  const drawRow = (left: string, right: string, opts?: { bold?: boolean; sizeDelta?: number; color?: string }) => {
    const size = spec.fontSize + (opts?.sizeDelta ?? 0);
    ctx.font = `${opts?.bold ? 700 : 400} ${size}px ${monoFont}`;
    ctx.fillStyle = opts?.color ?? '#000000';
    ctx.textAlign = 'left';
    if (draw) ctx.fillText(left, xLeft, y + size);
    ctx.textAlign = 'right';
    if (draw) ctx.fillText(right, xRight, y + size);
    y += spec.lineHeight + (opts?.sizeDelta && opts.sizeDelta > 0 ? 5 : 0);
  };

  // Meta
  drawRow('No', tx.invoiceNo, { sizeDelta: -2, color: '#1E293B' });
  drawRow('Tgl', formatDateTime(tx.createdAt), { sizeDelta: -2, color: '#1E293B' });
  drawRow('Kasir', tx.userName, { sizeDelta: -2, color: '#1E293B' });
  if (tx.customerName) {
    drawRow('Plg', tx.customerName, { sizeDelta: -2, color: '#1E293B' });
  }

  y += 6;
  if (draw) drawDashedLine(ctx, xLeft, xRight, y);
  y += 12;

  // Items
  for (const item of tx.items) {
    const title = item.isWholesaleApplied ? `${item.name} *Grosir` : item.name;
    ctx.font = `600 ${spec.fontSize}px ${monoFont}`;
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'left';
    for (const line of wrapTextByCanvasWidth(ctx, title, contentWidth)) {
      if (draw) ctx.fillText(line, xLeft, y + spec.fontSize);
      y += spec.lineHeight - 1;
    }
    drawRow(`${item.qty} x ${formatRupiah(item.unitPrice)}`, formatRupiah(item.subtotal), {
      color: '#1E293B',
    });
    if (item.itemDiscount > 0) {
      drawRow('  Diskon item', `-${formatRupiah(item.itemDiscount)}`, {
        sizeDelta: -2,
        color: '#475569',
      });
    }
    y += 4;
  }

  y += 2;
  if (draw) drawDashedLine(ctx, xLeft, xRight, y);
  y += 12;

  // Totals
  drawRow('Subtotal', formatRupiah(tx.subtotal));
  if (tx.itemDiscountsTotal > 0) {
    drawRow('Diskon Item', `-${formatRupiah(tx.itemDiscountsTotal)}`);
  }
  if (tx.orderDiscountAmount > 0) {
    drawRow('Diskon Total', `-${formatRupiah(tx.orderDiscountAmount)}`);
  }
  if (tx.taxEnabled && tx.taxAmount > 0) {
    drawRow(`PPN ${tx.taxRate}%`, formatRupiah(tx.taxAmount));
  }
  y += 3;
  drawRow('TOTAL', formatRupiah(tx.total), { bold: true, sizeDelta: 4 });
  y += 2;
  drawRow(`Bayar (${tx.paymentMethod.toUpperCase()})`, formatRupiah(tx.amountPaid));
  if (tx.paymentMethod === 'kasbon') {
    const sisa = Math.max(0, tx.total - tx.amountPaid);
    drawRow('Sisa Kasbon', formatRupiah(sisa), { bold: true, color: '#B91C1C' });
  } else {
    drawRow('Kembali', formatRupiah(tx.changeAmount));
  }

  y += 6;
  if (draw) drawDashedLine(ctx, xLeft, xRight, y);
  y += 12;

  // Footer
  if (settings.receiptFooter) {
    ctx.font = `400 ${spec.fontSize - 2}px ${monoFont}`;
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    for (const line of wrapTextByCanvasWidth(ctx, settings.receiptFooter, contentWidth)) {
      if (draw) ctx.fillText(line, xCenter, y + spec.fontSize - 2);
      y += spec.lineHeight - 4;
    }
  }

  y += spec.padding;
  return Math.ceil(y);
}

function drawA4Pass(
  ctx: CanvasRenderingContext2D,
  tx: Transaction,
  settings: StoreSettings,
  spec: ReceiptPaperSpec,
  logoImg: HTMLImageElement | null,
  draw: boolean,
): number {
  const sansFont = "'DM Sans', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
  const monoFont = "'JetBrains Mono', ui-monospace, 'Courier New', monospace";
  const xLeft = spec.padding;
  const xRight = spec.width - spec.padding;
  const contentWidth = spec.width - spec.padding * 2;
  let y = spec.padding;

  // Header left (logo + store info)
  const logoSize = logoImg ? 54 : 0;
  const leftTextX = logoImg ? xLeft + logoSize + 14 : xLeft;
  const leftMaxW = contentWidth * 0.56 - (logoImg ? logoSize + 14 : 0);

  if (logoImg && draw) {
    ctx.drawImage(logoImg, xLeft, y, logoSize, logoSize);
  }

  let yL = y;
  ctx.font = `700 22px ${sansFont}`;
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'left';
  for (const line of wrapTextByCanvasWidth(ctx, settings.storeName || 'Retail Master', leftMaxW)) {
    if (draw) ctx.fillText(line, leftTextX, yL + 20);
    yL += 26;
  }
  ctx.font = `400 12px ${sansFont}`;
  ctx.fillStyle = '#475569';
  if (settings.storeAddress) {
    for (const line of wrapTextByCanvasWidth(ctx, settings.storeAddress, leftMaxW)) {
      if (draw) ctx.fillText(line, leftTextX, yL + 12);
      yL += 17;
    }
  }
  if (settings.storePhone) {
    if (draw) ctx.fillText(`Telp/WA: ${settings.storePhone}`, leftTextX, yL + 12);
    yL += 17;
  }

  // Header right (invoice label)
  let yR = y;
  ctx.textAlign = 'right';
  ctx.font = `700 18px ${sansFont}`;
  ctx.fillStyle = '#0F172A';
  if (draw) ctx.fillText('FAKTUR PENJUALAN', xRight, yR + 18);
  yR += 26;
  ctx.font = `600 13px ${monoFont}`;
  ctx.fillStyle = '#334155';
  if (draw) ctx.fillText(tx.invoiceNo, xRight, yR + 12);
  yR += 19;
  ctx.font = `400 12px ${sansFont}`;
  ctx.fillStyle = '#64748B';
  if (draw) ctx.fillText(formatDateTime(tx.createdAt), xRight, yR + 12);
  yR += 18;

  y = Math.max(yL, yR, y + logoSize) + 14;
  if (draw) {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(xLeft, y, contentWidth, 2);
  }
  y += 20;

  // Customer & Cashier meta
  ctx.textAlign = 'left';
  ctx.font = `500 11px ${sansFont}`;
  ctx.fillStyle = '#64748B';
  if (draw) ctx.fillText('Pelanggan', xLeft, y + 10);
  ctx.font = `600 13px ${sansFont}`;
  ctx.fillStyle = '#0F172A';
  if (draw) ctx.fillText(tx.customerName || 'Pelanggan Umum', xLeft, y + 28);

  ctx.textAlign = 'right';
  ctx.font = `500 11px ${sansFont}`;
  ctx.fillStyle = '#64748B';
  if (draw) ctx.fillText('Petugas / Kasir', xRight, y + 10);
  ctx.font = `600 13px ${sansFont}`;
  ctx.fillStyle = '#0F172A';
  if (draw) ctx.fillText(tx.userName, xRight, y + 28);

  y += 48;

  // Table header
  const colName = xLeft;
  const colQty = xLeft + contentWidth * 0.50;
  const colPrice = xLeft + contentWidth * 0.67;
  const colDisc = xLeft + contentWidth * 0.82;
  const colSub = xRight;

  if (draw) {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(xLeft, y, contentWidth, 1);
    ctx.fillRect(xLeft, y + 32, contentWidth, 1);
  }
  ctx.font = `600 12px ${sansFont}`;
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'left';
  if (draw) ctx.fillText('Nama Barang', colName, y + 21);
  ctx.textAlign = 'right';
  if (draw) {
    ctx.fillText('Qty', colQty, y + 21);
    ctx.fillText('Harga', colPrice, y + 21);
    ctx.fillText('Diskon', colDisc, y + 21);
    ctx.fillText('Subtotal', colSub, y + 21);
  }
  y += 38;

  // Table rows
  for (const item of tx.items) {
    const label = item.isWholesaleApplied ? `${item.name} (Grosir)` : item.name;
    ctx.font = `500 12px ${sansFont}`;
    const wrapped = wrapTextByCanvasWidth(ctx, label, contentWidth * 0.42);
    const rowHeight = Math.max(26, wrapped.length * 17 + 10);

    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'left';
    wrapped.forEach((ln, idx) => {
      if (draw) ctx.fillText(ln, colName, y + 16 + idx * 17);
    });

    ctx.font = `400 12px ${monoFont}`;
    ctx.fillStyle = '#1E293B';
    ctx.textAlign = 'right';
    if (draw) {
      ctx.fillText(`${item.qty} ${item.unit}`, colQty, y + 16);
      ctx.fillText(formatRupiah(item.unitPrice), colPrice, y + 16);
      ctx.fillText(item.itemDiscount > 0 ? `-${formatRupiah(item.itemDiscount)}` : '-', colDisc, y + 16);
      ctx.font = `600 12px ${monoFont}`;
      ctx.fillText(formatRupiah(item.subtotal), colSub, y + 16);
    }

    y += rowHeight;
    if (draw) {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(xLeft, y, contentWidth, 1);
    }
    y += 4;
  }

  y += 18;

  // Right totals block
  const totX = xRight - 280;
  const drawTot = (label: string, val: string, opts?: { bold?: boolean; color?: string; dividerTop?: boolean }) => {
    if (opts?.dividerTop && draw) {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(totX, y, xRight - totX, 1.5);
      y += 8;
    }
    ctx.font = `${opts?.bold ? 700 : 400} ${opts?.bold ? 15 : 12}px ${sansFont}`;
    ctx.fillStyle = opts?.color ?? (opts?.bold ? '#0F172A' : '#475569');
    ctx.textAlign = 'left';
    if (draw) ctx.fillText(label, totX, y + 15);
    ctx.font = `${opts?.bold ? 700 : 500} ${opts?.bold ? 15 : 12}px ${monoFont}`;
    ctx.fillStyle = opts?.color ?? '#0F172A';
    ctx.textAlign = 'right';
    if (draw) ctx.fillText(val, xRight, y + 15);
    y += opts?.bold ? 28 : 22;
  };

  drawTot('Subtotal', formatRupiah(tx.subtotal));
  if (tx.itemDiscountsTotal > 0) drawTot('Diskon Item', `-${formatRupiah(tx.itemDiscountsTotal)}`);
  if (tx.orderDiscountAmount > 0) drawTot('Diskon Total', `-${formatRupiah(tx.orderDiscountAmount)}`);
  if (tx.taxEnabled && tx.taxAmount > 0) drawTot(`PPN (${tx.taxRate}%)`, formatRupiah(tx.taxAmount));
  drawTot('Total', formatRupiah(tx.total), { bold: true, dividerTop: true });
  drawTot('Metode', tx.paymentMethod.toUpperCase());
  drawTot('Dibayar', formatRupiah(tx.amountPaid));
  if (tx.paymentMethod === 'kasbon') {
    drawTot('Sisa Kasbon', formatRupiah(Math.max(0, tx.total - tx.amountPaid)), {
      bold: true,
      color: '#B91C1C',
    });
  } else {
    drawTot('Kembali', formatRupiah(tx.changeAmount));
  }

  y += 28;
  if (draw) {
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(xLeft, y, contentWidth, 1);
  }
  y += 24;

  // Signatures
  ctx.textAlign = 'center';
  ctx.font = `400 12px ${sansFont}`;
  ctx.fillStyle = '#64748B';
  if (draw) {
    ctx.fillText('Penerima,', xLeft + contentWidth * 0.25, y + 12);
    ctx.fillText('Hormat Kami,', xLeft + contentWidth * 0.75, y + 12);
  }
  y += 66;
  ctx.font = `600 12px ${sansFont}`;
  ctx.fillStyle = '#0F172A';
  if (draw) {
    ctx.fillText(`(${tx.customerName || '________________'})`, xLeft + contentWidth * 0.25, y);
    ctx.fillText(`(${tx.userName})`, xLeft + contentWidth * 0.75, y);
  }
  y += 28;

  if (settings.receiptFooter) {
    ctx.font = `400 11px ${sansFont}`;
    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'center';
    for (const line of wrapTextByCanvasWidth(ctx, settings.receiptFooter, contentWidth)) {
      if (draw) ctx.fillText(line, spec.width / 2, y + 11);
      y += 16;
    }
  }

  y += spec.padding;
  return Math.ceil(y);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
  const binary = atob(parts[1] || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function renderReceiptToJpg(
  tx: Transaction,
  settings: StoreSettings,
  paper: PrintPaperSize,
  quality = 0.92,
): Promise<RenderedReceiptJpg> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => window.setTimeout(resolve, 400)),
      ]);
    } catch {
      // fallback to system fonts
    }
  }

  const spec = getReceiptPaperSpec(paper);
  const logoImg = settings.customLogoDataUrl ? await loadImageSafe(settings.customLogoDataUrl) : null;

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = spec.width;
  measureCanvas.height = 100;
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) {
    throw new Error('Browser tidak mendukung pembuatan gambar struk JPG.');
  }

  const totalHeight = spec.isA4
    ? drawA4Pass(measureCtx, tx, settings, spec, logoImg, false)
    : drawThermalPass(measureCtx, tx, settings, spec, logoImg, false);

  const clampedHeight = Math.max(200, Math.min(totalHeight, 4000));
  const canvas = document.createElement('canvas');
  canvas.width = spec.width * spec.scale;
  canvas.height = clampedHeight * spec.scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Gagal menginisialisasi kanvas gambar struk JPG.');
  }

  ctx.scale(spec.scale, spec.scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, spec.width, clampedHeight);

  if (spec.isA4) {
    drawA4Pass(ctx, tx, settings, spec, logoImg, true);
  } else {
    drawThermalPass(ctx, tx, settings, spec, logoImg, true);
  }

  const filename = buildReceiptJpgFilename(tx.invoiceNo);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const blob = await new Promise<Blob>((resolve) => {
    canvas.toBlob(
      (b) => {
        resolve(b ?? dataUrlToBlob(dataUrl));
      },
      'image/jpeg',
      quality,
    );
  });

  return {
    blob,
    dataUrl,
    filename,
    width: canvas.width,
    height: canvas.height,
    sizeBytes: blob.size,
  };
}

export function downloadReceiptJpg(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function canNativeShareJpgFile(file: File): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
  };
  if (typeof nav.share !== 'function') return false;
  if (typeof nav.canShare === 'function') {
    try {
      return nav.canShare({ files: [file] });
    } catch {
      return false;
    }
  }
  return false;
}
