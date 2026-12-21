import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import List from '@mui/material/List';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Tooltip from '@mui/material/Tooltip';
import ListItem from '@mui/material/ListItem';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import ListItemText from '@mui/material/ListItemText';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { fFromNow } from 'src/utils/format-time';

import { hardware } from 'src/hardware';
import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import {
  posKeys,
  fetchHeldSales,
  discardHeldSale,
  getErrorMessage,
  brandingFileUrl,
  fetchSaleReceipt,
  fetchPosCartVariants,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { EmptyContent } from 'src/components/empty-content';

import { buildReceiptHtml } from './receipt-html';
import { translatorForReceipt } from './receipt-i18n';

// ----------------------------------------------------------------------

/** Fetches a sale's receipt and prints it. */
export async function printSaleReceipt(saleId) {
  const [receipt, { paperWidth }] = await Promise.all([
    fetchSaleReceipt(saleId),
    hardware.getSettings(),
  ]);
  const html = buildReceiptHtml(receipt, {
    logoUrl: brandingFileUrl(receipt.business?.logo_path),
    width: paperWidth,
    // the client's language, else the business's receipt language
    ...(await translatorForReceipt(receipt)),
  });
  return hardware.printReceipt(html);
}

/** After a sale: the change to hand back, print, next sale. */
export function SaleDoneDialog({ summary, onClose }) {
  const { t } = useTranslate('till');
  const { format, base } = useCurrencies();
  const [printing, setPrinting] = useState(false);

  const print = async () => {
    setPrinting(true);
    try {
      await printSaleReceipt(summary.id);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setPrinting(false);
    }
  };

  const change = summary.change ?? [];

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <DialogContent sx={{ pt: 4, textAlign: 'center' }}>
        <Iconify icon="solar:check-circle-bold" width={56} sx={{ color: 'success.main' }} />
        <Typography variant="h5" sx={{ mt: 1 }}>
          {t('Sale {{number}}', { number: summary.number })}
        </Typography>
        <Typography sx={{ color: 'text.secondary' }}>
          {format(summary.total, base?.code)}
        </Typography>
        {summary.repeated && (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {t('(already completed: nothing was charged twice)')}
          </Typography>
        )}
        {change.length > 0 && (
          <Box sx={{ mt: 3, p: 2, borderRadius: 1.5, bgcolor: 'success.lighter' }}>
            <Typography variant="overline" sx={{ color: 'success.darker' }}>
              {t('Give back')}
            </Typography>
            {change.map((c) => (
              <Typography key={c.currency} variant="h3" sx={{ color: 'success.darker' }}>
                {format(c.amount, c.currency)}
              </Typography>
            ))}
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'center' }}>
        <Button
          variant="outlined"
          loading={printing}
          onClick={print}
          startIcon={<Iconify icon="solar:printer-minimalistic-bold" />}
        >
          {t('Print receipt')}
        </Button>
        <Button variant="contained" autoFocus onClick={onClose}>
          {t('New sale')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ----------------------------------------------------------------------

/** Held sales at this store: resume one into the cart, or discard it. */
export function HeldSalesDialog({ onResume, onClose, cartIsEmpty }) {
  const { t } = useTranslate('till');
  const queryClient = useQueryClient();
  const { format, base } = useCurrencies();

  const held = useQuery({ queryKey: posKeys.held, queryFn: fetchHeldSales });

  const resume = useMutation({
    mutationFn: async (sale) => {
      const ids = [...new Set((sale.cart?.items ?? []).map((i) => i.variant_id))];
      const variants = await fetchPosCartVariants(ids);
      return { sale, variants };
    },
    onSuccess: ({ sale, variants }) => {
      const gone = variants.filter((v) => !v.is_active);
      onResume(sale, Object.fromEntries(variants.map((v) => [v.variant_id, v])));
      if (gone.length)
        toast.warning(
          t('{{count}} items can’t be sold anymore: check the cart', { count: gone.length })
        );
      onClose();
    },
  });

  const discard = useMutation({
    mutationFn: (sale) => discardHeldSale(sale.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: posKeys.held });
      toast.success(t('Held sale discarded'));
    },
  });

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>{t('Held sales')}</DialogTitle>
      <DialogContent>
        {!cartIsEmpty && (
          <Typography variant="body2" sx={{ color: 'warning.main', mb: 1 }}>
            {t('Resuming replaces the current cart: hold it first if you need it.')}
          </Typography>
        )}
        {held.data && !held.data.length && (
          <EmptyContent title={t('Nothing on hold')} sx={{ py: 5 }} />
        )}
        <List>
          {(held.data ?? []).map((s) => (
            <ListItem
              key={s.id}
              divider
              secondaryAction={
                <Stack direction="row" spacing={1}>
                  <Tooltip title={t('Discard')}>
                    <IconButton
                      color="error"
                      aria-label={t('Discard held sale')}
                      disabled={discard.isPending}
                      onClick={() => discard.mutate(s)}
                    >
                      <Iconify icon="solar:trash-bin-trash-bold" />
                    </IconButton>
                  </Tooltip>
                  <Button
                    variant="contained"
                    loading={resume.isPending && resume.variables?.id === s.id}
                    onClick={() => resume.mutate(s)}
                  >
                    {t('Resume')}
                  </Button>
                </Stack>
              }
            >
              <ListItemText
                primary={`${s.client_name ?? t('Walk-in')} · ${format(s.total, base?.code)}`}
                secondary={[
                  t('{{count}} items', { count: Number(s.item_count) }),
                  s.staff_name,
                  fFromNow(s.held_at),
                  s.note,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                sx={{ pr: 18 }}
              />
            </ListItem>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Close')}</Button>
      </DialogActions>
    </Dialog>
  );
}
