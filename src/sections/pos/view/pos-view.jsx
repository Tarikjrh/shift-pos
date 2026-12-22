import { useState, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Menu from '@mui/material/Menu';
import Alert from '@mui/material/Alert';
import Badge from '@mui/material/Badge';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import MenuItem from '@mui/material/MenuItem';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import ListItemIcon from '@mui/material/ListItemIcon';
import CircularProgress from '@mui/material/CircularProgress';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { hardware } from 'src/hardware';
import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import { getTillDevice } from 'src/tenant';
import { salePayload } from 'src/pos/cart';
import { queryClient as rootQueryClient } from 'src/lib/query-client';
import {
  posKeys,
  holdSale,
  lookupPosCode,
  fetchHeldSales,
  getErrorMessage,
  fetchPosContext,
} from 'src/api';

import { Logo } from 'src/components/logo';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';

import { usePermissions } from 'src/auth/hooks';
import { signOut } from 'src/auth/context/supabase/action';

import { useCart } from '../use-cart';
import { PosCart } from '../pos-cart';
import { PosCatalog } from '../pos-catalog';
import { useIdleLock } from '../use-idle-lock';
import { PaymentDialog } from '../pos-payment-dialog';
import { PosExpenseDialog } from '../pos-expense-dialog';
import { SaleDoneDialog, HeldSalesDialog } from '../pos-sale-dialogs';
import { LineDialog, ClientPickerDialog, CartDiscountDialog } from '../pos-cart-dialogs';
import {
  OpenTillCard,
  CashMoveDialog,
  CloseTillDialog,
  printSessionReport,
} from '../pos-register-dialogs';

// ----------------------------------------------------------------------

const IDLE_LOCK_MINUTES = 5;

function Centered({ children }) {
  return (
    <Box
      sx={{
        p: 3,
        gap: 2,
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        flexDirection: 'column',
        justifyContent: 'center',
        textAlign: 'center',
      }}
    >
      {children}
    </Box>
  );
}

export function PosView() {
  const { t } = useTranslate('till');
  const router = useRouter();
  const { can, canAny } = usePermissions();
  const device = getTillDevice();
  const canUseTill = canAny(['pos.sell', 'pos.register.open_close']);

  // people who can't sell land here after a PIN sign-in: send them to the back office
  useEffect(() => {
    if (!canUseTill) router.replace(paths.dashboard.root);
  }, [canUseTill, router]);

  const context = useQuery({
    queryKey: posKeys.context,
    queryFn: fetchPosContext,
    enabled: !!device && canUseTill,
    refetchInterval: 60_000,
  });

  if (!device) {
    return (
      <Centered>
        <Logo sx={{ width: 48, height: 48 }} />
        <Typography variant="h4">{t('This device isn’t a till')}</Typography>
        <Typography sx={{ color: 'text.secondary', maxWidth: 440 }}>
          {t(
            'Selling happens on a registered till, so every sale and the cash belong to a drawer. A manager registers this device in Settings → Tills.'
          )}
        </Typography>
        <Button component={RouterLink} href={paths.dashboard.settings.tills} variant="outlined">
          {t('Settings → Tills')}
        </Button>
      </Centered>
    );
  }

  if (!canUseTill) return null;

  if (context.isPending) {
    return (
      <Centered>
        <CircularProgress />
      </Centered>
    );
  }

  if (context.error) {
    return (
      <Centered>
        <Alert severity="error" sx={{ maxWidth: 480 }}>
          {getErrorMessage(context.error)}
        </Alert>
        <Button component={RouterLink} href={paths.dashboard.root} variant="outlined">
          {t('Back office')}
        </Button>
      </Centered>
    );
  }

  return <PosScreen context={context.data} canSell={can('pos.sell')} />;
}

// ----------------------------------------------------------------------

function PosScreen({ context, canSell }) {
  const { t } = useTranslate('till');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can, canAny } = usePermissions();
  const { currencies, format, base } = useCurrencies();

  const { business, session, location, register, me } = context;
  const cartState = useCart(business);
  const { cart, priced } = cartState;

  const [dialog, setDialog] = useState(null); // { type, ... }
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [scanTick, setScanTick] = useState(0);
  const [done, setDone] = useState(null);

  const close = () => setDialog(null);
  const maxDiscount = Number(me?.max_discount_percent ?? 0);

  const held = useQuery({ queryKey: posKeys.held, queryFn: fetchHeldSales, enabled: !!session });

  const lock = useCallback(async () => {
    router.replace(paths.till);
    await signOut();
    rootQueryClient.clear();
  }, [router]);

  useIdleLock({ minutes: IDLE_LOCK_MINUTES, enabled: !dialog && !done, onIdle: lock });

  // barcode scanners (keyboard wedge in the browser, serial in the desktop app)
  const { add } = cartState;
  useEffect(() => {
    if (!session || !canSell) return undefined;
    return hardware.onScan(async (code) => {
      setScanTick((n) => n + 1);
      try {
        const variant = await lookupPosCode(code);
        if (variant) add(variant);
        else toast.warning(t('No item with the code {{code}}', { code }));
      } catch (error) {
        toast.error(getErrorMessage(error));
      }
    });
  }, [session, canSell, add, t]);

  const hold = useMutation({
    mutationFn: () => holdSale(salePayload(cart, priced)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: posKeys.held });
      toast.success(t('Sale held'));
      cartState.reset();
    },
  });

  const afterSale = (summary) => {
    setDialog(null);
    setDone(summary);
    cartState.reset();
    queryClient.invalidateQueries({ queryKey: posKeys.all });
    // the drawer opens after every sale (desktop app; nothing happens in a browser)
    hardware.openDrawer().catch(() => {});
  };

  const lbp = currencies.filter((c) => !c.isBase && c.rate);

  return (
    <Box
      sx={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'background.neutral',
      }}
    >
      {/* top bar */}
      <Box
        sx={{
          px: 2,
          py: 1,
          gap: 1.5,
          display: 'flex',
          alignItems: 'center',
          bgcolor: 'background.paper',
          borderBottom: (theme) => `solid 1px ${theme.vars.palette.divider}`,
        }}
      >
        <Logo sx={{ width: 32, height: 32 }} />
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>
            {location?.name} · {register?.name}
          </Typography>
          <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
            {me?.name ?? t('Signed in')}
            {session ? ` · ${session.session.number}` : ` · ${t('till closed')}`}
          </Typography>
        </Box>
        <Box sx={{ flex: 1 }} />
        {lbp.map((c) => (
          <Chip
            key={c.code}
            size="small"
            variant="soft"
            // a formula: always left to right, also in Arabic
            label={<bdi dir="ltr">{`1 ${base?.code} = ${format(c.rate, c.code)}`}</bdi>}
          />
        ))}
        {session && (
          <Badge
            color="warning"
            badgeContent={held.data?.length ?? 0}
            invisible={!held.data?.length}
          >
            <Button
              color="inherit"
              variant="outlined"
              startIcon={<Iconify icon="solar:pause-circle-bold" />}
              onClick={() => setDialog({ type: 'held' })}
            >
              {t('Held')}
            </Button>
          </Badge>
        )}
        <IconButton aria-label={t('Till menu')} onClick={(e) => setMenuAnchor(e.currentTarget)}>
          <Iconify icon="eva:more-vertical-fill" />
        </IconButton>
        <Button
          color="inherit"
          variant="contained"
          startIcon={<Iconify icon="solar:lock-keyhole-bold-duotone" />}
          onClick={lock}
        >
          {t('Lock')}
        </Button>
      </Box>

      <Menu anchorEl={menuAnchor} open={!!menuAnchor} onClose={() => setMenuAnchor(null)}>
        {session && can('pos.cash_in_out') && (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              setDialog({ type: 'cash' });
            }}
          >
            <ListItemIcon>
              <Iconify icon="solar:wad-of-money-bold" />
            </ListItemIcon>
            {t('Cash in / out')}
          </MenuItem>
        )}
        {session && canAny(['expenses.till', 'expenses.manage', 'pos.cash_in_out']) && (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              setDialog({ type: 'expense' });
            }}
          >
            <ListItemIcon>
              <Iconify icon="solar:bill-list-bold" />
            </ListItemIcon>
            {t('Pay an expense')}
          </MenuItem>
        )}
        {session && (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              printSessionReport(session, currencies).catch(() => {});
            }}
          >
            <ListItemIcon>
              <Iconify icon="solar:printer-minimalistic-bold" />
            </ListItemIcon>
            {t('Print X report')}
          </MenuItem>
        )}
        {session && can('pos.register.open_close') && (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              setDialog({ type: 'close' });
            }}
          >
            <ListItemIcon>
              <Iconify icon="solar:stop-circle-bold" />
            </ListItemIcon>
            {t('Close till')}
          </MenuItem>
        )}
        <Divider />
        {session && (can('sales.view_all') || can('sales.view_own')) && (
          <MenuItem
            component={RouterLink}
            href={`${paths.dashboard.sales.root}?session=${session.session.id}`}
          >
            <ListItemIcon>
              <Iconify icon="solar:bill-list-bold" />
            </ListItemIcon>
            {t('Sales this session (refund, void)')}
          </MenuItem>
        )}
        <MenuItem component={RouterLink} href={paths.dashboard.root}>
          <ListItemIcon>
            <Iconify icon="solar:home-angle-bold-duotone" />
          </ListItemIcon>
          {t('Back office')}
        </MenuItem>
      </Menu>

      {/* body */}
      {!session ? (
        <Box
          sx={{ flex: 1, p: 3, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <OpenTillCard canOpen={can('pos.register.open_close')} />
        </Box>
      ) : !canSell ? (
        <Box sx={{ flex: 1, p: 3 }}>
          <Alert severity="info">{t('Selling needs the “pos.sell” permission.')}</Alert>
        </Box>
      ) : (
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(360px, 420px)' },
          }}
        >
          <Box sx={{ minHeight: 0, display: { xs: 'none', md: 'block' } }}>
            <PosCatalog onAdd={(v) => cartState.add(v)} scanTick={scanTick} />
          </Box>
          <Box
            sx={{
              minHeight: 0,
              bgcolor: 'background.paper',
              borderLeft: (theme) => `solid 1px ${theme.vars.palette.divider}`,
            }}
          >
            <PosCart
              cart={cart}
              priced={priced}
              allowNegativeStock={!!business?.allow_negative_stock}
              pricesIncludeTax={business?.prices_include_tax ?? true}
              holding={hold.isPending}
              onEditLine={(item) => setDialog({ type: 'line', key: item.key })}
              onQuantity={(item, quantity) =>
                quantity > 0
                  ? cartState.updateLine(item.key, { quantity })
                  : cartState.remove(item.key)
              }
              onPickClient={() => setDialog({ type: 'client' })}
              onClearClient={() => cartState.set({ client: null })}
              onDiscount={() => setDialog({ type: 'discount' })}
              onHold={() => hold.mutate()}
              onClear={() => setDialog({ type: 'clear' })}
              onPay={() => setDialog({ type: 'pay' })}
            />
          </Box>
        </Box>
      )}

      {/* dialogs */}
      {dialog?.type === 'line' && cart.items.find((i) => i.key === dialog.key) && (
        <LineDialog
          line={cart.items.find((i) => i.key === dialog.key)}
          maxDiscountPercent={maxDiscount}
          onChange={(changes) => cartState.updateLine(dialog.key, changes)}
          onRemove={() => cartState.remove(dialog.key)}
          onClose={close}
        />
      )}
      {dialog?.type === 'discount' && (
        <CartDiscountDialog
          cart={cart}
          maxDiscountPercent={maxDiscount}
          requireReason={!!business?.require_discount_reason}
          onSave={(changes) => cartState.set(changes)}
          onClose={close}
        />
      )}
      {dialog?.type === 'client' && (
        <ClientPickerDialog onPick={(client) => cartState.set({ client })} onClose={close} />
      )}
      {dialog?.type === 'pay' && (
        <PaymentDialog
          cart={cart}
          priced={priced}
          context={context}
          onClose={close}
          onDone={afterSale}
        />
      )}
      {dialog?.type === 'held' && (
        <HeldSalesDialog
          cartIsEmpty={!cart.items.length}
          onResume={(sale, variants) => cartState.load(sale, variants)}
          onClose={close}
        />
      )}
      {dialog?.type === 'cash' && <CashMoveDialog onClose={close} />}
      {dialog?.type === 'expense' && <PosExpenseDialog onClose={close} />}
      {dialog?.type === 'close' && <CloseTillDialog session={session} onClose={close} />}
      <ConfirmDialog
        open={dialog?.type === 'clear'}
        onClose={close}
        title={t('Clear the cart?')}
        content={t('The items, client and discounts are removed. Nothing was charged.')}
        action={
          <Button
            variant="contained"
            color="error"
            onClick={() => {
              cartState.reset();
              close();
            }}
          >
            {t('Clear')}
          </Button>
        }
      />
      {done && <SaleDoneDialog summary={done} onClose={() => setDone(null)} />}
    </Box>
  );
}
