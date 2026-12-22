// i18n-namespace: messages
import i18next from 'i18next';

import { fixedT } from 'src/locales/t-key';
import { DB_MESSAGES } from 'src/locales/db-messages';

// ----------------------------------------------------------------------

const t = fixedT('messages');

let exact;
let patterns;

function compile() {
  exact = new Map();
  patterns = [];
  DB_MESSAGES.forEach((key) => {
    const parts = key.split(/{{(p\d+)}}/);
    if (parts.length === 1) {
      exact.set(key, key);
      return;
    }
    const names = [];
    const source = parts
      .map((part, i) => {
        if (i % 2) {
          names.push(part);
          return '([\\s\\S]+?)';
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('');
    const fixed = parts.filter((_p, i) => i % 2 === 0).join('').length;
    patterns.push({ key, names, re: new RegExp(`^${source}$`), fixed });
  });
  // the most specific template first ("Missing permission: pos.sell" before "Missing permission: {{p1}}")
  patterns.sort((a, b) => b.fixed - a.fixed);
}

/**
 * A message from the database (an error it raised, a refusal it returned) in the user's language:
 * matched against the templates in db-messages.js (yarn i18n:db), the values it filled in kept as
 * they are (isolated in right-to-left text). Null when it isn't one of them.
 */
export function dbMessage(message) {
  if (typeof message !== 'string' || !message) return null;
  if (!exact) compile();

  if (exact.has(message)) return t(message);

  const rtl = i18next.isInitialized && i18next.dir() === 'rtl';
  for (const { key, names, re } of patterns) {
    const m = re.exec(message);
    if (m) {
      const vars = Object.fromEntries(
        names.map((name, i) => [name, rtl ? `\u2068${m[i + 1]}\u2069` : m[i + 1]])
      );
      return t(key, vars);
    }
  }
  return null;
}

/** dbMessage(), or the message unchanged when it isn't one of the database's. */
export function translateDbMessage(message) {
  return dbMessage(message) ?? message;
}
