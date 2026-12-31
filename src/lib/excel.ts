import * as XLSX from 'xlsx';
import type { CashEntry, Product, RestockRecord, TierPrice, Transaction } from '../types';
import { formatDateTime } from './format';

export type ParsedExcelProduct = Omit<Product, 'id' | 'createdAt' | 'updatedAt'>;

const CATEGORY_LABEL: Record<string, string> = {
  penjualan_tunai: 'Penjualan Tunai',
  penjualan_nontunai: 'Penjualan Non-Tunai',
  pelunasan_kasbon: 'Pelunasan Kasbon',
  kas_masuk_manual: 'Kas Masuk Manual',
  kulakan: 'Kulakan / Pembelian',
  operasional: 'Biaya Operasional',
  prive: 'Prive / Tarik Pemilik',
  kas_keluar_manual: 'Kas Keluar Manual',
};

function parseTiersString(raw: unknown): TierPrice[] {
  const text = String(raw ?? '').trim();
  if (!text) return [];
  const tiers: TierPrice[] = [];
  for (const part of text.split(/[|;,]+/)) {
    const [minStr, priceStr] = part.split(':').map((s) => s.trim());
    const minQty = Number(minStr);
    const price = Number(priceStr);
    if (Number.isFinite(minQty) && minQty >= 2 && Number.isFinite(price) && price > 0) {
      tiers.push({ minQty: Math.floor(minQty), price: Math.round(price) });
    }
  }
  return tiers.sort((a, b) => a.minQty - b.minQty);
}

function formatTiersString(tiers: TierPrice[]): string {
  return (tiers || []).map((t) => `${t.minQty}:${t.price}`).join('|');
}

function parseNumberCell(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const cleaned = String(raw ?? '')
    .replace(/rp/gi, '')
    .replace(/\s/g, '')
    .replace(/\./g, '')
    .replace(/,/g, '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function pickCell(row: Record<string, unknown>, candidates: string[]): unknown {
  const normalizedMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    normalizedMap.set(normalizeHeader(k), v);
  }
  for (const c of candidates) {
    const norm = normalizeHeader(c);
    if (normalizedMap.has(norm)) return normalizedMap.get(norm);
  }
  return undefined;
}

function autoFitColumns(ws: XLSX.WorkSheet, rows: Array<Record<string, unknown>>): void {
  if (rows.length === 0) return;
  const keys = Object.keys(rows[0]);
  ws['!cols'] = keys.map((k) => {
    let maxLen = k.length;
    for (const r of rows) {
      const len = String(r[k] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(48, Math.max(10, maxLen + 3)) };
  });
}

// ---------- PRODUCTS ----------

export function buildProductsWorkbook(products: Product[]): XLSX.WorkBook {
  const rows = products.map((p) => ({
    Barcode: p.barcode,
    'Nama Produk': p.name,
    Kategori: p.category,
    Satuan: p.unit,
    'Harga Awal': p.costPrice,
    'Harga Jual': p.sellPrice,
    Stok: p.stock,
    'Stok Min': p.minStock,
    Kadaluarsa: p.expiryDate ?? '',
    'Harga Grosir (min:harga)': formatTiersString(p.tiers),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  autoFitColumns(ws, rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Produk');
  return wb;
}

export function exportProductsToExcel(products: Product[], filename?: string): void {
  const wb = buildProductsWorkbook(products);
  const name = filename ?? `retail-master-produk-${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, name);
}

export function exportProductsTemplateExcel(): void {
  const sampleRows = [
    {
      Barcode: '8991001001001',
      'Nama Produk': 'Contoh Air Mineral 600ml',
      Kategori: 'Minuman',
      Satuan: 'Botol',
      'Harga Awal': 2500,
      'Harga Jual': 3500,
      Stok: 48,
      'Stok Min': 12,
      Kadaluarsa: '2027-06-30',
      'Harga Grosir (min:harga)': '12:3000|24:2800',
    },
    {
      Barcode: '8991001001002',
      'Nama Produk': 'Contoh Mi Instan Goreng',
      Kategori: 'Makanan Instan',
      Satuan: 'Pcs',
      'Harga Awal': 2800,
      'Harga Jual': 3500,
      Stok: 100,
      'Stok Min': 20,
      Kadaluarsa: '',
      'Harga Grosir (min:harga)': '40:3100',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  autoFitColumns(ws, sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Produk');
  XLSX.writeFile(wb, 'template-impor-produk-retail-master.xlsx');
}

export function parseProductsExcelBuffer(buffer: ArrayBuffer): ParsedExcelProduct[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];
  const ws = wb.Sheets[firstSheetName];
  const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });

  const results: ParsedExcelProduct[] = [];
  for (const row of jsonRows) {
    const rawName = String(
      pickCell(row, ['Nama Produk', 'Nama Barang', 'Nama', 'Name', 'Product']) ?? '',
    ).trim();
    if (!rawName) continue;

    const rawBarcode = String(
      pickCell(row, ['Barcode', 'Kode Barcode', 'Kode', 'SKU', 'Code']) ?? '',
    ).trim();
    const barcode = rawBarcode || `SKU-${Date.now().toString().slice(-5)}-${results.length + 1}`;
    const category =
      String(pickCell(row, ['Kategori', 'Category', 'Grup']) ?? 'Umum').trim() || 'Umum';
    const unit = String(pickCell(row, ['Satuan', 'Unit']) ?? 'Pcs').trim() || 'Pcs';
    const costPrice = Math.max(
      0,
      Math.round(parseNumberCell(pickCell(row, ['Harga Awal', 'Harga Beli', 'Modal', 'CostPrice', 'Cost', 'HPP']), 0)),
    );
    const sellPrice = Math.max(
      0,
      Math.round(parseNumberCell(pickCell(row, ['Harga Jual', 'Harga', 'SellPrice', 'Price']), costPrice)),
    );
    const stock = Math.max(
      0,
      Math.floor(parseNumberCell(pickCell(row, ['Stok', 'Stock', 'Qty']), 0)),
    );
    const minStock = Math.max(
      0,
      Math.floor(parseNumberCell(pickCell(row, ['Stok Min', 'Stok Minimum', 'MinStock', 'Min']), 5)),
    );

    const rawExpiry = pickCell(row, ['Kadaluarsa', 'Expiry', 'ExpiryDate', 'ED', 'Exp']);
    let expiryDate: string | undefined;
    if (typeof rawExpiry === 'number' && rawExpiry > 20000) {
      // Excel serial date
      const parsedDate = XLSX.SSF.parse_date_code(rawExpiry);
      if (parsedDate) {
        expiryDate = `${String(parsedDate.y).padStart(4, '0')}-${String(parsedDate.m).padStart(2, '0')}-${String(parsedDate.d).padStart(2, '0')}`;
      }
    } else if (rawExpiry) {
      const str = String(rawExpiry).trim();
      if (str) expiryDate = str;
    }

    const tiers = parseTiersString(
      pickCell(row, ['Harga Grosir (min:harga)', 'Harga Grosir', 'Grosir', 'Tiers', 'Wholesale']),
    );

    results.push({
      barcode,
      name: rawName,
      category,
      unit,
      costPrice,
      sellPrice,
      stock,
      minStock,
      expiryDate,
      tiers,
    });
  }
  return results;
}

// ---------- FINANCE / RECAP EXPORTS ----------

export function buildCashLedgerWorkbook(entries: CashEntry[]): XLSX.WorkBook {
  const rows = entries.map((e) => ({
    Waktu: formatDateTime(e.createdAt),
    Tipe: e.type === 'in' ? 'MASUK' : 'KELUAR',
    Kategori: CATEGORY_LABEL[e.category] ?? e.category,
    'Sumber Dana': e.fundSource === 'kas_laci' ? 'Kas Laci' : 'Bank / QRIS',
    Nominal: e.type === 'in' ? e.amount : -e.amount,
    Keterangan: e.description,
    Petugas: e.userName,
    Referensi: e.referenceId ?? '',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  autoFitColumns(ws, rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Buku Kas');
  return wb;
}

export function exportCashLedgerToExcel(entries: CashEntry[], periodKey: string): void {
  const wb = buildCashLedgerWorkbook(entries);
  XLSX.writeFile(wb, `retail-master-buku-kas-${periodKey}.xlsx`);
}

export function buildSalesRecapWorkbook(transactions: Transaction[]): XLSX.WorkBook {
  const summaryRows = transactions.map((t) => ({
    Waktu: formatDateTime(t.createdAt),
    'No. Struk': t.invoiceNo,
    Pelanggan: t.customerName || 'Umum',
    Kasir: t.userName,
    Metode: t.paymentMethod.toUpperCase(),
    'Total Unit': t.items.reduce((s, i) => s + i.qty, 0),
    Subtotal: t.subtotal,
    'Diskon Total': t.itemDiscountsTotal + t.orderDiscountAmount,
    PPN: t.taxAmount,
    'Total Akhir': t.total,
    HPP: t.totalCogs,
    'Laba Kotor': t.total - t.taxAmount - t.totalCogs,
  }));

  const detailRows: Array<Record<string, unknown>> = [];
  for (const t of transactions) {
    for (const item of t.items) {
      detailRows.push({
        Waktu: formatDateTime(t.createdAt),
        'No. Struk': t.invoiceNo,
        'Kode Barang': item.barcode,
        'Nama Barang': item.name,
        Qty: item.qty,
        Satuan: item.unit,
        'Harga Jual': item.unitPrice,
        Diskon: item.itemDiscount,
        Subtotal: item.subtotal,
        Grosir: item.isWholesaleApplied ? 'Ya' : 'Tidak',
      });
    }
  }

  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  autoFitColumns(wsSummary, summaryRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Penjualan');

  if (detailRows.length > 0) {
    const wsDetail = XLSX.utils.json_to_sheet(detailRows);
    autoFitColumns(wsDetail, detailRows);
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Detail Item');
  }
  return wb;
}

export function exportSalesRecapToExcel(transactions: Transaction[], periodKey: string): void {
  const wb = buildSalesRecapWorkbook(transactions);
  XLSX.writeFile(wb, `retail-master-penjualan-${periodKey}.xlsx`);
}

export function buildPurchaseRecapWorkbook(records: RestockRecord[]): XLSX.WorkBook {
  const rows = records.map((r) => ({
    Waktu: formatDateTime(r.createdAt),
    'No. Nota': r.invoiceRef,
    Supplier: r.supplierName,
    Barang: r.productName,
    Qty: r.qty,
    'Harga Beli': r.unitCost,
    Total: r.totalCost,
    'Sumber Dana': r.fundSource === 'kas_laci' ? 'Kas Laci' : 'Bank / Transfer',
    'Metode HPP': r.costMethod === 'average' ? 'Rata-Rata' : 'Terbaru',
    Petugas: r.userName,
    Catatan: r.notes ?? '',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  autoFitColumns(ws, rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Pembelian');
  return wb;
}

export function exportPurchaseRecapToExcel(records: RestockRecord[], periodKey: string): void {
  const wb = buildPurchaseRecapWorkbook(records);
  XLSX.writeFile(wb, `retail-master-pembelian-${periodKey}.xlsx`);
}
