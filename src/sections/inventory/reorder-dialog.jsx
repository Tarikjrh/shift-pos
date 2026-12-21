import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { useTranslate } from 'src/locales';
import { stockKeys, setReorderLevels } from 'src/api';

import { toast } from 'src/components/snackbar';

import { parseQty, formatQty } from './stock-utils';

// ----------------------------------------------------------------------

/** Low-stock alert level and reorder quantity of one item at one location. */
export function ReorderDialog({ row, onClose }) {
  const { t } = useTranslate('inventory');
  const queryClient = useQueryClient();
  const [point, setPoint] = useState('');
  const [qty, setQty] = useState('');

  useEffect(() => {
    if (row) {
      setPoint(row.reorder_point === null ? '' : String(Number(row.reorder_point)));
      setQty(row.reorder_qty === null ? '' : String(Number(row.reorder_qty)));
    }
  }, [row]);

  const pointValue = parseQty(point);
  const qtyValue = parseQty(qty);
  const pointError = point !== '' && (pointValue === null || pointValue < 0);
  const qtyError = qty !== '' && (qtyValue === null || qtyValue <= 0);

  const save = useMutation({
    mutationFn: () =>
      setReorderLevels([
        {
          variant_id: row.variant_id,
          location_id: row.location_id,
          reorder_point: pointValue,
          reorder_qty: qtyValue,
        },
      ]),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      toast.success(t('Reorder level saved'));
      onClose();
    },
  });

  return (
    <Dialog open={!!row} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('Reorder level')}</DialogTitle>
      <DialogContent>
        <Typography variant="subtitle2">{row?.label}</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 3 }}>
          {t('{{location}} · {{qty}} on hand', {
            location: row?.location_name,
            qty: formatQty(row?.on_hand),
          })}
        </Typography>
        <Stack spacing={2.5}>
          <TextField
            autoFocus
            label={t('Alert at or below')}
            value={point}
            onChange={(e) => setPoint(e.target.value)}
            error={pointError}
            helperText={
              pointError
                ? t('Enter 0 or more')
                : t('Shows as low stock at this quantity. Blank: no alert.')
            }
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
          <TextField
            label={t('Reorder quantity')}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            error={qtyError}
            helperText={
              qtyError ? t('Enter more than 0') : t('How many to order when it runs low.')
            }
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" color="inherit" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          variant="contained"
          loading={save.isPending}
          disabled={pointError || qtyError}
          onClick={() => save.mutate()}
        >
          {t('Save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
