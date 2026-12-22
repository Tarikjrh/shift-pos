import dayjs from 'dayjs';
import arIq from 'dayjs/locale/ar-iq';

// ----------------------------------------------------------------------

/**
 * dayjs's 'ar-iq' locale (Levantine month names, Western digits) with two fixes:
 * - its meridiem is `hour > 12 ? 'م' : 'ص'`, so 12:00–12:59 read as morning (ص);
 * - its November ("تشرين الثاني") starts with a stray space.
 * Registered under the same name, so `dayjs.locale('ar-iq')` gets the fixed one.
 */
export const arabicLocale = {
  ...arIq,
  months: arIq.months.map((m) => m.trim()),
  monthsShort: arIq.monthsShort.map((m) => m.trim()),
  meridiem: (hour) => (hour < 12 ? 'ص' : 'م'),
};

dayjs.locale(arabicLocale, null, true);
