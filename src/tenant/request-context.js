// ----------------------------------------------------------------------

/**
 * Context sent with every API request as headers, so the database audit log
 * can record which device and location a change came from
 * (read by private.request_header() in the foundation migration).
 */

const DEVICE_ID_KEY = 'shiftpos.device-id';

let currentLocationId = null;

export function getDeviceId() {
  try {
    let id = window.localStorage.getItem(DEVICE_ID_KEY);

    if (!id) {
      id = window.crypto.randomUUID();
      window.localStorage.setItem(DEVICE_ID_KEY, id);
    }

    return id;
  } catch {
    return null;
  }
}

/** Set by the location switcher (phase 3). */
export function setCurrentLocationId(locationId) {
  currentLocationId = locationId ?? null;
}

export function getCurrentLocationId() {
  return currentLocationId;
}

export function getRequestContextHeaders() {
  const headers = {};
  const deviceId = getDeviceId();

  if (deviceId) headers['x-device-id'] = deviceId;
  if (currentLocationId) headers['x-location-id'] = currentLocationId;

  return headers;
}
