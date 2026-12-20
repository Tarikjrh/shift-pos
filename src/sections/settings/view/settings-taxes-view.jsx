import * as z from 'zod';
import { useState } from 'react';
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
import Tooltip from '@mui/material/Tooltip';
import Skeleton from '@mui/material/Skeleton';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import InputAdornment from '@mui/material/InputAdornment';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import {
  businessKeys,
  taxClassKeys,
  fetchBusiness,
  createTaxClass,
  deleteTaxClass,
  updateTaxClass,
  getErrorMessage,
  fetchTaxClasses,
  setDefaultTaxClass,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Form, Field } from 'src/components/hook-form';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { HistoryDialog } from 'src/components/record-history';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

export function SettingsTaxesView() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [editing, setEditing] = useState(null); // null | 'new' | tax class
  const [deleting, setDeleting] = useState(null);
  const [historyOf, setHistoryOf] = useState(null);

  const business = useQuery({ queryKey: businessKeys.detail, queryFn: fetchBusiness });
  const taxes = useQuery({ queryKey: taxClassKeys.list, queryFn: fetchTaxClasses });

  const done = (message) => {
    queryClient.invalidateQueries({ queryKey: taxClassKeys.all });
    toast.success(message);
  };

  const makeDefault = useMutation({
    mutationFn: (tax) => setDefaultTaxClass(tax.id),
    onSuccess: (_d, tax) => done(`${tax.name} is now the default`),
  });

  const remove = useMutation({
    mutationFn: (tax) => deleteTaxClass(tax.id),
    onSuccess: (_d, tax) => {
      done(`${tax.name} deleted`);
      setDeleting(null);
    },
  });

  if (taxes.isPending) return <Skeleton variant="rounded" height={320} />;
  if (taxes.error) return <Alert severity="error">{getErrorMessage(taxes.error)}</Alert>;

  return (
    <Card>
      <Box sx={{ p: 3, display: 'flex', alignItems: 'center', gap: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h6">Tax classes</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Rates applied to products (e.g. VAT 11%). Each product uses the default class unless you
            pick another.
          </Typography>
        </Box>
        <Button
          variant="contained"
          startIcon={<Iconify icon="mingcute:add-line" />}
          onClick={() => setEditing('new')}
        >
          Add tax class
        </Button>
      </Box>

      {business.data && !business.data.tax_enabled && (
        <Alert severity="info" sx={{ mx: 3, mb: 2 }}>
          Tax is turned off for this business, so these rates aren&apos;t charged yet. Turn it on in{' '}
          <RouterLink href={paths.dashboard.settings.business} style={{ color: 'inherit' }}>
            Business &amp; branding
          </RouterLink>
          .
        </Alert>
      )}

      <Table>
        <TableHead>
          <TableRow>
            <TableCell>Name</TableCell>
            <TableCell align="right">Rate</TableCell>
            <TableCell>Status</TableCell>
            <TableCell align="right" />
          </TableRow>
        </TableHead>
        <TableBody>
          {taxes.data.map((tax) => (
            <TableRow key={tax.id} hover>
              <TableCell>
                <Typography variant="subtitle2" component="span">
                  {tax.name}
                </Typography>
                {tax.is_default && (
                  <Label variant="soft" color="primary" sx={{ ml: 1 }}>
                    Default
                  </Label>
                )}
              </TableCell>
              <TableCell align="right">{Number(tax.rate)}%</TableCell>
              <TableCell>
                <Label variant="soft" color={tax.is_active ? 'success' : 'default'}>
                  {tax.is_active ? 'Active' : 'Inactive'}
                </Label>
              </TableCell>
              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                {!tax.is_default && tax.is_active && (
                  <Button
                    size="small"
                    color="inherit"
                    loading={makeDefault.isPending && makeDefault.variables?.id === tax.id}
                    onClick={() => makeDefault.mutate(tax)}
                  >
                    Make default
                  </Button>
                )}
                <Tooltip title="Edit">
                  <IconButton onClick={() => setEditing(tax)}>
                    <Iconify icon="solar:pen-bold" />
                  </IconButton>
                </Tooltip>
                {can('audit.view') && (
                  <Tooltip title="History">
                    <IconButton onClick={() => setHistoryOf(tax)}>
                      <Iconify icon="solar:clock-circle-bold" />
                    </IconButton>
                  </Tooltip>
                )}
                {can('products.delete') && !tax.is_default && (
                  <Tooltip title="Delete">
                    <IconButton color="error" onClick={() => setDeleting(tax)}>
                      <Iconify icon="solar:trash-bin-trash-bold" />
                    </IconButton>
                  </Tooltip>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {editing && (
        <TaxDialog tax={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}

      <HistoryDialog
        open={!!historyOf}
        onClose={() => setHistoryOf(null)}
        title={`History · ${historyOf?.name ?? ''}`}
        table="tax_classes"
        id={historyOf?.id}
        fieldLabels={{ rate: 'Rate (%)', is_default: 'Default', is_active: 'Active' }}
      />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        content="Only tax classes no product uses can be deleted. Past sales keep the tax they had."
        action={
          <Button
            variant="contained"
            color="error"
            loading={remove.isPending}
            onClick={() => remove.mutate(deleting)}
          >
            Delete
          </Button>
        }
      />
    </Card>
  );
}

// ----------------------------------------------------------------------

const TaxSchema = z.object({
  name: z.string().trim().min(1, { error: 'Name is required' }).max(60),
  rate: z.coerce
    .number({ error: 'Enter a rate' })
    .min(0, { error: '0 or more' })
    .max(100, { error: '100 at most' }),
  is_active: z.boolean(),
});

function TaxDialog({ tax, onClose }) {
  const queryClient = useQueryClient();
  const isNew = !tax;

  const methods = useForm({
    resolver: zodResolver(TaxSchema),
    defaultValues: {
      name: tax?.name ?? '',
      rate: tax ? Number(tax.rate) : '',
      is_active: tax?.is_active ?? true,
    },
  });

  const save = useMutation({
    mutationFn: (values) =>
      isNew ? createTaxClass(values) : updateTaxClass({ id: tax.id, ...values }),
    onSuccess: (_d, values) => {
      queryClient.invalidateQueries({ queryKey: taxClassKeys.all });
      toast.success(isNew ? `${values.name} added` : `${values.name} saved`);
      onClose();
    },
  });

  const onSubmit = methods.handleSubmit((values) => save.mutateAsync(values).catch(() => {}));

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <Form methods={methods} onSubmit={onSubmit}>
        <DialogTitle>{isNew ? 'Add tax class' : `Edit ${tax.name}`}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Field.Text name="name" label="Name" placeholder="VAT" autoFocus />
            <Field.Text
              name="rate"
              label="Rate"
              type="number"
              slotProps={{
                htmlInput: { step: '0.01', min: 0, max: 100 },
                input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
              }}
            />
            {!tax?.is_default && <Field.Switch name="is_active" label="Active" />}
            {!isNew && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                A new rate applies to new sales only. Past sales keep the tax they were charged.
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" loading={methods.formState.isSubmitting}>
            {isNew ? 'Add' : 'Save'}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
