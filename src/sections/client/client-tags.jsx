import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';

import { clientKeys, fetchClientTags } from 'src/api';

import { Label } from 'src/components/label';

// ----------------------------------------------------------------------

/**
 * Client tags: { tags (all, deleted too), live (not deleted), byId, isPending }.
 * Clients keep the ids of deleted tags; they are hidden until the tag is restored.
 */
export function useClientTags({ enabled = true } = {}) {
  const query = useQuery({ queryKey: clientKeys.tags, queryFn: fetchClientTags, enabled });

  return useMemo(() => {
    const tags = query.data ?? [];
    return {
      tags,
      live: tags.filter((t) => !t.deleted_at),
      byId: Object.fromEntries(tags.map((t) => [t.id, t])),
      isPending: query.isPending,
    };
  }, [query.data, query.isPending]);
}

/** The live tags of a client as small labels. */
export function ClientTagLabels({ tagIds, byId, max, sx }) {
  const tags = (tagIds ?? []).map((id) => byId[id]).filter((t) => t && !t.deleted_at);
  if (!tags.length) return null;

  const shown = max ? tags.slice(0, max) : tags;
  const more = tags.length - shown.length;

  return (
    <Box sx={[{ gap: 0.5, display: 'flex', flexWrap: 'wrap' }, ...(Array.isArray(sx) ? sx : [sx])]}>
      {shown.map((tag) => (
        <Label key={tag.id} variant="soft" color={tag.color}>
          {/* a span: Label capitalizes plain strings, tag names stay as typed */}
          <span>{tag.name}</span>
        </Label>
      ))}
      {more > 0 && <Label variant="outlined">+{more}</Label>}
    </Box>
  );
}
