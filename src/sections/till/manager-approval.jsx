import { useState, useCallback } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import CircularProgress from '@mui/material/CircularProgress';

import { getTillDevice } from 'src/tenant';
import { useTranslate, translateDbMessage } from 'src/locales';
import { registerKeys, approveWithPin, getErrorMessage, fetchApprovalStaff } from 'src/api';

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
 * Ask a manager (picked by name) for their PIN when the signed-in person lacks a permission.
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

/**
 * The manager taps their name, then enters their PIN. (PINs aren't unique, so the person is
 * picked first; wrong PINs count against that person and the till.)
 */
export function ManagerApprovalDialog({ reason, permission, onApproved, onCancel }) {
  const { t } = useTranslate('till');
  const device = getTillDevice();
  const [approver, setApprover] = useState(null);
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState(null);

  const approvers = useQuery({
    queryKey: registerKeys.approvers(device?.token, permission),
    queryFn: () => fetchApprovalStaff({ deviceToken: device.token, permission }),
    enabled: !!device,
    staleTime: 0,
  });
  const people = approvers.data ?? [];
  const chosen = approver ?? (people.length === 1 ? people[0] : null);

  const approve = useMutation({
    mutationFn: () =>
      approveWithPin({ deviceToken: device?.token, staffId: chosen.id, pin, permission }),
    meta: { silent: true },
    onSuccess: (result) => {
      if (result?.ok) {
        onApproved({ approvalId: result.approvalId, approverName: result.approverName });
      } else {
        setMessage(translateDbMessage(result?.message) ?? t('That PIN can’t approve this.'));
        setPin('');
      }
    },
    onError: (error) => {
      setMessage(getErrorMessage(error));
      setPin('');
    },
  });

  const pick = (person) => {
    setApprover(person);
    setPin('');
    setMessage(null);
  };

  let body;
  if (!device) {
    body = (
      <Alert severity="warning" sx={{ width: 1 }}>
        {t('Approvals only work on a registered till (Settings → Tills).')}
      </Alert>
    );
  } else if (approvers.isPending) {
    body = <CircularProgress size={28} />;
  } else if (approvers.isError) {
    body = (
      <Alert severity="error" sx={{ width: 1 }}>
        {getErrorMessage(approvers.error)}
      </Alert>
    );
  } else if (!people.length) {
    body = (
      <Alert severity="warning" sx={{ width: 1 }}>
        {t('Nobody who works at this store can approve this (or they haven’t set a PIN).')}
      </Alert>
    );
  } else if (!chosen) {
    body = (
      <>
        <Typography variant="subtitle2">{t('Who is approving?')}</Typography>
        <Stack spacing={1} sx={{ width: 1 }}>
          {people.map((person) => (
            <Card key={person.id} variant="outlined">
              <ButtonBase
                onClick={() => pick(person)}
                sx={{ p: 1.5, gap: 1.5, width: 1, justifyContent: 'flex-start' }}
              >
                <ApproverAvatar person={person} />
                <Box sx={{ textAlign: 'left', minWidth: 0 }}>
                  <Typography variant="subtitle2" noWrap>
                    {person.name}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {person.role}
                  </Typography>
                </Box>
              </ButtonBase>
            </Card>
          ))}
        </Stack>
      </>
    );
  } else {
    body = (
      <>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <ApproverAvatar person={chosen} />
          <Typography variant="subtitle1">{chosen.name}</Typography>
          {people.length > 1 && (
            <Button size="small" color="inherit" onClick={() => pick(null)}>
              {t('Change')}
            </Button>
          )}
        </Stack>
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
          submitLabel={t('Approve')}
        />
      </>
    );
  }

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onCancel}>
      <DialogTitle sx={{ textAlign: 'center' }}>{t('Manager approval needed')}</DialogTitle>
      <DialogContent
        sx={{ gap: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', pb: 3 }}
      >
        <Typography sx={{ textAlign: 'center', color: 'text.secondary' }}>
          {reason ?? t('This needs a manager.')} {t('Ask a manager to enter their PIN.')}
        </Typography>

        {body}

        <Button color="inherit" onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function ApproverAvatar({ person }) {
  return (
    <Avatar sx={{ bgcolor: person.color ?? 'primary.main', color: 'common.white' }}>
      {person.name?.[0]?.toUpperCase()}
    </Avatar>
  );
}
