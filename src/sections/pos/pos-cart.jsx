import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';

import { formatPhone } from 'src/utils/phone';

import { dueIn } from 'src/pos/payment';
import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

function Row({ label, value, strong, color }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', color }}>
      <Typography variant={strong ? 'subtitle1' : 'body2'}>{label}</Typography>
      <Typography variant={strong ? 'subtitle1' : 'body2'}>{value}</Typography>
    </Box>
  );
}

/**
 * The cart: client, lines (tap to edit; − / + for quantity), totals in every currency,
 * and the actions (discount, hold, clear, pay).
 */
export function PosCart({
  cart,
  priced,
  allowNegativeStock,
  pricesIncludeTax,
  onEditLine,
  onQuantity,
  onPickClient,
  onClearClient,
  onDiscount,
  onHold,
  onClear,
  onPay,
  holding,
}) {
  const { t } = useTranslate('till');
  const { currencies, base, format } = useCurrencies();
  const money = (v) => format(v, base?.code);
  const empty = !cart.items.length;

  const byKey = Object.fromEntries(priced.lines.map((l) => [l.key, l]));
  const stockProblem = (line) =>
    line.trackStock && line.onHand !== null && Number(line.quantity) > Number(line.onHand);
  const blocked = !allowNegativeStock && cart.items.some(stockProblem);

  return (
    <Box sx={{ height: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {/* client */}
      <Box sx={{ p: 2, pb: 1.5, gap: 1, display: 'flex', alignItems: 'center' }}>
        {cart.client ? (
          <Chip
            color="info"
            variant="soft"
            icon={<Iconify icon="solar:user-rounded-bold" />}
            label={[cart.client.full_name, formatPhone(cart.client.phone)]
              .filter(Boolean)
              .join(' · ')}
            onDelete={onClearClient}
            onClick={onPickClient}
            sx={{ maxWidth: 1 }}
          />
        ) : (
          <Button
            color="inherit"
            variant="outlined"
            startIcon={<Iconify icon="solar:user-plus-bold" />}
            onClick={onPickClient}
          >
            {t('Walk-in · add client')}
          </Button>
        )}
        {cart.heldAt && (
          <Label variant="soft" color="warning" sx={{ ml: 'auto' }}>
            {t('Resumed')}
          </Label>
        )}
      </Box>
      <Divider />

      {/* lines */}
      <Box sx={{ flex: 1, overflowY: 'auto' }}>
        {empty && (
          <Box sx={{ p: 4, textAlign: 'center', color: 'text.disabled' }}>
            <Iconify icon="solar:cart-3-bold" width={48} />
            <Typography variant="body2" sx={{ mt: 1 }}>
              {t('Tap a product or scan a barcode')}
            </Typography>
          </Box>
        )}
        {cart.items.map((item) => {
          const line = byKey[item.key];
          const discount = line ? line.lineDiscount + line.cartDiscount : 0;
          return (
            <Box
              key={item.key}
              sx={{
                px: 2,
                py: 1,
                gap: 1,
                display: 'flex',
                alignItems: 'center',
                borderBottom: (theme) => `dashed 1px ${theme.vars.palette.divider}`,
              }}
            >
              <ButtonBase
                onClick={() => onEditLine(item)}
                sx={{
                  flex: 1,
                  minWidth: 0,
                  textAlign: 'left',
                  justifyContent: 'flex-start',
                  borderRadius: 1,
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="subtitle2" noWrap>
                    {item.name}
                    {item.title ? ` · ${item.title}` : ''}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                    {money(line?.unitPrice ?? item.listPrice)}
                    {line?.priceOverridden && ` (${t('price changed')})`}
                    {discount > 0 && ` · −${money(discount)}`}
                    {item.note ? ` · ${item.note}` : ''}
                  </Typography>
                  {stockProblem(item) && (
                    <Typography
                      variant="caption"
                      sx={{ color: allowNegativeStock ? 'warning.main' : 'error.main' }}
                    >
                      {t('Only {{qty}} in stock', { qty: Number(item.onHand) })}
                    </Typography>
                  )}
                </Box>
              </ButtonBase>
              <Stack direction="row" alignItems="center">
                <IconButton
                  size="small"
                  aria-label={t('One less')}
                  onClick={() => onQuantity(item, Number(item.quantity) - 1)}
                >
                  <Iconify icon="mingcute:minimize-line" width={18} />
                </IconButton>
                <Typography variant="subtitle2" sx={{ minWidth: 28, textAlign: 'center' }}>
                  {Number(item.quantity)}
                </Typography>
                <IconButton
                  size="small"
                  aria-label={t('One more')}
                  onClick={() => onQuantity(item, Number(item.quantity) + 1)}
                >
                  <Iconify icon="mingcute:add-line" width={18} />
                </IconButton>
              </Stack>
              <Typography variant="subtitle2" sx={{ minWidth: 72, textAlign: 'right' }}>
                {money(line?.total ?? 0)}
              </Typography>
            </Box>
          );
        })}
      </Box>

      {/* totals */}
      <Divider />
      <Stack spacing={0.5} sx={{ p: 2 }}>
        {priced.discountTotal > 0 && <Row label={t('Subtotal')} value={money(priced.subtotal)} />}
        {priced.discountTotal > 0 && (
          <Row
            label={t('Discounts')}
            value={`−${money(priced.discountTotal)}`}
            color="error.main"
          />
        )}
        {priced.taxTotal > 0 && (
          <Row
            label={pricesIncludeTax ? t('Tax included') : t('Tax')}
            value={money(priced.taxTotal)}
          />
        )}
        <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Typography variant="h6">{t('Total')}</Typography>
          <Typography variant="h4">{money(priced.total)}</Typography>
        </Box>
        {currencies
          .filter((c) => !c.isBase)
          .map((c) => (
            <Box
              key={c.code}
              sx={{ display: 'flex', justifyContent: 'flex-end', color: 'text.secondary' }}
            >
              <Typography variant="subtitle2">{format(dueIn(priced.total, c), c.code)}</Typography>
            </Box>
          ))}
      </Stack>

      <Box sx={{ px: 2, pb: 2, gap: 1, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr' }}>
        <Button variant="outlined" color="inherit" disabled={empty} onClick={onDiscount}>
          {t('Discount')}
        </Button>
        <Button
          variant="outlined"
          color="inherit"
          disabled={empty}
          loading={holding}
          onClick={onHold}
          startIcon={<Iconify icon="solar:pause-circle-bold" />}
        >
          {t('Hold')}
        </Button>
        <Button variant="outlined" color="error" disabled={empty} onClick={onClear}>
          {t('Clear')}
        </Button>
        <Button
          size="large"
          variant="contained"
          disabled={empty || blocked}
          onClick={onPay}
          sx={{ gridColumn: '1 / -1', py: 1.5, fontSize: 18 }}
        >
          {blocked ? t('Not enough stock') : t('Pay {{amount}}', { amount: money(priced.total) })}
        </Button>
      </Box>
    </Box>
  );
}
