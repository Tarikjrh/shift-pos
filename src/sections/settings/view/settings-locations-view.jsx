import * as z from 'zod';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Table from '@mui/material/Table';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Skeleton from '@mui/material/Skeleton';
import TableRow from '@mui/material/TableRow';
import MenuItem from '@mui/material/MenuItem';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { tKey, useTranslate } from 'src/locales';
import {
  locationKeys,
  createLocation,
  deleteLocation,
  fetchLocations,
  updateLocation,
  getErrorMessage,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Form, Field } from 'src/components/hook-form';
import { EmptyContent } from 'src/components/empty-content';
import { ConfirmDialog } from 'src/components/custom-dialog';

import { suggestLocationCode } from 'src/sections/setup/view/setup-view';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const NEGATIVE_STOCK = [
  { value: 'inherit', label: tKey('Use the business setting') },
  { value: 'allow', label: tKey('Allow (warn only)') },
  { value: 'block', label: tKey('Block') },
];

const TYPE_LABELS = { store: tKey('Store'), warehouse: tKey('Warehouse') };

const locationSchema = (t) =>
  z.object({
    name: z
      .string()
      .trim()
      .min(1, { error: t('Name is required') }),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{1,6}$/, { error: t('1–6 letters or digits') }),
    type: z.enum(['store', 'warehouse']),
    phone: z.string().trim(),
    address: z.string().trim(),
    receipt_header: z.string(),
    receipt_footer: z.string(),
    is_active: z.boolean(),
    negative_stock: z.enum(['inherit', 'allow', 'block']),
  });

const toForm = (l) => ({
  name: l?.name ?? '',
  code: l?.code ?? '',
  type: l?.type ?? 'store',
  phone: l?.phone ?? '',
  address: l?.address ?? '',
  receipt_header: l?.receipt_header ?? '',
  receipt_footer: l?.receipt_footer ?? '',
  is_active: l?.is_active ?? true,
  negative_stock:
    l?.allow_negative_stock == null ? 'inherit' : l.allow_negative_stock ? 'allow' : 'block',
});

const toRow = ({ negative_stock, ...values }) => ({
  ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === '' ? null : v])),
  allow_negative_stock: negative_stock === 'inherit' ? null : negative_stock === 'allow',
});

// ----------------------------------------------------------------------

export function SettingsLocationsView() {
  const { t } = useTranslate('settings');
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [editing, setEditing] = useState(null); // null | 'new' | location
  const [deleting, setDeleting] = useState(null);

  const {
    data: locations,
    isPending,
    error,
  } = useQuery({
    queryKey: locationKeys.list,
    queryFn: fetchLocations,
  });

  const remove = useMutation({
    mutationFn: (location) => deleteLocation(location.id),
    onSuccess: (_data, location) => {
      queryClient.invalidateQueries({ queryKey: locationKeys.all });
      toast.success(t('{{name}} deleted', { name: location.name }));
      setDeleting(null);
    },
  });

  if (isPending) return <Skeleton variant="rounded" height={320} />;
  if (error) return <Alert severity="error">{getErrorMessage(error)}</Alert>;

  return (
    <Card>
      <Box sx={{ p: 3, display: 'flex', alignItems: 'center', gap: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h6">{t('Locations')}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t(
              'Stores sell; warehouses hold and move stock. Each has its own stock levels and receipt numbering.'
            )}
          </Typography>
        </Box>
        {can('locations.manage') && (
          <Button
            variant="contained"
            startIcon={<Iconify icon="mingcute:add-line" />}
            onClick={() => setEditing('new')}
          >
            {t('Add location')}
          </Button>
        )}
      </Box>

      {locations.length === 0 ? (
        <EmptyContent title={t('No locations yet')} sx={{ py: 8 }} />
      ) : (
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>{t('Name')}</TableCell>
              <TableCell>{t('Code')}</TableCell>
              <TableCell>{t('Type')}</TableCell>
              <TableCell>{t('Status')}</TableCell>
              <TableCell align="right" />
            </TableRow>
          </TableHead>
          <TableBody>
            {locations.map((location) => (
              <TableRow key={location.id} hover>
                <TableCell>
                  <Typography variant="subtitle2">{location.name}</Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {location.address}
                  </Typography>
                </TableCell>
                <TableCell>{location.code}</TableCell>
                <TableCell>
                  <Label variant="soft" color={location.type === 'store' ? 'primary' : 'info'}>
                    {TYPE_LABELS[location.type] ? t(TYPE_LABELS[location.type]) : location.type}
                  </Label>
                </TableCell>
                <TableCell>
                  <Label variant="soft" color={location.is_active ? 'success' : 'default'}>
                    {location.is_active ? t('Active') : t('Inactive')}
                  </Label>
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  {can('locations.manage') && (
                    <IconButton
                      aria-label={t('Edit {{name}}', { name: location.name })}
                      onClick={() => setEditing(location)}
                    >
                      <Iconify icon="solar:pen-bold" />
                    </IconButton>
                  )}
                  {can('locations.delete') && (
                    <IconButton
                      aria-label={t('Delete {{name}}', { name: location.name })}
                      color="error"
                      onClick={() => setDeleting(location)}
                    >
                      <Iconify icon="solar:trash-bin-trash-bold" />
                    </IconButton>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {editing && (
        <LocationDialog
          location={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={t('Delete {{name}}?', { name: deleting?.name ?? '' })}
        content={t(
          'It disappears from lists and can’t be used for new sales. Its history is kept, and an admin can restore it.'
        )}
        action={
          <Button
            variant="contained"
            color="error"
            loading={remove.isPending}
            onClick={() => remove.mutate(deleting)}
          >
            {t('Delete')}
          </Button>
        }
      />
    </Card>
  );
}

// ----------------------------------------------------------------------

function LocationDialog({ location, onClose }) {
  const { t } = useTranslate('settings');
  const queryClient = useQueryClient();
  const isNew = !location;

  const schema = useMemo(() => locationSchema(t), [t]);

  const methods = useForm({
    resolver: zodResolver(schema),
    defaultValues: toForm(location),
  });

  const {
    setValue,
    handleSubmit,
    getFieldState,
    formState: { isSubmitting },
  } = methods;

  const save = useMutation({
    mutationFn: (values) =>
      isNew ? createLocation(toRow(values)) : updateLocation({ id: location.id, ...toRow(values) }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: locationKeys.all });
      toast.success(
        isNew
          ? t('{{name}} added', { name: saved.name })
          : t('{{name}} saved', { name: saved.name })
      );
      onClose();
    },
  });

  const onSubmit = handleSubmit((values) => save.mutateAsync(values).catch(() => {}));

  return (
    <Dialog open fullWidth maxWidth="sm" scroll="body" onClose={onClose}>
      <Form methods={methods} onSubmit={onSubmit}>
        <DialogTitle>
          {isNew ? t('Add location') : t('Edit {{name}}', { name: location.name })}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Box
              sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}
            >
              <Field.Text
                name="name"
                label={t('Name')}
                onChange={(event) => {
                  setValue('name', event.target.value, {
                    shouldValidate: getFieldState('name').isTouched,
                  });
                  if (isNew && !getFieldState('code').isDirty) {
                    setValue('code', suggestLocationCode(event.target.value));
                  }
                }}
              />
              <Field.Text
                name="code"
                label={t('Code')}
                helperText={t('Used in document numbers')}
                slotProps={{ htmlInput: { style: { textTransform: 'uppercase' }, maxLength: 6 } }}
              />
            </Box>
            <Field.Select name="type" label={t('Type')}>
              <MenuItem value="store">{t('Store (sells)')}</MenuItem>
              <MenuItem value="warehouse">{t('Warehouse (stock only)')}</MenuItem>
            </Field.Select>
            <Field.Text name="phone" label={t('Phone')} />
            <Field.Text name="address" label={t('Address')} multiline minRows={2} />
            <Field.Select name="negative_stock" label={t('Selling below zero stock')}>
              {NEGATIVE_STOCK.map((o) => (
                <MenuItem key={o.value} value={o.value}>
                  {t(o.label)}
                </MenuItem>
              ))}
            </Field.Select>
            <Field.Text name="receipt_header" label={t('Receipt header')} multiline minRows={2} />
            <Field.Text name="receipt_footer" label={t('Receipt footer')} multiline minRows={2} />
            {!isNew && <Field.Switch name="is_active" label={t('Active')} />}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" loading={isSubmitting}>
            {isNew ? t('Add location') : t('Save')}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
