import { useMemo } from 'react';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { fFromNow, fDateTime } from 'src/utils/format-time';

import { useTranslate } from 'src/locales';
import {
  staffKeys,
  auditKeys,
  getErrorMessage,
  fetchRecordHistory,
  fetchStaffNamesByUserId,
} from 'src/api';

import { usePermissions } from 'src/auth/hooks';

import { Label } from '../label';
import { describeAuditEntry } from './utils';
import { EmptyContent } from '../empty-content';

// ----------------------------------------------------------------------

const PAGE_SIZE = 25;

const ACTION_COLORS = {
  insert: 'success',
  update: 'info',
  soft_delete: 'error',
  restore: 'warning',
  delete: 'error',
};

/**
 * The History tab of a record: who changed what, when (from public.audit_log).
 *
 * <RecordHistory
 *   table="products" id={product.id}
 *   related={[{ table: 'product_variants', column: 'product_id', values: [product.id] }]}
 *   recordLabels={{ product_variants: (data) => `Variant ${data.title}` }}
 *   fieldLabels={{ price: 'Price' }}
 *   hiddenFields={['cost']}
 *   lookups={{ category_id: { [id]: 'Hair' } }}
 * />
 * Needs audit.view (shows a notice without it).
 */
export function RecordHistory({
  table,
  id,
  related = [],
  recordLabels = {},
  fieldLabels,
  hiddenFields,
  lookups,
}) {
  const { t } = useTranslate('common');
  const theme = useTheme();
  const { can } = usePermissions();
  const allowed = can('audit.view');

  const history = useInfiniteQuery({
    queryKey: auditKeys.record(table, id, related, 'infinite'),
    queryFn: ({ pageParam }) =>
      fetchRecordHistory({ table, id, related, page: pageParam, pageSize: PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      pages.length * PAGE_SIZE < last.total ? pages.length : undefined,
    enabled: allowed && Boolean(id),
  });

  const entries = useMemo(() => (history.data?.pages ?? []).flatMap((p) => p.rows), [history.data]);
  const actorIds = useMemo(
    () => [...new Set(entries.map((e) => e.actor_id).filter(Boolean))].sort(),
    [entries]
  );
  const names = useQuery({
    queryKey: staffKeys.names(actorIds),
    queryFn: () => fetchStaffNamesByUserId(actorIds),
    enabled: actorIds.length > 0,
  });

  if (!allowed) {
    return (
      <Alert severity="info">
        {t('Seeing the change history needs the “{{permission}}” permission.', {
          permission: 'audit.view',
        })}
      </Alert>
    );
  }
  if (history.isPending) return <Skeleton variant="rounded" height={240} />;
  if (history.error) return <Alert severity="error">{getErrorMessage(history.error)}</Alert>;
  if (!entries.length) return <EmptyContent title={t('No changes recorded yet')} sx={{ py: 6 }} />;

  return (
    <Stack divider={<Divider flexItem sx={{ borderStyle: 'dashed' }} />} spacing={2}>
      {entries.map((entry) => {
        const described = describeAuditEntry(entry, { fieldLabels, hiddenFields, lookups });
        const who =
          entry.via === 'system'
            ? t('System')
            : (names.data?.[entry.actor_id] ?? (entry.actor_id ? t('Someone') : t('System')));
        const data = entry.new_data ?? entry.old_data ?? {};
        const what = entry.table_name === table ? null : recordLabels[entry.table_name]?.(data);

        return (
          <Box key={entry.id} sx={{ display: 'flex', gap: 2 }}>
            <Avatar sx={{ width: 32, height: 32, fontSize: 14 }}>{who[0]}</Avatar>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography variant="subtitle2">{who}</Typography>
                <Label variant="soft" color={ACTION_COLORS[entry.action] ?? 'default'}>
                  {described.label}
                </Label>
                {what && (
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {what}
                  </Typography>
                )}
                <Typography
                  variant="caption"
                  title={fDateTime(entry.created_at)}
                  sx={{ color: 'text.disabled', ml: 'auto' }}
                >
                  {fFromNow(entry.created_at)}
                </Typography>
              </Box>

              {described.changes.length > 0 && (
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, typography: 'body2' }}>
                  {described.changes.map((change) => (
                    <li key={change.field}>
                      <Box component="span" sx={{ color: 'text.secondary' }}>
                        {change.label}:
                      </Box>{' '}
                      {change.from !== null && (
                        <>
                          <Box
                            component="span"
                            sx={{ textDecoration: 'line-through', color: 'text.disabled' }}
                          >
                            {change.from}
                          </Box>{' '}
                          {theme.direction === 'rtl' ? '←' : '→'}{' '}
                        </>
                      )}
                      {change.to}
                    </li>
                  ))}
                </Box>
              )}
            </Box>
          </Box>
        );
      })}

      {history.hasNextPage && (
        <Button
          color="inherit"
          loading={history.isFetchingNextPage}
          onClick={() => history.fetchNextPage()}
          sx={{ alignSelf: 'center' }}
        >
          {t('Show older changes')}
        </Button>
      )}
    </Stack>
  );
}

// ----------------------------------------------------------------------

/**
 * <RecordHistory> in a dialog, for list rows: <HistoryDialog open title="…" table id onClose />.
 * Pass children instead to show a custom history (e.g. <ProductHistory>).
 */
export function HistoryDialog({ open, onClose, title, children, ...props }) {
  const { t } = useTranslate('common');

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" scroll="paper">
      <DialogTitle>{title ?? t('History')}</DialogTitle>
      <DialogContent dividers>{open && (children ?? <RecordHistory {...props} />)}</DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Close')}</Button>
      </DialogActions>
    </Dialog>
  );
}
