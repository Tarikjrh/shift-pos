// ----------------------------------------------------------------------

/**
 * This device's till registration (set in Settings > Tills).
 * The token is a secret that lets the device list its staff and check PINs.
 * TODO(phase-6): in Electron, keep it in the OS keychain instead of localStorage.
 */

const KEY = 'shiftpos.till';

export function getTillDevice() {
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY));
    return value?.token ? value : null;
  } catch {
    return null;
  }
}

export function saveTillDevice({ token, registerId, name, locationId, locationName }) {
  window.localStorage.setItem(
    KEY,
    JSON.stringify({ token, registerId, name, locationId, locationName })
  );
}

export function clearTillDevice() {
  window.localStorage.removeItem(KEY);
}
