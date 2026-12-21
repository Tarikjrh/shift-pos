import fs from 'node:fs';
import path from 'node:path';
import { app, safeStorage } from 'electron';

// ----------------------------------------------------------------------

/**
 * Small secrets of this device (the till token), in <userData>/secure-store.bin, encrypted with
 * Electron's safeStorage: the key lives in the macOS Keychain / Windows DPAPI for this user, so
 * a copy of the app's folder is useless elsewhere. Only the keys below can be stored.
 * The page reaches it through window.shiftpos.secureStore (src/tenant/till-device.js).
 */

const KEYS = new Set(['till']);
const MAX_VALUE = 4096;

let cached = null;

function file() {
  return path.join(app.getPath('userData'), 'secure-store.bin');
}

export function secureStoreAvailable() {
  return safeStorage.isEncryptionAvailable();
}

function load() {
  if (cached) return cached;
  try {
    const decrypted = safeStorage.decryptString(fs.readFileSync(file()));
    const value = JSON.parse(decrypted);
    cached = value && typeof value === 'object' ? value : {};
  } catch {
    cached = {}; // missing, or encrypted by another user / computer: start empty
  }
  return cached;
}

function persist(values) {
  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(`${target}.tmp`, safeStorage.encryptString(JSON.stringify(values)), {
    mode: 0o600,
  });
  fs.renameSync(`${target}.tmp`, target);
  cached = values;
}

function checkKey(key) {
  if (!KEYS.has(key)) throw new Error('Unknown secure store key');
}

export function secureGet(key) {
  checkKey(key);
  return load()[key] ?? null;
}

export function secureSet(key, value) {
  checkKey(key);
  if (typeof value !== 'string' || value.length > MAX_VALUE)
    throw new Error('Invalid secure store value');
  if (!secureStoreAvailable()) throw new Error('Encryption is not available on this computer');
  persist({ ...load(), [key]: value });
  return true;
}

export function secureRemove(key) {
  checkKey(key);
  const rest = { ...load() };
  delete rest[key];
  if (secureStoreAvailable()) persist(rest);
  else cached = rest;
  return true;
}
