// ----------------------------------------------------------------------

/**
 * The only bridge between the app and the computer: window.shiftpos.
 * Shape expected by src/hardware/electron.js (and src/tenant for the device setup).
 * Sandboxed preload (contextIsolation on, no node in the page): keep it tiny.
 */

const { ipcRenderer, contextBridge } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

// synchronous: { value } or { error }
const sync = (channel, ...args) => {
  const result = ipcRenderer.sendSync(channel, ...args) ?? {};
  if (result.error) throw new Error(result.error);
  return result.value;
};

contextBridge.exposeInMainWorld('shiftpos', {
  // hardware
  printReceipt: (html, options) => invoke('hw:print', String(html), { ...options }),
  openDrawer: () => invoke('hw:drawer'),
  listPrinters: () => invoke('hw:printers'),
  onScan(callback) {
    const listener = (_event, code) => callback(code);
    ipcRenderer.on('hw:scan', listener);
    return () => ipcRenderer.removeListener('hw:scan', listener);
  },
  getSettings: () => invoke('hw:settings:get'),
  saveSettings: (settings) => invoke('hw:settings:save', { ...settings }),
  listSerialPorts: () => invoke('hw:serial:list'),
  scannerStatus: () => invoke('hw:scanner:status'),

  // device setup
  fetchTenantConfig: (address) => invoke('tenant:fetch', String(address ?? '')),

  // this device's secrets (the till token), encrypted with the OS keychain
  secureStore: {
    available: () => sync('secure:available'),
    get: (key) => sync('secure:get', String(key)),
    set: (key, value) => sync('secure:set', String(key), String(value)),
    remove: (key) => sync('secure:remove', String(key)),
  },

  // about this install
  appInfo: () => invoke('app:info'),

  // errors of the main process, for the app's monitoring (src/monitoring)
  onMainError(callback) {
    const listener = (_event, error) => callback(error);
    ipcRenderer.on('app:main-error', listener);
    return () => ipcRenderer.removeListener('app:main-error', listener);
  },
});
