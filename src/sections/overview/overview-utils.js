// ----------------------------------------------------------------------
// Pure helpers for the dashboard (unit-tested in overview-utils.test.js).
// ----------------------------------------------------------------------

/** % change from `before` to `now` (one decimal), or null when there's nothing to compare. */
export function percentChange(now, before) {
  const a = Number(now) || 0;
  const b = Number(before) || 0;
  if (!b) return null;
  return Math.round(((a - b) / Math.abs(b)) * 1000) / 10;
}

/** Average sale, or 0. */
export function averageTicket(net, sales) {
  const n = Number(sales) || 0;
  return n ? Math.round((Number(net) / n) * 100) / 100 : 0;
}

/** dashboard().sales.days -> chart { categories: ['8 Dec', …], data: [net…] } */
export function daysChart(days = []) {
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return {
    categories: days.map((d) => {
      const [, m, day] = String(d.day).split('-').map(Number);
      return `${day} ${months[m - 1]}`;
    }),
    data: days.map((d) => Number(d.net) || 0),
  };
}

/** dashboard().sales.hours -> the hours worth showing: from the first to the last with sales (at least 9–18). */
export function hoursChart(hours = []) {
  const withSales = hours.filter((h) => Number(h.net)).map((h) => h.hour);
  const first = Math.min(9, ...withSales);
  const last = Math.max(18, ...withSales);
  const shown = hours.filter((h) => h.hour >= first && h.hour <= last);
  return {
    categories: shown.map((h) => `${String(h.hour).padStart(2, '0')}:00`),
    data: shown.map((h) => Number(h.net) || 0),
  };
}

/** 1 -> "1 sale", 3 -> "3 sales" (count formatted by `format`). */
export function plural(count, word, format = String) {
  const n = Number(count) || 0;
  return `${format(n)} ${word}${n === 1 ? '' : 's'}`;
}
