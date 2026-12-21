import { useState, useEffect } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import Autocomplete from '@mui/material/Autocomplete';
import InputAdornment from '@mui/material/InputAdornment';

import { useTranslate } from 'src/locales';
import { productKeys, locationKeys, fetchLocations, searchStockVariants } from 'src/api';

import { Iconify } from 'src/components/iconify';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

/** Several barcodes per variant, typed or scanned (Enter adds one). */
export function BarcodesInput({ value, onChange, size }) {
  const { t } = useTranslate('catalog');

  return (
    <Autocomplete
      multiple
      freeSolo
      size={size}
      options={[]}
      value={value}
      onChange={(_e, next) =>
        onChange([...new Set(next.map((b) => String(b).trim()).filter(Boolean))])
      }
      renderValue={(selected, getItemProps) =>
        selected.map((option, index) => {
          const { key, ...itemProps } = getItemProps({ index });
          return <Chip key={key} size="small" variant="soft" label={option} {...itemProps} />;
        })
      }
      renderInput={(params) => (
        <TextField
          {...params}
          label={t('Barcodes')}
          placeholder={value.length ? '' : t('Scan or type, then Enter')}
          slotProps={{ htmlInput: { ...params.inputProps, autoComplete: 'off' } }}
        />
      )}
    />
  );
}

// ----------------------------------------------------------------------

/** Optional price per location (blank = the normal price). */
export function LocationPricesEditor({ value, onChange, basePrice, format }) {
  const { t } = useTranslate('catalog');
  const { canAccessLocation } = usePermissions();
  const locations = useQuery({ queryKey: locationKeys.list, queryFn: fetchLocations });
  const stores = (locations.data ?? []).filter((l) => l.type === 'store');

  if (!stores.length) return null;

  const priceAt = (id) => value.find((lp) => lp.location_id === id)?.price ?? '';
  const setPrice = (id, price) =>
    onChange(
      price === ''
        ? value.filter((lp) => lp.location_id !== id)
        : value.some((lp) => lp.location_id === id)
          ? value.map((lp) => (lp.location_id === id ? { ...lp, price } : lp))
          : [...value, { location_id: id, price }]
    );

  return (
    <Stack spacing={1.5}>
      <Box>
        <Typography variant="subtitle2">{t('Price by location')}</Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {t('Leave blank to use the normal price ({{price}}).', {
            price: format(basePrice || 0),
          })}
        </Typography>
      </Box>
      {stores.map((store) => (
        <TextField
          key={store.id}
          size="small"
          type="number"
          label={store.name}
          value={priceAt(store.id)}
          disabled={!canAccessLocation(store.id)}
          onChange={(e) => setPrice(store.id, e.target.value)}
          placeholder={String(basePrice ?? '')}
          slotProps={{
            htmlInput: { min: 0, step: '0.01' },
            input: { startAdornment: <InputAdornment position="start">$</InputAdornment> },
          }}
        />
      ))}
    </Stack>
  );
}

// ----------------------------------------------------------------------

/** Stock a service (or bundle) consumes when sold: [{ variant_id, label, quantity }]. */
export function ComponentsEditor({ value, onChange, productId }) {
  const { t } = useTranslate('catalog');
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setQ(input), 250);
    return () => clearTimeout(timer);
  }, [input]);

  const results = useQuery({
    queryKey: productKeys.variantSearch(q),
    queryFn: () => searchStockVariants(q, { excludeProductId: productId }),
    placeholderData: keepPreviousData,
  });

  const taken = new Set(value.map((c) => c.variant_id));

  return (
    <Stack spacing={1.5}>
      <Box>
        <Typography variant="subtitle2">{t('Uses stock')}</Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {t('Products taken out of stock each time this is sold (e.g. 1 × dye tube).')}
        </Typography>
      </Box>

      {value.map((component) => (
        <Box key={component.variant_id} sx={{ gap: 1, display: 'flex', alignItems: 'center' }}>
          <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
            {component.label}
          </Typography>
          <TextField
            size="small"
            type="number"
            label={t('Qty')}
            value={component.quantity}
            onChange={(e) =>
              onChange(
                value.map((c) =>
                  c.variant_id === component.variant_id ? { ...c, quantity: e.target.value } : c
                )
              )
            }
            sx={{ width: 96 }}
            slotProps={{ htmlInput: { min: 0, step: 'any' } }}
          />
          <IconButton
            aria-label={t('Remove {{name}}', { name: component.label })}
            onClick={() => onChange(value.filter((c) => c.variant_id !== component.variant_id))}
          >
            <Iconify icon="mingcute:close-line" />
          </IconButton>
        </Box>
      ))}

      <Autocomplete
        size="small"
        options={(results.data ?? []).filter((o) => !taken.has(o.id))}
        filterOptions={(x) => x}
        loading={results.isFetching}
        inputValue={input}
        onInputChange={(_e, next) => setInput(next)}
        value={null}
        onChange={(_e, option) => {
          if (option)
            onChange([...value, { variant_id: option.id, label: option.label, quantity: '1' }]);
          setInput('');
        }}
        getOptionLabel={(o) => o.label}
        renderOption={(props, option) => (
          <li {...props} key={option.id}>
            <Box>
              <Typography variant="body2">{option.label}</Typography>
              {option.sku && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {option.sku}
                </Typography>
              )}
            </Box>
          </li>
        )}
        noOptionsText={q ? t('No stocked products match') : t('Type to search products')}
        renderInput={(params) => (
          <TextField {...params} placeholder={t('Add a product it uses…')} />
        )}
      />
    </Stack>
  );
}
