import type { CartItem, DiscountType, PaymentMethod, Product, TierPrice } from '../types';

export interface ResolvedPrice {
  unitPrice: number;
  isWholesale: boolean;
  matchedTier?: TierPrice;
}

/**
 * Determine the active unit price for a product based on quantity and tiered wholesale pricing.
 */
export function resolveTierPrice(
  baseSellPrice: number,
  tiers: TierPrice[],
  qty: number,
): ResolvedPrice {
  if (!tiers || tiers.length === 0 || qty <= 0) {
    return { unitPrice: baseSellPrice, isWholesale: false };
  }
  const eligible = [...tiers]
    .filter((t) => t.minQty > 0 && qty >= t.minQty && t.price >= 0)
    .sort((a, b) => b.minQty - a.minQty);

  if (eligible.length > 0) {
    return {
      unitPrice: eligible[0].price,
      isWholesale: true,
      matchedTier: eligible[0],
    };
  }
  return { unitPrice: baseSellPrice, isWholesale: false };
}

export function createCartItem(product: Product, qty = 1): CartItem {
  const resolved = resolveTierPrice(product.sellPrice, product.tiers || [], qty);
  return {
    productId: product.id,
    barcode: product.barcode,
    name: product.name,
    unit: product.unit,
    qty,
    baseSellPrice: product.sellPrice,
    costPrice: product.costPrice,
    appliedUnitPrice: resolved.unitPrice,
    isWholesaleApplied: resolved.isWholesale,
    discountType: 'nominal',
    discountValue: 0,
    tiers: product.tiers || [],
  };
}

export function updateCartItemQty(item: CartItem, newQty: number): CartItem {
  const safeQty = Math.max(0, newQty);
  const resolved = resolveTierPrice(item.baseSellPrice, item.tiers, safeQty);
  return {
    ...item,
    qty: safeQty,
    appliedUnitPrice: resolved.unitPrice,
    isWholesaleApplied: resolved.isWholesale,
  };
}

export function calculateItemDiscount(item: CartItem): number {
  const lineGross = item.appliedUnitPrice * item.qty;
  if (item.discountValue <= 0 || lineGross <= 0) return 0;
  if (item.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, item.discountValue));
    return Math.round((lineGross * pct) / 100);
  }
  return Math.min(lineGross, Math.round(item.discountValue));
}

export function calculateItemNetSubtotal(item: CartItem): number {
  const lineGross = item.appliedUnitPrice * item.qty;
  return Math.max(0, lineGross - calculateItemDiscount(item));
}

export interface CartTotals {
  grossSubtotal: number;
  itemDiscountsTotal: number;
  subtotalAfterItemDiscounts: number;
  orderDiscountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  grandTotal: number;
  totalCogs: number;
  estimatedGrossProfit: number;
  itemCount: number;
}

export function calculateCartTotals(
  items: CartItem[],
  orderDiscountType: DiscountType,
  orderDiscountValue: number,
  taxEnabled: boolean,
  taxRate: number,
): CartTotals {
  let grossSubtotal = 0;
  let itemDiscountsTotal = 0;
  let totalCogs = 0;
  let itemCount = 0;

  for (const item of items) {
    const gross = item.appliedUnitPrice * item.qty;
    const disc = calculateItemDiscount(item);
    grossSubtotal += gross;
    itemDiscountsTotal += disc;
    totalCogs += item.costPrice * item.qty;
    itemCount += item.qty;
  }

  const subtotalAfterItemDiscounts = Math.max(0, grossSubtotal - itemDiscountsTotal);

  let orderDiscountAmount = 0;
  if (orderDiscountValue > 0 && subtotalAfterItemDiscounts > 0) {
    if (orderDiscountType === 'percent') {
      const pct = Math.min(100, Math.max(0, orderDiscountValue));
      orderDiscountAmount = Math.round((subtotalAfterItemDiscounts * pct) / 100);
    } else {
      orderDiscountAmount = Math.min(subtotalAfterItemDiscounts, Math.round(orderDiscountValue));
    }
  }

  const taxableAmount = Math.max(0, subtotalAfterItemDiscounts - orderDiscountAmount);
  const safeTaxRate = taxEnabled ? Math.max(0, taxRate) : 0;
  const taxAmount = taxEnabled ? Math.round((taxableAmount * safeTaxRate) / 100) : 0;
  const grandTotal = taxableAmount + taxAmount;
  const estimatedGrossProfit = taxableAmount - totalCogs;

  return {
    grossSubtotal,
    itemDiscountsTotal,
    subtotalAfterItemDiscounts,
    orderDiscountAmount,
    taxableAmount,
    taxAmount,
    grandTotal,
    totalCogs,
    estimatedGrossProfit,
    itemCount,
  };
}

export interface PaymentValidation {
  valid: boolean;
  changeAmount: number;
  error?: string;
}

export function validateCheckoutPayment(
  grandTotal: number,
  paymentMethod: PaymentMethod,
  amountPaid: number,
  customerId?: string,
  itemCount = 0,
): PaymentValidation {
  if (itemCount <= 0) {
    return { valid: false, changeAmount: 0, error: 'Keranjang belanja masih kosong.' };
  }
  if (paymentMethod === 'kasbon') {
    if (!customerId) {
      return { valid: false, changeAmount: 0, error: 'Pilih pelanggan terlebih dahulu untuk transaksi Kasbon/Piutang.' };
    }
    const downPayment = Math.max(0, amountPaid);
    if (downPayment >= grandTotal) {
      return { valid: true, changeAmount: downPayment - grandTotal };
    }
    return { valid: true, changeAmount: 0 };
  }
  if (paymentMethod === 'tunai') {
    if (amountPaid < grandTotal) {
      return { valid: false, changeAmount: 0, error: 'Uang yang dibayarkan kurang dari total belanja.' };
    }
    return { valid: true, changeAmount: amountPaid - grandTotal };
  }
  // QRIS, debit, transfer assumed exact total
  return { valid: true, changeAmount: 0 };
}
