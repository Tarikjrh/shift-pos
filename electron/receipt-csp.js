// ----------------------------------------------------------------------

// Receipts are plain HTML from our own templates: nothing in them may run scripts or load
// anything but images (the logo) and inline styles. (Our own executeJavaScript, which measures
// the page, isn't subject to the page's policy.)
export const RECEIPT_CSP =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; ' +
  "img-src data: blob: https:; style-src 'unsafe-inline'; font-src data:\">";

/** The receipt HTML with RECEIPT_CSP as the first thing in its <head> (keeps the doctype first). */
export function withReceiptCsp(html) {
  const text = String(html);
  const head = text.match(/<head[^>]*>/i);
  if (head) return text.replace(head[0], `${head[0]}${RECEIPT_CSP}`);
  const doctype = text.match(/^\s*<!doctype[^>]*>/i);
  if (doctype) return text.replace(doctype[0], `${doctype[0]}${RECEIPT_CSP}`);
  return RECEIPT_CSP + text;
}
