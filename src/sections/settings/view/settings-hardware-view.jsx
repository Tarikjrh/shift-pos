import i18next from 'i18next';
import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import CardContent from '@mui/material/CardContent';
import FormControlLabel from '@mui/material/FormControlLabel';

import { CONFIG } from 'src/global-config';
import { tKey, useTranslate } from 'src/locales';
import { useBranding } from 'src/theme/branding';
import { brandingFileUrl, getErrorMessage } from 'src/api';
import { hardware, BAUD_RATES, DRAWER_PINS, PAPER_WIDTHS } from 'src/hardware';
import {
  getTillDevice,
  clearTillDevice,
  getTenantConfig,
  clearDeviceTenantConfig,
} from 'src/tenant';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';

import { receiptTranslator } from 'src/sections/pos/receipt-i18n';
import { buildTestReceiptHtml } from 'src/sections/pos/receipt-html';

// ----------------------------------------------------------------------

const hwKeys = {
  settings: ['hardware', 'settings'],
  printers: ['hardware', 'printers'],
  ports: ['hardware', 'serial-ports'],
  scanner: ['hardware', 'scanner-status'],
  info: ['hardware', 'app-info'],
};

const MODE_LABELS = {
  driver: tKey('Printer driver (any printer)'),
  escpos: tKey('ESC/POS raw (thermal printers)'),
};

/**
 * This computer's receipt printer, cash drawer and barcode scanner (kept on the device),
 * with test buttons. Feature code reads the same settings through src/hardware.
 */
export function SettingsHardwareView() {
  const { t } = useTranslate('settings');
  const queryClient = useQueryClient();
  const desktop = hardware.capabilities.desktop;

  const saved = useQuery({ queryKey: hwKeys.settings, queryFn: () => hardware.getSettings() });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (saved.data && !form) setForm(saved.data);
  }, [saved.data, form]);

  const dirty = form && saved.data && JSON.stringify(form) !== JSON.stringify(saved.data);
  const set = (key) => (event) => {
    const { value, checked, type } = event.target;
    setForm((f) => ({ ...f, [key]: type === 'checkbox' ? checked : value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const save = useMutation({
    mutationFn: async () => {
      const result = await hardware.saveSettings(form);
      if (!result.ok) {
        setErrors(result.errors);
        throw new Error(t('Check the highlighted fields.'));
      }
      return result.settings;
    },
    onSuccess: (settings) => {
      queryClient.setQueryData(hwKeys.settings, settings);
      setForm(settings);
      setErrors({});
      queryClient.invalidateQueries({ queryKey: hwKeys.scanner });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  if (saved.isPending || !form) return <Skeleton variant="rounded" height={480} />;

  const saveFirst = async () => {
    if (dirty) await save.mutateAsync();
  };

  return (
    <Stack spacing={3}>
      {!desktop && (
        <Alert severity="info">
          {t(
            'In a browser, receipts open the print dialog and keyboard scanners work as is. Silent printing, the cash drawer and serial scanners need the {{app}} desktop app.',
            { app: CONFIG.appName }
          )}
        </Alert>
      )}

      <PrinterCard form={form} errors={errors} set={set} desktop={desktop} saveFirst={saveFirst} />

      {desktop && <DrawerCard form={form} set={set} saveFirst={saveFirst} />}

      <ScannerCard form={form} errors={errors} set={set} desktop={desktop} />

      <Stack direction="row" spacing={1.5} justifyContent="flex-end">
        {dirty && (
          <Button
            color="inherit"
            onClick={() => {
              setForm(saved.data);
              setErrors({});
            }}
          >
            {t('Undo changes')}
          </Button>
        )}
        <Button
          variant="contained"
          disabled={!dirty}
          loading={save.isPending}
          onClick={() => save.mutate(undefined, { onSuccess: () => toast.success(t('Saved')) })}
        >
          {t('Save')}
        </Button>
      </Stack>

      {desktop && <ThisComputerCard />}
    </Stack>
  );
}

// ----------------------------------------------------------------------

function PrinterCard({ form, errors, set, desktop, saveFirst }) {
  const { t } = useTranslate('settings');
  const branding = useBranding();
  const printers = useQuery({
    queryKey: hwKeys.printers,
    queryFn: () => hardware.listPrinters(),
    enabled: desktop,
  });

  const test = useMutation({
    mutationFn: async () => {
      await saveFirst();
      const html = buildTestReceiptHtml({
        ...(await receiptTranslator(i18next.language)),
        businessName: branding?.name ?? '',
        deviceName: getTillDevice()?.name ?? '',
        printer: desktop ? form.printerName : t('Print dialog'),
        mode: desktop && MODE_LABELS[form.printMode] ? t(MODE_LABELS[form.printMode]) : '',
        width: Number(form.paperWidth),
        logoUrl: brandingFileUrl(branding?.logoPath),
      });
      return hardware.printReceipt(html);
    },
    onSuccess: (result) =>
      toast.success(
        result?.file ? t('Test written to {{file}}', { file: result.file }) : t('Test receipt sent')
      ),
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const list = printers.data ?? [];
  const missing = form.printerName && !list.some((p) => p.name === form.printerName);

  return (
    <Card>
      <CardHeader
        title={t('Receipt printer')}
        subheader={t('Receipts, X and Z reports print here.')}
        avatar={<Iconify icon="solar:printer-minimalistic-bold" width={28} />}
      />
      <CardContent>
        <Box sx={{ gap: 2.5, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
          {desktop && (
            <TextField
              select
              label={t('Printer')}
              value={form.printerName}
              onChange={set('printerName')}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
              error={!!errors.printerName}
              helperText={
                errors.printerName ||
                (missing ? t('This printer is not installed on this computer.') : ' ')
              }
            >
              <MenuItem value="">{t('System default printer')}</MenuItem>
              {list.map((p) => (
                <MenuItem key={p.name} value={p.name}>
                  {p.isDefault ? t('{{name}} (default)', { name: p.displayName }) : p.displayName}
                </MenuItem>
              ))}
              {missing && <MenuItem value={form.printerName}>{form.printerName}</MenuItem>}
            </TextField>
          )}

          <TextField
            select
            label={t('Paper width')}
            value={form.paperWidth}
            onChange={set('paperWidth')}
            error={!!errors.paperWidth}
            helperText={errors.paperWidth || ' '}
          >
            {PAPER_WIDTHS.map((w) => (
              <MenuItem key={w} value={w}>
                {t('{{width}} mm', { width: w })}
              </MenuItem>
            ))}
          </TextField>

          {desktop && (
            <TextField
              select
              label={t('How to print')}
              value={form.printMode}
              onChange={set('printMode')}
              helperText={
                form.printMode === 'escpos'
                  ? t('Sent straight to the printer as an image, with a paper cut.')
                  : t('Silent printing through the installed driver.')
              }
            >
              {Object.entries(MODE_LABELS).map(([value, label]) => (
                <MenuItem key={value} value={value}>
                  {t(label)}
                </MenuItem>
              ))}
            </TextField>
          )}

          {desktop && (
            <Stack direction="row" spacing={1.5}>
              <TextField
                fullWidth
                label={t('Network printer address (optional)')}
                placeholder="192.168.1.50"
                value={form.printerHost}
                onChange={set('printerHost')}
                error={!!errors.printerHost}
                helperText={
                  errors.printerHost || t('For a thermal printer on the network (raw and drawer).')
                }
              />
              <TextField
                label={t('Port')}
                value={form.printerPort}
                onChange={set('printerPort')}
                error={!!errors.printerPort}
                helperText={errors.printerPort || ' '}
                sx={{ width: 110 }}
                slotProps={{ htmlInput: { inputMode: 'numeric' } }}
              />
            </Stack>
          )}
        </Box>

        <Button
          sx={{ mt: 1 }}
          variant="outlined"
          loading={test.isPending}
          startIcon={<Iconify icon="solar:printer-minimalistic-bold" />}
          onClick={() => test.mutate()}
        >
          {t('Print a test receipt')}
        </Button>
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------

function DrawerCard({ form, set, saveFirst }) {
  const { t } = useTranslate('settings');
  const open = useMutation({
    mutationFn: async () => {
      await saveFirst();
      const result = await hardware.openDrawer();
      if (!result?.ok) throw new Error(result?.reason || t('The drawer did not open.'));
      return result;
    },
    onSuccess: (result) =>
      toast.success(
        result?.file
          ? t('Drawer pulse written to {{file}}', { file: result.file })
          : t('Drawer pulse sent')
      ),
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  return (
    <Card>
      <CardHeader
        title={t('Cash drawer')}
        subheader={t(
          'A drawer plugged into the receipt printer opens after each sale and cash move.'
        )}
        avatar={<Iconify icon="solar:wad-of-money-bold" width={28} />}
      />
      <CardContent>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2.5} alignItems="flex-start">
          <FormControlLabel
            control={<Switch checked={form.drawerEnabled} onChange={set('drawerEnabled')} />}
            label={t('This till has a cash drawer')}
          />
          <TextField
            select
            label={t('Drawer connector pin')}
            value={form.drawerPin}
            onChange={set('drawerPin')}
            disabled={!form.drawerEnabled}
            helperText={t('Pin 2 for most drawers; try 5 if it doesn’t open.')}
            sx={{ minWidth: 220 }}
          >
            {DRAWER_PINS.map((pin) => (
              <MenuItem key={pin} value={pin}>
                {t('Pin {{pin}}', { pin })}
              </MenuItem>
            ))}
          </TextField>
          <Button
            variant="outlined"
            disabled={!form.drawerEnabled}
            loading={open.isPending}
            onClick={() => open.mutate()}
          >
            {t('Open the drawer')}
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------

const STATUS = {
  off: { label: tKey('No serial scanner'), color: 'default' },
  open: { label: tKey('Connected'), color: 'success' },
  error: { label: tKey('Not connected'), color: 'error' },
};

function ScannerCard({ form, errors, set, desktop }) {
  const { t } = useTranslate('settings');
  const [scans, setScans] = useState([]);

  const ports = useQuery({
    queryKey: hwKeys.ports,
    queryFn: () => hardware.listSerialPorts(),
    enabled: desktop,
  });
  const status = useQuery({
    queryKey: hwKeys.scanner,
    queryFn: () => hardware.scannerStatus(),
    enabled: desktop,
    refetchInterval: 2000,
  });

  // every scan, from either kind of scanner, while this page is open
  useEffect(
    () =>
      hardware.onScan((code) =>
        setScans((list) => [{ code, at: new Date() }, ...list].slice(0, 8))
      ),
    []
  );

  const list = ports.data ?? [];
  const unknownPort = form.scannerPort && !list.some((p) => p.path === form.scannerPort);
  const state = STATUS[status.data?.state ?? 'off'];

  return (
    <Card>
      <CardHeader
        title={t('Barcode scanner')}
        subheader={t(
          'Keyboard scanners work without setup. Serial (COM / USB-serial) scanners need their port.'
        )}
        avatar={<Iconify icon="solar:smartphone-2-bold" width={28} />}
        action={desktop && <Chip size="small" label={t(state.label)} color={state.color} />}
      />
      <CardContent>
        {desktop && (
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2.5} sx={{ mb: 2 }}>
            <TextField
              select
              label={t('Serial port')}
              value={form.scannerPort}
              onChange={set('scannerPort')}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
              error={!!errors.scannerPort}
              helperText={errors.scannerPort || t('{{count}} ports found', { count: list.length })}
              sx={{ minWidth: 280 }}
            >
              <MenuItem value="">{t('None (keyboard scanner)')}</MenuItem>
              {list.map((p) => (
                <MenuItem key={p.path} value={p.path}>
                  {p.path}
                  {p.manufacturer ? ` · ${p.manufacturer}` : ''}
                </MenuItem>
              ))}
              {unknownPort && <MenuItem value={form.scannerPort}>{form.scannerPort}</MenuItem>}
            </TextField>
            <TextField
              select
              label={t('Speed (baud)')}
              value={form.scannerBaud}
              onChange={set('scannerBaud')}
              disabled={!form.scannerPort}
              helperText={t('9600 for most scanners')}
              sx={{ minWidth: 160 }}
            >
              {BAUD_RATES.map((b) => (
                <MenuItem key={b} value={b}>
                  {b}
                </MenuItem>
              ))}
            </TextField>
            <Button
              color="inherit"
              startIcon={<Iconify icon="solar:restart-bold" />}
              onClick={() => ports.refetch()}
              sx={{ alignSelf: 'center' }}
            >
              {t('Look for ports')}
            </Button>
          </Stack>
        )}

        {status.data?.state === 'error' && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {status.data.path}: {status.data.message}
          </Alert>
        )}

        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          {t('Scan something to test')}
        </Typography>
        {scans.length ? (
          <Stack divider={<Divider flexItem />} sx={{ typography: 'body2' }}>
            {scans.map((s) => (
              <Stack key={s.at.getTime() + s.code} direction="row" spacing={2} sx={{ py: 0.75 }}>
                <Box component="span" sx={{ fontFamily: 'monospace', flexGrow: 1 }}>
                  {s.code}
                </Box>
                <Box component="span" sx={{ color: 'text.secondary' }}>
                  {s.at.toLocaleTimeString()}
                </Box>
              </Stack>
            ))}
          </Stack>
        ) : (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('No scans yet. Codes appear here as they are read.')}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------

function ThisComputerCard() {
  const { t } = useTranslate('settings');
  const [confirm, setConfirm] = useState(false);
  const info = useQuery({ queryKey: hwKeys.info, queryFn: () => hardware.appInfo() });
  const tenant = getTenantConfig();
  const till = getTillDevice();

  const disconnect = () => {
    clearTillDevice();
    clearDeviceTenantConfig();
    window.location.replace('/');
  };

  return (
    <Card>
      <CardHeader
        title={t('This computer')}
        avatar={<Iconify icon="solar:monitor-bold" width={28} />}
      />
      <CardContent>
        <Stack spacing={1} sx={{ typography: 'body2' }}>
          <div>
            {t('Business:')} <strong>{tenant.name || '—'}</strong>
            {tenant.address ? ` (${tenant.address})` : ''}
          </div>
          <div>
            {t('Till:')} {till ? `${till.name} · ${till.locationName ?? ''}` : t('not registered')}
          </div>
          <div>
            {t('App version: {{version}} ({{platform}})', {
              version: info.data?.version ?? '…',
              platform: info.data?.platform ?? '…',
            })}{' '}
            · {t('updates: {{status}}', { status: info.data?.updates ?? '…' })}
          </div>
        </Stack>

        {tenant.source === 'device' && (
          <Button sx={{ mt: 2 }} color="error" variant="outlined" onClick={() => setConfirm(true)}>
            {t('Disconnect this computer')}
          </Button>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('Disconnect this computer?')}
        content={t(
          'It forgets the business and its till registration. To use it again, set it up with the business’s web address and register it as a till.'
        )}
        action={
          <Button variant="contained" color="error" onClick={disconnect}>
            {t('Disconnect')}
          </Button>
        }
      />
    </Card>
  );
}
