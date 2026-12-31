import type { Product, PurchaseCartItem } from '../types';

export interface PurchaseTotals {
  itemCount: number;
  subtotal: number;
  discountAmount: number;
  shippingCost: number;
  grandTotal: number;
}

export function createPurchaseCartItem(product: Product, qty = 1): PurchaseCartItem {
  return {
    productId: product.id,
    barcode: product.barcode,
    name: product.name,
    unit: product.unit,
    currentStock: product.stock,
    currentCostPrice: product.costPrice,
    sellPrice: product.sellPrice,
    qty: Math.max(1, Math.floor(qty)),
    unitCost: Math.max(0, Math.round(product.costPrice)),
  };
}

export function calculatePurchaseItemSubtotal(item: PurchaseCartItem): number {
  const safeQty = Number.isFinite(item.qty) ? Math.max(0, item.qty) : 0;
  const safeCost = Number.isFinite(item.unitCost) ? Math.max(0, item.unitCost) : 0;
  return Math.round(safeQty * safeCost);
}

export function calculatePurchaseTotals(
  items: PurchaseCartItem[],
  discountAmount = 0,
  shippingCost = 0,
): PurchaseTotals {
  const itemCount = items.reduce((sum, i) => sum + Math.max(0, i.qty), 0);
  const subtotal = items.reduce((sum, i) => sum + calculatePurchaseItemSubtotal(i), 0);
  const safeDiscount = Math.min(subtotal, Math.max(0, Math.round(discountAmount || 0)));
  const safeShipping = Math.max(0, Math.round(shippingCost || 0));
  const grandTotal = Math.max(0, subtotal - safeDiscount + safeShipping);
  return {
    itemCount,
    subtotal,
    discountAmount: safeDiscount,
    shippingCost: safeShipping,
    grandTotal,
  };
}

export function validatePurchaseCheckout(
  items: PurchaseCartItem[],
  supplierName: string,
): { valid: boolean; error?: string } {
  if (items.length === 0) {
    return { valid: false, error: 'Daftar pembelian masih kosong. Pilih barang terlebih dahulu.' };
  }
  const hasInvalidQty = items.some((i) => !Number.isFinite(i.qty) || i.qty <= 0);
  if (hasInvalidQty) {
    return { valid: false, error: 'Jumlah (qty) setiap barang pembelian harus lebih dari 0.' };
  }
  const hasInvalidCost = items.some((i) => !Number.isFinite(i.unitCost) || i.unitCost < 0);
  if (hasInvalidCost) {
    return { valid: false, error: 'Harga beli tidak boleh bernilai negatif.' };
  }
  if (!supplierName.trim()) {
    return { valid: false, error: 'Nama supplier wajib diisi untuk pencatatan pembelian.' };
  }
  return { valid: true };
}

export function generatePurchaseRef(date: Date = new Date()): string {
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `PB${yy}${mm}${dd}-${rand}`;
}
