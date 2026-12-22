import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import TableRow from '@mui/material/TableRow';
import Skeleton from '@mui/material/Skeleton';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import TableContainer from '@mui/material/TableContainer';

import { paths } from 'src/routes/paths';
import { useRouter, useSearchParams } from 'src/routes/hooks';

import { useTranslate } from 'src/locales';
import { useWorkingLocation } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
import {
  stockKeys,
  fetchOnHand,
  businessKeys,
  fetchBusiness,
  getErrorMessage,
  fetchStockLevels,
  sendStockTransfer,
  saveStockTransfer,
  fetchStockTransfer,
  fetchStockTransferItems,
  fetchTransferDestinations,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { VariantPicker } from '../variant-picker';
import { parseQty, formatQty, allowsNegativeStock, negativeStockNotice } from '../stock-utils';

// ----------------------------------------------------------------------

/** New transfer, or edit a draft (id). Save as a draft, or save and send. */
export function TransferEditView({ id }) {
  const { t } = useTranslate('inventory');
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const working = useWorkingLocation();

  const [fromId, setFromId] = useState(searchParams.get('from') ?? '');
  const [toId, setToId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]);
  const [tried, setTried] = useState(false);
  const [triedSend, setTriedSend] = useState(false);
  const [loaded, setLoaded] = useState(!id);

  const existing = useQuery({
    queryKey: stockKeys.transfer(id),
    queryFn: () => fetchStockTransfer(id),
    enabled: !!id,
  });
  const existingItems = useQuery({
    queryKey: stockKeys.transferItems(id),
    queryFn: () => fetchStockTransferItems(id),
    enabled: !!id,
  });

  useEffect(() => {
    if (id && !loaded && existing.data && existingItems.data) {
      setFromId(existing.data.from_location_id);
      setToId(existing.data.to_location_id);
      setNote(existing.data.note ?? '');
      setLines(
        existingItems.data.map((item) => ({
          variant_id: item.variant_id,
          label: item.label,
          sku: item.sku,
          value: String(Number(item.quantity)),
        }))
      );
      setLoaded(true);
    }
  }, [id, loaded, existing.data, existingItems.data]);

  // a new transfer starts from the working location
  useEffect(() => {
    if (!id && !fromId && working.locationId) setFromId(working.locationId);
  }, [id, fromId, working.locationId]);

  const destinations = useQuery({
    queryKey: stockKeys.destinations,
    queryFn: fetchTransferDestinations,
  });
  const business = useQuery({ queryKey: businessKeys.detail, queryFn: fetchBusiness });
  const from = working.locations.find((l) => l.id === fromId);
  const allowsNegative = allowsNegativeStock(business.data, from);

  // ?variant=<id>: start with that item (from the stock list)
  const preset = !id ? searchParams.get('variant') : null;
  const presetLevel = useQuery({
    queryKey: stockKeys.levels({ preset, fromId }),
    queryFn: () =>
      fetchStockLevels({
        page: 0,
        pageSize: 1,
        q: '',
        filters: { variantId: preset, locationId: fromId },
      }),
    enabled: !!preset && !!fromId,
  });
  useEffect(() => {
    const row = presetLevel.data?.rows?.[0];
    if (row) {
      setLines((prev) =>
        prev.some((l) => l.variant_id === row.variant_id)
          ? prev
          : [...prev, { variant_id: row.variant_id, label: row.label, sku: row.sku, value: '' }]
      );
    }
  }, [presetLevel.data]);

  const variantIds = lines.map((l) => l.variant_id);
  const onHand = useQuery({
    queryKey: stockKeys.onHand(fromId, variantIds),
    queryFn: () => fetchOnHand(fromId, variantIds),
    enabled: !!fromId && variantIds.length > 0,
  });

  const lineErrors = lines.map((line) => {
    const qty = parseQty(line.value);
    if (qty === null || qty <= 0) return t('Enter how many to send');
    return null;
  });
  const notices = lines.map((line) => {
    const qty = parseQty(line.value);
    if (qty === null || qty <= 0 || !onHand.data) return null;
    return negativeStockNotice((onHand.data[line.variant_id] ?? 0) - qty, allowsNegative);
  });

  const formError = !fromId
    ? t('Pick where the stock comes from.')
    : !toId
      ? t('Pick where the stock goes.')
      : fromId === toId
        ? t('A transfer goes to another location.')
        : !lines.length
          ? t('Add at least one item.')
          : lineErrors.some(Boolean)
            ? t('Fix the highlighted lines.')
            : null;

  const save = useMutation({
    meta: { silent: true },
    mutationFn: async ({ send }) => {
      const saved = await saveStockTransfer({
        id: id ?? null,
        from_location_id: fromId,
        to_location_id: toId,
        note: note.trim() || null,
        items: lines.map((line) => ({
          variant_id: line.variant_id,
          quantity: parseQty(line.value),
        })),
      });
      if (!send) return { saved };
      try {
        return { saved, sent: await sendStockTransfer(saved.id) };
      } catch (error) {
        // the draft is saved even if sending failed
        return { saved, sendError: error };
      }
    },
    onSuccess: ({ saved, sent, sendError }) => {
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      if (sendError) {
        toast.error(
          t('Saved {{number}} as a draft, but it wasn’t sent: {{error}}', {
            number: saved.number,
            error: getErrorMessage(sendError),
          })
        );
      } else if (sent) {
        toast.success(t('Transfer {{number}} sent', { number: saved.number }));
        if (sent.negative?.length) {
          toast.warning(t('Now below zero: {{items}}', { items: sent.negative.join(', ') }));
        }
      } else {
        toast.success(t('Draft {{number}} saved', { number: saved.number }));
      }
      router.push(paths.dashboard.inventory.transfer(saved.id));
    },
  });

  const submit = (send) => {
    setTried(true);
    setTriedSend(send);
    if (formError) return;
    if (send && notices.some((n) => n?.severity === 'error')) return;
    save.mutate({ send });
  };

  const setLine = (index, patch) =>
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  if (id && (existing.isPending || existingItems.isPending)) {
    return (
      <DashboardContent maxWidth="lg">
        <Skeleton height={320} />
      </DashboardContent>
    );
  }

  if (id && existing.data && (existing.data.status !== 'draft' || !existing.data.at_from)) {
    return (
      <DashboardContent maxWidth="lg">
        <Alert
          severity="info"
          action={
            <Button
              color="inherit"
              onClick={() => router.push(paths.dashboard.inventory.transfer(id))}
            >
              {t('Open')}
            </Button>
          }
        >
          {t('Only a draft can be changed, from the sending location.')}
        </Alert>
      </DashboardContent>
    );
  }

  return (
    <DashboardContent maxWidth="lg">
      <CustomBreadcrumbs
        heading={
          id
            ? t('Edit transfer {{number}}', { number: existing.data?.number ?? '' })
            : t('New transfer')
        }
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Stock'), href: paths.dashboard.inventory.root },
          { name: t('Transfers'), href: paths.dashboard.inventory.transfers },
          { name: id ? existing.data?.number : t('New') },
        ]}
        sx={{ mb: 3 }}
      />

      {(existing.error || destinations.error) && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {getErrorMessage(existing.error ?? destinations.error)}
        </Alert>
      )}

      <Card sx={{ p: 3, mb: 3 }}>
        <Box
          sx={{ gap: 2.5, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr auto 1fr' } }}
        >
          <TextField
            select
            label={t('From')}
            value={fromId}
            onChange={(e) => setFromId(e.target.value)}
            error={tried && !fromId}
          >
            {working.locations.map((l) => (
              <MenuItem key={l.id} value={l.id}>
                {l.name}
              </MenuItem>
            ))}
          </TextField>
          <Iconify
            icon="eva:arrow-forward-fill"
            sx={{
              alignSelf: 'center',
              '[dir="rtl"] &': { transform: 'scaleX(-1)' },
              color: 'text.disabled',
              display: { xs: 'none', md: 'block' },
            }}
          />
          <TextField
            select
            label={t('To')}
            value={destinations.data ? toId : ''}
            onChange={(e) => setToId(e.target.value)}
            error={tried && (!toId || toId === fromId)}
          >
            {(destinations.data ?? [])
              .filter((l) => l.id !== fromId)
              .map((l) => (
                <MenuItem key={l.id} value={l.id}>
                  {l.name}
                  <Typography
                    component="span"
                    variant="caption"
                    sx={{ ml: 1, color: 'text.secondary' }}
                  >
                    {l.type === 'warehouse' ? t('Warehouse') : t('Store')}
                  </Typography>
                </MenuItem>
              ))}
          </TextField>
          <TextField
            label={t('Note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('Optional, e.g. restock for the weekend')}
            slotProps={{ htmlInput: { maxLength: 500 } }}
            sx={{ gridColumn: '1 / -1' }}
          />
        </Box>
      </Card>

      <Card>
        <Box sx={{ p: 2.5 }}>
          <VariantPicker
            locationId={fromId}
            excludeIds={variantIds}
            disabled={!fromId}
            onPick={(option) =>
              setLines((prev) => [
                ...prev,
                { variant_id: option.variant_id, label: option.label, sku: option.sku, value: '' },
              ])
            }
          />
        </Box>

        {lines.length > 0 ? (
          <TableContainer>
            <Table size="small" sx={{ minWidth: 600 }}>
              <TableHead>
                <TableRow>
                  <TableCell>{t('Item')}</TableCell>
                  <TableCell align="right">
                    {from
                      ? t('On hand at {{location}}', { location: from.name })
                      : t('On hand at the source')}
                  </TableCell>
                  <TableCell>{t('Quantity to send')}</TableCell>
                  <TableCell width={48} />
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line, index) => {
                  const error = tried ? lineErrors[index] : null;
                  const notice = notices[index];
                  return (
                    <TableRow key={line.variant_id}>
                      <TableCell>
                        <Typography variant="subtitle2">{line.label}</Typography>
                        {line.sku && (
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {line.sku}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        {onHand.isPending ? '…' : formatQty(onHand.data?.[line.variant_id] ?? 0)}
                      </TableCell>
                      <TableCell>
                        <TextField
                          size="small"
                          value={line.value}
                          onChange={(e) => setLine(index, { value: e.target.value })}
                          error={!!error || notice?.severity === 'error'}
                          helperText={error ?? notice?.message ?? ' '}
                          placeholder={t('Qty')}
                          slotProps={{
                            htmlInput: {
                              inputMode: 'decimal',
                              'aria-label': t('Quantity of {{item}}', { item: line.label }),
                            },
                            formHelperText: {
                              sx: {
                                mx: 0,
                                color:
                                  notice?.severity === 'warning' && !error
                                    ? 'warning.main'
                                    : undefined,
                              },
                            },
                          }}
                          sx={{ width: 260 }}
                        />
                      </TableCell>
                      <TableCell>
                        <IconButton
                          aria-label={t('Remove {{item}}', { item: line.label })}
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                        >
                          <Iconify icon="solar:trash-bin-trash-bold" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          <Typography variant="body2" sx={{ px: 2.5, pb: 3, color: 'text.secondary' }}>
            {t('Search or scan the items to send.')}
          </Typography>
        )}
      </Card>

      {tried && formError && (
        <Alert severity="error" sx={{ mt: 3 }}>
          {formError}
        </Alert>
      )}
      {tried && !formError && triedSend && notices.some((n) => n?.severity === 'error') && (
        <Alert severity="error" sx={{ mt: 3 }}>
          {from
            ? t(
                'Some items don’t have enough stock at {{location}} to send. Lower the quantities, or save a draft and send it later.',
                { location: from.name }
              )
            : t(
                'Some items don’t have enough stock at the source to send. Lower the quantities, or save a draft and send it later.'
              )}
        </Alert>
      )}
      {save.error && (
        <Alert severity="error" sx={{ mt: 3 }}>
          {getErrorMessage(save.error)}
        </Alert>
      )}

      <Stack
        direction="row"
        spacing={1.5}
        sx={{ mt: 3, justifyContent: 'flex-end', flexWrap: 'wrap' }}
      >
        <Button variant="outlined" color="inherit" onClick={() => router.back()}>
          {t('Cancel')}
        </Button>
        <Button
          variant="outlined"
          loading={save.isPending && !save.variables?.send}
          disabled={save.isPending}
          onClick={() => submit(false)}
        >
          {t('Save draft')}
        </Button>
        <Button
          variant="contained"
          startIcon={<Iconify icon="solar:transfer-horizontal-bold-duotone" />}
          loading={save.isPending && !!save.variables?.send}
          disabled={save.isPending}
          onClick={() => submit(true)}
        >
          {t('Send now')}
        </Button>
      </Stack>
    </DashboardContent>
  );
}
