import path from 'node:path';
import fs from 'node:fs/promises';
import { BrowserWindow } from 'electron';

import { sendRaw } from './raw-print.js';
import { withReceiptCsp } from './receipt-csp.js';
import { getSettings } from './settings-store.js';
import { PRINT_MM, drawerJob, PRINT_DOTS, receiptJob, toMonochrome } from './escpos.js';

// ----------------------------------------------------------------------

/**
 * Receipt printing and the cash drawer, run in the main process.
 *
 * driver mode: the receipt HTML is loaded in a hidden window and printed silently to the
 *              named printer, on a page as long as the receipt.
 * escpos mode: the same HTML is rendered offscreen at the printer's resolution and sent as
 *              a raster image with a cut (and the drawer pulse), as raw bytes.
 *
 * Testing without a printer: start the app with SHIFTPOS_PRINT_TO_DIR=/some/folder and every
 * job is written there instead (driver → PDF, escpos/drawer → .bin + .png).
 */

const CSS_PX_PER_MM = 96 / 25.4;

const captureDir = () => process.env.SHIFTPOS_PRINT_TO_DIR || null;

async function capture(name, data) {
  const dir = captureDir();
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${name}`);
  await fs.writeFile(file, data);
  return file;
}

/** A window that only renders the given HTML: no node, no preload, no navigation away. */
function renderWindow(html, { width, height = 600, offscreen = false }) {
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    webPreferences: {
      offscreen,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const loaded = win.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(withReceiptCsp(html))}`
  );
  return { win, loaded };
}

const contentHeight = (win) =>
  win.webContents.executeJavaScript(
    // the content's height, not the window's (scrollHeight is at least the window height)
    'Math.ceil(document.body.getBoundingClientRect().bottom + window.scrollY)'
  );

export async function listPrinters() {
  const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
  if (!win) return [];
  const printers = await win.webContents.getPrintersAsync();
  return printers.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    isDefault: Boolean(p.isDefault),
  }));
}

async function printWithDriver(html, settings, printerName) {
  const paperMm = settings.paperWidth;
  const { win, loaded } = renderWindow(html, { width: Math.round(paperMm * CSS_PX_PER_MM) });
  try {
    await loaded;
    // the page is as long as the receipt (+ the 4 mm @page margins top and bottom)
    const heightPx = await contentHeight(win);
    const pageSize = {
      width: paperMm * 1000,
      height: Math.max(20000, Math.ceil((heightPx / CSS_PX_PER_MM + 8) * 1000)),
    };

    if (captureDir()) {
      const pdf = await win.webContents.printToPDF({
        pageSize: { width: pageSize.width / 25400, height: pageSize.height / 25400 },
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        printBackground: true,
        preferCSSPageSize: false,
      });
      return { ok: true, file: await capture('receipt.pdf', pdf) };
    }

    if (printerName) {
      const known = await win.webContents.getPrintersAsync();
      if (!known.some((p) => p.name === printerName)) {
        return {
          ok: false,
          reason: `The printer "${printerName}" isn't installed on this computer.`,
        };
      }
    }

    return await new Promise((resolve) => {
      win.webContents.print(
        {
          silent: true,
          deviceName: printerName || undefined,
          printBackground: true,
          margins: { marginType: 'none' },
          pageSize,
        },
        (success, reason) =>
          resolve(success ? { ok: true } : { ok: false, reason: reason || 'Printing failed.' })
      );
    });
  } finally {
    win.destroy();
  }
}

/** Renders the HTML at the printer's dot width and returns a 1-bit image. */
async function rasterize(html, paperWidth) {
  const dots = PRINT_DOTS[paperWidth];
  const zoom = dots / (PRINT_MM[paperWidth] * CSS_PX_PER_MM);
  const { win, loaded } = renderWindow(html, { width: dots, offscreen: true });
  try {
    await loaded;
    win.webContents.setZoomFactor(zoom);
    // receipt-html centers a 72/48 mm column: drop body margins so it fills the dots exactly
    await win.webContents.insertCSS('html, body { margin: 0 !important; overflow: hidden; }');
    await new Promise((r) => setTimeout(r, 50));
    const cssHeight = await contentHeight(win);
    const height = Math.min(16000, Math.ceil(cssHeight * zoom) + 4);
    win.setContentSize(dots, height);
    await new Promise((r) => setTimeout(r, 150));

    const image = await win.webContents.capturePage({ x: 0, y: 0, width: dots, height });
    const size = image.getSize();
    const mono = toMonochrome(image.toBitmap(), size.width, size.height, { order: 'bgra' });
    return { mono, png: image.toPNG() };
  } finally {
    win.destroy();
  }
}

async function printEscpos(html, settings, { drawer }) {
  const { mono, png } = await rasterize(html, settings.paperWidth);
  const bytes = receiptJob(mono, { drawer: drawer ? { pin: settings.drawerPin } : null });

  if (captureDir()) {
    await capture('receipt.png', png);
    return { ok: true, file: await capture('receipt.bin', bytes) };
  }
  await sendRaw(settings, bytes);
  return { ok: true };
}

/**
 * options.printer overrides the configured printer name for this job.
 * Returns { ok: true } or { ok: false, reason }.
 */
export async function printReceipt(html, options = {}) {
  const settings = getSettings();
  const printerName = typeof options.printer === 'string' ? options.printer : settings.printerName;
  try {
    if (settings.printMode === 'escpos') {
      return await printEscpos(html, { ...settings, printerName }, { drawer: false });
    }
    return await printWithDriver(html, settings, printerName);
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

/** Pulses the drawer through the receipt printer. Returns { ok } or { ok: false, reason }. */
export async function openDrawer() {
  const settings = getSettings();
  if (!settings.drawerEnabled) return { ok: false, reason: 'No cash drawer is set up.' };
  try {
    const bytes = drawerJob({ pin: settings.drawerPin });
    if (captureDir()) return { ok: true, file: await capture('drawer.bin', bytes) };
    await sendRaw(settings, bytes);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}
