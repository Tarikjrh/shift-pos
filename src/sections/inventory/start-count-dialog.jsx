import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Stack from '@mui/material/Stack';
import Radio from '@mui/material/Radio';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Switch from '@mui/material/Switch';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import RadioGroup from '@mui/material/RadioGroup';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import FormControlLabel from '@mui/material/FormControlLabel';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { useWorkingLocation } from 'src/hooks';
import { stockKeys, categoryKeys, startStockCount, fetchCategoryTree } from 'src/api';

import { toast } from 'src/components/snackbar';

// ----------------------------------------------------------------------

/** Starts a full or partial stock count and opens it. */
export function StartCountDialog({ open, onClose }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const working = useWorkingLocation();

  const [locationId, setLocationId] = useState('');
  const [scope, setScope] = useState('full');
  const [categoryId, setCategoryId] = useState('');
  const [blind, setBlind] = useState(false);
  const [note, setNote] = useState('');

  const tree = useQuery({
    queryKey: categoryKeys.tree,
    queryFn: fetchCategoryTree,
    enabled: open,
  });

  useEffect(() => {
    if (open) {
      setLocationId(working.locationId ?? '');
      setScope('full');
      setCategoryId('');
      setBlind(false);
      setNote('');
    }
  }, [open, working.locationId]);

  const start = useMutation({
    mutationFn: () =>
      startStockCount({
        locationId,
        scope,
        blind,
        note,
        categoryId: scope === 'partial' ? categoryId : null,
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      toast.success(`Count ${result.number} started with ${result.items} item(s)`);
      onClose();
      router.push(paths.dashboard.inventory.count(result.id));
    },
  });

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Start a stock count</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <TextField
            select
            label="Location"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
          >
            {working.locations.map((l) => (
              <MenuItem key={l.id} value={l.id}>
                {l.name}
              </MenuItem>
            ))}
          </TextField>

          <RadioGroup value={scope} onChange={(e) => setScope(e.target.value)}>
            <FormControlLabel
              value="full"
              control={<Radio />}
              label={
                <>
                  <Typography variant="subtitle2">Full count</Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    Every stocked item. Anything not counted when you post is set to 0.
                  </Typography>
                </>
              }
              sx={{ mb: 1.5, alignItems: 'flex-start', '& .MuiRadio-root': { mt: -0.5 } }}
            />
            <FormControlLabel
              value="partial"
              control={<Radio />}
              label={
                <>
                  <Typography variant="subtitle2">Partial count</Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    A category, or just the items you scan. Items not counted stay as they are.
                  </Typography>
                </>
              }
              sx={{ alignItems: 'flex-start', '& .MuiRadio-root': { mt: -0.5 } }}
            />
          </RadioGroup>

          {scope === 'partial' && (
            <TextField
              select
              label="Category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              helperText="Includes its subcategories. Leave blank to add items as you scan them."
            >
              <MenuItem value="">No category: add items as I go</MenuItem>
              {(tree.data ?? []).map((c) => (
                <MenuItem key={c.id} value={c.id} sx={{ pl: 2 + c.depth * 2 }}>
                  {c.name}
                </MenuItem>
              ))}
            </TextField>
          )}

          <FormControlLabel
            control={<Switch checked={blind} onChange={(e) => setBlind(e.target.checked)} />}
            label={
              <>
                <Typography variant="subtitle2">Blind count</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  Counters don’t see the expected quantities (people who can adjust stock still do).
                </Typography>
              </>
            }
            sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
          />

          <TextField
            label="Note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. End of year stocktake"
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" color="inherit" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="contained"
          loading={start.isPending}
          disabled={!locationId}
          onClick={() => start.mutate()}
        >
          Start counting
        </Button>
      </DialogActions>
    </Dialog>
  );
}
