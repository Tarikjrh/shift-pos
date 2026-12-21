import Button from '@mui/material/Button';
import { styled } from '@mui/material/styles';

import { useTranslate } from 'src/locales';

import { Iconify } from '../iconify';

// ----------------------------------------------------------------------

export const chipProps = { size: 'small', variant: 'soft' };

export function FiltersResult({ sx, onReset, children, totalResults, ...other }) {
  const { t } = useTranslate('common');

  return (
    <ResultRoot sx={sx} {...other}>
      <ResultLabel>
        <span>{t('{{count}} results found', { count: totalResults ?? 0 })}</span>
      </ResultLabel>

      <ResultContent>
        {children}

        <Button
          color="error"
          onClick={onReset}
          startIcon={<Iconify icon="solar:trash-bin-trash-bold" />}
        >
          {t('Clear')}
        </Button>
      </ResultContent>
    </ResultRoot>
  );
}

// ----------------------------------------------------------------------

const ResultRoot = styled('div')``;

const ResultLabel = styled('div')(({ theme }) => ({
  ...theme.typography.body2,
  marginBottom: theme.spacing(1.5),
  '& span': { color: theme.vars.palette.text.secondary },
}));

const ResultContent = styled('div')(({ theme }) => ({
  flexGrow: 1,
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: theme.spacing(1),
}));
