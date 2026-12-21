import { useState } from 'react';

import Box from '@mui/material/Box';
import Badge from '@mui/material/Badge';
import Button from '@mui/material/Button';
import Popover from '@mui/material/Popover';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import InputAdornment from '@mui/material/InputAdornment';

import { useTranslate } from 'src/locales';

import { Iconify } from 'src/components/iconify';

import { CLIENT_STAT_FILTERS } from './client-utils';

// ----------------------------------------------------------------------

/** "More filters": spent, visits and last visit ranges (applied together). */
export function ClientStatFilters({ table, currencySymbol = '$' }) {
  const { t } = useTranslate('clients');
  const [anchor, setAnchor] = useState(null);
  const [draft, setDraft] = useState({});

  const active = CLIENT_STAT_FILTERS.filter((f) => table.filters[f.key]).length;

  const open = (event) => {
    setDraft(
      Object.fromEntries(CLIENT_STAT_FILTERS.map((f) => [f.key, table.filters[f.key] ?? '']))
    );
    setAnchor(event.currentTarget);
  };

  const apply = (values) => {
    table.setFilters(
      Object.fromEntries(CLIENT_STAT_FILTERS.map((f) => [f.key, values[f.key] ?? '']))
    );
    setAnchor(null);
  };

  const field = (f) => (
    <TextField
      key={f.key}
      size="small"
      label={t(f.label)}
      type={f.type === 'date' ? 'date' : 'number'}
      value={draft[f.key] ?? ''}
      onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
      slotProps={{
        inputLabel: { shrink: true },
        htmlInput: f.type === 'date' ? {} : { min: 0, step: f.type === 'count' ? 1 : 'any' },
        input:
          f.type === 'money'
            ? { startAdornment: <InputAdornment position="start">{currencySymbol}</InputAdornment> }
            : undefined,
      }}
    />
  );

  return (
    <>
      <Badge color="primary" badgeContent={active} invisible={!active}>
        <Button
          color="inherit"
          variant="outlined"
          startIcon={<Iconify icon="ic:round-filter-list" />}
          onClick={open}
          sx={{ height: 54 }}
        >
          {t('Spent & visits')}
        </Button>
      </Badge>

      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { p: 2.5, width: 380, maxWidth: 'calc(100vw - 32px)' } } }}
      >
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            apply(draft);
          }}
        >
          <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mb: 2 }}>
            {t(
              'Spent is net of refunds, in the base currency. Last visit filters leave out clients who never came.'
            )}
          </Typography>
          <Box sx={{ gap: 2, display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
            {CLIENT_STAT_FILTERS.map(field)}
          </Box>
          <Box sx={{ mt: 2.5, gap: 1, display: 'flex', justifyContent: 'flex-end' }}>
            <Button color="inherit" onClick={() => apply({})}>
              {t('Clear')}
            </Button>
            <Button type="submit" variant="contained">
              {t('Apply')}
            </Button>
          </Box>
        </Box>
      </Popover>
    </>
  );
}
