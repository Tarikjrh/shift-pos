// ----------------------------------------------------------------------

/**
 * The only bridge between the app and the computer: window.shiftpos.
 * Shape expected by src/hardware/electron.js (and src/tenant for the device setup).
 * Sandboxed preload (contextIsolation on, no node in the page): keep it tiny.
 */

const { ipcRenderer, contextBridge } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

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

  // about this install
  appInfo: () => invoke('app:info'),
});
