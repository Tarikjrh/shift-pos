// ----------------------------------------------------------------------

/**
 * This till's hardware settings, kept on the device (PLAN.md §11).
 * Pure, with no imports: the Electron main process validates with the same code
 * (electron/settings-store.js).
 *
 *   printerName   ''  = the system's default printer
 *   printMode     'driver' = silent print through the printer's driver (any printer)
 *                 'escpos' = raw ESC/POS: the receipt is sent as an image (thermal printers)
 *   printerHost   a network thermal printer (ESC/POS over TCP, usually port 9100).
 *                 When set, raw receipts and the drawer kick go there instead of printerName.
 *   paperWidth    80 or 58 (mm)
 *   drawerEnabled open the cash drawer plugged into the receipt printer
 *   drawerPin     2 or 5: which drawer connector pin the pulse goes to (2 for most drawers)
 *   scannerPort   a serial barcode scanner (COM3, /dev/tty.usbmodem…); '' = none
 *   scannerBaud   its speed (9600 for most scanners)
 */

export const PAPER_WIDTHS = [80, 58];
export const PRINT_MODES = ['driver', 'escpos'];
export const DRAWER_PINS = [2, 5];
export const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

export const HARDWARE_DEFAULTS = Object.freeze({
  printerName: '',
  printMode: 'driver',
  printerHost: '',
  printerPort: 9100,
  paperWidth: 80,
  drawerEnabled: true,
  drawerPin: 2,
  scannerPort: '',
  scannerBaud: 9600,
});

const HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;

function isHost(value) {
  if (!HOSTNAME.test(value)) return false;
  // all-numeric names must be a real IPv4 address
  if (/^[\d.]+$/.test(value)) {
    const parts = value.split('.');
    return parts.length === 4 && parts.every((p) => p !== '' && Number(p) <= 255);
  }
  return true;
}

function toInt(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? value : NaN;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return NaN;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : value == null ? '' : null;
}

// printable text only: no control characters in printer names or ports
const isPlain = (v) => [...v].every((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127);

/**
 * Checks settings coming from a form or a file.
 * Returns { value, errors }: `value` has every field (invalid or missing ones fall back to the
 * default), `errors` maps a field to a readable message and is empty when all is well.
 */
export function validateHardwareSettings(input) {
  const source = input && typeof input === 'object' ? input : {};
  const value = { ...HARDWARE_DEFAULTS };
  const errors = {};
  const has = (key) => source[key] !== undefined;

  const setText = (key, max, label) => {
    if (!has(key)) return;
    const v = text(source[key]);
    if (v === null || v.length > max || !isPlain(v)) errors[key] = `${label} is not valid.`;
    else value[key] = v;
  };

  const setChoice = (key, choices, label, parse = (v) => v) => {
    if (!has(key)) return;
    const v = parse(source[key]);
    if (choices.includes(v)) value[key] = v;
    else errors[key] = `${label} must be one of ${choices.join(', ')}.`;
  };

  setText('printerName', 200, 'The printer name');
  setText('scannerPort', 200, 'The scanner port');

  setChoice('printMode', PRINT_MODES, 'The print mode');
  setChoice('paperWidth', PAPER_WIDTHS, 'The paper width', toInt);
  setChoice('drawerPin', DRAWER_PINS, 'The drawer pin', toInt);
  setChoice('scannerBaud', BAUD_RATES, 'The scanner speed', toInt);

  if (has('printerHost')) {
    const v = text(source.printerHost);
    if (v === null || (v !== '' && !isHost(v))) {
      errors.printerHost = 'Enter an IP address (192.168.1.50) or a host name.';
    } else value.printerHost = v.toLowerCase();
  }

  if (has('printerPort')) {
    const v = toInt(source.printerPort);
    if (v >= 1 && v <= 65535) value.printerPort = v;
    else errors.printerPort = 'The port is a number from 1 to 65535.';
  }

  if (has('drawerEnabled')) {
    if (typeof source.drawerEnabled === 'boolean') value.drawerEnabled = source.drawerEnabled;
    else errors.drawerEnabled = 'Choose on or off.';
  }

  return { value, errors };
}

/** Settings read back from storage: anything unreadable falls back to the default. */
export function normalizeHardwareSettings(input) {
  return validateHardwareSettings(input).value;
}
