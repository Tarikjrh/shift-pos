import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import Autocomplete from '@mui/material/Autocomplete';
import ToggleButton from '@mui/material/ToggleButton';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import InputAdornment from '@mui/material/InputAdornment';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';

import { useBaseCurrency } from 'src/hooks';
import { lineCommission } from 'src/payroll';
import {
  RULE_SCOPES,
  categoryKeys,
  fetchProducts,
  commissionKeys,
  getErrorMessage,
  fetchCategoryTree,
  saveCommissionRule,
} from 'src/api';

import { toast } from 'src/components/snackbar';

import { staffOptionLabel } from './payroll-shared';

// ----------------------------------------------------------------------

/** Add or edit a commission rule. rule: a commission_rule_list row, or null. */
export function CommissionRuleDialog({ rule, staff = [], onClose }) {
  const queryClient = useQueryClient();
  const { currency: base, format: formatBase } = useBaseCurrency();
  const isNew = !rule;

  const [scope, setScope] = useState(rule?.scope ?? 'category');
  const [product, setProduct] = useState(
    rule?.product_id ? { id: rule.product_id, name: rule.product_name } : null
  );
  const [productQuery, setProductQuery] = useState('');
  const [categoryId, setCategoryId] = useState(rule?.category_id ?? '');
  const [staffId, setStaffId] = useState(rule?.staff_id ?? '');
  const [rateType, setRateType] = useState(rule?.rate_type ?? 'percent');
  const [rate, setRate] = useState(rule ? String(Number(rule.rate)) : '');
  const [note, setNote] = useState(rule?.note ?? '');

  const categories = useQuery({ queryKey: categoryKeys.tree, queryFn: fetchCategoryTree });
  const products = useQuery({
    queryKey: ['commissions', 'product-search', productQuery],
    queryFn: () => fetchProducts({ page: 0, pageSize: 20, q: productQuery, filters: {} }),
    enabled: scope === 'product',
    staleTime: 60_000,
  });

  const value = Number(rate);
  const target =
    (scope === 'product' && product) ||
    (scope === 'category' && categoryId) ||
    (scope === 'staff' && staffId) ||
    scope === 'default';
  const ready =
    target &&
    rate !== '' &&
    Number.isFinite(value) &&
    value >= 0 &&
    (rateType === 'fixed' || value <= 100);

  const save = useMutation({
    mutationFn: () =>
      saveCommissionRule({
        id: rule?.id,
        scope,
        product_id: scope === 'product' ? product?.id : null,
        category_id: scope === 'category' ? categoryId : null,
        staff_id: scope === 'staff' ? staffId : null,
        rate_type: rateType,
        rate: value,
        note: note.trim() || null,
      }),
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: commissionKeys.all });
      toast.success('Rule saved. It applies to sales from now on.');
      onClose();
    },
  });

  const example =
    ready &&
    lineCommission(
      { rateType, rate: value, quantity: 1, total: 100, taxAmount: 0 },
      base?.decimals
    );

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) save.mutate();
        }}
      >
        <DialogTitle>{isNew ? 'New commission rule' : 'Edit commission rule'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {save.error && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}

            <TextField
              select
              label="Applies to"
              value={scope}
              disabled={!isNew}
              onChange={(e) => setScope(e.target.value)}
              helperText="The most specific rule wins: product, then category (or a parent category), then the seller’s default, then the business default."
            >
              {Object.entries(RULE_SCOPES).map(([key, label]) => (
                <MenuItem key={key} value={key}>
                  {label}
                </MenuItem>
              ))}
            </TextField>

            {scope === 'product' && (
              <Autocomplete
                value={product}
                disabled={!isNew}
                options={products.data?.rows ?? (product ? [product] : [])}
                loading={products.isFetching}
                filterOptions={(x) => x}
                getOptionLabel={(o) => o.name ?? ''}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                onChange={(_e, v) => setProduct(v)}
                onInputChange={(_e, v, reason) => reason === 'input' && setProductQuery(v)}
                renderInput={(params) => (
                  <TextField {...params} required label="Product or service" />
                )}
              />
            )}

            {scope === 'category' && (
              <TextField
                select
                required
                disabled={!isNew}
                label="Category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                helperText="Also covers its subcategories, unless they have their own rule."
              >
                {(categories.data ?? []).map((c) => (
                  <MenuItem key={c.id} value={c.id} sx={{ pl: 2 + c.depth * 2 }}>
                    {c.name}
                  </MenuItem>
                ))}
              </TextField>
            )}

            {scope === 'staff' && (
              <TextField
                select
                required
                disabled={!isNew}
                label="Staff member"
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
                helperText="Used when nothing more specific applies to what they sold."
              >
                {staff.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {staffOptionLabel(s)}
                  </MenuItem>
                ))}
              </TextField>
            )}

            <Stack direction="row" spacing={2} alignItems="flex-start">
              <ToggleButtonGroup
                exclusive
                size="small"
                value={rateType}
                onChange={(_e, v) => v && setRateType(v)}
                sx={{ mt: 0.5 }}
              >
                <ToggleButton value="percent">% of price</ToggleButton>
                <ToggleButton value="fixed">Per item</ToggleButton>
              </ToggleButtonGroup>
              <TextField
                required
                type="number"
                label={rateType === 'percent' ? 'Percent' : 'Amount per item'}
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                sx={{ flex: 1 }}
                slotProps={{
                  htmlInput: { min: 0, max: rateType === 'percent' ? 100 : undefined, step: 'any' },
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        {rateType === 'percent' ? '%' : base?.code}
                      </InputAdornment>
                    ),
                  },
                }}
              />
            </Stack>
            {example !== false && rateType === 'percent' && (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                A line of {formatBase(100)} before tax earns {formatBase(example)}.
              </Typography>
            )}

            <TextField
              label="Note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
            {!isNew && (
              <Alert severity="info">
                Changes apply to sales from now on. Commission already earned keeps its rate.
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" loading={save.isPending} disabled={!ready}>
            Save
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
