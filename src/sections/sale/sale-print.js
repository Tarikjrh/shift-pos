import { hardware } from 'src/hardware';
import { brandingFileUrl, fetchSaleReceipt } from 'src/api';

import { translatorForReceipt } from 'src/sections/pos/receipt-i18n';
import { buildReceiptHtml, buildRefundReceiptHtml } from 'src/sections/pos/receipt-html';

// ----------------------------------------------------------------------

async function receiptAndSettings(saleId) {
  const [receipt, settings] = await Promise.all([fetchSaleReceipt(saleId), hardware.getSettings()]);
  // in the client's language, else the business's receipt language
  const language = await translatorForReceipt(receipt);
  return {
    receipt,
    options: {
      logoUrl: brandingFileUrl(receipt.business?.logo_path),
      width: settings.paperWidth,
      ...language,
    },
  };
}

/** Reprints a sale's receipt, marked COPY (with its refunds, or VOIDED). */
export async function printSaleCopy(saleId) {
  const { receipt, options } = await receiptAndSettings(saleId);
  return hardware.printReceipt(buildReceiptHtml(receipt, { ...options, copy: true }));
}

/** Prints the slip of one refund of a sale. */
export async function printRefundSlip(saleId, refundId) {
  const { receipt, options } = await receiptAndSettings(saleId);
  return hardware.printReceipt(buildRefundReceiptHtml(receipt, refundId, options));
}
