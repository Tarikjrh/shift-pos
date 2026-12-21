import { it, expect, describe, afterEach, beforeEach } from 'vitest';

import {
  getTillDevice,
  saveTillDevice,
  clearTillDevice,
  resetTillDeviceCache,
} from './till-device';

const device = {
  token: 'a'.repeat(64),
  registerId: 'r1',
  name: 'Front',
  locationId: 'l1',
  locationName: 'Hamra',
};

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

function fakeSecureStore(available = true) {
  const data = new Map();
  return {
    data,
    available: () => available,
    get: (k) => data.get(k) ?? null,
    set: (k, v) => data.set(k, v),
    remove: (k) => data.delete(k),
  };
}

beforeEach(() => {
  globalThis.window = { localStorage: memoryStorage() };
  resetTillDeviceCache();
});
afterEach(() => {
  delete globalThis.window;
});

describe('till device (browser)', () => {
  it('lives in localStorage', () => {
    expect(getTillDevice()).toBeNull();
    saveTillDevice(device);
    expect(JSON.parse(window.localStorage.getItem('shiftpos.till')).token).toBe(device.token);
    resetTillDeviceCache();
    expect(getTillDevice()).toEqual(device);
    clearTillDevice();
    expect(getTillDevice()).toBeNull();
  });
});

describe('till device (desktop app, OS keychain)', () => {
  it('is saved in the secure store, never in localStorage', () => {
    window.shiftpos = { secureStore: fakeSecureStore() };
    saveTillDevice(device);
    expect(window.localStorage.getItem('shiftpos.till')).toBeNull();
    expect(JSON.parse(window.shiftpos.secureStore.data.get('till'))).toEqual(device);
    resetTillDeviceCache();
    expect(getTillDevice()).toEqual(device);
  });

  it('moves a token an older version left in localStorage', () => {
    window.shiftpos = { secureStore: fakeSecureStore() };
    window.localStorage.setItem('shiftpos.till', JSON.stringify(device));
    expect(getTillDevice()).toEqual(device);
    expect(window.localStorage.getItem('shiftpos.till')).toBeNull();
    expect(JSON.parse(window.shiftpos.secureStore.data.get('till')).token).toBe(device.token);
  });

  it('clearing removes it everywhere', () => {
    window.shiftpos = { secureStore: fakeSecureStore() };
    saveTillDevice(device);
    clearTillDevice();
    expect(window.shiftpos.secureStore.data.has('till')).toBe(false);
    resetTillDeviceCache();
    expect(getTillDevice()).toBeNull();
  });

  it('falls back to localStorage when the computer has no encryption', () => {
    window.shiftpos = { secureStore: fakeSecureStore(false) };
    saveTillDevice(device);
    expect(window.localStorage.getItem('shiftpos.till')).not.toBeNull();
  });
});
