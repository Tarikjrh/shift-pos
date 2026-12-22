import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { fDate, fDateTime } from 'src/utils/format-time';

import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import { expenseKeys, fetchExpense, getErrorMessage } from 'src/api';

import { Iconify } from 'src/components/iconify';

import { usePermissions } from 'src/auth/hooks';

import { EXPENSE_METHODS } from './expense-utils';
import { ExpenseReceipts } from './expense-receipts';
import { ExpenseStatusLabel, useExpenseCategories } from './expense-shared';

// ----------------------------------------------------------------------

function Row({ label, children }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <Box sx={{ display: 'flex', gap: 2, py: 0.75 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary', width: 140, flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography
        variant="body2"
        component="div"
        sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}
      >
        {children}
      </Typography>
    </Box>
  );
}

/** What the person may do with an expense (the database checks again). */
export function expenseActions(row, can) {
  const live = row && row.status !== 'void';
  return {
    edit: live && can('expenses.manage') && (row.status === 'unpaid' || can('expenses.edit_paid')),
    pay: row?.status === 'unpaid' && can('expenses.manage'),
    void: live && can('expenses.void'),
    receipts: live && can('expenses.manage'),
    history: can('audit.view'),
  };
}

/** One expense: everything about it, its receipts, and what can be done with it. */
export function ExpenseDetailDialog({ id, onClose, onEdit, onPay, onVoid, onHistory }) {
  const { t } = useTranslate('expenses');
  const { can } = usePermissions();
  const { format, base } = useCurrencies();
  const categories = useExpenseCategories();

  const query = useQuery({ queryKey: expenseKeys.detail(id), queryFn: () => fetchExpense(id) });
  const row = query.data;
  const may = expenseActions(row, can);
  const category = row && categories.byId[row.category_id];

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose} scroll="paper">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Box component="span" sx={{ flex: 1 }}>
          {row ? `${row.number} · ${row.payee}` : t('Expense')}
        </Box>
        {row && <ExpenseStatusLabel row={row} />}
      </DialogTitle>
      <DialogContent dividers>
        {query.isPending ? (
          <Skeleton variant="rounded" height={240} />
        ) : query.error ? (
          <Alert severity="error">{getErrorMessage(query.error)}</Alert>
        ) : !row ? (
          <Alert severity="warning">{t('This expense doesn’t exist or you can’t see it.')}</Alert>
        ) : (
          <Stack spacing={2}>
            <Box>
              <Row label={t('Amount')}>
                <Typography variant="subtitle1" component="span">
                  {format(row.amount, row.currency)}
                </Typography>
                {base && row.currency !== base.code && (
                  <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
                    {t('{{amount}} at {{rate}} {{code}} per {{base}}', {
                      amount: format(row.base_amount, base.code),
                      rate: Number(row.exchange_rate),
                      code: row.currency,
                      base: base.code,
                    })}
                  </Typography>
                )}
              </Row>
              <Row label={t('Category')}>
                {category ? category.path : categories.label(row.category_name)}
              </Row>
              <Row label={t('Location')}>{row.location_name ?? t('Whole business')}</Row>
              <Row label={t('Description')}>{row.description}</Row>
              <Row label={t('Date')}>{fDate(row.spent_on)}</Row>
              {row.status !== 'paid' && <Row label={t('Due')}>{fDate(row.due_on)}</Row>}
              <Row label={t('Reference')}>{row.reference}</Row>
              <Row label={t('Note')}>{row.note}</Row>
              <Row label={t('Recurring')}>{row.recurring_name}</Row>
              <Row label={t('Recorded')}>
                {row.recorded_by_name
                  ? t('{{date}} by {{name}}', {
                      date: fDateTime(row.created_at),
                      name: row.recorded_by_name,
                    })
                  : t('{{date}} (automatically)', { date: fDateTime(row.created_at) })}
              </Row>
            </Box>

            {row.paid_on && (
              <>
                <Divider />
                <Box>
                  <Typography variant="overline" sx={{ color: 'text.secondary' }}>
                    {t('Payment')}
                  </Typography>
                  <Row label={t('Paid')}>
                    {format(row.paid_amount, row.paid_currency)} ·{' '}
                    {EXPENSE_METHODS[row.paid_method]
                      ? t(EXPENSE_METHODS[row.paid_method])
                      : row.paid_method}
                  </Row>
                  <Row label={t('Paid on')}>
                    {row.paid_by_name
                      ? t('{{date}} by {{name}}', {
                          date: fDate(row.paid_on),
                          name: row.paid_by_name,
                        })
                      : fDate(row.paid_on)}
                  </Row>
                  {row.register_session_id && (
                    <Row label={t('From the drawer')}>
                      {t('{{till}} · session {{session}}', {
                        till: row.register_name,
                        session: row.session_number,
                      })}
                    </Row>
                  )}
                  <Row label={t('Approved by')}>{row.paid_approved_by_name}</Row>
                  <Row label={t('Payment reference')}>{row.paid_reference}</Row>
                </Box>
              </>
            )}

            {row.status === 'void' && (
              <Alert severity="warning" icon={<Iconify icon="solar:close-circle-bold" />}>
                {t('Voided {{date}} by {{name}}: {{reason}}', {
                  date: fDateTime(row.voided_at),
                  name: row.voided_by_name ?? '—',
                  reason: row.void_reason,
                })}
              </Alert>
            )}

            <Divider />
            <Box>
              <Typography
                variant="overline"
                sx={{ color: 'text.secondary', display: 'block', mb: 1 }}
              >
                {t('Receipts')}
              </Typography>
              <ExpenseReceipts key={row.id} expense={row} canEdit={may.receipts} />
            </Box>
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        {row && may.history && (
          <Button
            color="inherit"
            startIcon={<Iconify icon="solar:clock-circle-bold" />}
            onClick={() => onHistory(row)}
          >
            {t('History')}
          </Button>
        )}
        <Box sx={{ flex: 1 }} />
        {row && may.void && (
          <Button color="error" onClick={() => onVoid(row)}>
            {t('Void')}
          </Button>
        )}
        {row && may.edit && (
          <Button variant="outlined" onClick={() => onEdit(row)}>
            {t('Edit')}
          </Button>
        )}
        {row && may.pay && (
          <Button variant="contained" onClick={() => onPay(row)}>
            {t('Pay')}
          </Button>
        )}
        <Button onClick={onClose}>{t('Close')}</Button>
      </DialogActions>
    </Dialog>
  );
}
