import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { TransferEditView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('inventory');
  const { id } = useParams();

  return (
    <>
      <title>{`${t('Edit transfer')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="stock.transfer" hasContent>
        <TransferEditView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
