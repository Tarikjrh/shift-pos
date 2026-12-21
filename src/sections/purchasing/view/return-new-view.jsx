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
import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useWorkingLocation } from 'src/hooks';
import {
  stockKeys,
  fetchOnHand,
  businessKeys,
  fetchBusiness,
  RETURN_REASONS,
  purchasingKeys,
  getErrorMessage,
  fetchPurchaseOrder,
  fetchSupplierCosts,
  fetchSupplierOptions,
  createPurchaseReturn,
  fetchPurchaseOrderItems,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { VariantPicker } from 'src/sections/inventory/variant-picker';
import {
  parseQty,
  formatQty,
  allowsNegativeStock,
  negativeStockNotice,
} from 'src/sections/inventory/stock-utils';

// ----------------------------------------------------------------------

/** Send goods back to a supplier (optionally against one of its orders: ?order=<id>). */
export function ReturnNewView() {
  const { t } = useTranslate('purchasing');
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const working = useWorkingLocation();
  const { format } = useCurrencies();

  const orderId = searchParams.get('order');

  const [supplierId, setSupplierId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]);
  const [tried, setTried] = useState(false);

  const suppliers = useQuery({
    queryKey: purchasingKeys.supplierOptions,
    queryFn: fetchSupplierOptions,
  });
  const business = useQuery({ queryKey: businessKeys.detail, queryFn: fetchBusiness });
  const order = useQuery({
    queryKey: purchasingKeys.order(orderId),
    queryFn: () => fetchPurchaseOrder(orderId),
    enabled: !!orderId,
  });
  const orderItems = useQuery({
    queryKey: purchasingKeys.orderItems(orderId),
    queryFn: () => fetchPurchaseOrderItems(orderId),
    enabled: !!orderId,
  });

  // from an order: its supplier, location and the items received on it
  useEffect(() => {
    if (order.data) {
      setSupplierId(order.data.supplier_id);
      setLocationId(order.data.location_id);
    }
  }, [order.data]);
  useEffect(() => {
    if (orderItems.data) {
      setLines(
        orderItems.data
          .filter((i) => Number(i.quantity_received) > 0)
          .map((i) => ({
            variant_id: i.variant_id,
            label: i.label,
            sku: i.sku,
            quantity: '',
            unit_cost: '',
          }))
      );
    }
  }, [orderItems.data]);
  useEffect(() => {
    if (!orderId && !locationId && working.locationId) setLocationId(working.locationId);
  }, [orderId, locationId, working.locationId]);

  const supplier =
    (suppliers.data ?? []).find((s) => s.id === supplierId) ??
    (order.data && {
      id: order.data.supplier_id,
      name: order.data.supplier_name,
      currency: order.data.currency,
    });
  const currency = supplier?.currency ?? '';
  const location = working.locations.find((l) => l.id === locationId);
  const allowsNegative = allowsNegativeStock(business.data, location);

  const variantIds = lines.map((l) => l.variant_id);
  const onHand = useQuery({
    queryKey: stockKeys.onHand(locationId, variantIds),
    queryFn: () => fetchOnHand(locationId, variantIds),
    enabled: !!locationId && variantIds.length > 0,
  });
  const lastCosts = useQuery({
    queryKey: purchasingKeys.supplierCosts(supplierId, variantIds),
    queryFn: () => fetchSupplierCosts(supplierId, variantIds),
    enabled: !!supplierId && variantIds.length > 0,
  });

  // lines left blank on a return from an order aren't returned
  const activeLines = lines.filter((l) => !(orderId && l.quantity === ''));

  const lineErrors = lines.map((line) => {
    if (orderId && line.quantity === '') return null;
    const qty = parseQty(line.quantity);
    if (qty === null || qty <= 0) return t('Enter a quantity');
    if (
      line.unit_cost !== '' &&
      (parseQty(line.unit_cost) === null || parseQty(line.unit_cost) < 0)
    )
      return t('Enter a valid cost');
    const notice = onHand.data
      ? negativeStockNotice((onHand.data[line.variant_id] ?? 0) - qty, allowsNegative)
      : null;
    return notice?.severity === 'error' ? notice.message : null;
  });

  const formError = !supplierId
    ? t('Pick a supplier.')
    : !locationId
      ? t('Pick where the goods go back from.')
      : !reason
        ? t('Pick a reason.')
        : reason === 'other' && !note.trim()
          ? t('Add a note saying why the goods go back.')
          : !activeLines.length
            ? t('Enter at least one quantity to return.')
            : lineErrors.some(Boolean)
              ? t('Fix the highlighted lines.')
              : null;

  const save = useMutation({
    meta: { silent: true },
    mutationFn: () =>
      createPurchaseReturn({
        supplier_id: supplierId,
        location_id: locationId,
        purchase_order_id: orderId || null,
        reason,
        note: note.trim() || null,
        items: activeLines.map((line) => ({
          variant_id: line.variant_id,
          quantity: parseQty(line.quantity),
          ...(line.unit_cost !== '' && { unit_cost: parseQty(line.unit_cost) }),
        })),
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      toast.success(t('Return {{number}} saved', { number: result.number }));
      if (result.negative?.length)
        toast.warning(t('Now below zero: {{items}}', { items: result.negative.join(', ') }));
      router.push(`${paths.dashboard.purchasing.returns}?location=all&open=${result.id}`);
    },
  });

  const submit = () => {
    setTried(true);
    if (!formError) save.mutate();
  };

  const setLine = (index, patch) =>
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  return (
    <DashboardContent maxWidth="lg">
      <CustomBreadcrumbs
        heading={t('Return to supplier')}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Returns'), href: paths.dashboard.purchasing.returns },
          { name: order.data ? t('From {{number}}', { number: order.data.number }) : t('New') },
        ]}
        sx={{ mb: 3 }}
      />

      <Card sx={{ p: 3, mb: 3 }}>
        <Box sx={{ gap: 2.5, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
          <TextField
            select
            label={t('Supplier')}
            value={suppliers.data || order.data ? supplierId : ''}
            onChange={(e) => setSupplierId(e.target.value)}
            disabled={!!orderId}
            error={tried && !supplierId}
            helperText={currency ? t('Valued in {{currency}}', { currency }) : ' '}
          >
            {[
              ...(suppliers.data ?? []),
              ...(supplier && !(suppliers.data ?? []).some((s) => s.id === supplier.id)
                ? [supplier]
                : []),
            ].map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label={t('Send back from')}
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            disabled={!!orderId}
            error={tried && !locationId}
            helperText=" "
          >
            {working.locations.map((l) => (
              <MenuItem key={l.id} value={l.id}>
                {l.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label={t('Reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={tried && !reason}
          >
            {Object.entries(RETURN_REASONS).map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {t(label)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label={t('Note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={tried && reason === 'other' && !note.trim()}
            placeholder={
              reason === 'other'
                ? t('Required: why do they go back?')
                : t('Optional, e.g. credit note no.')
            }
            slotProps={{ htmlInput: { maxLength: 1000 } }}
          />
        </Box>
      </Card>

      <Card>
        {!orderId && (
          <Box sx={{ p: 2.5 }}>
            <VariantPicker
              locationId={locationId}
              excludeIds={variantIds}
              disabled={!supplierId}
              placeholder={
                supplierId ? t('Search or scan an item to send back…') : t('Pick a supplier first')
              }
              onPick={(option) =>
                setLines((prev) => [
                  ...prev,
                  {
                    variant_id: option.variant_id,
                    label: option.label,
                    sku: option.sku,
                    quantity: '',
                    unit_cost: '',
                  },
                ])
              }
            />
          </Box>
        )}
        {orderId && (
          <Typography variant="body2" sx={{ p: 2.5, color: 'text.secondary' }}>
            {order.data?.number
              ? t(
                  'Items received on {{number}}. Enter how many of each go back; leave the others blank.',
                  { number: order.data.number }
                )
              : t(
                  'Items received on this order. Enter how many of each go back; leave the others blank.'
                )}
          </Typography>
        )}

        {lines.length > 0 ? (
          <TableContainer>
            <Table size="small" sx={{ minWidth: 640 }}>
              <TableHead>
                <TableRow>
                  <TableCell>{t('Item')}</TableCell>
                  <TableCell align="right">{t('On hand')}</TableCell>
                  <TableCell>{t('Quantity')}</TableCell>
                  <TableCell>
                    {t('Unit cost ({{currency}})', { currency: currency || '—' })}
                  </TableCell>
                  {!orderId && <TableCell width={48} />}
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line, index) => {
                  const error = tried ? lineErrors[index] : null;
                  const last = lastCosts.data?.[line.variant_id];
                  const lastHint =
                    last?.last_cost != null && last.last_cost_currency === currency
                      ? format(last.last_cost, currency)
                      : null;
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
                          value={line.quantity}
                          onChange={(e) => setLine(index, { quantity: e.target.value })}
                          error={!!error}
                          helperText={error ?? ' '}
                          placeholder={t('Qty')}
                          slotProps={{
                            htmlInput: {
                              inputMode: 'decimal',
                              'aria-label': t('Quantity of {{name}} to return', {
                                name: line.label,
                              }),
                            },
                            formHelperText: { sx: { mx: 0 } },
                          }}
                          sx={{ width: 220 }}
                        />
                      </TableCell>
                      <TableCell>
                        <TextField
                          size="small"
                          value={line.unit_cost}
                          onChange={(e) => setLine(index, { unit_cost: e.target.value })}
                          placeholder={
                            lastHint ? t('Last: {{amount}}', { amount: lastHint }) : t('Item cost')
                          }
                          helperText={
                            line.unit_cost === ''
                              ? t('Blank: their last price, else the item cost')
                              : ' '
                          }
                          slotProps={{
                            htmlInput: {
                              inputMode: 'decimal',
                              'aria-label': t('Unit cost of {{name}}', { name: line.label }),
                            },
                            formHelperText: { sx: { mx: 0 } },
                          }}
                          sx={{ width: 220 }}
                        />
                      </TableCell>
                      {!orderId && (
                        <TableCell>
                          <IconButton
                            aria-label={t('Remove {{name}}', { name: line.label })}
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                          >
                            <Iconify icon="solar:trash-bin-trash-bold" />
                          </IconButton>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          !orderId && (
            <Typography variant="body2" sx={{ px: 2.5, pb: 3, color: 'text.secondary' }}>
              {t('Search or scan the items that go back.')}
            </Typography>
          )
        )}
      </Card>

      {tried && formError && (
        <Alert severity="error" sx={{ mt: 3 }}>
          {formError}
        </Alert>
      )}
      {save.error && (
        <Alert severity="error" sx={{ mt: 3 }}>
          {getErrorMessage(save.error)}
        </Alert>
      )}

      <Stack direction="row" spacing={1.5} sx={{ mt: 3, justifyContent: 'flex-end' }}>
        <Button variant="outlined" color="inherit" onClick={() => router.back()}>
          {t('Cancel')}
        </Button>
        <Button variant="contained" loading={save.isPending} onClick={submit}>
          {t('Send back')}
        </Button>
      </Stack>
    </DashboardContent>
  );
}
