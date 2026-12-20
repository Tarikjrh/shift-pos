import { setCurrentLocationId } from './request-context';

// ----------------------------------------------------------------------

/**
 * The location this device is working at (header location switcher).
 * Kept per device; sent with every request as `x-location-id` so the audit log
 * records where a change was made. Screens use it as their default location.
 * See hooks/use-working-location.js for the React side.
 */

const KEY = 'shiftpos.working-location';

const listeners = new Set();

function read() {
  try {
    return window.localStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
}

let current = read();
setCurrentLocationId(current);

export function getWorkingLocationId() {
  return current;
}

export function setWorkingLocationId(locationId) {
  const next = locationId || null;
  if (next === current) return;

  current = next;
  setCurrentLocationId(next);
  try {
    if (next) window.localStorage.setItem(KEY, next);
    else window.localStorage.removeItem(KEY);
  } catch {
    // private mode: keep it in memory only
  }
  listeners.forEach((listener) => listener());
}

export function subscribeWorkingLocation(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Which location to work at, from the active locations the person may use:
 * a registered till is fixed to its store; otherwise the one picked on this
 * device, else the person's default location, else the first one.
 */
export function resolveWorkingLocation({ locations, storedId, tillLocationId, defaultLocationId }) {
  const usable = (locations ?? []).filter((l) => l.is_active !== false);
  const find = (id) => (id ? usable.find((l) => l.id === id) : undefined);

  return find(tillLocationId) ?? find(storedId) ?? find(defaultLocationId) ?? usable[0] ?? null;
}
