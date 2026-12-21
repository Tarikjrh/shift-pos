import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import updater from 'electron-updater';

// ----------------------------------------------------------------------

/**
 * Auto-update (electron-updater). Only in an installed app built with an update feed
 * (SHIFTPOS_UPDATE_URL at build time, see electron-builder.config.cjs and docs/ELECTRON.md).
 * Updates download in the background and install when the app quits: a till is never
 * restarted in the middle of a sale.
 */

const { autoUpdater } = updater;

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

let status = 'off';

export function updateStatus() {
  return status;
}

export function startUpdater() {
  if (!app.isPackaged) {
    status = 'off (development)';
    return;
  }
  // electron-builder writes app-update.yml only when SHIFTPOS_UPDATE_URL was set at build time
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) {
    status = 'off (no update feed in this build)';
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    status = 'checking';
  });
  autoUpdater.on('update-not-available', () => {
    status = 'up to date';
  });
  autoUpdater.on('update-available', (info) => {
    status = `downloading ${info.version}`;
  });
  autoUpdater.on('update-downloaded', (info) => {
    status = `${info.version} installs when the app restarts`;
  });
  autoUpdater.on('error', (error) => {
    status = `update error: ${error.message}`;
  });

  const check = () =>
    autoUpdater.checkForUpdates().catch((error) => {
      status = `update error: ${error.message}`;
    });

  check();
  setInterval(check, CHECK_EVERY_MS).unref?.();
}
