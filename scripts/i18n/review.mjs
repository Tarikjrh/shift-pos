// yarn i18n:review [namespace…] > review.csv
// Every translation of the app (or of the namespaces given) as CSV for a native speaker:
// namespace, English, Arabic, French, where it's used. Open it in a spreadsheet, correct the
// Arabic / French columns, and hand it back: the corrections go into src/locales/langs/*/<ns>.json.
import { extractKeys, pluralForms, readTranslations } from './extract.mjs';

const only = process.argv.slice(2);
const cell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const rows = [['namespace', 'english', 'arabic', 'french', 'used in'].map(cell).join(',')];

for (const [ns, keys] of Object.entries(extractKeys())) {
  if (only.length && !only.includes(ns)) continue;
  const en = readTranslations('en', ns) ?? {};
  const ar = readTranslations('ar', ns) ?? {};
  const fr = readTranslations('fr', ns) ?? {};
  for (const [key, { plural, files }] of [...keys].sort(([a], [b]) => a.localeCompare(b))) {
    const where = [...files].join(' ');
    if (!plural) {
      rows.push([ns, key, ar[key], fr[key], where].map(cell).join(','));
      continue;
    }
    // one row per plural form (Arabic has six)
    const forms = new Set([...pluralForms('en'), ...pluralForms('ar'), ...pluralForms('fr')]);
    for (const form of forms) {
      const k = `${key}_${form}`;
      rows.push(
        [`${ns} (${form})`, en[k] ?? key, ar[k] ?? '—', fr[k] ?? '—', where].map(cell).join(',')
      );
    }
  }
}

// a BOM so spreadsheets open the Arabic correctly
process.stdout.write(`\uFEFF${rows.join('\r\n')}\r\n`);
