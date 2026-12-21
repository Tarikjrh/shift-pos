import { useMemo, useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import TableContainer from '@mui/material/TableContainer';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useWorkingLocation } from 'src/hooks';
import {
  purchasingKeys,
  getErrorMessage,
  fetchSupplierOptions,
  fetchReorderSuggestions,
  createReorderPurchaseOrders,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { EmptyContent } from 'src/components/empty-content';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { parseQty, formatQty } from 'src/sections/inventory/stock-utils';

import { PurchasingTabs } from '../purchasing-tabs';
import { groupBySupplier } from '../purchasing-utils';

// ----------------------------------------------------------------------

/** Items at or under their reorder point at a location -> draft orders, one per supplier. */
export function ReorderView() {
  const { t } = useTranslate('purchasing');
  const router = useRouter();
  const queryClient = useQueryClient();
  const working = useWorkingLocation();
  const { format } = useCurrencies();

  const [locationId, setLocationId] = useState('');
  // per variant: { selected, quantity, supplierId }
  const [picks, setPicks] = useState({});

  useEffect(() => {
    if (!locationId && working.locationId) setLocationId(working.locationId);
  }, [locationId, working.locationId]);

  const suggestions = useQuery({
    queryKey: purchasingKeys.reorder(locationId),
    queryFn: () => fetchReorderSuggestions(locationId),
    enabled: !!locationId,
  });
  const suppliers = useQuery({
    queryKey: purchasingKeys.supplierOptions,
    queryFn: fetchSupplierOptions,
  });

  useEffect(() => {
    if (suggestions.data) {
      setPicks(
        Object.fromEntries(
          suggestions.data.map((row) => [
            row.variant_id,
            {
              selected: !!row.supplier_id,
              quantity: String(Number(row.suggested_qty)),
              supplierId: row.supplier_id ?? '',
            },
          ])
        )
      );
    }
  }, [suggestions.data]);

  const groups = useMemo(() => groupBySupplier(suggestions.data), [suggestions.data]);

  const chosen = (suggestions.data ?? []).filter((row) => picks[row.variant_id]?.selected);
  const invalid = chosen.some((row) => {
    const p = picks[row.variant_id];
    const qty = parseQty(p.quantity);
    return !p.supplierId || qty === null || qty <= 0;
  });
  const supplierCount = new Set(chosen.map((row) => picks[row.variant_id].supplierId)).size;

  const create = useMutation({
    mutationFn: () =>
      createReorderPurchaseOrders({
        locationId,
        items: chosen.map((row) => ({
          variant_id: row.variant_id,
          supplier_id: picks[row.variant_id].supplierId,
          quantity: parseQty(picks[row.variant_id].quantity),
        })),
      }),
    onSuccess: (orders) => {
      queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
      toast.success(
        t('{{count}} draft orders created: {{numbers}}', {
          count: orders.length,
          numbers: orders.map((o) => o.number).join(', '),
        })
      );
      router.push(
        orders.length === 1
          ? paths.dashboard.purchasing.order(orders[0].id)
          : `${paths.dashboard.purchasing.root}?status=draft&location=${locationId}`
      );
    },
  });

  const setPick = (variantId, patch) =>
    setPicks((prev) => ({ ...prev, [variantId]: { ...prev[variantId], ...patch } }));

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Purchasing')}
        links={[{ name: t('Dashboard'), href: paths.dashboard.root }, { name: t('Reorder') }]}
        sx={{ mb: 3 }}
      />

      <PurchasingTabs sx={{ mb: 3 }} />

      <Card sx={{ p: 2.5, mb: 3, display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextField
          select
          label={t('Location')}
          value={locationId}
          onChange={(e) => setLocationId(e.target.value)}
          sx={{ minWidth: 220 }}
        >
          {working.locations.map((l) => (
            <MenuItem key={l.id} value={l.id}>
              {l.name}
            </MenuItem>
          ))}
        </TextField>
        <Typography variant="body2" sx={{ color: 'text.secondary', flex: 1, minWidth: 240 }}>
          {t(
            'Items at or under their reorder point, counting what’s already on order (drafts included). Quantities are the reorder quantity, rounded up to the supplier’s packs. Set reorder levels in Inventory → Stock.'
          )}
        </Typography>
        <Button
          variant="contained"
          startIcon={<Iconify icon="solar:cart-plus-bold" />}
          disabled={!chosen.length || invalid}
          loading={create.isPending}
          onClick={() => create.mutate()}
        >
          {chosen.length
            ? t('Create {{count}} draft orders', { count: supplierCount })
            : t('Create draft orders')}
        </Button>
      </Card>

      {suggestions.error && <Alert severity="error">{getErrorMessage(suggestions.error)}</Alert>}
      {invalid && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          {t('Every ticked item needs a supplier and a quantity.')}
        </Alert>
      )}

      {suggestions.isPending && locationId ? (
        <Skeleton height={240} />
      ) : !suggestions.data?.length ? (
        <Card>
          <EmptyContent
            title={t('Nothing to reorder')}
            description={t('No item at this location is at or under its reorder point.')}
            sx={{ py: 8 }}
          />
        </Card>
      ) : (
        groups.map((group) => (
          <Card key={group.supplierId ?? 'none'} sx={{ mb: 3 }}>
            <Box sx={{ p: 2.5, pb: 1 }}>
              <Typography variant="h6">{group.supplierName ?? t('No supplier yet')}</Typography>
              {!group.supplierId && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {t(
                    'Pick who to buy these from (it becomes known once you order or link it on the supplier page).'
                  )}
                </Typography>
              )}
            </Box>
            <TableContainer>
              <Table size="small" sx={{ minWidth: 760 }}>
                <TableHead>
                  <TableRow>
                    <TableCell padding="checkbox" />
                    <TableCell>{t('Item')}</TableCell>
                    <TableCell align="right">{t('On hand')}</TableCell>
                    <TableCell align="right">{t('On order')}</TableCell>
                    <TableCell align="right">{t('Reorder at')}</TableCell>
                    <TableCell>{t('Supplier')}</TableCell>
                    <TableCell>{t('Order')}</TableCell>
                    <TableCell align="right">{t('Last cost')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {group.rows.map((row) => {
                    const p = picks[row.variant_id] ?? {};
                    return (
                      <TableRow key={row.variant_id} selected={!!p.selected}>
                        <TableCell padding="checkbox">
                          <Checkbox
                            checked={!!p.selected}
                            onChange={(e) =>
                              setPick(row.variant_id, { selected: e.target.checked })
                            }
                            inputProps={{ 'aria-label': t('Order {{name}}', { name: row.label }) }}
                          />
                        </TableCell>
                        <TableCell>
                          <Typography variant="subtitle2">{row.label}</Typography>
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {[
                              row.sku,
                              row.supplier_sku && t('theirs: {{sku}}', { sku: row.supplier_sku }),
                            ]
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </Typography>
                        </TableCell>
                        <TableCell
                          align="right"
                          sx={{ color: Number(row.on_hand) <= 0 ? 'error.main' : undefined }}
                        >
                          {formatQty(row.on_hand)}
                        </TableCell>
                        <TableCell align="right">{formatQty(row.on_order)}</TableCell>
                        <TableCell align="right">{formatQty(row.reorder_point)}</TableCell>
                        <TableCell>
                          <TextField
                            select
                            size="small"
                            value={suppliers.data ? (p.supplierId ?? '') : ''}
                            onChange={(e) =>
                              setPick(row.variant_id, {
                                supplierId: e.target.value,
                                selected: true,
                              })
                            }
                            sx={{ minWidth: 170 }}
                            slotProps={{
                              select: { displayEmpty: true },
                              htmlInput: {
                                'aria-label': t('Supplier for {{name}}', { name: row.label }),
                              },
                            }}
                          >
                            <MenuItem value="" disabled>
                              {t('Pick a supplier')}
                            </MenuItem>
                            {(suppliers.data ?? []).map((s) => (
                              <MenuItem key={s.id} value={s.id}>
                                {s.name}
                              </MenuItem>
                            ))}
                          </TextField>
                        </TableCell>
                        <TableCell>
                          <TextField
                            size="small"
                            value={p.quantity ?? ''}
                            onChange={(e) => setPick(row.variant_id, { quantity: e.target.value })}
                            slotProps={{
                              htmlInput: {
                                inputMode: 'decimal',
                                'aria-label': t('Quantity of {{name}}', { name: row.label }),
                              },
                            }}
                            sx={{ width: 90 }}
                          />
                        </TableCell>
                        <TableCell align="right">
                          {row.last_cost === null
                            ? '—'
                            : format(row.last_cost, row.last_cost_currency)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        ))
      )}
    </DashboardContent>
  );
}
