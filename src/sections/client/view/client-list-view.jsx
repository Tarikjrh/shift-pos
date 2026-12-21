import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDate } from 'src/utils/format-time';
import { formatPhone } from 'src/utils/phone';

import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useServerTable } from 'src/hooks';
import { useTranslate, gridLocaleText } from 'src/locales';
import {
  clientKeys,
  deleteClient,
  fetchClients,
  restoreClient,
  getErrorMessage,
  CLIENT_FILTER_KEYS,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { ClientFormDialog } from '../client-form-dialog';
import { ClientTagsDialog } from '../client-tags-dialog';
import { ClientStatFilters } from '../client-stat-filters';
import { useClientTags, ClientTagLabels } from '../client-tags';
import { MONTHS, CONSENT_OPTIONS, CONSENT_CHANNELS, CLIENT_STAT_FILTERS } from '../client-utils';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'full_name', direction: 'asc' };

export function ClientListView() {
  const { t } = useTranslate('clients');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format, base } = useCurrencies();
  const { live: liveTags, byId: tagsById } = useClientTags();

  const [adding, setAdding] = useState(false);
  const [editingTags, setEditingTags] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const table = useServerTable({
    queryKey: clientKeys.list,
    fetcher: fetchClients,
    defaultSort: DEFAULT_SORT,
    filterKeys: CLIENT_FILTER_KEYS,
  });

  const changed = (message) => {
    queryClient.invalidateQueries({ queryKey: clientKeys.all });
    toast.success(message);
  };

  const remove = useMutation({
    mutationFn: (c) => deleteClient(c.id),
    onSuccess: (_d, c) => {
      changed(t('{{name}} deleted', { name: c.full_name }));
      setDeleting(null);
    },
  });
  const restore = useMutation({
    mutationFn: (c) => restoreClient(c.id),
    onSuccess: (_d, c) => changed(t('{{name}} restored', { name: c.full_name })),
  });

  const baseCode = base?.code;
  const money = (value) => format(value, baseCode);

  const selectFilters = [
    {
      key: 'tag',
      label: t('Tag'),
      allLabel: t('Any tag'),
      minWidth: 150,
      options: liveTags.map((tag) => ({ value: tag.id, label: tag.name })),
    },
    {
      key: 'consent',
      label: t('Marketing'),
      allLabel: t('Any'),
      minWidth: 170,
      options: CONSENT_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) })),
    },
    {
      key: 'month',
      label: t('Birthday month'),
      allLabel: t('Any month'),
      minWidth: 160,
      options: MONTHS.map((m, i) => ({ value: String(i + 1), label: t(m) })),
    },
    ...(can('clients.delete')
      ? [
          {
            key: 'status',
            label: t('Status'),
            allLabel: t('Not deleted'),
            minWidth: 140,
            options: [{ value: 'deleted', label: t('Deleted') }],
          },
        ]
      : []),
  ];

  const statDefs = CLIENT_STAT_FILTERS.map((f) => ({
    key: f.key,
    label: t(f.label),
    formatValue: (v) => (f.type === 'money' ? money(v) : f.type === 'date' ? fDate(v) : v),
  }));

  const columns = [
    {
      field: 'full_name',
      headerName: t('Client'),
      flex: 1.4,
      minWidth: 220,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>
            {row.full_name}
          </Typography>
          <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
            {[formatPhone(row.phone), row.email].filter(Boolean).join(' · ') || t('No contact')}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'tag_ids',
      headerName: t('Tags'),
      flex: 1,
      minWidth: 160,
      sortable: false,
      renderCell: ({ row }) => <ClientTagLabels tagIds={row.tag_ids} byId={tagsById} max={3} />,
    },
    {
      field: 'visit_count',
      headerName: t('Visits'),
      width: 90,
      align: 'right',
      headerAlign: 'right',
    },
    {
      field: 'total_spent',
      headerName: t('Spent'),
      width: 120,
      align: 'right',
      headerAlign: 'right',
      valueGetter: (value) => money(value),
    },
    {
      field: 'avg_ticket',
      headerName: t('Avg ticket'),
      width: 120,
      align: 'right',
      headerAlign: 'right',
      valueGetter: (value) => (value === null ? '—' : money(value)),
    },
    {
      field: 'last_visit_at',
      headerName: t('Last visit'),
      width: 130,
      valueGetter: (value) => (value ? fDate(value) : t('Never')),
    },
    {
      field: 'consent',
      headerName: t('Marketing'),
      width: 120,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 0.75, display: 'flex' }}>
          {CONSENT_CHANNELS.map((c) => (
            <Tooltip
              key={c.key}
              title={
                row[`${c.key}_consent`]
                  ? t('{{channel}}: agreed', { channel: t(c.label) })
                  : t('{{channel}}: not agreed', { channel: t(c.label) })
              }
            >
              <Iconify
                icon={c.icon}
                width={18}
                sx={{ color: row[`${c.key}_consent`] ? 'success.main' : 'text.disabled' }}
              />
            </Tooltip>
          ))}
        </Box>
      ),
    },
    {
      field: 'status',
      headerName: '',
      width: 90,
      sortable: false,
      renderCell: ({ row }) =>
        row.deleted_at && (
          <Label variant="soft" color="error">
            {t('Deleted')}
          </Label>
        ),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 60,
      getActions: ({ row }) =>
        [
          <GridActionsCellItem
            key="open"
            showInMenu
            icon={<Iconify icon="solar:eye-bold" />}
            label={t('Open')}
            onClick={() => router.push(paths.dashboard.clients.detail(row.id))}
          />,
          can('clients.delete') && !row.deleted_at && (
            <GridActionsCellItem
              key="delete"
              showInMenu
              icon={<Iconify icon="solar:trash-bin-trash-bold" />}
              label={t('Delete')}
              sx={{ color: 'error.main' }}
              onClick={() => setDeleting(row)}
            />
          ),
          can('clients.delete') && row.deleted_at && (
            <GridActionsCellItem
              key="restore"
              showInMenu
              icon={<Iconify icon="solar:restart-bold" />}
              label={t('Restore')}
              onClick={() => restore.mutate(row)}
            />
          ),
        ].filter(Boolean),
    },
  ];

  const filtered = table.params.q || Object.keys(table.filters).length;

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Clients')}
        links={[{ name: t('Dashboard'), href: paths.dashboard.root }, { name: t('Clients') }]}
        action={
          <Box sx={{ gap: 1, display: 'flex' }}>
            {can('clients.manage') && (
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<Iconify icon="solar:tag-horizontal-bold-duotone" />}
                onClick={() => setEditingTags(true)}
              >
                {t('Tags')}
              </Button>
            )}
            {can('clients.manage') && (
              <Button
                variant="contained"
                startIcon={<Iconify icon="mingcute:add-line" />}
                onClick={() => setAdding(true)}
              >
                {t('Add client')}
              </Button>
            )}
          </Box>
        }
        sx={{ mb: 3 }}
      />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search name, phone or email…')}
          filters={selectFilters}
        >
          <ClientStatFilters table={table} currencySymbol={base?.symbol ?? '$'} />
        </ListFilters>
        <ListFiltersResult table={table} filters={[...selectFilters, ...statDefs]} />

        {table.error && (
          <Alert severity="error" sx={{ mx: 2.5, mb: 2 }}>
            {getErrorMessage(table.error)}
          </Alert>
        )}

        <DataGrid
          {...table.gridProps}
          columns={columns}
          autoHeight
          getRowHeight={() => 'auto'}
          disableRowSelectionOnClick
          disableColumnMenu
          // deleted clients open too: their profile offers Restore
          onRowClick={({ row }) => router.push(paths.dashboard.clients.detail(row.id))}
          localeText={{
            ...gridLocaleText(),
            noRowsLabel: filtered ? t('Nothing matches these filters') : t('No clients yet'),
          }}
          sx={{
            border: 0,
            '& .MuiDataGrid-row': { cursor: 'pointer' },
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      {adding && (
        <ClientFormDialog
          client={null}
          onClose={() => setAdding(false)}
          onSaved={(saved) => router.push(paths.dashboard.clients.detail(saved.id))}
        />
      )}

      {editingTags && <ClientTagsDialog onClose={() => setEditingTags(false)} />}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={t('Delete {{name}}?', { name: deleting?.full_name })}
        content={t(
          'Their past sales stay. They can be restored from the Deleted filter; their phone number is free for another client meanwhile.'
        )}
        action={
          <Button
            variant="contained"
            color="error"
            loading={remove.isPending}
            onClick={() => remove.mutate(deleting)}
          >
            {t('Delete')}
          </Button>
        }
      />
    </DashboardContent>
  );
}
