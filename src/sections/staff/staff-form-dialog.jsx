import * as z from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { useTranslate } from 'src/locales';
import {
  roleKeys,
  staffKeys,
  fetchRoles,
  createStaff,
  updateStaff,
  locationKeys,
  fetchLocations,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Form, Field } from 'src/components/hook-form';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

export const STAFF_COLORS = [
  '#00A76F',
  '#078DEE',
  '#7635DC',
  '#FDA92D',
  '#FF5630',
  '#00B8D9',
  '#8E33FF',
  '#22C55E',
];

const staffSchema = (t) =>
  z
    .object({
      first_name: z
        .string()
        .trim()
        .min(1, { error: t('First name is required') }),
      last_name: z.string().trim(),
      email: z.union([z.literal(''), z.email({ error: t('Enter a valid email') })]),
      phone: z.string().trim(),
      role_id: z.string().min(1, { error: t('Pick a role') }),
      status: z.enum(['active', 'inactive']),
      all_locations: z.boolean(),
      location_ids: z.array(z.string()),
      default_location_id: z.string(),
      language: z.string(),
      color: z.string(),
      notes: z.string(),
    })
    .refine((v) => v.all_locations || v.location_ids.length > 0, {
      path: ['location_ids'],
      error: t('Pick at least one location'),
    });

const toForm = (s) => ({
  first_name: s?.first_name ?? '',
  last_name: s?.last_name ?? '',
  email: s?.email ?? '',
  phone: s?.phone ?? '',
  role_id: s?.role_id ?? '',
  status: s?.status ?? 'active',
  all_locations: s?.all_locations ?? false,
  location_ids: s?.location_ids ?? [],
  default_location_id: s?.default_location_id ?? '',
  language: s?.language ?? '',
  color: s?.color ?? STAFF_COLORS[Math.floor(Math.random() * STAFF_COLORS.length)],
  notes: s?.notes ?? '',
});

// ----------------------------------------------------------------------

export function StaffFormDialog({ staff, onClose }) {
  const { t } = useTranslate('staff');
  const queryClient = useQueryClient();
  const { can, staffId: myStaffId } = usePermissions();
  const isNew = !staff;
  const isMe = staff?.id === myStaffId;
  const iHaveAll = can('*');

  const roles = useQuery({ queryKey: roleKeys.list, queryFn: fetchRoles });
  const locations = useQuery({ queryKey: locationKeys.list, queryFn: fetchLocations });

  const methods = useForm({ resolver: zodResolver(staffSchema(t)), defaultValues: toForm(staff) });
  const {
    watch,
    handleSubmit,
    formState: { isSubmitting },
  } = methods;

  const allLocations = watch('all_locations');
  const chosenLocations = watch('location_ids');

  // A role can be given only if you hold all its permissions (the database checks this too).
  const canGiveRole = (role) =>
    iHaveAll || (!role.permissions.includes('*') && role.permissions.every((p) => can(p)));

  const save = useMutation({
    mutationFn: (values) =>
      isNew ? createStaff(values) : updateStaff({ id: staff.id, ...values }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: staffKeys.all });
      queryClient.invalidateQueries({ queryKey: roleKeys.all });
      toast.success(
        isNew
          ? t('{{name}} added', { name: saved.display_name })
          : t('{{name}} saved', { name: saved.display_name })
      );
      onClose(saved);
    },
  });

  const onSubmit = handleSubmit((values) => save.mutateAsync(values).catch(() => {}));

  const locationOptions = locations.data ?? [];
  const defaultOptions = allLocations
    ? locationOptions
    : locationOptions.filter((l) => chosenLocations.includes(l.id));

  return (
    <Dialog open fullWidth maxWidth="sm" scroll="body" onClose={() => onClose()}>
      <Form methods={methods} onSubmit={onSubmit}>
        <DialogTitle>
          {isNew ? t('Add staff member') : t('Edit {{name}}', { name: staff.display_name })}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Box
              sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
            >
              <Field.Text name="first_name" label={t('First name')} />
              <Field.Text name="last_name" label={t('Last name')} />
              <Field.Text
                name="email"
                label={t('Email')}
                helperText={t(
                  'Needed to invite them to sign in with email. Optional for PIN-only staff.'
                )}
              />
              <Field.Text name="phone" label={t('Phone')} />
            </Box>

            <Field.Select
              name="role_id"
              label={t('Role')}
              disabled={isMe && !iHaveAll}
              helperText={isMe && !iHaveAll ? t('You can’t change your own role') : ' '}
            >
              {(roles.data ?? [])
                .filter((r) => r.key !== 'client')
                .map((role) => (
                  <MenuItem key={role.id} value={role.id} disabled={!canGiveRole(role)}>
                    {role.name}
                    {!canGiveRole(role) && (
                      <Typography
                        component="span"
                        variant="caption"
                        sx={{ ml: 1, color: 'text.disabled' }}
                      >
                        {t('(has permissions you don’t)')}
                      </Typography>
                    )}
                  </MenuItem>
                ))}
            </Field.Select>

            {iHaveAll && (
              <Field.Switch
                name="all_locations"
                label={t('Works at every location')}
                helperText={t('Including locations added later.')}
              />
            )}

            {!allLocations && (
              <Field.MultiSelect
                name="location_ids"
                label={t('Locations')}
                chip
                checkbox
                disabled={isMe && !iHaveAll}
                options={locationOptions.map((l) => ({
                  value: l.id,
                  label: `${l.name} (${l.code})`,
                }))}
              />
            )}

            <Field.Select
              name="default_location_id"
              label={t('Default location')}
              helperText={t('Where the till opens for them')}
            >
              <MenuItem value="">{t('None')}</MenuItem>
              {defaultOptions.map((l) => (
                <MenuItem key={l.id} value={l.id}>
                  {l.name}
                </MenuItem>
              ))}
            </Field.Select>

            <Box
              sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
            >
              <Field.Select name="language" label={t('Language')}>
                <MenuItem value="">{t('Business default')}</MenuItem>
                <MenuItem value="en">English</MenuItem>
                <MenuItem value="ar">العربية</MenuItem>
                <MenuItem value="fr">Français</MenuItem>
              </Field.Select>
              {!isNew && (
                <Field.Select
                  name="status"
                  label={t('Status')}
                  disabled={isMe && !iHaveAll}
                  helperText={t('Inactive staff can’t sign in')}
                >
                  <MenuItem value="active">{t('Active')}</MenuItem>
                  <MenuItem value="inactive">{t('Inactive')}</MenuItem>
                </Field.Select>
              )}
            </Box>

            <Box>
              <Typography variant="body2" sx={{ mb: 1, color: 'text.secondary' }}>
                {t('Color on the till')}
              </Typography>
              <Box sx={{ display: 'flex', gap: 1 }}>
                {STAFF_COLORS.map((color) => (
                  <Box
                    key={color}
                    component="button"
                    type="button"
                    aria-label={t('Color {{color}}', { color })}
                    onClick={() => methods.setValue('color', color, { shouldDirty: true })}
                    sx={{
                      width: 28,
                      height: 28,
                      border: 0,
                      cursor: 'pointer',
                      borderRadius: '50%',
                      bgcolor: color,
                      outline: watch('color') === color ? `3px solid ${color}` : 'none',
                      outlineOffset: 2,
                    }}
                  />
                ))}
              </Box>
            </Box>

            <Field.Text name="notes" label={t('Notes')} multiline minRows={2} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => onClose()}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" loading={isSubmitting}>
            {isNew ? t('Add staff member') : t('Save')}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
