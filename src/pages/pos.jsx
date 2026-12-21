import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { PosView } from 'src/sections/pos/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('nav');

  return (
    <>
      <title>{`${t('Till')} - ${CONFIG.appName}`}</title>

      <PosView />
    </>
  );
}
