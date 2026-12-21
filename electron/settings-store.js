import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

import { validateHardwareSettings, normalizeHardwareSettings } from '../src/hardware/settings.js';

// ----------------------------------------------------------------------

/**
 * This till's hardware settings, in <userData>/hardware.json (survives updates and clearing
 * the app's web storage). Validated with the same code as the settings form.
 */

const listeners = new Set();
let cached = null;

function file() {
  return path.join(app.getPath('userData'), 'hardware.json');
}

export function getSettings() {
  if (cached) return cached;
  try {
    cached = normalizeHardwareSettings(JSON.parse(fs.readFileSync(file(), 'utf8')));
  } catch {
    cached = normalizeHardwareSettings({});
  }
  return cached;
}

/** Returns { ok: true, settings } or { ok: false, errors } (nothing saved). */
export function saveSettings(input) {
  const { value, errors } = validateHardwareSettings({ ...getSettings(), ...input });
  if (Object.keys(errors).length) return { ok: false, errors };

  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // write then rename, so a crash never leaves half a file
  fs.writeFileSync(`${target}.tmp`, JSON.stringify(value, null, 2));
  fs.renameSync(`${target}.tmp`, target);

  const previous = cached;
  cached = value;
  listeners.forEach((listener) => listener(value, previous));
  return { ok: true, settings: value };
}

export function onSettingsChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
