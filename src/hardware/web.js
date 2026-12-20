import { createWedgeDetector } from './scanner';

// ----------------------------------------------------------------------

/** Prints HTML through the browser's print dialog, from a hidden frame. */
function printHtml(html) {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, {
      position: 'fixed',
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      border: 0,
    });
    document.body.appendChild(frame);

    const doc = frame.contentDocument;
    doc.open();
    doc.write(html);
    doc.close();

    const done = () => {
      setTimeout(() => frame.remove(), 500);
      resolve({ ok: true, dialog: true });
    };

    // wait for images (logo) before printing
    const images = Array.from(doc.images);
    Promise.all(
      images.map(
        (img) =>
          img.complete ||
          new Promise((r) => {
            img.onload = r;
            img.onerror = r;
          })
      )
    ).then(() => {
      frame.contentWindow.focus();
      frame.contentWindow.print();
      done();
    });
  });
}

/** The browser: print dialog, no cash drawer, keyboard-wedge scanners. */
export const webAdapter = {
  name: 'web',
  capabilities: { silentPrint: false, cashDrawer: false, serialScanner: false },

  printReceipt: (html) => printHtml(html),

  openDrawer: async () => ({ ok: false, reason: 'A cash drawer needs the desktop app.' }),

  listPrinters: async () => [],

  onScan(callback) {
    const detector = createWedgeDetector({ onScan: callback });
    window.addEventListener('keydown', detector.handleKey, true);
    return () => window.removeEventListener('keydown', detector.handleKey, true);
  },
};
