import { it, expect, describe } from 'vitest';

import { HARDWARE_DEFAULTS, validateHardwareSettings, normalizeHardwareSettings } from './settings';

describe('validateHardwareSettings', () => {
  it('fills every field with defaults', () => {
    expect(validateHardwareSettings({})).toEqual({ value: HARDWARE_DEFAULTS, errors: {} });
    expect(validateHardwareSettings(null).value).toEqual(HARDWARE_DEFAULTS);
  });

  it('accepts a full thermal-printer setup, with numbers typed as text', () => {
    const { value, errors } = validateHardwareSettings({
      printerName: ' POS-80 ',
      printMode: 'escpos',
      printerHost: '192.168.1.50',
      printerPort: '9100',
      paperWidth: '58',
      drawerEnabled: false,
      drawerPin: 5,
      scannerPort: 'COM3',
      scannerBaud: '115200',
      unknown: 'dropped',
    });
    expect(errors).toEqual({});
    expect(value).toEqual({
      printerName: 'POS-80',
      printMode: 'escpos',
      printerHost: '192.168.1.50',
      printerPort: 9100,
      paperWidth: 58,
      drawerEnabled: false,
      drawerPin: 5,
      scannerPort: 'COM3',
      scannerBaud: 115200,
    });
  });

  it('accepts host names and a cleared host', () => {
    expect(validateHardwareSettings({ printerHost: 'Printer-1.local' }).value.printerHost).toBe(
      'printer-1.local'
    );
    expect(validateHardwareSettings({ printerHost: '' }).errors).toEqual({});
    expect(validateHardwareSettings({ scannerPort: '/dev/tty.usbmodem1101' }).errors).toEqual({});
  });

  it('reports each bad field and keeps the default for it', () => {
    const { value, errors } = validateHardwareSettings({
      printMode: 'pdf',
      paperWidth: 72,
      drawerPin: 3,
      scannerBaud: 9601,
      printerPort: 70000,
      printerHost: '192.168.1.300',
      drawerEnabled: 'yes',
      printerName: 'bad\nname',
      scannerPort: { path: 'COM1' },
    });
    expect(Object.keys(errors).sort()).toEqual(
      [
        'drawerEnabled',
        'drawerPin',
        'paperWidth',
        'printMode',
        'printerHost',
        'printerName',
        'printerPort',
        'scannerBaud',
        'scannerPort',
      ].sort()
    );
    expect(value).toEqual(HARDWARE_DEFAULTS);
  });

  it('refuses hosts with a scheme, a port or spaces, and non-integer ports', () => {
    ['http://10.0.0.5', '10.0.0.5:9100', 'my printer', '1.2.3', '-bad.host'].forEach((host) => {
      expect(validateHardwareSettings({ printerHost: host }).errors.printerHost).toBeTruthy();
    });
    [0, 9100.5, '91a', -1].forEach((port) => {
      expect(validateHardwareSettings({ printerPort: port }).errors.printerPort).toBeTruthy();
    });
  });
});

describe('normalizeHardwareSettings', () => {
  it('keeps the good fields of a damaged file', () => {
    expect(normalizeHardwareSettings({ paperWidth: 58, printMode: '??' })).toEqual({
      ...HARDWARE_DEFAULTS,
      paperWidth: 58,
    });
    expect(normalizeHardwareSettings('garbage')).toEqual(HARDWARE_DEFAULTS);
  });
});
