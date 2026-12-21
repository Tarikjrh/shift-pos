import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Tooltip from '@mui/material/Tooltip';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import { fFromNow, fDateTime } from 'src/utils/format-time';

import { useTranslate } from 'src/locales';
import {
  clientKeys,
  addClientNote,
  getErrorMessage,
  updateClientNote,
  deleteClientNote,
  fetchClientNotes,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { EmptyContent } from 'src/components/empty-content';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

function NoteItem({ note, canManage, canDelete, onPin, onEdit, onDelete, busy }) {
  const { t } = useTranslate('clients');
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(note.body);

  return (
    <Box sx={{ gap: 1, display: 'flex', alignItems: 'flex-start' }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ gap: 1, mb: 0.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
          <Typography variant="subtitle2">{note.staff_name}</Typography>
          <Tooltip title={fDateTime(note.created_at)}>
            <Typography variant="caption" sx={{ color: 'text.disabled' }}>
              {fFromNow(note.created_at)}
            </Typography>
          </Tooltip>
          {note.is_pinned && (
            <Label variant="soft" color="warning">
              {t('Pinned')}
            </Label>
          )}
        </Box>
        {editing ? (
          <Box>
            <TextField
              fullWidth
              multiline
              minRows={2}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
            <Box sx={{ mt: 1, gap: 1, display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                size="small"
                onClick={() => {
                  setBody(note.body);
                  setEditing(false);
                }}
              >
                {t('Cancel')}
              </Button>
              <Button
                size="small"
                variant="contained"
                disabled={!body.trim() || busy}
                onClick={() => onEdit({ id: note.id, body: body.trim() }, () => setEditing(false))}
              >
                {t('Save')}
              </Button>
            </Box>
          </Box>
        ) : (
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {note.body}
          </Typography>
        )}
      </Box>

      {!editing && (
        <Box sx={{ display: 'flex', flexShrink: 0 }}>
          {canManage && (
            <Tooltip title={note.is_pinned ? t('Unpin') : t('Pin to the top')}>
              <IconButton
                size="small"
                disabled={busy}
                onClick={() => onPin(note)}
                aria-label={note.is_pinned ? t('Unpin note') : t('Pin note')}
              >
                <Iconify
                  icon="solar:flag-bold"
                  width={18}
                  sx={{ color: note.is_pinned ? 'warning.main' : 'text.disabled' }}
                />
              </IconButton>
            </Tooltip>
          )}
          {canManage && note.is_mine && (
            <Tooltip title={t('Edit')}>
              <IconButton size="small" onClick={() => setEditing(true)} aria-label={t('Edit note')}>
                <Iconify icon="solar:pen-bold" width={18} />
              </IconButton>
            </Tooltip>
          )}
          {canDelete && (
            <Tooltip title={t('Delete')}>
              <IconButton
                size="small"
                color="error"
                disabled={busy}
                onClick={() => onDelete(note)}
                aria-label={t('Delete note')}
              >
                <Iconify icon="solar:trash-bin-trash-bold" width={18} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      )}
    </Box>
  );
}

/** Timestamped notes on a client, newest first (pinned on top). */
export function ClientNotes({ clientId, readOnly = false }) {
  const { t } = useTranslate('clients');
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const [draft, setDraft] = useState('');

  const notes = useQuery({
    queryKey: clientKeys.notes(clientId),
    queryFn: () => fetchClientNotes(clientId),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: clientKeys.notes(clientId) });

  const add = useMutation({
    mutationFn: addClientNote,
    onSuccess: () => {
      refresh();
      setDraft('');
    },
  });
  const update = useMutation({ mutationFn: updateClientNote, onSuccess: refresh });
  const remove = useMutation({
    mutationFn: (note) => deleteClientNote(note.id),
    onSuccess: () => {
      refresh();
      toast.success(t('Note deleted'));
    },
  });

  const canManage = can('clients.manage') && !readOnly;
  const canDelete = can('clients.delete') && !readOnly;
  const busy = add.isPending || update.isPending || remove.isPending;

  return (
    <Stack spacing={3}>
      {canManage && (
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) add.mutate({ clientId, body: draft.trim() });
          }}
        >
          <TextField
            fullWidth
            multiline
            minRows={2}
            placeholder={t('Add a note: what they bought, asked for, how they like their service…')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 2000 } }}
          />
          <Box sx={{ mt: 1, display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              type="submit"
              variant="contained"
              disabled={!draft.trim()}
              loading={add.isPending}
              startIcon={<Iconify icon="solar:notes-bold-duotone" />}
            >
              {t('Add note')}
            </Button>
          </Box>
        </Box>
      )}

      {notes.isPending && <Skeleton variant="rounded" height={120} />}
      {notes.error && <Alert severity="error">{getErrorMessage(notes.error)}</Alert>}
      {notes.data && !notes.data.length && (
        <EmptyContent title={t('No notes yet')} sx={{ py: 5 }} />
      )}
      {!!notes.data?.length && (
        <Stack spacing={2} divider={<Divider flexItem sx={{ borderStyle: 'dashed' }} />}>
          {notes.data.map((note) => (
            <NoteItem
              key={`${note.id}-${note.updated_at}`}
              note={note}
              canManage={canManage}
              canDelete={canDelete}
              busy={busy}
              onPin={(n) => update.mutate({ id: n.id, is_pinned: !n.is_pinned })}
              onEdit={(changes, done) => update.mutate(changes, { onSuccess: done })}
              onDelete={remove.mutate}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}
