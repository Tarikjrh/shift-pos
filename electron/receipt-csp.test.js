import { it, expect, describe } from 'vitest';

import { RECEIPT_CSP, withReceiptCsp } from './receipt-csp.js';

describe('receipt CSP', () => {
  it('goes first in the head, keeping the doctype first', () => {
    const html = '<!doctype html><html><head><style>p{}</style></head><body>x</body></html>';
    expect(withReceiptCsp(html)).toBe(
      `<!doctype html><html><head>${RECEIPT_CSP}<style>p{}</style></head><body>x</body></html>`
    );
  });

  it('after the doctype when there is no head, else first', () => {
    expect(withReceiptCsp('<!DOCTYPE html><p>x</p>')).toBe(`<!DOCTYPE html>${RECEIPT_CSP}<p>x</p>`);
    expect(withReceiptCsp('<p>x</p>')).toBe(`${RECEIPT_CSP}<p>x</p>`);
  });

  it('allows no scripts', () => {
    expect(RECEIPT_CSP).toContain("default-src 'none'");
    expect(RECEIPT_CSP).not.toContain('script-src');
  });
});
