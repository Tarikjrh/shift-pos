// i18n-namespace: clients
import { tKey, fixedT } from 'src/locales/t-key';

// ----------------------------------------------------------------------

const t = fixedT('clients');

/** Stats filters shown in the "More filters" popover (number or date inputs). */
export const CLIENT_STAT_FILTERS = [
  { key: 'spent_min', label: tKey('Spent at least'), type: 'money' },
  { key: 'spent_max', label: tKey('Spent at most'), type: 'money' },
  { key: 'visits_min', label: tKey('Visits at least'), type: 'count' },
  { key: 'visits_max', label: tKey('Visits at most'), type: 'count' },
  { key: 'last_after', label: tKey('Last visit on or after'), type: 'date' },
  { key: 'last_before', label: tKey('Last visit before'), type: 'date' },
];

export const CONSENT_CHANNELS = [
  { key: 'sms', label: tKey('SMS'), icon: 'solar:smartphone-2-bold' },
  { key: 'whatsapp', label: tKey('WhatsApp'), icon: 'solar:chat-round-dots-bold' },
  { key: 'email', label: tKey('Email'), icon: 'solar:letter-bold' },
];

export const CONSENT_OPTIONS = [
  { value: 'sms', label: tKey('Agreed to SMS') },
  { value: 'whatsapp', label: tKey('Agreed to WhatsApp') },
  { value: 'email', label: tKey('Agreed to email') },
  { value: 'any', label: tKey('Any channel') },
  { value: 'none', label: tKey('No consent') },
];

/** Month names (translate where shown with t(name)). */
export const MONTHS = [
  tKey('January'),
  tKey('February'),
  tKey('March'),
  tKey('April'),
  tKey('May'),
  tKey('June'),
  tKey('July'),
  tKey('August'),
  tKey('September'),
  tKey('October'),
  tKey('November'),
  tKey('December'),
];

/** "14 March" / "14 March 1990" / "" (in the current language) */
export function formatBirthday(client) {
  if (!client?.birth_day || !client?.birth_month) return '';
  const text = `${client.birth_day} ${t(MONTHS[client.birth_month - 1])}`;
  return client.birth_year ? `${text} ${client.birth_year}` : text;
}
