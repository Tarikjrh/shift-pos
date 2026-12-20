import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import ToggleButton from '@mui/material/ToggleButton';
import TableContainer from '@mui/material/TableContainer';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';

import { paths } from 'src/routes/paths';
import { useRouter, useSearchParams } from 'src/routes/hooks';

import { useWorkingLocation } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
import {
  stockKeys,
  adjustStock,
  fetchOnHand,
  businessKeys,
  fetchBusiness,
  getErrorMessage,
  fetchStockLevels,
  ADJUSTMENT_REASONS,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { VariantPicker } from '../variant-picker';
import {
  parseQty,
  formatQty,
  formatSignedQty,
  previewAdjustment,
  allowsNegativeStock,
  negativeStockNotice,
} from '../stock-utils';

// ----------------------------------------------------------------------

const modeFor = (reason) => (ADJUSTMENT_REASONS[reason]?.direction === 'out' ? 'remove' : 'add');

export function AdjustmentNewView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const working = useWorkingLocation();

  const [locationId, setLocationId] = useState(searchParams.get('location') ?? '');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]);
  const [tried, setTried] = useState(false);

  // default to the working location
  useEffect(() => {
    if (!locationId && working.locationId) setLocationId(working.locationId);
  }, [locationId, working.locationId]);

  const business = useQuery({ queryKey: businessKeys.detail, queryFn: fetchBusiness });
  const location = working.locations.find((l) => l.id === locationId);
  const allowsNegative = allowsNegativeStock(business.data, location);

  // ?variant=<id>: start with that item (from the stock list)
  const preset = searchParams.get('variant');
  const presetLevel = useQuery({
    queryKey: stockKeys.levels({ preset, locationId }),
    queryFn: () =>
      fetchStockLevels({ page: 0, pageSize: 1, q: '', filters: { variantId: preset, locationId } }),
    enabled: !!preset && !!locationId,
  });
  useEffect(() => {
    const row = presetLevel.data?.rows?.[0];
    if (row) {
      setLines((prev) =>
        prev.some((l) => l.variant_id === row.variant_id)
          ? prev
          : [
              ...prev,
              {
                variant_id: row.variant_id,
                label: row.label,
                sku: row.sku,
                mode: 'add',
                value: '',
              },
            ]
      );
    }
  }, [presetLevel.data]);

  // on hand of every line at the chosen location (refreshes when the location changes)
  const variantIds = lines.map((l) => l.variant_id);
  const onHand = useQuery({
    queryKey: stockKeys.onHand(locationId, variantIds),
    queryFn: () => fetchOnHand(locationId, variantIds),
    enabled: !!locationId && variantIds.length > 0,
  });

  const previews = lines.map((line) =>
    previewAdjustment({
      onHand: onHand.data?.[line.variant_id] ?? 0,
      mode: line.mode,
      value: line.value,
    })
  );
  const notices = previews.map((p) => (p ? negativeStockNotice(p.after, allowsNegative) : null));

  const lineErrors = lines.map((line, i) => {
    const qty = parseQty(line.value);
    if (qty === null) return 'Enter a quantity';
    if (qty < 0) return 'Use the +/− buttons for the direction';
    if (line.mode !== 'set' && qty === 0) return 'Enter more than 0';
    if (notices[i]?.severity === 'error') return notices[i].message;
    return null;
  });

  const formError = !locationId
    ? 'Pick a location.'
    : !reason
      ? 'Pick a reason.'
      : reason === 'other' && !note.trim()
        ? 'Add a note saying why stock changed.'
        : !lines.length
          ? 'Add at least one item.'
          : lineErrors.some(Boolean)
            ? 'Fix the highlighted lines.'
            : null;

  const save = useMutation({
    meta: { silent: true },
    mutationFn: () =>
      adjustStock({
        locationId,
        reason,
        note: note.trim(),
        items: lines.map((line) => {
          const qty = parseQty(line.value);
          if (line.mode === 'set') return { variant_id: line.variant_id, set_to: qty };
          return { variant_id: line.variant_id, quantity: line.mode === 'remove' ? -qty : qty };
        }),
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      toast.success(`Adjustment ${result.number} saved`);
      if (result.negative?.length) {
        toast.warning(`Now below zero: ${result.negative.join(', ')}`);
      }
      router.push(`${paths.dashboard.inventory.adjustments}?location=all&open=${result.id}`);
    },
  });

  const setLine = (index, patch) =>
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  const handleReason = (next) => {
    setReason(next);
    const direction = ADJUSTMENT_REASONS[next]?.direction;
    // follow the usual direction of the reason, keep "set to" lines as they are
    if (direction === 'in' || direction === 'out') {
      setLines((prev) =>
        prev.map((line) => (line.mode === 'set' ? line : { ...line, mode: modeFor(next) }))
      );
    }
  };

  const submit = () => {
    setTried(true);
    if (!formError) save.mutate();
  };

  return (
    <DashboardContent maxWidth="lg">
      <CustomBreadcrumbs
        heading="Adjust stock"
        links={[
          { name: 'Dashboard', href: paths.dashboard.root },
          { name: 'Stock', href: paths.dashboard.inventory.root },
          { name: 'Adjustments', href: paths.dashboard.inventory.adjustments },
          { name: 'New' },
        ]}
        sx={{ mb: 3 }}
      />

      <Card sx={{ p: 3, mb: 3 }}>
        <Box
          sx={{
            gap: 2.5,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
          }}
        >
          <TextField
            select
            label="Location"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            error={tried && !locationId}
          >
            {working.locations.map((l) => (
              <MenuItem key={l.id} value={l.id}>
                {l.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Reason"
            value={reason}
            onChange={(e) => handleReason(e.target.value)}
            error={tried && !reason}
          >
            {Object.entries(ADJUSTMENT_REASONS).map(([value, r]) => (
              <MenuItem key={value} value={value}>
                {r.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={tried && reason === 'other' && !note.trim()}
            placeholder={reason === 'other' ? 'Required: what happened?' : 'Optional'}
            slotProps={{ htmlInput: { maxLength: 500 } }}
            sx={{ gridColumn: { md: '1 / -1' } }}
          />
        </Box>
        {location && (
          <Typography variant="caption" sx={{ display: 'block', mt: 1.5, color: 'text.secondary' }}>
            {allowsNegative
              ? `${location.name} allows stock below zero (you’ll get a warning).`
              : `${location.name} doesn’t allow stock below zero.`}
          </Typography>
        )}
      </Card>

      <Card>
        <Box sx={{ p: 2.5 }}>
          <VariantPicker
            locationId={locationId}
            excludeIds={variantIds}
            autoFocus
            onPick={(option) =>
              setLines((prev) => [
                ...prev,
                {
                  variant_id: option.variant_id,
                  label: option.label,
                  sku: option.sku,
                  mode: modeFor(reason),
                  value: '',
                },
              ])
            }
          />
        </Box>

        {lines.length > 0 && (
          <TableContainer>
            <Table size="small" sx={{ minWidth: 720 }}>
              <TableHead>
                <TableRow>
                  <TableCell>Item</TableCell>
                  <TableCell align="right">On hand</TableCell>
                  <TableCell>Change</TableCell>
                  <TableCell align="right">After</TableCell>
                  <TableCell width={48} />
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line, index) => {
                  const preview = previews[index];
                  const error = tried
                    ? lineErrors[index]
                    : notices[index]?.severity === 'error'
                      ? notices[index].message
                      : null;
                  const warning =
                    !error && notices[index]?.severity === 'warning'
                      ? notices[index].message
                      : null;
                  return (
                    <TableRow key={line.variant_id}>
                      <TableCell>
                        <Typography variant="subtitle2">{line.label}</Typography>
                        {line.sku && (
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {line.sku}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        {onHand.isPending ? '…' : formatQty(onHand.data?.[line.variant_id] ?? 0)}
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                          <ToggleButtonGroup
                            size="small"
                            exclusive
                            value={line.mode}
                            onChange={(_e, mode) => mode && setLine(index, { mode })}
                          >
                            <ToggleButton value="add" aria-label="Add">
                              <Iconify icon="mingcute:add-line" width={16} />
                            </ToggleButton>
                            <ToggleButton value="remove" aria-label="Remove">
                              <Iconify icon="mingcute:minimize-line" width={16} />
                            </ToggleButton>
                            <ToggleButton
                              value="set"
                              aria-label="Set to"
                              sx={{ px: 1.25, typography: 'caption' }}
                            >
                              Set to
                            </ToggleButton>
                          </ToggleButtonGroup>
                          <TextField
                            size="small"
                            value={line.value}
                            onChange={(e) => setLine(index, { value: e.target.value })}
                            onKeyDown={(e) => e.key === 'Enter' && submit()}
                            error={!!error}
                            helperText={
                              error ??
                              warning ??
                              (preview && line.mode === 'set'
                                ? `${formatSignedQty(preview.delta)}`
                                : ' ')
                            }
                            placeholder={line.mode === 'set' ? 'New count' : 'Qty'}
                            slotProps={{
                              htmlInput: {
                                inputMode: 'decimal',
                                'aria-label': `Quantity for ${line.label}`,
                              },
                              formHelperText: {
                                sx: { color: warning ? 'warning.main' : undefined, mx: 0 },
                              },
                            }}
                            sx={{ width: 220 }}
                          />
                        </Stack>
                      </TableCell>
                      <TableCell align="right">
                        <Typography
                          variant="subtitle2"
                          sx={{
                            color: preview && preview.after < 0 ? 'error.main' : 'text.primary',
                          }}
                        >
                          {preview ? formatQty(preview.after) : '—'}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <IconButton
                          aria-label={`Remove ${line.label}`}
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                        >
                          <Iconify icon="solar:trash-bin-trash-bold" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {!lines.length && (
          <Typography variant="body2" sx={{ px: 2.5, pb: 3, color: 'text.secondary' }}>
            Search or scan the items whose stock changed.
          </Typography>
        )}
      </Card>

      {tried && formError && (
        <Alert severity="error" sx={{ mt: 3 }}>
          {formError}
        </Alert>
      )}
      {save.error && (
        <Alert severity="error" sx={{ mt: 3 }}>
          {getErrorMessage(save.error)}
        </Alert>
      )}

      <Stack direction="row" spacing={1.5} sx={{ mt: 3, justifyContent: 'flex-end' }}>
        <Button variant="outlined" color="inherit" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button variant="contained" loading={save.isPending} onClick={submit}>
          Save adjustment
        </Button>
      </Stack>
    </DashboardContent>
  );
}
