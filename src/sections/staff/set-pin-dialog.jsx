import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { staffKeys, setStaffPin, getErrorMessage } from 'src/api';

import { toast } from 'src/components/snackbar';

// ----------------------------------------------------------------------

const digitsOnly = (value) => value.replace(/\D/g, '').slice(0, 6);

/** Set a staff member's till PIN (or your own). The PIN is never shown again. */
export function SetPinDialog({ staff, isSelf = false, onClose }) {
  const queryClient = useQueryClient();
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');

  const valid = /^\d{4,6}$/.test(pin);
  const matches = pin === confirm;

  const save = useMutation({
    mutationFn: () => setStaffPin({ staffId: staff.id, pin }),
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: staffKeys.all });
      toast.success(isSelf ? 'Your PIN is set' : `PIN set for ${staff.display_name}`);
      onClose();
    },
    onError: () => {},
  });

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && matches) save.mutate();
        }}
      >
        <DialogTitle>
          {isSelf ? 'Set your till PIN' : `Set PIN for ${staff.display_name}`}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {save.error && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}
            <TextField
              autoFocus
              label="New PIN"
              type="password"
              value={pin}
              onChange={(e) => setPin(digitsOnly(e.target.value))}
              helperText="4 to 6 digits, used to sign in at the till and to approve actions"
              slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'off' } }}
            />
            <TextField
              label="Repeat PIN"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(digitsOnly(e.target.value))}
              error={confirm.length > 0 && !matches}
              helperText={confirm.length > 0 && !matches ? "PINs don't match" : ' '}
              slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'off' } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            variant="contained"
            disabled={!valid || !matches}
            loading={save.isPending}
          >
            Set PIN
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
