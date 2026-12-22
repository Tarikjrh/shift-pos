import './dayjs-arabic';

import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

describe('Arabic dates (ar-iq)', () => {
  const at = (h, m = 0) => dayjs(new Date(2026, 10, 22, h, m)).locale('ar-iq');

  it('calls 12:00–12:59 afternoon (م), before noon morning (ص)', () => {
    expect(at(0, 30).format('h:mm a')).toBe('12:30 ص');
    expect(at(11, 59).format('h:mm a')).toBe('11:59 ص');
    expect(at(12, 0).format('h:mm a')).toBe('12:00 م');
    expect(at(12, 30).format('h:mm a')).toBe('12:30 م');
    expect(at(18, 5).format('h:mm a')).toBe('6:05 م');
  });

  it('writes November without a stray space', () => {
    expect(at(9).format('D MMMM YYYY')).toBe('22 تشرين الثاني 2026');
  });
});
