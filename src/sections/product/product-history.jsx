import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import Skeleton from '@mui/material/Skeleton';

import {
  brandKeys,
  productKeys,
  categoryKeys,
  locationKeys,
  taxClassKeys,
  fetchLocations,
  fetchTaxClasses,
  fetchBrandOptions,
  fetchCategoryTree,
  fetchProductHistoryIds,
} from 'src/api';

import { RecordHistory, HistoryDialog } from 'src/components/record-history';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const FIELD_LABELS = {
  sku: 'SKU',
  is_active: 'Active',
  track_stock: 'Tracks stock',
  tax_class_id: 'Tax class',
  location_id: 'Location',
  component_variant_id: 'Component',
};

const byId = (rows, label = (r) => r.name) =>
  Object.fromEntries((rows ?? []).map((r) => [r.id, label(r)]));

/** History of a product and everything under it (options, variants, barcodes, prices…). */
export function ProductHistory({ productId }) {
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
    }),
    [tree.data, brands.data, taxes.data, locations.data]
  );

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
        product_variants: (d) => `Variant ${d.title || d.sku || '(default)'}`,
        product_options: (d) => `Option ${d.name}`,
        product_option_values: (d) => `Value ${d.value}`,
        product_images: () => 'Picture',
        variant_barcodes: (d) => `Barcode ${d.barcode}`,
        variant_location_prices: (d) => `Price at ${locationName[d.location_id] ?? 'a location'}`,
        variant_components: () => 'Component',
      }}
      fieldLabels={FIELD_LABELS}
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
  return (
    <HistoryDialog open={!!product} onClose={onClose} title={`History · ${product?.name ?? ''}`}>
      {product && <ProductHistory productId={product.id} />}
    </HistoryDialog>
  );
}
