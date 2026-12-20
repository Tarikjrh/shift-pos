import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Tooltip from '@mui/material/Tooltip';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import {
  clientKeys,
  TAG_COLORS,
  createClientTag,
  deleteClientTag,
  updateClientTag,
  restoreClientTag,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { usePermissions } from 'src/auth/hooks';

import { useClientTags } from './client-tags';

// ----------------------------------------------------------------------

function ColorSelect({ value, onChange }) {
  return (
    <TextField
      select
      size="small"
      label="Color"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      sx={{ width: 130, flexShrink: 0 }}
    >
      {TAG_COLORS.map((color) => (
        <MenuItem key={color} value={color}>
          <Label variant="soft" color={color}>
            {color === 'default' ? 'Grey' : color.charAt(0).toUpperCase() + color.slice(1)}
          </Label>
        </MenuItem>
      ))}
    </TextField>
  );
}

function TagRow({ tag, canDelete, onSave, onDelete, onRestore, busy }) {
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState(tag.color);
  const dirty = name.trim() !== tag.name || color !== tag.color;

  if (tag.deleted_at) {
    return (
      <Box sx={{ gap: 1, display: 'flex', alignItems: 'center', opacity: 0.6 }}>
        <Label variant="outlined" color={tag.color} sx={{ textDecoration: 'line-through' }}>
          <span>{tag.name}</span>
        </Label>
        <Box sx={{ flex: 1 }} />
        {canDelete && (
          <Button size="small" disabled={busy} onClick={() => onRestore(tag)}>
            Restore
          </Button>
        )}
      </Box>
    );
  }

  return (
    <Box sx={{ gap: 1, display: 'flex', alignItems: 'center' }}>
      <TextField
        size="small"
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        slotProps={{ htmlInput: { maxLength: 40 } }}
        sx={{ flex: 1 }}
      />
      <ColorSelect value={color} onChange={setColor} />
      <Button
        size="small"
        variant="soft"
        disabled={!dirty || !name.trim() || busy}
        onClick={() => onSave({ id: tag.id, name: name.trim(), color })}
      >
        Save
      </Button>
      {canDelete && (
        <Tooltip title="Delete tag (clients keep it if you restore it)">
          <IconButton
            size="small"
            color="error"
            disabled={busy}
            onClick={() => onDelete(tag)}
            aria-label={`Delete ${tag.name}`}
          >
            <Iconify icon="solar:trash-bin-trash-bold" />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}

/** Add, rename, recolor, delete and restore client tags. */
export function ClientTagsDialog({ onClose }) {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { tags, isPending } = useClientTags();
  const [name, setName] = useState('');
  const [color, setColor] = useState('default');

  const refresh = () => queryClient.invalidateQueries({ queryKey: clientKeys.tags });

  const add = useMutation({
    mutationFn: createClientTag,
    onSuccess: (tag) => {
      refresh();
      toast.success(`Tag ${tag.name} added`);
      setName('');
    },
  });
  const save = useMutation({
    mutationFn: updateClientTag,
    onSuccess: (tag) => {
      refresh();
      toast.success(`Tag ${tag.name} saved`);
    },
  });
  const remove = useMutation({
    mutationFn: (tag) => deleteClientTag(tag.id),
    onSuccess: (_d, tag) => {
      refresh();
      toast.success(`Tag ${tag.name} deleted`);
    },
  });
  const restore = useMutation({
    mutationFn: (tag) => restoreClientTag(tag.id),
    onSuccess: (_d, tag) => {
      refresh();
      toast.success(`Tag ${tag.name} restored`);
    },
  });

  const busy = add.isPending || save.isPending || remove.isPending || restore.isPending;
  const canDelete = can('clients.delete');
  const shown = tags.filter((t) => !t.deleted_at || canDelete);

  return (
    <Dialog open fullWidth maxWidth="sm" scroll="body" onClose={onClose}>
      <DialogTitle>Client tags</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) add.mutate({ name: name.trim(), color });
            }}
            sx={{ gap: 1, display: 'flex', alignItems: 'center' }}
          >
            <TextField
              size="small"
              label="New tag"
              placeholder="e.g. VIP, Bride, Wholesale"
              value={name}
              onChange={(e) => setName(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 40 } }}
              sx={{ flex: 1 }}
            />
            <ColorSelect value={color} onChange={setColor} />
            <Button
              type="submit"
              variant="contained"
              disabled={!name.trim() || busy}
              startIcon={<Iconify icon="mingcute:add-line" />}
            >
              Add
            </Button>
          </Box>

          {!isPending && !shown.length && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              No tags yet. Tags group clients (VIP, Bride, Wholesale…) so you can filter the list
              and, later, send them messages.
            </Typography>
          )}

          {shown.map((tag) => (
            <TagRow
              key={`${tag.id}-${tag.name}-${tag.color}-${!!tag.deleted_at}`}
              tag={tag}
              canDelete={canDelete}
              busy={busy}
              onSave={save.mutate}
              onDelete={remove.mutate}
              onRestore={restore.mutate}
            />
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}
