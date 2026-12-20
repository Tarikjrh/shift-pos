import { useParams, useSearchParams } from 'react-router';
import { useMemo, useState, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Card from '@mui/material/Card';
import Grid from '@mui/material/Grid';
import Tabs from '@mui/material/Tabs';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import Autocomplete from '@mui/material/Autocomplete';
import InputAdornment from '@mui/material/InputAdornment';
import FormControlLabel from '@mui/material/FormControlLabel';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { useBaseCurrency } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
import {
  brandKeys,
  createBrand,
  productKeys,
  saveProduct,
  businessKeys,
  categoryKeys,
  fetchProduct,
  taxClassKeys,
  fetchBusiness,
  PRODUCT_TYPES,
  getErrorMessage,
  fetchTaxClasses,
  fetchBrandOptions,
  fetchCategoryTree,
  fetchVariantCosts,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { usePermissions } from 'src/auth/hooks';

import { ProductImages } from '../product-images';
import { ProductHistory } from '../product-history';
import { ProductVariantsTable } from '../product-variants-table';
import { ProductOptionsEditor } from '../product-options-editor';
import { BarcodesInput, ComponentsEditor, LocationPricesEditor } from '../variant-extras';
import { toDraft, comboKey, toPayload, syncVariants, validateDraft } from '../product-draft';

// ----------------------------------------------------------------------

const money = {
  htmlInput: { min: 0, step: '0.01' },
  input: { startAdornment: <InputAdornment position="start">$</InputAdornment> },
};

export function ProductEditView() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const isNew = !id;
  const { can } = usePermissions();
  const canCost = can('products.view_cost');

  const product = useQuery({
    queryKey: productKeys.detail(id),
    queryFn: () => fetchProduct(id),
    enabled: !isNew,
  });
  const costs = useQuery({
    queryKey: productKeys.costs(id),
    queryFn: () => fetchVariantCosts(id),
    enabled: !isNew && canCost,
  });

  const ready = isNew || (product.data && (!canCost || costs.data));
  const error = product.error ?? costs.error;

  const heading = isNew
    ? `New ${searchParams.get('type') === 'service' ? 'service' : 'product'}`
    : (product.data?.name ?? 'Product');

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={heading}
        links={[
          { name: 'Dashboard', href: paths.dashboard.root },
          { name: 'Products', href: paths.dashboard.products.root },
          { name: heading },
        ]}
        sx={{ mb: 3 }}
      />

      {error ? (
        <Alert severity="error">{getErrorMessage(error)}</Alert>
      ) : !ready ? (
        <Skeleton variant="rounded" height={480} />
      ) : product.data?.deleted_at ? (
        <Alert severity="warning">
          This product was deleted. Restore it from the product list (Status: Deleted) to edit it.
        </Alert>
      ) : (
        <ProductEditor
          key={id ?? 'new'}
          product={product.data ?? null}
          costs={costs.data ?? {}}
          type={searchParams.get('type') === 'service' ? 'service' : 'product'}
        />
      )}
    </DashboardContent>
  );
}

// ----------------------------------------------------------------------

function ProductEditor({ product, costs, type }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format } = useBaseCurrency();

  const canCost = can('products.view_cost');
  const readOnly = !can('products.manage');

  const [tab, setTab] = useState('details');
  const [draft, setDraft] = useState(() => toDraft(product, { costs, type }));
  const [initial, setInitial] = useState(() => JSON.stringify(toDraft(product, { costs, type })));
  const [showErrors, setShowErrors] = useState(false);

  const tree = useQuery({ queryKey: categoryKeys.tree, queryFn: fetchCategoryTree });
  const brands = useQuery({ queryKey: brandKeys.options, queryFn: () => fetchBrandOptions() });
  const taxes = useQuery({ queryKey: taxClassKeys.list, queryFn: fetchTaxClasses });
  const business = useQuery({ queryKey: businessKeys.detail, queryFn: fetchBusiness });

  const dirty = JSON.stringify(draft) !== initial;
  const errors = useMemo(() => validateDraft(draft), [draft]);
  const errorsByField = useMemo(
    () => (showErrors ? Object.fromEntries(errors.map((e) => [e.field, e.message])) : {}),
    [errors, showErrors]
  );

  // warn before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const setOptions = useCallback(
    (options) =>
      setDraft((d) => ({
        ...d,
        options,
        variants: syncVariants({ options, variants: d.variants, removed: d.removed }),
      })),
    []
  );

  const updateVariant = useCallback(
    (key, patch) =>
      setDraft((d) => ({
        ...d,
        variants: d.variants.map((v) => (v.key === key ? { ...v, ...patch } : v)),
      })),
    []
  );

  const removeVariant = (key) =>
    setDraft((d) => {
      const variant = d.variants.find((v) => v.key === key);
      return {
        ...d,
        variants: d.variants.filter((v) => v.key !== key),
        removed: [...d.removed, comboKey(d.options, variant.values)],
      };
    });

  const restoreRemoved = () =>
    setDraft((d) => ({
      ...d,
      removed: [],
      variants: syncVariants({ options: d.options, variants: d.variants, removed: [] }),
    }));

  const save = useMutation({
    mutationFn: () => saveProduct(toPayload(draft, { canCost })),
    onSuccess: async (savedId) => {
      toast.success(`${draft.name.trim()} saved`);
      queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      if (!draft.id) {
        queryClient.invalidateQueries({ queryKey: productKeys.all });
        router.replace(paths.dashboard.products.edit(savedId));
        return;
      }
      // start again from what the database now holds (new ids, normalized values)
      const [fresh, freshCosts] = await Promise.all([
        fetchProduct(savedId),
        canCost ? fetchVariantCosts(savedId) : {},
      ]);
      queryClient.setQueryData(productKeys.detail(savedId), fresh);
      queryClient.setQueryData(productKeys.costs(savedId), freshCosts);
      queryClient.invalidateQueries({ queryKey: [...productKeys.all, 'list'] });
      queryClient.invalidateQueries({ queryKey: productKeys.historyIds(savedId) });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      const next = toDraft(fresh, { costs: freshCosts });
      setDraft(next);
      setInitial(JSON.stringify(next));
      setShowErrors(false);
    },
  });

  const onSave = () => {
    setShowErrors(true);
    if (errors.length) {
      toast.error(errors[0].message);
      return;
    }
    save.mutate();
  };

  const createBrandMutation = useMutation({
    mutationFn: (name) => createBrand({ name }),
    onSuccess: (brand) => {
      queryClient.invalidateQueries({ queryKey: brandKeys.all });
      set({ brand_id: brand.id });
    },
  });

  const isService = draft.type === 'service';
  const single = draft.options.length === 0 ? draft.variants[0] : null;
  const taxOn = business.data?.tax_enabled;
  const brandOptions = brands.data ?? [];
  const selectedBrand = brandOptions.find((b) => b.id === draft.brand_id) ?? null;

  const margin = (v) => {
    const price = Number(v.price);
    const cost = Number(v.cost);
    if (!canCost || v.cost === '' || !(price > 0)) return null;
    return Math.round(((price - cost) / price) * 1000) / 10;
  };

  const details = (
    <Box component="fieldset" disabled={readOnly} sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}>
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 8 }}>
          <Stack spacing={3}>
            <Card>
              <CardHeader title={isService ? 'Service' : 'Product'} />
              <Stack spacing={2.5} sx={{ p: 3 }}>
                <TextField
                  label="Name"
                  value={draft.name}
                  onChange={(e) => set({ name: e.target.value })}
                  error={!!errorsByField.name}
                  helperText={errorsByField.name}
                  autoFocus={!draft.id}
                />
                <TextField
                  label="Description"
                  multiline
                  minRows={3}
                  value={draft.description}
                  onChange={(e) => set({ description: e.target.value })}
                />
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
                    Pictures
                  </Typography>
                  <ProductImages
                    images={draft.images}
                    disabled={readOnly}
                    onChange={(next) =>
                      setDraft((d) => ({
                        ...d,
                        images: typeof next === 'function' ? next(d.images) : next,
                      }))
                    }
                  />
                </Box>
              </Stack>
            </Card>

            {single && (
              <Card>
                <CardHeader
                  title="Price & codes"
                  subheader="In the base currency. The till also shows LBP."
                />
                <Stack spacing={2.5} sx={{ p: 3 }}>
                  <Box
                    sx={{
                      gap: 2,
                      display: 'grid',
                      gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                    }}
                  >
                    <TextField
                      label="Price"
                      type="number"
                      value={single.price}
                      onChange={(e) => updateVariant(single.key, { price: e.target.value })}
                      error={!!errorsByField['variants.0.price']}
                      helperText={errorsByField['variants.0.price']}
                      slotProps={money}
                    />
                    {canCost && (
                      <TextField
                        label="Cost"
                        type="number"
                        value={single.cost}
                        onChange={(e) => updateVariant(single.key, { cost: e.target.value })}
                        error={!!errorsByField['variants.0.cost']}
                        helperText={
                          errorsByField['variants.0.cost'] ??
                          (margin(single) !== null
                            ? `Margin ${margin(single)}%`
                            : 'What it costs you')
                        }
                        slotProps={money}
                      />
                    )}
                    <TextField
                      label="SKU"
                      value={single.sku}
                      onChange={(e) => updateVariant(single.key, { sku: e.target.value })}
                      error={!!errorsByField['variants.0.sku']}
                      helperText={errorsByField['variants.0.sku'] ?? 'Optional, your own code'}
                    />
                    <BarcodesInput
                      value={single.barcodes}
                      onChange={(barcodes) => updateVariant(single.key, { barcodes })}
                    />
                  </Box>
                  <Divider sx={{ borderStyle: 'dashed' }} />
                  <LocationPricesEditor
                    value={single.location_prices}
                    onChange={(location_prices) => updateVariant(single.key, { location_prices })}
                    basePrice={single.price}
                    format={format}
                  />
                  {(isService || single.components.length > 0) && (
                    <>
                      <Divider sx={{ borderStyle: 'dashed' }} />
                      <ComponentsEditor
                        value={single.components}
                        onChange={(components) => updateVariant(single.key, { components })}
                        productId={draft.id}
                      />
                    </>
                  )}
                </Stack>
              </Card>
            )}

            <Card>
              <CardHeader
                title="Options & variants"
                subheader="Sizes, colors… Each combination is a variant with its own price, SKU, barcodes and stock."
              />
              <Box sx={{ p: 3 }}>
                {Object.keys(errorsByField)
                  .filter((f) => f.startsWith('options'))
                  .map((f) => (
                    <Alert key={f} severity="error" sx={{ mb: 2 }}>
                      {errorsByField[f]}
                    </Alert>
                  ))}
                <ProductOptionsEditor options={draft.options} onChange={setOptions} />
                {!single && (
                  <Box sx={{ mt: 3 }}>
                    <ProductVariantsTable
                      draft={draft}
                      onVariantChange={updateVariant}
                      onRemoveVariant={removeVariant}
                      onRestoreRemoved={restoreRemoved}
                      canCost={canCost}
                      isService={isService}
                      format={format}
                      errorsByField={errorsByField}
                    />
                  </Box>
                )}
              </Box>
            </Card>
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Card>
            <CardHeader title="Organize" />
            <Stack spacing={2.5} sx={{ p: 3 }}>
              <FormControlLabel
                control={
                  <Switch
                    checked={draft.is_active}
                    onChange={(e) => set({ is_active: e.target.checked })}
                  />
                }
                label={draft.is_active ? 'Active: can be sold' : 'Hidden: not sold'}
              />
              <TextField
                select
                label="Type"
                value={draft.type}
                onChange={(e) =>
                  set({ type: e.target.value, track_stock: e.target.value === 'product' })
                }
              >
                {Object.entries(PRODUCT_TYPES).map(([value, label]) => (
                  <MenuItem key={value} value={value}>
                    {label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Category"
                value={draft.category_id}
                onChange={(e) => set({ category_id: e.target.value })}
              >
                <MenuItem value="">— None —</MenuItem>
                {(tree.data ?? []).map((c) => (
                  <MenuItem key={c.id} value={c.id} sx={{ pl: 2 + c.depth * 2 }}>
                    {c.name}
                  </MenuItem>
                ))}
              </TextField>
              <Autocomplete
                options={brandOptions}
                value={selectedBrand}
                getOptionLabel={(b) => b.name}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                onChange={(_e, brand) =>
                  brand?.newName
                    ? createBrandMutation.mutate(brand.newName)
                    : set({ brand_id: brand?.id ?? '' })
                }
                filterOptions={(options, { inputValue }) => {
                  const q = inputValue.trim().toLowerCase();
                  const found = options.filter((b) => b.name.toLowerCase().includes(q));
                  if (
                    q &&
                    can('products.manage') &&
                    !options.some((b) => b.name.toLowerCase() === q)
                  ) {
                    found.push({
                      id: '__new__',
                      name: `Add “${inputValue.trim()}”`,
                      newName: inputValue.trim(),
                    });
                  }
                  return found;
                }}
                renderOption={({ key, ...props }, option) => (
                  <li key={option.id} {...props}>
                    {option.name}
                  </li>
                )}
                loading={createBrandMutation.isPending}
                renderInput={(params) => <TextField {...params} label="Brand" />}
              />
              {taxOn && (
                <TextField
                  select
                  label="Tax"
                  value={draft.tax_class_id}
                  onChange={(e) => set({ tax_class_id: e.target.value })}
                >
                  <MenuItem value="">
                    Default ({(taxes.data ?? []).find((t) => t.is_default)?.name ?? 'none'})
                  </MenuItem>
                  {(taxes.data ?? []).map((t) => (
                    <MenuItem key={t.id} value={t.id}>
                      {t.name} ({Number(t.rate)}%)
                    </MenuItem>
                  ))}
                </TextField>
              )}
              {!isService && (
                <FormControlLabel
                  control={
                    <Switch
                      checked={draft.track_stock}
                      onChange={(e) => set({ track_stock: e.target.checked })}
                    />
                  }
                  label="Track stock"
                />
              )}
              {isService && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  Services aren&apos;t stocked. Add the products a service uses under “Uses stock”.
                </Typography>
              )}
            </Stack>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );

  return (
    <>
      <Box sx={{ gap: 2, display: 'flex', alignItems: 'center', flexWrap: 'wrap', mb: 3 }}>
        {draft.id ? (
          <Tabs value={tab} onChange={(_e, v) => setTab(v)} sx={{ flex: 1 }}>
            <Tab value="details" label="Details" />
            {can('audit.view') && (
              <Tab
                value="history"
                label="History"
                icon={<Iconify icon="solar:clock-circle-bold" width={18} />}
                iconPosition="start"
              />
            )}
          </Tabs>
        ) : (
          <Box sx={{ flex: 1 }} />
        )}
        {dirty && !readOnly && (
          <Label variant="soft" color="warning">
            Unsaved changes
          </Label>
        )}
        {readOnly && (
          <Label variant="soft" color="default">
            View only
          </Label>
        )}
        <Button
          color="inherit"
          variant="outlined"
          onClick={() => router.push(paths.dashboard.products.root)}
        >
          {readOnly ? 'Back' : 'Cancel'}
        </Button>
        {!readOnly && tab === 'details' && (
          <Button variant="contained" loading={save.isPending} onClick={onSave}>
            {draft.id ? 'Save' : `Create ${isService ? 'service' : 'product'}`}
          </Button>
        )}
      </Box>

      {tab === 'history' && draft.id ? (
        <Card sx={{ p: 3 }}>
          <ProductHistory productId={draft.id} />
        </Card>
      ) : (
        details
      )}
    </>
  );
}
