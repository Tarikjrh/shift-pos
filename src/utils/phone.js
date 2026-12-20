// ----------------------------------------------------------------------

/**
 * Client phone numbers (PLAN.md §7 "Clients"). Lebanese by default:
 *   03 123 456 / 3 123 456   7 digits (mobile 3, landlines 1, 4–9)
 *   70 123 456               8 digits (mobiles 7x, 8x)
 * with or without +961 / 00961 / 961 and a trunk 0. Other countries need + or 00.
 *
 * Mirrors private.normalize_phone() in supabase/migrations/*_clients.sql (the database
 * normalizes again on save); both are tested with the same cases.
 */

const LEBANON = '961';

/** E.164 (+9613123456), or null when empty or not a phone number. */
export function normalizePhone(input) {
  const text = String(input ?? '').trim();
  if (!text || /[^0-9+()./ -]/.test(text) || /.\+/.test(text)) return null;

  let digits = text.replace(/\D/g, '');
  let international = text.startsWith('+');
  if (!international && digits.startsWith('00')) {
    digits = digits.slice(2);
    international = true;
  }

  let national;
  if (
    digits.startsWith(LEBANON) &&
    (international || (digits.length >= 10 && digits.length <= 12))
  ) {
    national = digits.slice(3);
  } else if (international) {
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  } else {
    national = digits;
  }

  national = national.replace(/^0/, '');
  if (/^[1-9]\d{6}$/.test(national) || /^[78]\d{7}$/.test(national))
    return `+${LEBANON}${national}`;
  return null;
}

/** True when the text is empty (no phone) or a phone number we recognize. */
export function isValidPhone(input) {
  return !String(input ?? '').trim() || normalizePhone(input) !== null;
}

/**
 * How staff read a number: Lebanese ones in the local format (03 123 456, 70 123 456,
 * 01 234 567), others as stored (+447700900123). Anything unrecognized is returned as is.
 */
export function formatPhone(value) {
  if (!value) return '';
  const e164 = normalizePhone(value);
  if (!e164) return String(value);
  if (!e164.startsWith(`+${LEBANON}`)) return e164;

  const n = e164.slice(4);
  if (n.length === 7) return `0${n[0]} ${n.slice(1, 4)} ${n.slice(4)}`;
  return `${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}`;
}

/** A tel: link target. */
export function phoneHref(value) {
  const e164 = normalizePhone(value);
  return e164 ? `tel:${e164}` : undefined;
}

/**
 * What to look for in clients.search (lowercase text with names, email, the phone in E.164
 * and its local forms 3123456 / 03123456). A query that looks like a phone number becomes
 * its digits so "03 123 456", "+961 3 123456" or "70-12" all match.
 */
export function clientSearchTerm(q) {
  const text = String(q ?? '').trim();
  if (!text) return '';
  const digits = text.replace(/\D/g, '');
  if (/^[0-9+()./ -]+$/.test(text) && digits.length >= 2) {
    return digits.startsWith('00') ? digits.slice(2) : digits;
  }
  return text.toLowerCase();
}
