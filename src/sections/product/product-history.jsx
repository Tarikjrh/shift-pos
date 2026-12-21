import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import Skeleton from '@mui/material/Skeleton';

import { useTranslate } from 'src/locales';
import {
  brandKeys,
  productKeys,
  categoryKeys,
  locationKeys,
  taxClassKeys,
  PRODUCT_TYPES,
  fetchLocations,
  fetchTaxClasses,
  fetchBrandOptions,
  fetchCategoryTree,
  fetchProductHistoryIds,
} from 'src/api';

import { RecordHistory, HistoryDialog } from 'src/components/record-history';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const byId = (rows, label = (r) => r.name) =>
  Object.fromEntries((rows ?? []).map((r) => [r.id, label(r)]));

/** History of a product and everything under it (options, variants, barcodes, prices…). */
export function ProductHistory({ productId }) {
  const { t } = useTranslate('catalog');
  const { can } = usePermissions();

  const ids = useQuery({
    queryKey: productKeys.historyIds(productId),
    queryFn: () => fetchProductHistoryIds(productId),
    enabled: can('audit.view'),
  });
  const tree = useQuery({ queryKey: categoryKeys.tree, queryFn: fetchCategoryTree });
  const brands = useQuery({ queryKey: brandKeys.options, queryFn: () => fetchBrandOptions() });
  const taxes = useQuery({ queryKey: taxClassKeys.list, queryFn: fetchTaxClasses });
  const locations = useQuery({ queryKey: locationKeys.list, queryFn: fetchLocations });

  const lookups = useMemo(
    () => ({
      category_id: byId(tree.data, (c) => c.path),
      brand_id: byId(brands.data),
      tax_class_id: byId(taxes.data),
      location_id: byId(locations.data),
      type: Object.fromEntries(Object.entries(PRODUCT_TYPES).map(([k, label]) => [k, t(label)])),
    }),
    [tree.data, brands.data, taxes.data, locations.data, t]
  );

  // every column of the product tables (the History tab shows them in the user's language)
  const fieldLabels = {
    type: t('Type'),
    name: t('Name'),
    description: t('Description'),
    category_id: t('Category'),
    brand_id: t('Brand'),
    tax_class_id: t('Tax class'),
    track_stock: t('Tracks stock'),
    is_active: t('Active'),
    title: t('Variant'),
    sku: t('SKU'),
    price: t('Price'),
    cost: t('Cost'),
    value: t('Value'),
    path: t('Picture'),
    barcode: t('Barcode'),
    location_id: t('Location'),
    component_variant_id: t('Component'),
    quantity: t('Quantity'),
  };

  if (can('audit.view') && ids.isPending) return <Skeleton variant="rounded" height={240} />;

  const variantIds = ids.data?.variantIds ?? [];
  const optionIds = ids.data?.optionIds ?? [];
  const locationName = lookups.location_id;

  return (
    <RecordHistory
      table="products"
      id={productId}
      related={[
        { table: 'product_variants', column: 'product_id', values: [productId] },
        { table: 'product_options', column: 'product_id', values: [productId] },
        { table: 'product_images', column: 'product_id', values: [productId] },
        { table: 'product_option_values', column: 'option_id', values: optionIds },
        { table: 'variant_barcodes', column: 'variant_id', values: variantIds },
        { table: 'variant_location_prices', column: 'variant_id', values: variantIds },
        { table: 'variant_components', column: 'variant_id', values: variantIds },
      ]}
      recordLabels={{
        product_variants: (d) =>
          d.title || d.sku
            ? t('Variant {{name}}', { name: d.title || d.sku })
            : t('Variant (default)'),
        product_options: (d) => t('Option {{name}}', { name: d.name }),
        product_option_values: (d) => t('Value {{value}}', { value: d.value }),
        product_images: () => t('Picture'),
        variant_barcodes: (d) => t('Barcode {{barcode}}', { barcode: d.barcode }),
        variant_location_prices: (d) =>
          locationName[d.location_id]
            ? t('Price at {{location}}', { location: locationName[d.location_id] })
            : t('Price at a location'),
        variant_components: () => t('Component'),
      }}
      fieldLabels={fieldLabels}
      hiddenFields={[
        'product_id',
        'variant_id',
        'option_id',
        'option_value_ids',
        ...(can('products.view_cost') ? [] : ['cost']),
      ]}
      lookups={lookups}
    />
  );
}

export function ProductHistoryDialog({ product, onClose }) {
  const { t } = useTranslate('catalog');

  return (
    <HistoryDialog
      open={!!product}
      onClose={onClose}
      title={t('History · {{name}}', { name: product?.name ?? '' })}
    >
      {product && <ProductHistory productId={product.id} />}
    </HistoryDialog>
  );
}
