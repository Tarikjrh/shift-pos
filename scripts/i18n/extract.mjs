// Translation keys used in the code, per namespace (src/locales: English text as keys).
// A file's namespace: its useTranslate('ns'), or a `// i18n-namespace: ns` comment (for code
// outside React, e.g. receipts). Keys: string literals in t('…') and tKey('…'); a t() call with
// `count` is a plural (needs every plural form of each language). No dependencies.
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const LANGS_DIR = path.join(ROOT, 'src/locales/langs');
export const LANGUAGES = ['en', 'ar', 'fr'];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(jsx?|mjs)$/.test(entry.name) && !/\.test\.js$/.test(entry.name)) out.push(full);
  }
  return out;
}

const NAMESPACE = /useTranslate\(\s*'([\w-]+)'\s*\)|\/\/\s*i18n-namespace:\s*([\w-]+)/g;
// t('…', …) / tKey('…'): single, double or backtick quotes without ${}
const CALL =
  /\b(t|tKey)\(\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\$])*)`)\s*(,\s*\{(?:[^)]*?,)?\s*count\b)?/g;

/** The code without comments (an example t('…') in a doc comment is not a key). */
function stripComments(code) {
  // line comments first: one may contain "/*" (a path like migrations/*.sql)
  return code.replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
}

function unescape(text) {
  return text.replace(/\\(['"`\\])/g, '$1').replace(/\\n/g, '\n');
}

/** { namespace: Map(key -> { plural, files: Set }) } */
export function extractKeys(srcDir = path.join(ROOT, 'src')) {
  const result = {};
  for (const file of walk(srcDir)) {
    const code = fs.readFileSync(file, 'utf8');
    const namespaces = [...code.matchAll(NAMESPACE)].map((m) => m[1] ?? m[2]);
    if (!namespaces.length) continue;
    // a file uses one namespace (the first): keep files simple
    const ns = namespaces[0];
    const keys = (result[ns] ??= new Map());
    for (const m of stripComments(code).matchAll(CALL)) {
      const key = unescape(m[2] ?? m[3] ?? m[4]);
      const entry = keys.get(key) ?? { plural: false, files: new Set() };
      if (m[1] === 't' && m[5]) entry.plural = true;
      entry.files.add(path.relative(ROOT, file));
      keys.set(key, entry);
    }
  }
  return result;
}

function placeholders(text) {
  return [...String(text).matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]).sort();
}

/** Plural suffixes a language needs (Intl plural rules): en one/other, ar zero…other, fr one/many/other. */
export function pluralForms(lang) {
  return new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
}

export function readTranslations(lang, ns) {
  const file = path.join(LANGS_DIR, lang, `${ns}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

/**
 * What's wrong with the translation files: per language, missing keys / plural forms, and keys no
 * code uses any more. English only needs its plural forms (the key is the English text).
 */
export function checkTranslations() {
  const used = extractKeys();
  const problems = [];
  for (const [ns, keys] of Object.entries(used)) {
    for (const lang of LANGUAGES) {
      const file = readTranslations(lang, ns);
      if (!file) {
        problems.push(`${lang}/${ns}.json is missing`);
        continue;
      }
      const expected = new Set();
      for (const [key, { plural }] of keys) {
        if (plural) pluralForms(lang).forEach((form) => expected.add(`${key}_${form}`));
        else if (lang !== 'en') expected.add(key);
      }
      for (const key of expected) {
        if (!(key in file)) problems.push(`${lang}/${ns}.json: missing "${key}"`);
        else if (!String(file[key]).trim()) problems.push(`${lang}/${ns}.json: empty "${key}"`);
        else {
          // the same {{placeholders}} as the English key (plural forms may spell out the count)
          const source = key.replace(/_(zero|one|two|few|many|other)$/, '');
          const want = placeholders(source).filter((name) => !(name === 'count' && source !== key));
          const have = placeholders(file[key]);
          const lost = want.filter((name) => !have.includes(name));
          const extra = have.filter((name) => !placeholders(source).includes(name));
          if (lost.length || extra.length) {
            problems.push(
              `${lang}/${ns}.json: "${key}" has {{${have.join('}}, {{')}}}, wants {{${want.join('}}, {{')}}}`
            );
          }
        }
      }
      for (const key of Object.keys(file)) {
        if (!expected.has(key)) problems.push(`${lang}/${ns}.json: not used "${key}"`);
      }
    }
  }
  return { used, problems };
}
