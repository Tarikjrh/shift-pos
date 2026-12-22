import * as z from 'zod';
import { useForm } from 'react-hook-form';
import { useMemo, useState, useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Grid from '@mui/material/Grid';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import CardContent from '@mui/material/CardContent';

import { tKey, useTranslate } from 'src/locales';
import { isHexColor, useBranding, generatePalette } from 'src/theme/branding';
import {
  uploadLogo,
  businessKeys,
  fetchBusiness,
  updateBusiness,
  getErrorMessage,
  brandingFileUrl,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { UploadAvatar } from 'src/components/upload';
import { Form, Field } from 'src/components/hook-form';
import { ColorPicker } from 'src/components/color-utils';

// ----------------------------------------------------------------------

// native name, then the name in the screen's language: "العربية (Arabic)"
const LANGUAGES = [
  { value: 'en', native: 'English', name: tKey('English') },
  { value: 'ar', native: 'العربية', name: tKey('Arabic') },
  { value: 'fr', native: 'Français', name: tKey('French') },
];

function useLanguageOptions() {
  const { t, currentLang } = useTranslate('settings');
  return LANGUAGES.map((l) => ({
    value: l.value,
    label: l.value === currentLang.value ? l.native : `${l.native} (${t(l.name)})`,
  }));
}

const BRAND_PRESETS = [
  '#00A76F',
  '#078DEE',
  '#7635DC',
  '#0C68E9',
  '#FDA92D',
  '#FF3030',
  '#0E7C66',
  '#1C252E',
];

const optionalText = z.string().trim().optional().or(z.literal(''));

const businessSchema = (t) =>
  z.object({
    name: z
      .string()
      .trim()
      .min(1, { error: t('The business name is required') }),
    legal_name: optionalText,
    phone: optionalText,
    email: z.union([z.literal(''), z.email({ error: t('Enter a valid email') })]),
    address: optionalText,
    tax_number: optionalText,
    default_language: z.enum(['en', 'ar', 'fr']),
    receipt_language: z.enum(['en', 'ar', 'fr']),
    tax_enabled: z.boolean(),
    prices_include_tax: z.boolean(),
    allow_negative_stock: z.boolean(),
    allow_sale_edit_after_close: z.boolean(),
    require_discount_reason: z.boolean(),
    overtime_period: z.enum(['day', 'week']),
    overtime_after_hours: z.coerce
      .number({ error: t('Enter the hours') })
      .gt(0, { error: t('More than 0 hours') })
      .max(168, { error: t('At most 168 hours') }),
    overtime_multiplier: z.coerce
      .number({ error: t('Enter the multiplier') })
      .min(1, { error: t('At least 1') })
      .max(5, { error: t('At most 5') }),
    expense_till_limit: z.union([
      z.literal(''),
      z.coerce.number({ error: t('Enter an amount') }).min(0, { error: t('At least 0') }),
    ]),
  });

const toForm = (b) => ({
  name: b.name ?? '',
  legal_name: b.legal_name ?? '',
  phone: b.phone ?? '',
  email: b.email ?? '',
  address: b.address ?? '',
  tax_number: b.tax_number ?? '',
  default_language: b.default_language,
  receipt_language: b.receipt_language,
  tax_enabled: b.tax_enabled,
  prices_include_tax: b.prices_include_tax,
  allow_negative_stock: b.allow_negative_stock,
  allow_sale_edit_after_close: b.allow_sale_edit_after_close,
  require_discount_reason: b.require_discount_reason,
  overtime_period: b.overtime_period ?? 'week',
  overtime_after_hours: Number(b.overtime_after_hours ?? 48),
  overtime_multiplier: Number(b.overtime_multiplier ?? 1.5),
  expense_till_limit: b.expense_till_limit == null ? '' : Number(b.expense_till_limit),
});

const emptyToNull = (values) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === '' ? null : v]));

// ----------------------------------------------------------------------

export function SettingsBusinessView() {
  const {
    data: business,
    isPending,
    error,
  } = useQuery({
    queryKey: businessKeys.detail,
    queryFn: fetchBusiness,
  });

  if (isPending) {
    return (
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Skeleton variant="rounded" height={560} />
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Skeleton variant="rounded" height={420} />
        </Grid>
      </Grid>
    );
  }

  if (error) return <Alert severity="error">{getErrorMessage(error)}</Alert>;

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 7 }}>
        <BusinessDetailsCard business={business} />
      </Grid>
      <Grid size={{ xs: 12, md: 5 }}>
        <BrandingCard business={business} />
      </Grid>
    </Grid>
  );
}

// ----------------------------------------------------------------------

function BusinessDetailsCard({ business }) {
  const { t } = useTranslate('settings');
  const queryClient = useQueryClient();
  const branding = useBranding();
  const languages = useLanguageOptions();

  const schema = useMemo(() => businessSchema(t), [t]);

  const methods = useForm({
    resolver: zodResolver(schema),
    defaultValues: toForm(business),
  });

  const {
    reset,
    watch,
    handleSubmit,
    formState: { isDirty, isSubmitting },
  } = methods;

  const save = useMutation({
    mutationFn: (values) => updateBusiness({ id: business.id, ...emptyToNull(values) }),
    onSuccess: (saved) => {
      queryClient.setQueryData(businessKeys.detail, saved);
      reset(toForm(saved));
      branding.refresh();
      toast.success(t('Business settings saved'));
    },
  });

  const onSubmit = handleSubmit((values) => save.mutateAsync(values).catch(() => {}));

  const taxEnabled = watch('tax_enabled');

  return (
    <Card>
      <CardHeader title={t('Business')} subheader={t('Shown on receipts and documents')} />
      <CardContent>
        <Form methods={methods} onSubmit={onSubmit}>
          <Stack spacing={3}>
            <Box
              sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
            >
              <Field.Text name="name" label={t('Business name')} />
              <Field.Text name="legal_name" label={t('Legal name')} />
              <Field.Text name="phone" label={t('Phone')} />
              <Field.Text name="email" label={t('Email')} />
              <Field.Text name="tax_number" label={t('Tax / VAT number')} />
              <Field.Select name="default_language" label={t('Default language')}>
                {languages.map((l) => (
                  <MenuItem key={l.value} value={l.value}>
                    {l.label}
                  </MenuItem>
                ))}
              </Field.Select>
            </Box>
            <Field.Text name="address" label={t('Address')} multiline minRows={2} />

            <Typography variant="overline" sx={{ color: 'text.secondary' }}>
              {t('Receipts & tax')}
            </Typography>
            <Field.Select name="receipt_language" label={t('Receipt language')}>
              {languages.map((l) => (
                <MenuItem key={l.value} value={l.value}>
                  {l.label}
                </MenuItem>
              ))}
            </Field.Select>
            <Field.Switch
              name="tax_enabled"
              label={t('Charge tax (VAT)')}
              helperText={t(
                'Off for businesses that don’t charge VAT. Tax rates are set up with products.'
              )}
            />
            <Field.Switch
              name="prices_include_tax"
              label={t('Prices include tax')}
              disabled={!taxEnabled}
              helperText={t('On: shelf prices already include VAT. Off: VAT is added at checkout.')}
            />

            <Typography variant="overline" sx={{ color: 'text.secondary' }}>
              {t('Rules')}
            </Typography>
            <Field.Switch
              name="allow_negative_stock"
              label={t('Allow selling below zero stock')}
              helperText={t(
                'Off: the till blocks items that are out of stock. On: it warns and continues. Locations can override this.'
              )}
            />
            <Field.Switch
              name="allow_sale_edit_after_close"
              label={t('Allow editing sales after the register is closed')}
              helperText={t(
                'Still needs the “Edit sales after close” permission. Every edit is kept in the history.'
              )}
            />
            <Field.Switch
              name="require_discount_reason"
              label={t('Require a reason for discounts')}
            />

            <Typography variant="overline" sx={{ color: 'text.secondary' }}>
              {t('Time & overtime')}
            </Typography>
            <Box
              sx={{
                gap: 2,
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr 1fr' },
              }}
            >
              <Field.Text
                name="overtime_after_hours"
                type="number"
                label={t('Overtime after (hours)')}
                slotProps={{ htmlInput: { min: 0, max: 168, step: 'any' } }}
              />
              <Field.Select name="overtime_period" label={t('Counted per')}>
                <MenuItem value="week">{t('Week (Monday to Sunday)')}</MenuItem>
                <MenuItem value="day">{t('Day')}</MenuItem>
              </Field.Select>
              <Field.Text
                name="overtime_multiplier"
                type="number"
                label={t('Overtime pay (× hourly rate)')}
                slotProps={{ htmlInput: { min: 1, max: 5, step: 'any' } }}
              />
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', mt: -2 }}>
              {t(
                'Hours from the time clock beyond this are overtime in timesheets and payroll. Hourly staff without their own overtime rate get their rate × the multiplier; salaried staff only with an overtime rate (Staff › Pay & commission).'
              )}
            </Typography>

            <Typography variant="overline" sx={{ color: 'text.secondary' }}>
              {t('Expenses')}
            </Typography>
            <Field.Text
              name="expense_till_limit"
              type="number"
              label={t('Most a cashier may pay out of the till for one expense ({{currency}})', {
                currency: business.base_currency,
              })}
              helperText={t(
                'For people with “Pay expenses in cash from the till”. Above it, or without that permission, a manager approves. Empty: no limit.'
              )}
              slotProps={{ htmlInput: { min: 0, step: 'any' } }}
            />

            <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
              <Button disabled={!isDirty} onClick={() => reset(toForm(business))}>
                {t('Discard')}
              </Button>
              <Button type="submit" variant="contained" disabled={!isDirty} loading={isSubmitting}>
                {t('Save changes')}
              </Button>
            </Box>
          </Stack>
        </Form>
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------

function BrandingCard({ business }) {
  const { t } = useTranslate('settings');
  const queryClient = useQueryClient();
  const branding = useBranding();

  const [primary, setPrimary] = useState(business.branding?.primary ?? '');
  const [logoFile, setLogoFile] = useState(null);
  const [removeLogo, setRemoveLogo] = useState(false);

  useEffect(() => {
    setPrimary(business.branding?.primary ?? '');
  }, [business.branding?.primary]);

  const savedLogoUrl = brandingFileUrl(business.logo_path);
  const isValid = primary === '' || isHexColor(primary);
  const isDirty = (business.branding?.primary ?? '') !== primary || !!logoFile || removeLogo;

  const palette = useMemo(() => (isHexColor(primary) ? generatePalette(primary) : null), [primary]);

  const save = useMutation({
    mutationFn: async () => {
      // Removing a logo only unlinks it; the file stays in storage (nothing is deleted).
      const logoPath = logoFile
        ? await uploadLogo(logoFile)
        : removeLogo
          ? null
          : business.logo_path;
      const nextBranding = { ...business.branding };
      if (primary) nextBranding.primary = primary.toUpperCase();
      else delete nextBranding.primary;

      return updateBusiness({ id: business.id, branding: nextBranding, logo_path: logoPath });
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData(businessKeys.detail, saved);
      setLogoFile(null);
      setRemoveLogo(false);
      await branding.refresh();
      toast.success(t('Branding saved'));
    },
  });

  return (
    <Card>
      <CardHeader
        title={t('Branding')}
        subheader={t('Your logo and color, used across the app and on receipts')}
      />
      <CardContent>
        <Stack spacing={3}>
          <UploadAvatar
            value={logoFile ?? (removeLogo ? null : savedLogoUrl)}
            onDrop={(files) => {
              if (files[0]) {
                setLogoFile(files[0]);
                setRemoveLogo(false);
              }
            }}
            accept={{ 'image/png': [], 'image/jpeg': [], 'image/webp': [] }}
            maxSize={2 * 1024 * 1024}
            helperText={
              <Typography
                variant="caption"
                sx={{
                  mt: 2,
                  mx: 'auto',
                  display: 'block',
                  textAlign: 'center',
                  color: 'text.disabled',
                }}
              >
                {t('PNG, JPG or WebP, up to 2 MB.')}
                <br /> {t('A square logo works best.')}
              </Typography>
            }
          />

          {(logoFile || (savedLogoUrl && !removeLogo)) && (
            <Button
              size="small"
              color="inherit"
              sx={{ alignSelf: 'center', mt: -1 }}
              onClick={() => {
                setLogoFile(null);
                setRemoveLogo(!!savedLogoUrl);
              }}
            >
              {t('Remove logo')}
            </Button>
          )}

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
              {t('Brand color')}
            </Typography>
            <ColorPicker
              value={primary.toUpperCase()}
              onChange={(color) => setPrimary(color)}
              options={BRAND_PRESETS}
              sx={{ mb: 2 }}
            />
            <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
              <Box
                component="input"
                type="color"
                value={isHexColor(primary) ? primary : '#00A76F'}
                onChange={(event) => setPrimary(event.target.value.toUpperCase())}
                sx={{
                  width: 48,
                  height: 40,
                  p: 0,
                  border: 'none',
                  bgcolor: 'transparent',
                  cursor: 'pointer',
                }}
                aria-label={t('Pick a custom color')}
              />
              <TextField
                size="small"
                label={t('Hex')}
                value={primary}
                placeholder={t('Template default')}
                onChange={(event) => setPrimary(event.target.value.trim())}
                error={!isValid}
                helperText={!isValid ? t('Use #RRGGBB, e.g. #0E7C66') : ' '}
                sx={{ width: 180 }}
              />
              {primary && (
                <Button size="small" color="inherit" onClick={() => setPrimary('')}>
                  {t('Use default')}
                </Button>
              )}
            </Box>
          </Box>

          {palette && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                {t('Preview')}
              </Typography>
              <Box sx={{ display: 'flex', borderRadius: 1, overflow: 'hidden', mb: 2 }}>
                {['lighter', 'light', 'main', 'dark', 'darker'].map((shade) => (
                  <Box
                    key={shade}
                    title={`${shade} ${palette[shade]}`}
                    sx={{ flex: 1, height: 32, bgcolor: palette[shade] }}
                  />
                ))}
              </Box>
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Box
                  sx={{
                    px: 2,
                    py: 1,
                    borderRadius: 1,
                    typography: 'button',
                    bgcolor: palette.main,
                    color: palette.contrastText,
                  }}
                >
                  {t('Charge {{amount}}', { amount: '$23.50' })}
                </Box>
                <Box
                  sx={{
                    px: 2,
                    py: 1,
                    borderRadius: 1,
                    typography: 'button',
                    bgcolor: palette.lighter,
                    color: palette.darker,
                  }}
                >
                  {t('Hold order')}
                </Box>
              </Box>
            </Box>
          )}

          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
            <Button
              disabled={!isDirty}
              onClick={() => {
                setPrimary(business.branding?.primary ?? '');
                setLogoFile(null);
                setRemoveLogo(false);
              }}
            >
              {t('Discard')}
            </Button>
            <Button
              variant="contained"
              disabled={!isDirty || !isValid}
              loading={save.isPending}
              onClick={() => save.mutate()}
            >
              {t('Save branding')}
            </Button>
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}
