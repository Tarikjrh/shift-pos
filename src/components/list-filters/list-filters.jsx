import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';

import { useTranslate } from 'src/locales';

import { Iconify } from '../iconify';
import { activeFilterChips } from './utils';
import { chipProps, FiltersBlock, FiltersResult } from '../filters-result';

// ----------------------------------------------------------------------

/**
 * Search box + select filters for a server-side list (state lives in the URL via useServerTable).
 *
 * <ListFilters
 *   table={table}
 *   searchPlaceholder="Search name or SKU…"      // omit (or false) for no search box
 *   filters={[{ key: 'status', label: 'Status', allLabel: 'Any status', options: [...] }]}
 *   // showAllLabel: true shows allLabel in the field when nothing is picked
 * >
 *   {extra buttons}
 * </ListFilters>
 */
export function ListFilters({ table, searchPlaceholder, filters = [], children, sx }) {
  const { t } = useTranslate('common');

  return (
    <Box
      sx={[
        { p: 2.5, gap: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center' },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {searchPlaceholder && (
        <TextField
          value={table.search}
          onChange={(e) => table.setSearch(e.target.value)}
          placeholder={searchPlaceholder}
          sx={{ flex: 1, minWidth: 220 }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
                </InputAdornment>
              ),
            },
          }}
        />
      )}

      {filters.map((def) => (
        <TextField
          key={def.key}
          select
          label={def.label}
          value={table.filters[def.key] ?? ''}
          onChange={(e) => table.setFilter(def.key, e.target.value)}
          sx={{ minWidth: def.minWidth ?? 160 }}
          slotProps={{
            select: {
              // showAllLabel: the blank choice means something (e.g. "Working location"), so show it
              displayEmpty: !!def.showAllLabel,
              MenuProps: { slotProps: { paper: { sx: { maxHeight: 360 } } } },
            },
            ...(def.showAllLabel && { inputLabel: { shrink: true } }),
          }}
        >
          <MenuItem value="">{def.allLabel ?? t('All')}</MenuItem>
          {(def.options ?? []).map((option) => (
            <MenuItem
              key={option.value}
              value={option.value}
              sx={{ pl: 2 + (option.depth ?? 0) * 2 }}
            >
              {option.label}
            </MenuItem>
          ))}
        </TextField>
      ))}

      {children}
    </Box>
  );
}

// ----------------------------------------------------------------------

/**
 * "N results found" + one chip per active search/filter, each removable, and Clear.
 * Renders nothing when no search or filter is active.
 */
export function ListFiltersResult({ table, filters = [], searchLabel, sx }) {
  const { t } = useTranslate('common');

  const chips = activeFilterChips({
    filters: table.filters,
    q: table.params.q,
    defs: filters,
    searchLabel: searchLabel ?? t('Search'),
  });

  if (!chips.length) return null;

  return (
    <FiltersResult
      totalResults={table.total}
      onReset={table.resetFilters}
      sx={[{ px: 2.5, pb: 2.5 }, ...(Array.isArray(sx) ? sx : [sx])]}
    >
      {chips.map((chip) => (
        <FiltersBlock key={chip.key} label={t('{{label}}:', { label: chip.label })} isShow>
          <Chip
            {...chipProps}
            label={chip.valueLabel}
            onDelete={() =>
              chip.key === 'q' ? table.setSearch('') : table.setFilter(chip.key, '')
            }
          />
        </FiltersBlock>
      ))}
    </FiltersResult>
  );
}
