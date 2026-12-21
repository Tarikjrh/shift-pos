import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, net, shell, ipcMain, session, protocol, BrowserWindow } from 'electron';

import { fetchTenantConfig } from './tenant.js';
import { startUpdater, updateStatus } from './updater.js';
import { startScanner, listSerialPorts } from './scanner.js';
import { getSettings, saveSettings } from './settings-store.js';
import { contentSecurityPolicy } from './content-security-policy.js';
import { openDrawer, listPrinters, printReceipt } from './printing.js';
import { secureGet, secureSet, secureRemove, secureStoreAvailable } from './secure-store.js';
import {
  logMainError,
  attachErrorReceiver,
  detachErrorReceiver,
  installMainErrorHandlers,
} from './main-errors.js';

// ----------------------------------------------------------------------

/**
 * Shift POS desktop shell (Windows + macOS). PLAN.md §11.
 *
 * - Loads the bundled app (vite build --mode electron → dist-electron/app) from app://shiftpos,
 *   a privileged custom scheme, so the React router, localStorage and fetch behave as on the
 *   web. In development (yarn electron:dev) it loads the Vite dev server instead.
 * - The page runs sandboxed with contextIsolation and no node; preload.cjs exposes
 *   window.shiftpos, and every IPC call checks it comes from our own page.
 * - Every app:// response carries the Content-Security-Policy (content-security-policy.js), as
 *   the web does. (Not in development: the Vite dev server injects inline scripts.)
 */

const CSP = contentSecurityPolicy();

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ORIGIN = 'app://shiftpos';
const APP_ROOT = path.join(HERE, '..', 'dist-electron', 'app');
const DEV_URL = app.isPackaged ? null : process.env.VITE_DEV_SERVER_URL || null;

// development only: a separate profile, to try the first-launch setup again
if (!app.isPackaged && process.env.SHIFTPOS_USER_DATA) {
  app.setPath('userData', process.env.SHIFTPOS_USER_DATA);
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// main-process errors: logged to <userData>/logs/main.log and handed to the page's monitoring
installMainErrorHandlers();

// one Shift POS per computer: the serial port and printer can't be shared
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let mainWindow = null;
let scanner = null;

// ----------------------------------------------------------------------

function isOwnPage(url) {
  try {
    const { protocol: scheme, host, origin } = new URL(url);
    // Node's URL gives custom schemes the origin "null": compare scheme and host instead
    if (scheme === 'app:') return host === 'shiftpos';
    return Boolean(DEV_URL) && origin === new URL(DEV_URL).origin;
  } catch {
    return false;
  }
}

/** Serves dist-electron/app; unknown paths get index.html (client-side routes). */
function serveApp() {
  protocol.handle('app', (request) => {
    const { host, pathname } = new URL(request.url);
    if (host !== 'shiftpos') return new Response('Not found', { status: 404 });

    const file = path.normalize(path.join(APP_ROOT, decodeURIComponent(pathname)));
    const inside = file === APP_ROOT || file.startsWith(`${APP_ROOT}${path.sep}`);
    const target =
      inside && fs.existsSync(file) && fs.statSync(file).isFile()
        ? file
        : path.join(APP_ROOT, 'index.html');

    return net.fetch(pathToFileURL(target).toString()).then((response) => {
      const headers = new Headers(response.headers);
      headers.set('Content-Security-Policy', CSP);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(response.body, { status: response.status, headers });
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: 'Shift POS',
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(HERE, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  // stay on our own page; web links open in the browser
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isOwnPage(url)) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // the page reports main-process errors (src/monitoring) once it has loaded
  mainWindow.webContents.on('did-finish-load', () => {
    const contents = mainWindow?.webContents;
    if (contents && isOwnPage(contents.getURL())) {
      attachErrorReceiver((error) => contents.send('app:main-error', error));
    }
  });

  mainWindow.on('closed', () => {
    detachErrorReceiver();
    mainWindow = null;
  });

  mainWindow.loadURL(DEV_URL ?? `${APP_ORIGIN}/`);
}

// ----------------------------------------------------------------------

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isOwnPage(event.senderFrame?.url ?? '')) throw new Error('Not allowed');
    try {
      return await fn(...args);
    } catch (error) {
      // the page gets the error (a printer offline…); this keeps a trace for support
      logMainError(error, channel);
      throw error;
    }
  });
}

/** Synchronous channels (the page reads the till token synchronously); same sender check. */
function handleSync(channel, fn) {
  ipcMain.on(channel, (event, ...args) => {
    if (!isOwnPage(event.senderFrame?.url ?? '')) {
      event.returnValue = { error: 'Not allowed' };
      return;
    }
    try {
      event.returnValue = { value: fn(...args) };
    } catch (error) {
      event.returnValue = { error: error.message };
    }
  });
}

function registerIpc() {
  handleSync('secure:available', () => secureStoreAvailable());
  handleSync('secure:get', (key) => secureGet(String(key)));
  handleSync('secure:set', (key, value) => secureSet(String(key), value));
  handleSync('secure:remove', (key) => secureRemove(String(key)));

  handle('hw:print', (html, options) => printReceipt(String(html), options ?? {}));
  handle('hw:drawer', () => openDrawer());
  handle('hw:printers', () => listPrinters());
  handle('hw:settings:get', () => getSettings());
  handle('hw:settings:save', (settings) => saveSettings(settings ?? {}));
  handle('hw:serial:list', () => listSerialPorts());
  handle('hw:scanner:status', () => scanner?.status() ?? { state: 'off', path: '', message: '' });
  handle('tenant:fetch', (address) => fetchTenantConfig(address));
  handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    packaged: app.isPackaged,
    electron: process.versions.electron,
    updates: updateStatus(),
  }));
}

// ----------------------------------------------------------------------

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.on('web-contents-created', (_event, contents) => {
  // no <webview>s, ever
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

app.whenReady().then(() => {
  // the app needs no camera, microphone, location, notifications…
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) =>
    callback(['clipboard-sanitized-write', 'fullscreen'].includes(permission))
  );

  serveApp();
  registerIpc();
  createWindow();

  scanner = startScanner({
    onCode: (code) => mainWindow?.webContents.send('hw:scan', code),
  });

  startUpdater();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  scanner?.stop();
  app.quit();
});
