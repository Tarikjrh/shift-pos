import { useEffect } from 'react';

import { useBranding } from 'src/theme/branding';

import { useAuthContext } from 'src/auth/hooks';

import { allLangs } from './locales-config';
import { useTranslate } from './use-locales';
import { languageWasPicked } from './i18n-provider';

// ----------------------------------------------------------------------

const APPLIED_KEY = 'shiftpos.languageAppliedFor';
const known = (lang) => allLangs.some((l) => l.value === lang);

/**
 * The language the app starts in:
 * - on a device where nobody picked a language yet, the business's default (Settings > Business);
 * - at each sign-in, the person's own language (Staff > Language, the app_language claim).
 * Picking a language in the header still works until the next sign-in.
 */
export function LanguageDefaults() {
  const { user, unauthenticated } = useAuthContext();
  const { defaultLanguage } = useBranding();
  const { onChangeLang, currentLang } = useTranslate();

  // business default, once, on a device that never had a language picked
  useEffect(() => {
    if (languageWasPicked || !known(defaultLanguage) || sessionStorage.getItem(APPLIED_KEY)) return;
    sessionStorage.setItem(APPLIED_KEY, 'business');
    if (defaultLanguage !== currentLang.value) onChangeLang(defaultLanguage, { quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultLanguage]);

  // the person's language, once per sign-in
  const userId = user?.id;
  const personal = user?.language;
  useEffect(() => {
    if (unauthenticated) {
      localStorage.removeItem(APPLIED_KEY);
      return;
    }
    if (!userId || localStorage.getItem(APPLIED_KEY) === userId) return;
    localStorage.setItem(APPLIED_KEY, userId);
    if (known(personal) && personal !== currentLang.value) onChangeLang(personal, { quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, personal, unauthenticated]);

  return null;
}
