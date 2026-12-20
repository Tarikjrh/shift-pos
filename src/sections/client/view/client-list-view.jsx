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
      changed(`${c.full_name} deleted`);
      setDeleting(null);
    },
  });
  const restore = useMutation({
    mutationFn: (c) => restoreClient(c.id),
    onSuccess: (_d, c) => changed(`${c.full_name} restored`),
  });

  const baseCode = base?.code;
  const money = (value) => format(value, baseCode);

  const selectFilters = [
    {
      key: 'tag',
      label: 'Tag',
      allLabel: 'Any tag',
      minWidth: 150,
      options: liveTags.map((t) => ({ value: t.id, label: t.name })),
    },
    {
      key: 'consent',
      label: 'Marketing',
      allLabel: 'Any',
      minWidth: 170,
      options: CONSENT_OPTIONS,
    },
    {
      key: 'month',
      label: 'Birthday month',
      allLabel: 'Any month',
      minWidth: 160,
      options: MONTHS.map((m, i) => ({ value: String(i + 1), label: m })),
    },
    ...(can('clients.delete')
      ? [
          {
            key: 'status',
            label: 'Status',
            allLabel: 'Not deleted',
            minWidth: 140,
            options: [{ value: 'deleted', label: 'Deleted' }],
          },
        ]
      : []),
  ];

  const statDefs = CLIENT_STAT_FILTERS.map((f) => ({
    key: f.key,
    label: f.label,
    formatValue: (v) => (f.type === 'money' ? money(v) : f.type === 'date' ? fDate(v) : v),
  }));

  const columns = [
    {
      field: 'full_name',
      headerName: 'Client',
      flex: 1.4,
      minWidth: 220,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>
            {row.full_name}
          </Typography>
          <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
            {[formatPhone(row.phone), row.email].filter(Boolean).join(' · ') || 'No contact'}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'tag_ids',
      headerName: 'Tags',
      flex: 1,
      minWidth: 160,
      sortable: false,
      renderCell: ({ row }) => <ClientTagLabels tagIds={row.tag_ids} byId={tagsById} max={3} />,
    },
    {
      field: 'visit_count',
      headerName: 'Visits',
      width: 90,
      align: 'right',
      headerAlign: 'right',
    },
    {
      field: 'total_spent',
      headerName: 'Spent',
      width: 120,
      align: 'right',
      headerAlign: 'right',
      valueGetter: (value) => money(value),
    },
    {
      field: 'avg_ticket',
      headerName: 'Avg ticket',
      width: 120,
      align: 'right',
      headerAlign: 'right',
      valueGetter: (value) => (value === null ? '—' : money(value)),
    },
    {
      field: 'last_visit_at',
      headerName: 'Last visit',
      width: 130,
      valueGetter: (value) => (value ? fDate(value) : 'Never'),
    },
    {
      field: 'consent',
      headerName: 'Marketing',
      width: 120,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 0.75, display: 'flex' }}>
          {CONSENT_CHANNELS.map((c) => (
            <Tooltip
              key={c.key}
              title={`${c.label}: ${row[`${c.key}_consent`] ? 'agreed' : 'not agreed'}`}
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
            Deleted
          </Label>
        ),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 60,
      getActions: ({ row }) =>
        [
          !row.deleted_at && (
            <GridActionsCellItem
              key="open"
              showInMenu
              icon={<Iconify icon="solar:eye-bold" />}
              label="Open"
              onClick={() => router.push(paths.dashboard.clients.detail(row.id))}
            />
          ),
          can('clients.delete') && !row.deleted_at && (
            <GridActionsCellItem
              key="delete"
              showInMenu
              icon={<Iconify icon="solar:trash-bin-trash-bold" />}
              label="Delete"
              sx={{ color: 'error.main' }}
              onClick={() => setDeleting(row)}
            />
          ),
          can('clients.delete') && row.deleted_at && (
            <GridActionsCellItem
              key="restore"
              showInMenu
              icon={<Iconify icon="solar:restart-bold" />}
              label="Restore"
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
        heading="Clients"
        links={[{ name: 'Dashboard', href: paths.dashboard.root }, { name: 'Clients' }]}
        action={
          <Box sx={{ gap: 1, display: 'flex' }}>
            {can('clients.manage') && (
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<Iconify icon="solar:tag-horizontal-bold-duotone" />}
                onClick={() => setEditingTags(true)}
              >
                Tags
              </Button>
            )}
            {can('clients.manage') && (
              <Button
                variant="contained"
                startIcon={<Iconify icon="mingcute:add-line" />}
                onClick={() => setAdding(true)}
              >
                Add client
              </Button>
            )}
          </Box>
        }
        sx={{ mb: 3 }}
      />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder="Search name, phone or email…"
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
          onRowClick={({ row }) =>
            !row.deleted_at && router.push(paths.dashboard.clients.detail(row.id))
          }
          localeText={{
            noRowsLabel: filtered ? 'Nothing matches these filters' : 'No clients yet',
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
        title={`Delete ${deleting?.full_name}?`}
        content="Their past sales stay. They can be restored from the Deleted filter; their phone number is free for another client meanwhile."
        action={
          <Button
            variant="contained"
            color="error"
            loading={remove.isPending}
            onClick={() => remove.mutate(deleting)}
          >
            Delete
          </Button>
        }
      />
    </DashboardContent>
  );
}
