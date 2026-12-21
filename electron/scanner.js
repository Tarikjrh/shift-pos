import { createLineSplitter } from './serial-lines.js';
import { getSettings, onSettingsChange } from './settings-store.js';

// ----------------------------------------------------------------------

/**
 * Serial barcode scanner (COM port on Windows, /dev/tty.* on macOS, USB-CDC scanners).
 * Opens the port from the hardware settings, reopens it when the settings change, and
 * retries every few seconds when the scanner is unplugged. Each code goes to `onCode`.
 *
 * serialport is a native module with N-API prebuilds (no rebuild for Electron); it is
 * loaded lazily so the app still starts if it is missing.
 */

const RETRY_MS = 5000;

let serialportModule;
async function loadSerialPort() {
  serialportModule ??= import('serialport').catch((error) => {
    serialportModule = undefined;
    throw error;
  });
  return serialportModule;
}

export async function listSerialPorts() {
  try {
    const { SerialPort } = await loadSerialPort();
    const ports = await SerialPort.list();
    return ports.map((p) => ({
      path: p.path,
      manufacturer: p.manufacturer ?? '',
      serialNumber: p.serialNumber ?? '',
    }));
  } catch {
    return [];
  }
}

export function startScanner({ onCode }) {
  let port = null;
  let splitter = null;
  let retry = null;
  let status = { state: 'off', path: '', message: '' };
  let generation = 0;

  const setStatus = (next) => {
    status = next;
  };

  const close = () => {
    clearTimeout(retry);
    retry = null;
    splitter?.dispose();
    splitter = null;
    if (port) {
      const p = port;
      port = null;
      p.removeAllListeners();
      if (p.isOpen) p.close(() => {});
    }
  };

  const open = async () => {
    close();
    generation += 1;
    const mine = generation;
    const { scannerPort, scannerBaud } = getSettings();
    if (!scannerPort) {
      setStatus({ state: 'off', path: '', message: '' });
      return;
    }

    const scheduleRetry = (message) => {
      if (mine !== generation) return;
      setStatus({ state: 'error', path: scannerPort, message });
      clearTimeout(retry);
      retry = setTimeout(open, RETRY_MS);
    };

    let SerialPort;
    try {
      ({ SerialPort } = await loadSerialPort());
    } catch (error) {
      setStatus({
        state: 'error',
        path: scannerPort,
        message: `Serial support missing: ${error.message}`,
      });
      return;
    }
    if (mine !== generation) return;

    const p = new SerialPort({ path: scannerPort, baudRate: scannerBaud, autoOpen: false });
    const lines = createLineSplitter({ onLine: onCode });
    port = p;
    splitter = lines;

    p.on('data', (chunk) => lines.push(chunk.toString('latin1')));
    p.on('close', () => scheduleRetry('The scanner was disconnected.'));
    p.on('error', (error) => scheduleRetry(error.message));
    p.open((error) => {
      if (error) scheduleRetry(error.message);
      else if (mine === generation) setStatus({ state: 'open', path: scannerPort, message: '' });
    });
  };

  const off = onSettingsChange((next, previous) => {
    if (next.scannerPort !== previous?.scannerPort || next.scannerBaud !== previous?.scannerBaud) {
      open();
    }
  });

  open();

  return {
    status: () => status,
    stop() {
      off();
      generation += 1;
      close();
    },
  };
}
