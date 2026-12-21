import { useState } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Dialog from '@mui/material/Dialog';
import Button from '@mui/material/Button';
import { DataGrid } from '@mui/x-data-grid';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';

import { fFromNow, fDateTime } from 'src/utils/format-time';

import { useServerTable } from 'src/hooks';
import { tKey, useTranslate, gridLocaleText } from 'src/locales';
import { appErrorKeys, fetchAppErrors, getErrorMessage } from 'src/api';

import { Label } from 'src/components/label';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

// ----------------------------------------------------------------------

const SOURCES = {
  web: { label: tKey('Browser'), color: 'info' },
  desktop: { label: tKey('Desktop app'), color: 'secondary' },
  'desktop-main': { label: tKey('Desktop app (system)'), color: 'warning' },
};

const PERIODS = {
  day: tKey('Last 24 hours'),
  week: tKey('Last 7 days'),
  month: tKey('Last 30 days'),
};

const DEFAULT_SORT = { field: 'last_seen_at', direction: 'desc' };

function When({ value }) {
  return (
    <Box sx={{ height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <Typography variant="body2">{fDateTime(value)}</Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {fFromNow(value)}
      </Typography>
    </Box>
  );
}

/**
 * Settings > App errors: unexpected errors the app reported while someone was signed in
 * (src/monitoring → log_app_error). The same error from the same person within an hour is one
 * row with a count.
 */
export function SettingsAppErrorsView() {
  const { t } = useTranslate('settings');
  const [open, setOpen] = useState(null);

  const table = useServerTable({
    queryKey: appErrorKeys.list,
    fetcher: fetchAppErrors,
    defaultSort: DEFAULT_SORT,
    defaultPageSize: 25,
    filterKeys: ['source', 'period'],
  });

  const columns = [
    {
      field: 'last_seen_at',
      headerName: t('Last seen'),
      width: 180,
      renderCell: ({ row }) => <When value={row.last_seen_at} />,
    },
    {
      field: 'message',
      headerName: t('Error'),
      flex: 2,
      minWidth: 260,
      sortable: false,
      renderCell: ({ row }) => (
        <Box
          sx={{
            height: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
          }}
        >
          <Typography variant="body2" noWrap>
            {row.kind ? `${row.kind}: ` : ''}
            {row.message}
          </Typography>
          <Typography variant="caption" noWrap sx={{ color: 'text.secondary' }}>
            {row.route ?? ''}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'source',
      headerName: t('Where'),
      width: 190,
      sortable: false,
      renderCell: ({ row }) => (
        <Box
          sx={{
            height: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 0.5,
          }}
        >
          <Label
            variant="soft"
            color={SOURCES[row.source]?.color ?? 'default'}
            sx={{ alignSelf: 'flex-start' }}
          >
            {SOURCES[row.source] ? t(SOURCES[row.source].label) : row.source}
          </Label>
          <Typography variant="caption" noWrap sx={{ color: 'text.secondary' }}>
            {row.location_name ?? ''}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'staff_name',
      headerName: t('Who'),
      flex: 1,
      minWidth: 140,
      sortable: false,
      valueGetter: (_v, row) => row.staff_name ?? '—',
    },
    {
      field: 'occurrences',
      headerName: t('Times'),
      width: 90,
      type: 'number',
    },
    {
      field: 'release',
      headerName: t('Version'),
      width: 100,
      sortable: false,
      valueGetter: (_v, row) => row.release ?? '',
    },
  ];

  const filterDefs = [
    {
      key: 'period',
      label: t('Seen'),
      allLabel: t('Any time'),
      options: Object.entries(PERIODS).map(([value, label]) => ({ value, label: t(label) })),
    },
    {
      key: 'source',
      label: t('Where'),
      allLabel: t('Anywhere'),
      minWidth: 190,
      options: Object.entries(SOURCES).map(([value, { label }]) => ({ value, label: t(label) })),
    },
  ];

  const hasFilters = Object.keys(table.filters).length > 0 || Boolean(table.q);

  return (
    <>
      <Alert severity="info" sx={{ mb: 3 }}>
        {t(
          'Unexpected errors the app ran into while someone was signed in. Mistakes people make (a wrong PIN, a missing permission, a form not filled in) aren’t listed. Your support contact may also see them in their error monitoring.'
        )}
      </Alert>

      <Card>
        <ListFilters
          table={table}
          filters={filterDefs}
          searchPlaceholder={t('Search errors, pages, people…')}
        />
        <ListFiltersResult table={table} filters={filterDefs} />

        {table.error && (
          <Alert severity="error" sx={{ mx: 2.5, mb: 2 }}>
            {getErrorMessage(table.error)}
          </Alert>
        )}

        <DataGrid
          {...table.gridProps}
          columns={columns}
          autoHeight
          rowHeight={64}
          disableRowSelectionOnClick
          disableColumnMenu
          onRowClick={({ row }) => setOpen(row)}
          localeText={{
            ...gridLocaleText(),
            noRowsLabel: hasFilters ? t('No errors match these filters') : t('No errors reported'),
          }}
          sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
        />
      </Card>

      {open && <AppErrorDialog error={open} onClose={() => setOpen(null)} />}
    </>
  );
}

// ----------------------------------------------------------------------

function Fact({ label, children }) {
  return (
    <Stack direction="row" spacing={2}>
      <Typography variant="body2" sx={{ width: 120, flexShrink: 0, color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>
        {children}
      </Typography>
    </Stack>
  );
}

function AppErrorDialog({ error, onClose }) {
  const { t } = useTranslate('settings');
  const context = error.context && Object.keys(error.context).length ? error.context : null;

  return (
    <Dialog open fullWidth maxWidth="md" onClose={onClose}>
      <DialogTitle sx={{ wordBreak: 'break-word' }}>
        {error.kind ? `${error.kind}: ` : ''}
        {error.message}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1}>
          <Fact label={t('Where')}>
            {SOURCES[error.source] ? t(SOURCES[error.source].label) : error.source}
            {error.location_name ? ` · ${error.location_name}` : ''}
          </Fact>
          <Fact label={t('Page')}>{error.route ?? '—'}</Fact>
          <Fact label={t('Who')}>{error.staff_name ?? '—'}</Fact>
          <Fact label={t('Times')}>
            {t('{{count}} times (first {{first}}, last {{last}})', {
              count: error.occurrences,
              first: fDateTime(error.first_seen_at),
              last: fDateTime(error.last_seen_at),
            })}
          </Fact>
          <Fact label={t('Version')}>{error.release ?? '—'}</Fact>
          <Fact label={t('Device')}>{error.user_agent ?? '—'}</Fact>
          <Fact label={t('Reference')}>{error.fingerprint}</Fact>
        </Stack>

        {error.stack && (
          <Box
            component="pre"
            sx={{
              mt: 2,
              p: 1.5,
              borderRadius: 1,
              overflow: 'auto',
              maxHeight: 280,
              typography: 'caption',
              fontFamily: 'monospace',
              bgcolor: 'background.neutral',
            }}
          >
            {error.stack}
          </Box>
        )}
        {context && (
          <Box
            component="pre"
            sx={{
              mt: 2,
              p: 1.5,
              borderRadius: 1,
              overflow: 'auto',
              maxHeight: 200,
              typography: 'caption',
              fontFamily: 'monospace',
              bgcolor: 'background.neutral',
            }}
          >
            {JSON.stringify(context, null, 2)}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Close')}</Button>
      </DialogActions>
    </Dialog>
  );
}
