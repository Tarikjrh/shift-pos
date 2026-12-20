import { webAdapter } from './web';
import { createElectronAdapter } from './electron';

// ----------------------------------------------------------------------

/**
 * Hardware, the same way in the browser and the desktop app (PLAN.md §11).
 * Feature code calls these and never checks which shell it runs in.
 *
 *   await hardware.printReceipt(html)   // print dialog (web) or silent print (desktop)
 *   await hardware.openDrawer()         // { ok: false, reason } in the browser
 *   const off = hardware.onScan((code) => …)
 *   hardware.capabilities.cashDrawer
 */
function pickAdapter() {
  if (typeof window !== 'undefined' && window.shiftpos)
    return createElectronAdapter(window.shiftpos);
  return webAdapter;
}

export const hardware = pickAdapter();

export { createWedgeDetector } from './scanner';
