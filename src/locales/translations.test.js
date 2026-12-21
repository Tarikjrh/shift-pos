import fs from 'fs';
import path from 'path';
import { it, expect, describe } from 'vitest';

import { namespaces } from './locales-config';
import { pluralForms, checkTranslations } from '../../scripts/i18n/extract.mjs';

// Every t('…') / tKey('…') in the code has its Arabic and French text (and every plural form each
// language needs), keeps the same {{placeholders}}, and no translation is left over.
// `yarn i18n:review` lists them for a native speaker.
describe('translations', () => {
  const { used, problems } = checkTranslations();

  it('finds the translated areas', () => {
    expect(Object.keys(used)).toEqual(expect.arrayContaining(['common', 'till', 'receipt']));
    expect(used.till.size).toBeGreaterThan(100);
  });

  it('are complete for Arabic and French, with the same placeholders', () => {
    expect(problems).toEqual([]);
  });

  it('are all loaded at start (the namespaces list matches the files)', () => {
    for (const lang of ['en', 'ar', 'fr']) {
      const files = fs
        .readdirSync(path.resolve(process.cwd(), 'src/locales/langs', lang))
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.replace(/\.json$/, ''));
      expect([...files].sort()).toEqual([...namespaces].sort());
    }
  });

  it('use each language’s plural forms', () => {
    expect([...pluralForms('ar')].sort()).toEqual(['few', 'many', 'one', 'other', 'two', 'zero']);
    expect(pluralForms('fr')).toEqual(expect.arrayContaining(['one', 'other']));
  });
});
