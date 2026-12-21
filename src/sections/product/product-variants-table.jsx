import { useState } from 'react';

import Box from '@mui/material/Box';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Switch from '@mui/material/Switch';
import Tooltip from '@mui/material/Tooltip';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import InputAdornment from '@mui/material/InputAdornment';

import { useTranslate } from 'src/locales';

import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';

import { variantTitle } from './product-draft';
import { BarcodesInput, ComponentsEditor, LocationPricesEditor } from './variant-extras';

// ----------------------------------------------------------------------

const money = {
  htmlInput: { min: 0, step: '0.01' },
  input: { startAdornment: <InputAdornment position="start">$</InputAdornment> },
};

/** One row per variant: SKU, price, cost, barcodes, active; "More" for location prices / components. */
export function ProductVariantsTable({
  draft,
  onVariantChange,
  onRemoveVariant,
  onRestoreRemoved,
  canCost,
  isService,
  format,
  errorsByField,
}) {
  const { t } = useTranslate('catalog');
  const [openKey, setOpenKey] = useState(null);
  const [bulkPrice, setBulkPrice] = useState('');
  const open = draft.variants.find((v) => v.key === openKey);

  return (
    <>
      <Box sx={{ gap: 1, display: 'flex', alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
        <Typography variant="subtitle2" sx={{ flex: 1 }}>
          {t('{{count}} variants', { count: draft.variants.length })}
        </Typography>
        <TextField
          size="small"
          type="number"
          placeholder={t('Price for all')}
          value={bulkPrice}
          onChange={(e) => setBulkPrice(e.target.value)}
          sx={{ width: 150 }}
          slotProps={money}
        />
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          disabled={bulkPrice === ''}
          onClick={() => {
            draft.variants.forEach((v) => onVariantChange(v.key, { price: bulkPrice }));
            setBulkPrice('');
          }}
        >
          {t('Apply')}
        </Button>
        {draft.removed.length > 0 && (
          <Button size="small" color="inherit" onClick={onRestoreRemoved}>
            {t('Bring back {{count}} removed', { count: draft.removed.length })}
          </Button>
        )}
      </Box>

      <Scrollbar>
        <Table size="small" sx={{ minWidth: canCost ? 760 : 640 }}>
          <TableHead>
            <TableRow>
              <TableCell>{t('Variant')}</TableCell>
              <TableCell>{t('SKU')}</TableCell>
              <TableCell>{t('Price')}</TableCell>
              {canCost && <TableCell>{t('Cost')}</TableCell>}
              <TableCell>{t('Barcodes')}</TableCell>
              <TableCell>{t('Active')}</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {draft.variants.map((variant, index) => {
              const extras = variant.location_prices.length + variant.components.length;
              return (
                <TableRow key={variant.key}>
                  <TableCell>
                    <Typography variant="subtitle2" noWrap>
                      {variantTitle(draft.options, variant) || '—'}
                    </Typography>
                    {!variant.id && (
                      <Typography variant="caption" sx={{ color: 'success.main' }}>
                        {t('new')}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell>
                    <TextField
                      size="small"
                      value={variant.sku}
                      onChange={(e) => onVariantChange(variant.key, { sku: e.target.value })}
                      error={!!errorsByField[`variants.${index}.sku`]}
                      sx={{ width: 130 }}
                    />
                  </TableCell>
                  <TableCell>
                    <TextField
                      size="small"
                      type="number"
                      value={variant.price}
                      onChange={(e) => onVariantChange(variant.key, { price: e.target.value })}
                      error={!!errorsByField[`variants.${index}.price`]}
                      sx={{ width: 120 }}
                      slotProps={money}
                    />
                  </TableCell>
                  {canCost && (
                    <TableCell>
                      <TextField
                        size="small"
                        type="number"
                        value={variant.cost}
                        onChange={(e) => onVariantChange(variant.key, { cost: e.target.value })}
                        error={!!errorsByField[`variants.${index}.cost`]}
                        sx={{ width: 120 }}
                        slotProps={money}
                      />
                    </TableCell>
                  )}
                  <TableCell sx={{ minWidth: 200 }}>
                    <BarcodesInput
                      size="small"
                      value={variant.barcodes}
                      onChange={(barcodes) => onVariantChange(variant.key, { barcodes })}
                    />
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={variant.is_active}
                      onChange={(e) =>
                        onVariantChange(variant.key, { is_active: e.target.checked })
                      }
                      slotProps={{ input: { 'aria-label': t('Active') } }}
                    />
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    <Tooltip title={t('Location prices & stock used')}>
                      <IconButton onClick={() => setOpenKey(variant.key)}>
                        <Iconify icon="solar:settings-bold" />
                        {extras > 0 && (
                          <Box
                            component="span"
                            sx={{ ml: 0.25, typography: 'caption', color: 'primary.main' }}
                          >
                            {extras}
                          </Box>
                        )}
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={t('Remove this variant')}>
                      <span>
                        <IconButton
                          color="error"
                          disabled={draft.variants.length === 1}
                          onClick={() => onRemoveVariant(variant.key)}
                        >
                          <Iconify icon="solar:trash-bin-trash-bold" />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Scrollbar>

      {open && (
        <Dialog open fullWidth maxWidth="sm" onClose={() => setOpenKey(null)}>
          <DialogTitle>{variantTitle(draft.options, open) || t('Variant')}</DialogTitle>
          <DialogContent>
            <Box sx={{ gap: 4, display: 'flex', flexDirection: 'column', pt: 1 }}>
              <LocationPricesEditor
                value={open.location_prices}
                onChange={(location_prices) => onVariantChange(open.key, { location_prices })}
                basePrice={open.price}
                format={format}
              />
              <ComponentsEditor
                value={open.components}
                onChange={(components) => onVariantChange(open.key, { components })}
                productId={draft.id}
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button variant="contained" onClick={() => setOpenKey(null)}>
              {t('Done')}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
