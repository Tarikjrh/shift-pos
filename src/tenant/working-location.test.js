import { it, expect, describe } from 'vitest';

import { resolveWorkingLocation } from './working-location';

const A = { id: 'a', name: 'Downtown', is_active: true };
const B = { id: 'b', name: 'Warehouse', is_active: true };
const C = { id: 'c', name: 'Closed', is_active: false };

describe('resolveWorkingLocation', () => {
  it('uses the till location on a registered till', () => {
    expect(resolveWorkingLocation({ locations: [A, B], storedId: 'b', tillLocationId: 'a' })).toBe(
      A
    );
  });

  it('otherwise keeps the location picked on this device', () => {
    expect(
      resolveWorkingLocation({ locations: [A, B], storedId: 'b', defaultLocationId: 'a' })
    ).toBe(B);
  });

  it('falls back to the default location, then the first one', () => {
    expect(
      resolveWorkingLocation({ locations: [A, B], storedId: 'gone', defaultLocationId: 'b' })
    ).toBe(B);
    expect(resolveWorkingLocation({ locations: [A, B], storedId: null })).toBe(A);
  });

  it('never picks an inactive or unknown location', () => {
    expect(resolveWorkingLocation({ locations: [C, B], storedId: 'c', tillLocationId: 'x' })).toBe(
      B
    );
    expect(resolveWorkingLocation({ locations: [C] })).toBeNull();
    expect(resolveWorkingLocation({ locations: undefined })).toBeNull();
  });
});
