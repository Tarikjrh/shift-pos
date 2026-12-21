import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';

import { RouterLink } from 'src/routes/components';
import { useRouter, getPreviousLocation } from 'src/routes/hooks';

import { useTranslate } from 'src/locales';

import { Iconify } from '../iconify';

// ----------------------------------------------------------------------

// Back to the parent page. If the user came from that page (a list with its
// filters and page in the URL), go back in history so they land where they were.
export function BackLink({ href, sx, ...other }) {
  const { t } = useTranslate('common');
  const router = useRouter();

  const handleClick = (event) => {
    const previous = getPreviousLocation();
    if (previous && previous.split('?')[0] === href.split('?')[0]) {
      event.preventDefault();
      router.back();
    }
  };

  return (
    <Tooltip title={t('Back')}>
      <IconButton
        component={RouterLink}
        href={href}
        aria-label={t('Back')}
        onClick={handleClick}
        sx={[
          { ml: -1, '[dir="rtl"] & svg': { transform: 'scaleX(-1)' } },
          ...(Array.isArray(sx) ? sx : [sx]),
        ]}
        {...other}
      >
        <Iconify icon="eva:arrow-ios-back-fill" />
      </IconButton>
    </Tooltip>
  );
}
