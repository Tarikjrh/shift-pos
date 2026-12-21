import { it, vi, expect, describe } from 'vitest';

import { createLineSplitter } from './serial-lines';

function fakeTimers() {
  const pending = new Map();
  let id = 0;
  return {
    setTimer: (fn) => {
      id += 1;
      pending.set(id, fn);
      return id;
    },
    clearTimer: (t) => pending.delete(t),
    fire: () => [...pending.values()].forEach((fn) => fn()),
    count: () => pending.size,
  };
}

describe('createLineSplitter', () => {
  it('splits on CR, LF and CR LF, across chunks', () => {
    const onLine = vi.fn();
    const s = createLineSplitter({ onLine, ...fakeTimers() });
    s.push('6291041');
    s.push('500213\r\n4006381333931\n');
    s.push('ABC-1\r');
    expect(onLine.mock.calls.map((c) => c[0])).toEqual(['6291041500213', '4006381333931', 'ABC-1']);
  });

  it('ends a code after a pause when the scanner sends no terminator', () => {
    const onLine = vi.fn();
    const timers = fakeTimers();
    const s = createLineSplitter({ onLine, ...timers });
    s.push('12345');
    expect(onLine).not.toHaveBeenCalled();
    expect(timers.count()).toBe(1);
    timers.fire();
    expect(onLine).toHaveBeenCalledWith('12345');
  });

  it('drops control characters and empty lines', () => {
    const onLine = vi.fn();
    const s = createLineSplitter({ onLine, ...fakeTimers() });
    s.push('\u0002 987654 \u0003\r\n\r\n');
    expect(onLine.mock.calls).toEqual([['987654']]);
  });

  it('throws away runaway input', () => {
    const onLine = vi.fn();
    const s = createLineSplitter({ onLine, maxLength: 5, ...fakeTimers() });
    s.push('1234567\n');
    expect(onLine).not.toHaveBeenCalled();
    s.push('ab\n');
    expect(onLine).toHaveBeenCalledWith('ab');
  });
});
