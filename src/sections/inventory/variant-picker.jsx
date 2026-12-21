import { useRef, useState, useEffect } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import Autocomplete from '@mui/material/Autocomplete';
import InputAdornment from '@mui/material/InputAdornment';

import { useTranslate } from 'src/locales';
import { stockKeys, getErrorMessage, findStockVariants } from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { formatQty } from './stock-utils';

// ----------------------------------------------------------------------

/**
 * Search a stocked item by name, SKU or barcode and pick it. Scanning works:
 * a barcode/SKU followed by Enter adds the exact match straight away.
 * onPick({ variant_id, label, sku, on_hand }) — on_hand at locationId.
 */
export function VariantPicker({
  locationId,
  onPick,
  excludeIds,
  placeholder,
  autoFocus,
  disabled,
  sx,
}) {
  const { t } = useTranslate('inventory');
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const keyboardHighlight = useRef(false);
  const lookingUp = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 250);
    return () => clearTimeout(timer);
  }, [input]);

  const results = useQuery({
    queryKey: stockKeys.variantSearch(q, locationId),
    queryFn: () => findStockVariants(q, { locationId }),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
  });

  const taken = new Set(excludeIds ?? []);
  const options = q ? (results.data ?? []).filter((o) => !taken.has(o.variant_id)) : [];

  const pick = (option) => {
    if (!option) return;
    if (taken.has(option.variant_id)) {
      toast.info(t('{{item}} is already on the list', { item: option.label }));
    } else {
      onPick(option);
    }
    setInput('');
    setQ('');
  };

  // Enter without choosing from the list: look the text up as a barcode / SKU.
  const handleKeyDown = async (event) => {
    if (event.key !== 'Enter' || keyboardHighlight.current) return;
    const term = input.trim();
    if (!term) return;
    event.preventDefault();
    event.defaultMuiPrevented = true;
    if (lookingUp.current) return;
    lookingUp.current = true;
    try {
      const found = await findStockVariants(term, { locationId, limit: 5 });
      const match = found.find((o) => o.exact) ?? (found.length === 1 ? found[0] : null);
      if (match) pick(match);
      else if (!found.length) toast.warning(t('Nothing found for “{{term}}”', { term }));
      else setQ(term);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      lookingUp.current = false;
    }
  };

  return (
    <Autocomplete
      size="small"
      disabled={disabled}
      options={options}
      filterOptions={(x) => x}
      loading={results.isFetching}
      inputValue={input}
      onInputChange={(_e, next, reason) => {
        if (reason !== 'reset') setInput(next);
      }}
      value={null}
      onChange={(_e, option) => pick(option)}
      onHighlightChange={(_e, _option, reason) => {
        keyboardHighlight.current = reason === 'keyboard';
      }}
      onClose={() => {
        keyboardHighlight.current = false;
      }}
      isOptionEqualToValue={(a, b) => a.variant_id === b.variant_id}
      getOptionLabel={(o) => o.label ?? ''}
      renderOption={(props, option) => {
        const { key, ...rest } = props;
        return (
          <li key={key} {...rest}>
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography variant="body2" noWrap>
                {option.label}
                {!option.is_active && (
                  <Typography component="span" variant="caption" sx={{ color: 'text.disabled' }}>
                    {' '}
                    {t('(hidden)')}
                  </Typography>
                )}
              </Typography>
              {option.sku && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {option.sku}
                </Typography>
              )}
            </Box>
            {option.on_hand !== null && option.on_hand !== undefined && (
              <Typography variant="caption" sx={{ color: 'text.secondary', ml: 2, flexShrink: 0 }}>
                {t('{{qty}} on hand', { qty: formatQty(option.on_hand) })}
              </Typography>
            )}
          </li>
        );
      }}
      noOptionsText={q ? t('No stocked item matches') : t('Type a name, SKU or barcode')}
      sx={sx}
      renderInput={(params) => (
        <TextField
          {...params}
          autoFocus={autoFocus}
          placeholder={placeholder ?? t('Search or scan an item…')}
          onKeyDown={handleKeyDown}
          slotProps={{
            input: {
              ...params.InputProps,
              startAdornment: (
                <InputAdornment position="start">
                  <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
                </InputAdornment>
              ),
            },
            htmlInput: { ...params.inputProps, autoComplete: 'off' },
          }}
        />
      )}
    />
  );
}
