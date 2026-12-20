import { useRef, useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import { DataGrid } from '@mui/x-data-grid';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import LinearProgress from '@mui/material/LinearProgress';
import CircularProgress from '@mui/material/CircularProgress';

import { paths } from 'src/routes/paths';

import { fDateTime } from 'src/utils/format-time';

import { useServerTable } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
import {
  stockKeys,
  COUNT_STATUSES,
  saveStockCount,
  postStockCount,
  getErrorMessage,
  fetchStockCount,
  cancelStockCount,
  fetchStockCountItem,
  fetchStockCountItems,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { VariantPicker } from '../variant-picker';
import { parseQty, formatQty, countProgress, formatSignedQty } from '../stock-utils';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'label', direction: 'asc' };

export function CountDetailView({ id }) {
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [confirmPost, setConfirmPost] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const count = useQuery({ queryKey: stockKeys.count(id), queryFn: () => fetchStockCount(id) });

  const table = useServerTable({
    queryKey: (params) => stockKeys.countItems({ ...params, countId: id }),
    fetcher: (params) =>
      fetchStockCountItems({ ...params, filters: { ...params.filters, countId: id } }),
    defaultSort: DEFAULT_SORT,
    defaultPageSize: 50,
    filterKeys: ['state'],
  });

  const c = count.data;
  const isOpen = c?.status === 'open';
  const canCount = can('stock.count') && isOpen;
  const progress = countProgress(c);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: stockKeys.count(id) });
    queryClient.invalidateQueries({ queryKey: ['stock', 'count-items'] });
  };

  // one save at a time, so fast scans add up correctly
  const queue = useRef(Promise.resolve());
  const enqueue = (task) => {
    const next = queue.current.then(task, task);
    queue.current = next.catch(() => {});
    return next;
  };

  const saveCounted = (variantId, countedQty) =>
    enqueue(() =>
      saveStockCount({ id, items: [{ variant_id: variantId, counted_qty: countedQty }] })
    ).then((result) => {
      refresh();
      return result;
    });

  // scanning / picking an item counts one more of it
  const countOne = (option) =>
    enqueue(async () => {
      const line = await fetchStockCountItem(id, option.variant_id);
      const next = (Number(line?.counted_qty) || 0) + 1;
      await saveStockCount({ id, items: [{ variant_id: option.variant_id, counted_qty: next }] });
      return next;
    })
      .then((next) => {
        refresh();
        toast.success(`${option.label}: ${formatQty(next)}`, { duration: 1500 });
      })
      .catch((error) => toast.error(getErrorMessage(error)));

  const post = useMutation({
    mutationFn: () => postStockCount(id),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      setConfirmPost(false);
      toast.success(
        result.corrections
          ? `Posted: ${result.corrections} correction(s), +${formatQty(result.units_added)} / −${formatQty(result.units_removed)}`
          : 'Posted: stock already matched the count'
      );
    },
  });

  const cancel = useMutation({
    mutationFn: () => cancelStockCount(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      setConfirmCancel(false);
      toast.success('Count cancelled');
    },
  });

  if (count.isPending) {
    return (
      <DashboardContent>
        <Skeleton height={360} />
      </DashboardContent>
    );
  }

  if (!c) {
    return (
      <DashboardContent>
        <Alert severity={count.error ? 'error' : 'warning'}>
          {count.error
            ? getErrorMessage(count.error)
            : 'This count doesn’t exist or isn’t at your locations.'}
        </Alert>
      </DashboardContent>
    );
  }

  const expectedHidden = isOpen && c.blind && !can('stock.adjust');
  const uncounted = progress.total - progress.counted;

  const filterDefs = [
    {
      key: 'state',
      label: 'Show',
      allLabel: 'All lines',
      options: [
        { value: 'uncounted', label: 'Not counted yet' },
        { value: 'counted', label: 'Counted' },
        ...(expectedHidden ? [] : [{ value: 'variance', label: 'With a difference' }]),
      ],
    },
  ];

  const columns = [
    {
      field: 'label',
      headerName: 'Item',
      flex: 1.5,
      minWidth: 220,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>
            {row.label}
          </Typography>
          {row.sku && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {row.sku}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'expected',
      headerName: isOpen ? 'On hand now' : 'Expected',
      width: 130,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
      renderCell: ({ row }) =>
        expectedHidden ? (
          <Tooltip title="Hidden: this is a blind count">
            <Iconify icon="solar:eye-closed-bold" sx={{ color: 'text.disabled' }} />
          </Tooltip>
        ) : (
          formatQty(row.expected)
        ),
    },
    {
      field: 'counted_qty',
      headerName: 'Counted',
      width: 170,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) =>
        canCount ? (
          <CountedInput row={row} onSave={(qty) => saveCounted(row.variant_id, qty)} />
        ) : (
          <Typography
            variant="body2"
            sx={{ color: row.counted_qty === null ? 'text.disabled' : undefined }}
          >
            {row.counted_qty === null
              ? c.scope === 'full' && c.status === 'posted'
                ? '0 (not found)'
                : '—'
              : formatQty(row.counted_qty)}
          </Typography>
        ),
    },
    {
      field: 'variance',
      headerName: 'Difference',
      width: 120,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => {
        if (expectedHidden || row.variance === null)
          return <Box sx={{ color: 'text.disabled' }}>—</Box>;
        const v = Number(row.variance);
        return (
          <Typography
            variant="subtitle2"
            sx={{ color: v === 0 ? 'text.disabled' : v < 0 ? 'error.main' : 'success.main' }}
          >
            {v === 0 ? '0' : formatSignedQty(v)}
          </Typography>
        );
      },
    },
    {
      field: 'counted_at',
      headerName: 'Counted at',
      width: 170,
      valueGetter: (value) => (value ? fDateTime(value) : '—'),
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={`Count ${c.number}`}
        links={[
          { name: 'Dashboard', href: paths.dashboard.root },
          { name: 'Stock', href: paths.dashboard.inventory.root },
          { name: 'Counts', href: paths.dashboard.inventory.counts },
          { name: c.number },
        ]}
        action={
          canCount && (
            <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <Button variant="outlined" color="error" onClick={() => setConfirmCancel(true)}>
                Cancel count
              </Button>
              <Button
                variant="contained"
                startIcon={<Iconify icon="solar:check-circle-bold" />}
                disabled={!progress.counted}
                onClick={() => setConfirmPost(true)}
              >
                Post count
              </Button>
            </Box>
          )
        }
        sx={{ mb: 3 }}
      />

      <Card sx={{ p: 3, mb: 3 }}>
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={3}
          sx={{ justifyContent: 'space-between' }}
        >
          <Box>
            <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', mb: 1 }}>
              <Label variant="soft" color={COUNT_STATUSES[c.status]?.color}>
                {COUNT_STATUSES[c.status]?.label}
              </Label>
              <Label variant="soft">{c.scope === 'full' ? 'Full count' : 'Partial count'}</Label>
              {c.blind && <Label variant="soft">Blind</Label>}
            </Box>
            <Typography variant="subtitle1">
              {c.location_name}
              {c.category_name ? ` · ${c.category_name}` : ''}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Started {fDateTime(c.created_at)}
              {c.created_by_name ? ` by ${c.created_by_name}` : ''}
              {c.posted_at
                ? ` · posted ${fDateTime(c.posted_at)}${c.posted_by_name ? ` by ${c.posted_by_name}` : ''}`
                : ''}
            </Typography>
            {c.note && (
              <Typography variant="body2" sx={{ mt: 1 }}>
                {c.note}
              </Typography>
            )}
          </Box>
          <Box sx={{ minWidth: 220 }}>
            <Typography variant="subtitle2">
              {progress.counted} of {progress.total} counted
            </Typography>
            <LinearProgress variant="determinate" value={progress.percent} sx={{ my: 1 }} />
            {c.status === 'posted' && (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {c.corrections
                  ? `${c.corrections} correction(s): +${formatQty(c.units_added)} / −${formatQty(c.units_removed)}`
                  : 'No differences'}
              </Typography>
            )}
          </Box>
        </Stack>
      </Card>

      <Card>
        {canCount && (
          <Box sx={{ px: 2.5, pt: 2.5 }}>
            <VariantPicker
              autoFocus
              placeholder="Scan or search an item to count one more…"
              onPick={countOne}
            />
            <Typography variant="caption" sx={{ display: 'block', mt: 1, color: 'text.secondary' }}>
              Each scan adds 1. Or type the counted quantity on a line below.
              {c.scope === 'partial' ? ' Items not on the list are added when you count them.' : ''}
            </Typography>
          </Box>
        )}

        <ListFilters
          table={table}
          searchPlaceholder="Search name, SKU or barcode…"
          filters={filterDefs}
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
          getRowHeight={() => 'auto'}
          disableRowSelectionOnClick
          disableColumnMenu
          localeText={{
            noRowsLabel:
              c.scope === 'partial' && !table.params.q && !table.filters.state
                ? 'Nothing on this count yet. Scan or search items to count them.'
                : 'No lines match',
          }}
          sx={{
            border: 0,
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      <ConfirmDialog
        open={confirmPost}
        onClose={() => setConfirmPost(false)}
        title={`Post ${c.number}?`}
        content={
          <>
            Stock at {c.location_name} is set to the counted quantities (compared with what’s on
            hand when you post).
            {uncounted > 0 &&
              (c.scope === 'full' ? (
                <Alert severity="warning" sx={{ mt: 2 }}>
                  {uncounted} item(s) weren’t counted. A full count sets them to 0.
                </Alert>
              ) : (
                <Alert severity="info" sx={{ mt: 2 }}>
                  {uncounted} item(s) weren’t counted and stay as they are.
                </Alert>
              ))}
          </>
        }
        action={
          <Button variant="contained" loading={post.isPending} onClick={() => post.mutate()}>
            Post count
          </Button>
        }
      />

      <ConfirmDialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title={`Cancel ${c.number}?`}
        content="Nothing changes in stock. The counted quantities stay on the cancelled count."
        action={
          <Button
            variant="contained"
            color="error"
            loading={cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            Cancel count
          </Button>
        }
      />
    </DashboardContent>
  );
}

// ----------------------------------------------------------------------

/** Counted quantity of one line: saves on Enter or when leaving the field. */
function CountedInput({ row, onSave }) {
  const saved = row.counted_qty === null ? '' : formatQty(row.counted_qty).replace(/,/g, '');
  const [value, setValue] = useState(saved);
  const [state, setState] = useState('idle');

  useEffect(() => setValue(saved), [saved]);

  const parsed = value.trim() === '' ? null : parseQty(value);
  const invalid = value.trim() !== '' && (parsed === null || parsed < 0);

  const commit = async () => {
    if (invalid || value === saved) return;
    setState('saving');
    try {
      await onSave(parsed);
      setState('saved');
    } catch (error) {
      setState('idle');
      setValue(saved);
      toast.error(getErrorMessage(error));
    }
  };

  return (
    <TextField
      size="small"
      value={value}
      placeholder="—"
      error={invalid}
      onChange={(e) => {
        setValue(e.target.value);
        setState('idle');
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.target.blur();
      }}
      slotProps={{
        htmlInput: {
          inputMode: 'decimal',
          'aria-label': `Counted quantity of ${row.label}`,
          style: { textAlign: 'right' },
        },
        input: {
          endAdornment:
            state === 'saving' ? (
              <CircularProgress size={14} />
            ) : state === 'saved' ? (
              <Iconify icon="eva:checkmark-fill" width={16} sx={{ color: 'success.main' }} />
            ) : null,
        },
      }}
      sx={{ width: 130 }}
    />
  );
}
