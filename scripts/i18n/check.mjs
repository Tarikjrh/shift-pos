// node scripts/i18n/check.mjs [namespace…]
// Prints what's wrong with the translations of the given namespaces (all when none given):
// missing / empty / unused keys, missing plural forms, different {{placeholders}}.
// Exit 1 when something is wrong. The unit test (src/locales/translations.test.js) checks all.
import { checkTranslations } from './extract.mjs';

const only = process.argv.slice(2);
const { used, problems } = checkTranslations();
const mine = only.length
  ? problems.filter((p) => only.some((ns) => p.includes(`/${ns}.json`)))
  : problems;

for (const ns of only.length ? only : Object.keys(used)) {
  console.log(`${ns}: ${used[ns]?.size ?? 0} keys`);
}
if (mine.length) {
  console.log(mine.join('\n'));
  process.exit(1);
}
console.log('ok');
