import { webAdapter } from './web';

// ----------------------------------------------------------------------

/**
 * The desktop app (electron/preload.cjs exposes `window.shiftpos`):
 *   printReceipt(html, { printer }) -> Promise<{ ok, reason? }>   silent / ESC-POS, see settings
 *   openDrawer() -> Promise<{ ok, reason? }>
 *   listPrinters() -> Promise<[{ name, displayName, isDefault }]>
 *   onScan(callback) -> unsubscribe                                 (serial scanners)
 *   getSettings() / saveSettings(settings) -> { ok, settings | errors }
 *   listSerialPorts() -> [{ path, manufacturer }], scannerStatus() -> { state, path, message }
 *   appInfo() -> { version, platform, packaged, electron, updates }
 * Keyboard-wedge scanners still type into the window, so they are listened to as well.
 */
export function createElectronAdapter(bridge) {
  return {
    name: 'electron',
    capabilities: { desktop: true, silentPrint: true, cashDrawer: true, serialScanner: true },

    async printReceipt(html, options) {
      const result = await bridge.printReceipt(html, options);
      if (!result?.ok) throw new Error(result?.reason || 'The receipt could not be printed.');
      return result;
    },

    // never throws: the till opens the drawer after each sale and carries on either way
    openDrawer: () => bridge.openDrawer().catch((error) => ({ ok: false, reason: error.message })),

    listPrinters: () => bridge.listPrinters(),

    getSettings: () => bridge.getSettings(),

    saveSettings: (settings) => bridge.saveSettings(settings),

    listSerialPorts: () => bridge.listSerialPorts(),

    scannerStatus: () => bridge.scannerStatus(),

    appInfo: () => bridge.appInfo(),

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
