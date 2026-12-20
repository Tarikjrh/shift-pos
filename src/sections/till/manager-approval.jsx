import { useState, useCallback } from 'react';
import { useMutation } from '@tanstack/react-query';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';

import { getTillDevice } from 'src/tenant';
import { approveWithPin, getErrorMessage } from 'src/api';

import { PinPad } from 'src/components/pin-pad';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

export class ApprovalCancelled extends Error {
  constructor() {
    super('Approval cancelled');
    this.name = 'ApprovalCancelled';
  }
}

/**
 * Ask for a manager's PIN when the signed-in person lacks a permission.
 *
 *   const approval = useManagerApproval();
 *   …
 *   const { approvalId, approverName, self } =
 *     await approval.ensure('sales.refund', 'Refund $23.50');
 *   // pass approvalId to the RPC (it is single-use, expires in 2 minutes);
 *   // self === true means the person has the permission and no approval was needed.
 *   …
 *   return <>{…}{approval.dialog}</>;
 *
 * Rejects with ApprovalCancelled if the cashier closes the dialog.
 */
export function useManagerApproval() {
  const { can } = usePermissions();
  const [pending, setPending] = useState(null);

  const request = useCallback(
    (permission, reason) =>
      new Promise((resolve, reject) => setPending({ permission, reason, resolve, reject })),
    []
  );

  const ensure = useCallback(
    (permission, reason) =>
      can(permission)
        ? Promise.resolve({ approvalId: null, approverName: null, self: true })
        : request(permission, reason),
    [can, request]
  );

  const dialog = pending ? (
    <ManagerApprovalDialog
      reason={pending.reason}
      permission={pending.permission}
      onApproved={(result) => {
        pending.resolve({ ...result, self: false });
        setPending(null);
      }}
      onCancel={() => {
        pending.reject(new ApprovalCancelled());
        setPending(null);
      }}
    />
  ) : null;

  return { ensure, request, dialog };
}

// ----------------------------------------------------------------------

export function ManagerApprovalDialog({ reason, permission, onApproved, onCancel }) {
  const device = getTillDevice();
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState(null);

  const approve = useMutation({
    mutationFn: () => approveWithPin({ deviceToken: device?.token, pin, permission }),
    meta: { silent: true },
    onSuccess: (result) => {
      if (result?.ok) {
        onApproved({ approvalId: result.approvalId, approverName: result.approverName });
      } else {
        setMessage(result?.message ?? 'That PIN can’t approve this.');
        setPin('');
      }
    },
    onError: (error) => {
      setMessage(getErrorMessage(error));
      setPin('');
    },
  });

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onCancel}>
      <DialogTitle sx={{ textAlign: 'center' }}>Manager approval needed</DialogTitle>
      <DialogContent
        sx={{ gap: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', pb: 3 }}
      >
        <Typography sx={{ textAlign: 'center', color: 'text.secondary' }}>
          {reason ?? 'This needs a manager.'} Ask a manager to enter their PIN.
        </Typography>

        {!device ? (
          <Alert severity="warning" sx={{ width: 1 }}>
            Approvals only work on a registered till (Settings → Tills).
          </Alert>
        ) : (
          <>
            {message && (
              <Alert severity="error" sx={{ width: 1 }}>
                {message}
              </Alert>
            )}
            <PinPad
              value={pin}
              onChange={(value) => {
                setPin(value);
                if (message) setMessage(null);
              }}
              onSubmit={() => approve.mutate()}
              onCancel={onCancel}
              loading={approve.isPending}
              submitLabel="Approve"
            />
          </>
        )}

        <Button color="inherit" onClick={onCancel}>
          Cancel
        </Button>
      </DialogContent>
    </Dialog>
  );
}
