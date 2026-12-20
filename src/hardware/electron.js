import { webAdapter } from './web';

// ----------------------------------------------------------------------

/**
 * The desktop app (phase 6). Its preload script exposes `window.shiftpos`:
 *   printReceipt(html, { printer }) -> Promise<{ ok }>
 *   openDrawer() -> Promise<{ ok }>
 *   listPrinters() -> Promise<[{ name, isDefault }]>
 *   onScan(callback) -> unsubscribe            (serial scanners)
 * Keyboard-wedge scanners still type into the window, so they are listened to as well.
 */
export function createElectronAdapter(bridge) {
  return {
    name: 'electron',
    capabilities: { silentPrint: true, cashDrawer: true, serialScanner: true },

    printReceipt: (html, options) => bridge.printReceipt(html, options),

    openDrawer: () => bridge.openDrawer(),

    listPrinters: () => bridge.listPrinters(),

    onScan(callback) {
      const offWedge = webAdapter.onScan(callback);
      const offSerial = bridge.onScan?.(callback);
      return () => {
        offWedge();
        offSerial?.();
      };
    },
  };
}
