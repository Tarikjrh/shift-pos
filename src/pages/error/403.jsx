import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { View403 } from 'src/sections/error';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('auth');

  return (
    <>
      <title>{`${t('No permission')} - ${CONFIG.appName}`}</title>

      <View403 />
    </>
  );
}
