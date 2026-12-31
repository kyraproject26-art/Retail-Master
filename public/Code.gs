/**
 * Retail Master — Google Apps Script Backend (Code.gs)
 * Database gratis berbasis Google Sheets dengan validasi API Secret Token.
 *
 * Cara Pasang:
 * 1. Buat Google Spreadsheet baru di Google Drive.
 * 2. Buka Extensions > Apps Script, tempel seluruh kode ini ke Code.gs.
 * 3. Ganti nilai API_SECRET_TOKEN di bawah (atau simpan di Project Settings > Script Properties).
 * 4. Klik Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone.
 * 5. Salin Web App URL dan API Secret Token ke menu Pengaturan > Sinkronisasi Cloud di Retail Master.
 */
const DEFAULT_API_TOKEN = 'GANTI_DENGAN_TOKEN_RAHASIA_MIN_24_KARAKTER';

const SHEET_HEADERS = {
  Transactions: [
    'id', 'invoiceNo', 'createdAt', 'userId', 'userName', 'userRole',
    'customerName', 'subtotal', 'discountTotal', 'taxAmount', 'total',
    'totalCogs', 'paymentMethod', 'amountPaid', 'changeAmount', 'itemsJson', 'updatedAt'
  ],
  CashEntries: [
    'id', 'createdAt', 'type', 'category', 'fundSource', 'amount',
    'description', 'referenceId', 'userId', 'userName', 'userRole', 'shiftId', 'updatedAt'
  ],
  Products: [
    'id', 'barcode', 'name', 'category', 'unit', 'costPrice', 'sellPrice',
    'stock', 'minStock', 'expiryDate', 'tiersJson', 'updatedAt'
  ],
  Customers: [
    'id', 'name', 'phone', 'address', 'debtBalance', 'updatedAt'
  ],
  Restocks: [
    'id', 'createdAt', 'invoiceRef', 'supplierName', 'productId', 'productName',
    'qty', 'unitCost', 'totalCost', 'costMethod', 'fundSource', 'userName', 'updatedAt'
  ],
  StockOpnames: [
    'id', 'createdAt', 'userName', 'notes', 'totalDiffValue', 'itemsJson', 'updatedAt'
  ],
  KasbonPayments: [
    'id', 'createdAt', 'customerId', 'customerName', 'amount',
    'paymentMethod', 'fundSource', 'userName', 'notes', 'updatedAt'
  ],
  Shifts: [
    'id', 'userId', 'userName', 'userRole', 'openedAt', 'closedAt',
    'openingCash', 'expectedClosingCash', 'actualClosingCash', 'cashDifference', 'status', 'updatedAt'
  ],
};

function getApiToken() {
  const props = PropertiesService.getScriptProperties();
  return props.getProperty('RETAIL_MASTER_TOKEN') || DEFAULT_API_TOKEN;
}

function ensureSheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    const headers = SHEET_HEADERS[name] || ['id', 'payloadJson', 'updatedAt'];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function validateToken(token) {
  const expected = getApiToken();
  if (!expected || expected === 'GANTI_DENGAN_TOKEN_RAHASIA_MIN_24_KARAKTER') {
    return false;
  }
  return token && token === expected;
}

function upsertRow(sheetName, id, rowArray) {
  const sheet = ensureSheet(sheetName);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues().map(r => String(r[0]));
    const existingIdx = ids.indexOf(String(id));
    if (existingIdx !== -1) {
      sheet.getRange(existingIdx + 2, 1, 1, rowArray.length).setValues([rowArray]);
      return 'updated';
    }
  }
  sheet.appendRow(rowArray);
  return 'inserted';
}

function doGet(e) {
  const token = (e && e.parameter && e.parameter.token) || '';
  if (!validateToken(token)) {
    return jsonResponse({ ok: false, error: 'Unauthorized: Token tidak valid atau belum dikonfigurasi.' });
  }
  Object.keys(SHEET_HEADERS).forEach(ensureSheet);
  return jsonResponse({
    ok: true,
    service: 'Retail Master Sync API',
    timestamp: new Date().toISOString(),
  });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!validateToken(body.token)) {
      return jsonResponse({ ok: false, error: 'Unauthorized: API Secret Token salah.' });
    }

    const items = Array.isArray(body.items) ? body.items : [];
    const now = new Date().toISOString();
    const syncedIds = [];
    const errors = [];

    items.forEach(function (entry) {
      try {
        const p = entry.payload || {};
        switch (entry.entityType) {
          case 'transaction':
            upsertRow('Transactions', p.id, [
              p.id, p.invoiceNo, p.createdAt, p.userId, p.userName, p.userRole,
              p.customerName || '', p.subtotal || 0,
              (p.itemDiscountsTotal || 0) + (p.orderDiscountAmount || 0),
              p.taxAmount || 0, p.total || 0, p.totalCogs || 0,
              p.paymentMethod, p.amountPaid || 0, p.changeAmount || 0,
              JSON.stringify(p.items || []), now
            ]);
            break;
          case 'cash_entry':
            upsertRow('CashEntries', p.id, [
              p.id, p.createdAt, p.type, p.category, p.fundSource, p.amount || 0,
              p.description || '', p.referenceId || '', p.userId, p.userName, p.userRole,
              p.shiftId || '', now
            ]);
            break;
          case 'product':
            upsertRow('Products', p.id, [
              p.id, p.barcode, p.name, p.category, p.unit, p.costPrice || 0,
              p.sellPrice || 0, p.stock || 0, p.minStock || 0, p.expiryDate || '',
              JSON.stringify(p.tiers || []), now
            ]);
            break;
          case 'customer':
            upsertRow('Customers', p.id, [
              p.id, p.name, p.phone || '', p.address || '', p.debtBalance || 0, now
            ]);
            break;
          case 'restock':
            upsertRow('Restocks', p.id, [
              p.id, p.createdAt, p.invoiceRef || '', p.supplierName || '',
              p.productId, p.productName, p.qty || 0, p.unitCost || 0, p.totalCost || 0,
              p.costMethod || 'latest', p.fundSource || 'kas_laci', p.userName || '', now
            ]);
            break;
          case 'opname':
            upsertRow('StockOpnames', p.id, [
              p.id, p.createdAt, p.userName || '', p.notes || '',
              p.totalDiffValue || 0, JSON.stringify(p.items || []), now
            ]);
            break;
          case 'kasbon_payment':
            upsertRow('KasbonPayments', p.id, [
              p.id, p.createdAt, p.customerId, p.customerName, p.amount || 0,
              p.paymentMethod, p.fundSource, p.userName || '', p.notes || '', now
            ]);
            break;
          case 'shift':
            upsertRow('Shifts', p.id, [
              p.id, p.userId, p.userName, p.userRole, p.openedAt, p.closedAt || '',
              p.openingCash || 0, p.expectedClosingCash || 0, p.actualClosingCash || 0,
              p.cashDifference || 0, p.status || 'open', now
            ]);
            break;
          default:
            break;
        }
        syncedIds.push(entry.id);
      } catch (itemErr) {
        errors.push({ id: entry.id, message: String(itemErr) });
      }
    });

    return jsonResponse({
      ok: true,
      syncedCount: syncedIds.length,
      syncedIds: syncedIds,
      errors: errors,
      serverTime: now,
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}
