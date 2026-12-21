import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Table from '@mui/material/Table';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TableRow from '@mui/material/TableRow';
import Skeleton from '@mui/material/Skeleton';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { fDateTime } from 'src/utils/format-time';

import { useTranslate } from 'src/locales';
import { useBaseCurrency } from 'src/hooks';
import {
  stockKeys,
  getErrorMessage,
  ADJUSTMENT_REASONS,
  fetchStockAdjustment,
  fetchAdjustmentLines,
} from 'src/api';

import { usePermissions } from 'src/auth/hooks';

import { formatQty, formatSignedQty } from './stock-utils';

// ----------------------------------------------------------------------

/** One adjustment with its lines. */
export function AdjustmentDialog({ adjustmentId, onClose }) {
  const { t } = useTranslate('inventory');
  const { can } = usePermissions();
  const { format } = useBaseCurrency();
  const open = !!adjustmentId;

  const header = useQuery({
    queryKey: stockKeys.adjustment(adjustmentId),
    queryFn: () => fetchStockAdjustment(adjustmentId),
    enabled: open,
  });
  const lines = useQuery({
    queryKey: stockKeys.adjustmentLines(adjustmentId),
    queryFn: () => fetchAdjustmentLines(adjustmentId),
    enabled: open,
  });

  const a = header.data;
  const showCost = can('products.view_cost');

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>
        {a ? t('Adjustment {{number}}', { number: a.number }) : t('Adjustment')}
      </DialogTitle>
      <DialogContent>
        {(header.error || lines.error) && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {getErrorMessage(header.error ?? lines.error)}
          </Alert>
        )}
        {header.isPending ? (
          <Skeleton height={60} />
        ) : a ? (
          <Box sx={{ mb: 2, display: 'grid', gap: 1, gridTemplateColumns: { sm: '1fr 1fr' } }}>
            <Typography variant="body2">
              <strong>{t('Location:')}</strong> {a.location_name}
            </Typography>
            <Typography variant="body2">
              <strong>{t('Reason:')}</strong>{' '}
              {ADJUSTMENT_REASONS[a.reason] ? t(ADJUSTMENT_REASONS[a.reason].label) : a.reason}
            </Typography>
            <Typography variant="body2">
              <strong>{t('When:')}</strong> {fDateTime(a.created_at)}
            </Typography>
            <Typography variant="body2">
              <strong>{t('By:')}</strong> {a.staff_name ?? '—'}
            </Typography>
            {a.note && (
              <Typography variant="body2" sx={{ gridColumn: '1 / -1' }}>
                <strong>{t('Note:')}</strong> {a.note}
              </Typography>
            )}
          </Box>
        ) : (
          <Alert severity="warning">
            {t('This adjustment doesn’t exist or isn’t at your locations.')}
          </Alert>
        )}

        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{t('Item')}</TableCell>
              <TableCell align="right">{t('Change')}</TableCell>
              <TableCell align="right">{t('On hand after')}</TableCell>
              {showCost && <TableCell align="right">{t('Unit cost')}</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {(lines.data ?? []).map((line) => (
              <TableRow key={line.id}>
                <TableCell>
                  <Typography variant="body2">{line.label}</Typography>
                  {(line.sku || (line.note && line.note !== a?.note)) && (
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {[line.sku, line.note !== a?.note ? line.note : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </Typography>
                  )}
                </TableCell>
                <TableCell
                  align="right"
                  sx={{ color: Number(line.quantity) < 0 ? 'error.main' : 'success.main' }}
                >
                  {formatSignedQty(line.quantity)}
                </TableCell>
                <TableCell align="right">{formatQty(line.on_hand_after)}</TableCell>
                {showCost && <TableCell align="right">{format(line.unit_cost)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {showCost && a?.value_change !== null && a?.value_change !== undefined && (
          <Typography variant="subtitle2" sx={{ mt: 2, textAlign: 'right' }}>
            {t('Stock value change: {{amount}}', { amount: format(a.value_change) })}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" color="inherit" onClick={onClose}>
          {t('Close')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
