// ----------------------------------------------------------------------

/**
 * This device's till registration (set in Settings > Tills).
 * The token is a secret that lets the device list its staff and check PINs.
 *
 * Desktop app: kept in the OS keychain (window.shiftpos.secureStore, encrypted by Electron's
 * safeStorage); a token an older version left in localStorage moves there on first read.
 * Browser: localStorage.
 */

const KEY = 'shiftpos.till';
const SECURE_KEY = 'till';

let cache; // undefined = not read yet (the secure store is read through a synchronous call)

function secureStore() {
  const store = typeof window !== 'undefined' ? window.shiftpos?.secureStore : null;
  try {
    return store?.available() ? store : null;
  } catch {
    return null;
  }
}

function parse(text) {
  try {
    const value = JSON.parse(text);
    return value?.token ? value : null;
  } catch {
    return null;
  }
}

function read() {
  const store = secureStore();
  if (!store) return parse(window.localStorage.getItem(KEY));

  let value = parse(store.get(SECURE_KEY));
  const legacy = window.localStorage.getItem(KEY);
  if (legacy !== null) {
    if (!value && parse(legacy)) {
      store.set(SECURE_KEY, legacy);
      value = parse(legacy);
    }
    window.localStorage.removeItem(KEY);
  }
  return value;
}

export function getTillDevice() {
  if (cache === undefined) {
    try {
      cache = read();
    } catch {
      return null; // try again next time
    }
  }
  return cache;
}

export function saveTillDevice({ token, registerId, name, locationId, locationName }) {
  const text = JSON.stringify({ token, registerId, name, locationId, locationName });
  const store = secureStore();
  if (store) {
    store.set(SECURE_KEY, text);
    window.localStorage.removeItem(KEY);
  } else {
    window.localStorage.setItem(KEY, text);
  }
  cache = parse(text);
}

export function clearTillDevice() {
  secureStore()?.remove(SECURE_KEY);
  window.localStorage.removeItem(KEY);
  cache = null;
}

/** Tests only: forget what was read. */
export function resetTillDeviceCache() {
  cache = undefined;
}
