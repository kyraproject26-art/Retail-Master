import type { Product, StockOpnameItem } from '../types';
import { escapeCsvCell } from './format';

export interface MarginResult {
  costPrice: number;
  sellPrice: number;
  marginAmount: number;
  marginPercent: number;
}

/**
 * Calculate Margin (Rp) and Margin (%) from Harga Awal (cost) and Harga Jual (sell).
 * Margin (%) uses markup-on-cost per user specification example:
 * Cost Rp 10.000, Sell Rp 12.500 -> Margin Rp 2.500 / 25%
 */
export function calculateMarginFromPrices(costPrice: number, sellPrice: number): MarginResult {
  const safeCost = Number.isFinite(costPrice) ? Math.max(0, costPrice) : 0;
  const safeSell = Number.isFinite(sellPrice) ? Math.max(0, sellPrice) : 0;
  const marginAmount = safeSell - safeCost;
  const marginPercent = safeCost > 0 ? Math.round(((marginAmount / safeCost) * 100) * 100) / 100 : 0;
  return {
    costPrice: safeCost,
    sellPrice: safeSell,
    marginAmount,
    marginPercent,
  };
}

/**
 * Calculate Harga Jual and Margin (Rp) from Harga Awal and target Margin (%).
 */
export function calculatePriceFromMarginPercent(costPrice: number, marginPercent: number): MarginResult {
  const safeCost = Number.isFinite(costPrice) ? Math.max(0, costPrice) : 0;
  const safePct = Number.isFinite(marginPercent) ? marginPercent : 0;
  const marginAmount = Math.round((safeCost * safePct) / 100);
  const sellPrice = Math.max(0, safeCost + marginAmount);
  return {
    costPrice: safeCost,
    sellPrice,
    marginAmount: sellPrice - safeCost,
    marginPercent: Math.round(safePct * 100) / 100,
  };
}

/**
 * Calculate Harga Jual and Margin (%) from Harga Awal and target Margin (Rp).
 */
export function calculatePriceFromMarginAmount(costPrice: number, marginAmount: number): MarginResult {
  const safeCost = Number.isFinite(costPrice) ? Math.max(0, costPrice) : 0;
  const safeMargin = Number.isFinite(marginAmount) ? marginAmount : 0;
  const sellPrice = Math.max(0, Math.round(safeCost + safeMargin));
  const actualMargin = sellPrice - safeCost;
  const marginPercent = safeCost > 0 ? Math.round(((actualMargin / safeCost) * 100) * 100) / 100 : 0;
  return {
    costPrice: safeCost,
    sellPrice,
    marginAmount: actualMargin,
    marginPercent,
  };
}

/**
 * Calculate new product cost price after restock (latest or weighted average).
 */
export function calculateRestockCost(
  currentStock: number,
  currentCost: number,
  incomingQty: number,
  incomingCost: number,
  method: 'latest' | 'average',
): number {
  const safeIncomingQty = Math.max(0, incomingQty);
  if (method === 'latest' || currentStock <= 0) {
    return Math.round(Math.max(0, incomingCost));
  }
  const totalQty = currentStock + safeIncomingQty;
  if (totalQty <= 0) return Math.round(Math.max(0, incomingCost));
  const weighted = ((currentStock * currentCost) + (safeIncomingQty * incomingCost)) / totalQty;
  return Math.round(weighted);
}

/**
 * Compute stock opname variance and cost impact.
 */
export function computeOpnameItem(product: Product, physicalStock: number): StockOpnameItem {
  const safePhysical = Math.max(0, Math.floor(physicalStock));
  const diffQty = safePhysical - product.stock;
  const diffValue = diffQty * product.costPrice;
  return {
    productId: product.id,
    barcode: product.barcode,
    productName: product.name,
    systemStock: product.stock,
    physicalStock: safePhysical,
    diffQty,
    costPrice: product.costPrice,
    diffValue,
  };
}

export type ExpiryStatus = 'none' | 'expired' | 'expiring_soon' | 'ok';

export function getExpiryStatus(expiryDate?: string, referenceDate: Date = new Date()): ExpiryStatus {
  if (!expiryDate) return 'none';
  const exp = new Date(`${expiryDate}T23:59:59`);
  if (Number.isNaN(exp.getTime())) return 'none';
  const diffMs = exp.getTime() - referenceDate.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);
  if (diffDays < 0) return 'expired';
  if (diffDays <= 30) return 'expiring_soon';
  return 'ok';
}

export function isLowStock(product: Product): boolean {
  return product.stock <= product.minStock;
}

export function exportProductsToCsv(products: Product[]): string {
  const header = [
    'barcode',
    'name',
    'category',
    'unit',
    'costPrice',
    'sellPrice',
    'stock',
    'minStock',
    'expiryDate',
    'tiers',
  ].join(',');

  const rows = products.map((p) => {
    const tiersText = (p.tiers || []).map((t) => `${t.minQty}:${t.price}`).join('|');
    return [
      escapeCsvCell(p.barcode),
      escapeCsvCell(p.name),
      escapeCsvCell(p.category),
      escapeCsvCell(p.unit),
      p.costPrice,
      p.sellPrice,
      p.stock,
      p.minStock,
      escapeCsvCell(p.expiryDate ?? ''),
      escapeCsvCell(tiersText),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === ';') {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export interface ParsedCsvProduct {
  barcode: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  sellPrice: number;
  stock: number;
  minStock: number;
  expiryDate?: string;
  tiers: { minQty: number; price: number }[];
}

export function parseProductsCsv(csvText: string): ParsedCsvProduct[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const parsed: ParsedCsvProduct[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const barcode = cols[0] || '';
    const name = cols[1] || '';
    if (!name) continue;
    const tiersRaw = cols[9] || '';
    const tiers = tiersRaw
      .split('|')
      .map((pair) => {
        const [mq, pr] = pair.split(':');
        const minQty = Number(mq);
        const price = Number(pr);
        if (Number.isFinite(minQty) && minQty > 0 && Number.isFinite(price) && price >= 0) {
          return { minQty, price };
        }
        return null;
      })
      .filter((x): x is { minQty: number; price: number } => x !== null);

    parsed.push({
      barcode: barcode || `SKU-${Date.now()}-${i}`,
      name,
      category: cols[2] || 'Umum',
      unit: cols[3] || 'Pcs',
      costPrice: Math.max(0, Number(cols[4]) || 0),
      sellPrice: Math.max(0, Number(cols[5]) || 0),
      stock: Math.max(0, Math.floor(Number(cols[6]) || 0)),
      minStock: Math.max(0, Math.floor(Number(cols[7]) || 5)),
      expiryDate: cols[8] || undefined,
      tiers,
    });
  }
  return parsed;
}
