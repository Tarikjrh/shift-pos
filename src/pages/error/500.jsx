import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { View500 } from 'src/sections/error';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('auth');

  return (
    <>
      <title>{`${t('Server error')} - ${CONFIG.appName}`}</title>

      <View500 />
    </>
  );
}
