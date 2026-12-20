import { it, expect, describe } from 'vitest';

import { formatPhone, isValidPhone, normalizePhone, clientSearchTerm } from './phone';

// Same cases as supabase/tests/database/70_clients.test.sql (private.normalize_phone).
const CASES = [
  ['03 123 456', '+9613123456'],
  ['3123456', '+9613123456'],
  ['70-123-456', '+96170123456'],
  ['81 123456', '+96181123456'],
  ['01 234 567', '+9611234567'],
  ['+961 3 123 456', '+9613123456'],
  ['+961 03 123 456', '+9613123456'],
  ['00961 70 123 456', '+96170123456'],
  ['96170123456', '+96170123456'],
  ['+44 7700 900123', '+447700900123'],
  ['0033 6 12 34 56 78', '+33612345678'],
  ['12345', null],
  ['70 123 4567', null],
  ['call me', null],
  ['  ', null],
];

describe('normalizePhone', () => {
  it.each(CASES)('%s -> %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it('refuses a + in the middle', () => {
    expect(normalizePhone('03+123456')).toBeNull();
  });

  it('accepts (01) 234-567', () => {
    expect(normalizePhone('(01) 234-567')).toBe('+9611234567');
  });
});

describe('isValidPhone', () => {
  it('treats empty as valid (no phone)', () => {
    expect(isValidPhone('')).toBe(true);
    expect(isValidPhone(null)).toBe(true);
  });
  it('rejects what it cannot read', () => {
    expect(isValidPhone('123')).toBe(false);
  });
});

describe('formatPhone', () => {
  it('shows Lebanese numbers in the local format', () => {
    expect(formatPhone('+9613123456')).toBe('03 123 456');
    expect(formatPhone('+96170123456')).toBe('70 123 456');
    expect(formatPhone('+9611234567')).toBe('01 234 567');
  });
  it('keeps other countries in E.164', () => {
    expect(formatPhone('+447700900123')).toBe('+447700900123');
  });
  it('returns unknown text unchanged and empty for nothing', () => {
    expect(formatPhone('abc')).toBe('abc');
    expect(formatPhone(null)).toBe('');
  });
});

describe('clientSearchTerm', () => {
  it('turns phone-like queries into digits', () => {
    expect(clientSearchTerm('03 123 456')).toBe('03123456');
    expect(clientSearchTerm('+961 3 123456')).toBe('9613123456');
    expect(clientSearchTerm('00961 70 12')).toBe('9617012');
    expect(clientSearchTerm('70-12')).toBe('7012');
  });
  it('lowercases names and emails', () => {
    expect(clientSearchTerm('  Mona ')).toBe('mona');
    expect(clientSearchTerm('Mona@Example.com')).toBe('mona@example.com');
  });
  it('keeps a lone digit as text', () => {
    expect(clientSearchTerm('7')).toBe('7');
  });
  it('is empty for blank input', () => {
    expect(clientSearchTerm('  ')).toBe('');
  });
});
