import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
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
  purchasingKeys,
  getErrorMessage,
  fetchVariantCosts,
  savePurchaseOrder,
  fetchSupplierCosts,
  fetchPurchaseOrder,
  placePurchaseOrder,
  fetchSupplierOptions,
  fetchPurchaseOrderItems,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { VariantPicker } from 'src/sections/inventory/variant-picker';
import { parseQty, formatQty } from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { orderTotals, defaultUnitCost } from '../purchasing-utils';

// ----------------------------------------------------------------------

/** New purchase order, or edit a draft (id). Save as a draft, or save and place it. */
export function OrderEditView({ id }) {
  const { t } = useTranslate('purchasing');
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const working = useWorkingLocation();
  const { can } = usePermissions();
  const { currencies, byCode, base, format } = useCurrencies();

  const [supplierId, setSupplierId] = useState(searchParams.get('supplier') ?? '');
  const [locationId, setLocationId] = useState('');
  const [currency, setCurrency] = useState('');
  const [expectedAt, setExpectedAt] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]);
  const [tried, setTried] = useState(false);
  const [loaded, setLoaded] = useState(!id);

  const suppliers = useQuery({
    queryKey: purchasingKeys.supplierOptions,
    queryFn: fetchSupplierOptions,
  });
  const existing = useQuery({
    queryKey: purchasingKeys.order(id),
    queryFn: () => fetchPurchaseOrder(id),
    enabled: !!id,
  });
  const existingItems = useQuery({
    queryKey: purchasingKeys.orderItems(id),
    queryFn: () => fetchPurchaseOrderItems(id),
    enabled: !!id,
  });

  useEffect(() => {
    if (id && !loaded && existing.data && existingItems.data) {
      const o = existing.data;
      setSupplierId(o.supplier_id);
      setLocationId(o.location_id);
      setCurrency(o.currency);
      setExpectedAt(o.expected_at ?? '');
      setReference(o.supplier_reference ?? '');
      setNote(o.note ?? '');
      setLines(
        existingItems.data.map((item) => ({
          variant_id: item.variant_id,
          label: item.label,
          sku: item.sku,
          supplier_sku: item.supplier_sku ?? '',
          quantity: String(Number(item.quantity)),
          unit_cost: item.unit_cost === null ? '' : String(Number(item.unit_cost)),
        }))
      );
      setLoaded(true);
    }
  }, [id, loaded, existing.data, existingItems.data]);

  useEffect(() => {
    if (!id && !locationId && working.locationId) setLocationId(working.locationId);
  }, [id, locationId, working.locationId]);

  const supplier = (suppliers.data ?? []).find((s) => s.id === supplierId);

  // a new order follows the supplier's currency
  useEffect(() => {
    if (!id && supplier && !currency) setCurrency(supplier.currency);
  }, [id, supplier, currency]);

  const rate = byCode[currency]?.rate ?? null;
  const totals = orderTotals(lines, rate);

  const pickSupplier = (next) => {
    setSupplierId(next);
    const s = (suppliers.data ?? []).find((x) => x.id === next);
    if (s && !lines.length) setCurrency(s.currency);
  };

  const addLine = async (option) => {
    let unitCost = null;
    let supplierSku = '';
    try {
      const [supplierCosts, variantCosts] = await Promise.all([
        fetchSupplierCosts(supplierId, [option.variant_id]),
        can('products.view_cost') ? fetchVariantCosts(option.product_id) : Promise.resolve({}),
      ]);
      const known = supplierCosts[option.variant_id];
      supplierSku = known?.supplier_sku ?? '';
      unitCost = defaultUnitCost({
        lastCost: known?.last_cost,
        lastCostCurrency: known?.last_cost_currency,
        orderCurrency: currency,
        variantCostBase: variantCosts[option.variant_id],
        rate,
      });
    } catch {
      // no prefill: the person types the cost
    }
    setLines((prev) => [
      ...prev,
      {
        variant_id: option.variant_id,
        label: option.label,
        sku: option.sku,
        supplier_sku: supplierSku,
        quantity: '',
        unit_cost: unitCost === null ? '' : String(unitCost),
      },
    ]);
  };

  const lineErrors = lines.map((line) => {
    const qty = parseQty(line.quantity);
    const cost = parseQty(line.unit_cost);
    if (qty === null || qty <= 0) return t('Enter a quantity');
    if (cost === null || cost < 0) return t('Enter the unit cost');
    return null;
  });

  const formError = !supplierId
    ? t('Pick a supplier.')
    : !locationId
      ? t('Pick where it is delivered.')
      : !currency || !rate
        ? t('Pick a currency that has an exchange rate.')
        : !lines.length
          ? t('Add at least one item.')
          : lineErrors.some(Boolean)
            ? t('Fix the highlighted lines.')
            : null;

  const save = useMutation({
    meta: { silent: true },
    mutationFn: async ({ place }) => {
      const saved = await savePurchaseOrder({
        id: id ?? null,
        supplier_id: supplierId,
        location_id: locationId,
        currency,
        expected_at: expectedAt || null,
        supplier_reference: reference.trim() || null,
        note: note.trim() || null,
        items: lines.map((line) => ({
          variant_id: line.variant_id,
          quantity: parseQty(line.quantity),
          unit_cost: parseQty(line.unit_cost),
          supplier_sku: line.supplier_sku.trim() || null,
        })),
      });
      if (!place) return { saved };
      try {
        await placePurchaseOrder(saved.id);
        return { saved, placed: true };
      } catch (error) {
        return { saved, placeError: error };
      }
    },
    onSuccess: ({ saved, placed, placeError }) => {
      queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
      if (placeError)
        toast.error(
          t('Saved {{number}} as a draft, but it wasn’t placed: {{error}}', {
            number: saved.number,
            error: getErrorMessage(placeError),
          })
        );
      else
        toast.success(
          placed
            ? t('{{number}} placed with the supplier', { number: saved.number })
            : t('Draft {{number}} saved', { number: saved.number })
        );
      router.push(paths.dashboard.purchasing.order(saved.id));
    },
  });

  const submit = (place) => {
    setTried(true);
    if (!formError) save.mutate({ place });
  };

  const setLine = (index, patch) =>
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  if (id && (existing.isPending || existingItems.isPending)) {
    return (
      <DashboardContent maxWidth="lg">
        <Skeleton height={360} />
      </DashboardContent>
    );
  }
  if (id && existing.data && existing.data.status !== 'draft') {
    return (
      <DashboardContent maxWidth="lg">
        <Alert
          severity="info"
          action={
            <Button
              color="inherit"
              onClick={() => router.push(paths.dashboard.purchasing.order(id))}
            >
              {t('Open')}
            </Button>
          }
        >
          {t('Only a draft can be changed.')}
        </Alert>
      </DashboardContent>
    );
  }

  const supplierChoices = [
    ...(suppliers.data ?? []),
    ...(id &&
    existing.data &&
    !(suppliers.data ?? []).some((s) => s.id === existing.data.supplier_id)
      ? [{ id: existing.data.supplier_id, name: existing.data.supplier_name }]
      : []),
  ];

  return (
    <DashboardContent maxWidth="lg">
      <CustomBreadcrumbs
        heading={
          id ? t('Edit {{name}}', { name: existing.data?.number ?? '' }) : t('New purchase order')
        }
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Purchase orders'), href: paths.dashboard.purchasing.root },
          { name: id ? existing.data?.number : t('New') },
        ]}
        sx={{ mb: 3 }}
      />

      <Card sx={{ p: 3, mb: 3 }}>
        <Box
          sx={{
            gap: 2.5,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '2fr 1.2fr 1fr' },
          }}
        >
          <TextField
            select
            label={t('Supplier')}
            value={suppliers.data ? supplierId : ''}
            onChange={(e) => pickSupplier(e.target.value)}
            error={tried && !supplierId}
            helperText={
              !suppliers.isPending && !supplierChoices.length
                ? t('Add a supplier first (Suppliers tab)')
                : ' '
            }
          >
            {supplierChoices.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label={t('Deliver to')}
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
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
            label={t('Currency')}
            value={currencies.length ? currency : ''}
            onChange={(e) => setCurrency(e.target.value)}
            error={tried && (!currency || !rate)}
            helperText={
              currency && base && currency !== base.code && rate
                ? t('1 {{base}} = {{rate}} {{currency}} today', {
                    base: base.code,
                    rate: formatQty(rate),
                    currency,
                  })
                : ' '
            }
          >
            {currencies.map((c) => (
              <MenuItem key={c.code} value={c.code} disabled={!c.rate}>
                {c.code}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            type="date"
            label={t('Expected')}
            value={expectedAt}
            onChange={(e) => setExpectedAt(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label={t('Supplier reference')}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder={t('Their quote or order no.')}
            slotProps={{ htmlInput: { maxLength: 80 } }}
          />
          <TextField
            label={t('Note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 1000 } }}
          />
        </Box>
      </Card>

      <Card>
        <Box sx={{ p: 2.5 }}>
          <VariantPicker
            locationId={locationId}
            excludeIds={lines.map((l) => l.variant_id)}
            disabled={!supplierId || !currency}
            placeholder={
              supplierId ? t('Search or scan an item to order…') : t('Pick a supplier first')
            }
            onPick={addLine}
          />
        </Box>

        {lines.length > 0 ? (
          <TableContainer>
            <Table size="small" sx={{ minWidth: 760 }}>
              <TableHead>
                <TableRow>
                  <TableCell>{t('Item')}</TableCell>
                  <TableCell>{t('Their SKU')}</TableCell>
                  <TableCell>{t('Quantity')}</TableCell>
                  <TableCell>
                    {t('Unit cost ({{currency}})', { currency: currency || '—' })}
                  </TableCell>
                  <TableCell align="right">{t('Line total')}</TableCell>
                  <TableCell width={48} />
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line, index) => {
                  const qty = parseQty(line.quantity);
                  const cost = parseQty(line.unit_cost);
                  const error = tried ? lineErrors[index] : null;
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
                      <TableCell>
                        <TextField
                          size="small"
                          value={line.supplier_sku}
                          onChange={(e) => setLine(index, { supplier_sku: e.target.value })}
                          slotProps={{
                            htmlInput: {
                              maxLength: 64,
                              'aria-label': t('Supplier SKU of {{name}}', { name: line.label }),
                            },
                          }}
                          sx={{ width: 130 }}
                        />
                      </TableCell>
                      <TableCell>
                        <TextField
                          size="small"
                          value={line.quantity}
                          onChange={(e) => setLine(index, { quantity: e.target.value })}
                          error={!!error && (qty === null || qty <= 0)}
                          placeholder={t('Qty')}
                          slotProps={{
                            htmlInput: {
                              inputMode: 'decimal',
                              'aria-label': t('Quantity of {{name}}', { name: line.label }),
                            },
                          }}
                          sx={{ width: 100 }}
                        />
                      </TableCell>
                      <TableCell>
                        <TextField
                          size="small"
                          value={line.unit_cost}
                          onChange={(e) => setLine(index, { unit_cost: e.target.value })}
                          error={!!error && (cost === null || cost < 0)}
                          placeholder={t('Cost')}
                          slotProps={{
                            htmlInput: {
                              inputMode: 'decimal',
                              'aria-label': t('Unit cost of {{name}}', { name: line.label }),
                            },
                          }}
                          sx={{ width: 140 }}
                        />
                      </TableCell>
                      <TableCell align="right">
                        {qty !== null && cost !== null ? format(qty * cost, currency) : '—'}
                      </TableCell>
                      <TableCell>
                        <IconButton
                          aria-label={t('Remove {{name}}', { name: line.label })}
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
            {t('Search or scan the items to order.')}
          </Typography>
        )}

        {lines.length > 0 && (
          <Box sx={{ p: 2.5, textAlign: 'right' }}>
            <Typography variant="subtitle1">
              {t('Total {{amount}}', { amount: format(totals.total, currency) })}
            </Typography>
            {currency !== base?.code && totals.totalBase !== null && (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t('≈ {{amount}} at today’s rate (fixed when the order is placed)', {
                  amount: format(totals.totalBase, base?.code),
                })}
              </Typography>
            )}
          </Box>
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
          loading={save.isPending && !save.variables?.place}
          disabled={save.isPending}
          onClick={() => submit(false)}
        >
          {t('Save draft')}
        </Button>
        <Button
          variant="contained"
          startIcon={<Iconify icon="solar:cart-3-bold" />}
          loading={save.isPending && !!save.variables?.place}
          disabled={save.isPending}
          onClick={() => submit(true)}
        >
          {t('Place order')}
        </Button>
      </Stack>
    </DashboardContent>
  );
}
