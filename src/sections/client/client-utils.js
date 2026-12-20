// ----------------------------------------------------------------------

/** Stats filters shown in the "More filters" popover (number or date inputs). */
export const CLIENT_STAT_FILTERS = [
  { key: 'spent_min', label: 'Spent at least', type: 'money' },
  { key: 'spent_max', label: 'Spent at most', type: 'money' },
  { key: 'visits_min', label: 'Visits at least', type: 'count' },
  { key: 'visits_max', label: 'Visits at most', type: 'count' },
  { key: 'last_after', label: 'Last visit on or after', type: 'date' },
  { key: 'last_before', label: 'Last visit before', type: 'date' },
];

export const CONSENT_CHANNELS = [
  { key: 'sms', label: 'SMS', icon: 'solar:smartphone-2-bold' },
  { key: 'whatsapp', label: 'WhatsApp', icon: 'solar:chat-round-dots-bold' },
  { key: 'email', label: 'Email', icon: 'solar:letter-bold' },
];

export const CONSENT_OPTIONS = [
  { value: 'sms', label: 'Agreed to SMS' },
  { value: 'whatsapp', label: 'Agreed to WhatsApp' },
  { value: 'email', label: 'Agreed to email' },
  { value: 'any', label: 'Any channel' },
  { value: 'none', label: 'No consent' },
];

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "Birthday 14 March" / "14 March 1990" / "" */
export function formatBirthday(client) {
  if (!client?.birth_day || !client?.birth_month) return '';
  const text = `${client.birth_day} ${MONTHS[client.birth_month - 1]}`;
  return client.birth_year ? `${text} ${client.birth_year}` : text;
}
