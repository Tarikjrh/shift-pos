import { it, vi, expect, describe } from 'vitest';

import { createWedgeDetector } from './scanner';

function feed(detector, keys, gap) {
  let t = 1000;
  const clock = { now: () => t };
  const results = [];
  keys.forEach((key) => {
    t += gap;
    const event = { key, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    results.push(detector(clock).handleKey(event) ? event : null);
  });
  return results;
}

describe('createWedgeDetector', () => {
  it('reports fast keys ending with Enter as a scan', () => {
    let t = 0;
    const onScan = vi.fn();
    const d = createWedgeDetector({ onScan, now: () => t });
    [...'6291041500213', 'Enter'].forEach((key) => {
      t += 10;
      d.handleKey({ key, preventDefault: vi.fn(), stopPropagation: vi.fn() });
    });
    expect(onScan).toHaveBeenCalledWith('6291041500213');
  });

  it('ignores a person typing', () => {
    let t = 0;
    const onScan = vi.fn();
    const d = createWedgeDetector({ onScan, now: () => t });
    [...'1234', 'Enter'].forEach((key) => {
      t += 200;
      d.handleKey({ key });
    });
    expect(onScan).not.toHaveBeenCalled();
  });

  it('ignores short bursts and stops the Enter of a scan only', () => {
    const onScan = vi.fn();
    const make = (clock) => {
      make.d ??= createWedgeDetector({ onScan, now: clock.now });
      return make.d;
    };
    const results = feed(make, [...'12', 'Enter'], 5);
    expect(onScan).not.toHaveBeenCalled();
    expect(results.every((r) => r === null)).toBe(true);
  });
});
