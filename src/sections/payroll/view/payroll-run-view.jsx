import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import CircularProgress from '@mui/material/CircularProgress';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { toCsv, downloadText } from 'src/utils/csv';
import { fDate, fDateTime } from 'src/utils/format-time';

import { useCurrencies } from 'src/hooks';
import { formatMinutes } from 'src/payroll';
import { tKey, useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';
import {
  payrollKeys,
  commissionKeys,
  getErrorMessage,
  fetchPayrollRun,
  ADJUSTMENT_KINDS,
  PAYROLL_STATUSES,
  deletePayrollRun,
  reopenPayrollRun,
  updatePayrollLine,
  approvePayrollRun,
  markPayrollRunPaid,
  deletePayAdjustment,
  recalculatePayrollRun,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { HistoryDialog } from 'src/components/record-history';

import { usePermissions } from 'src/auth/hooks';

import { StaffHeader } from '../payroll-shared';
import { PayAdjustmentDialog } from '../pay-adjustment-dialog';
import { periodLocale, formatPeriod, payrollCsvRows, PAYROLL_CSV_COLUMNS } from '../payroll-utils';

// ----------------------------------------------------------------------

const PAY_TYPE_LABELS = {
  salary: tKey('Salary'),
  hourly: tKey('Hourly'),
  none: tKey('Commission only'),
};

const ACTIONS = {
  approve: {
    title: tKey('Approve this payroll run?'),
    text: tKey(
      'It is calculated once more with today’s rates, then its numbers, the time in its period and its adjustments are locked. You can reopen it until it’s marked paid.'
    ),
    label: tKey('Approve'),
    color: 'primary',
    fn: approvePayrollRun,
    done: tKey('Approved'),
  },
  reopen: {
    title: tKey('Reopen this run?'),
    text: tKey(
      'It goes back to draft: time and adjustments can change again, and it will be recalculated when approved.'
    ),
    label: tKey('Reopen'),
    color: 'warning',
    fn: reopenPayrollRun,
    done: tKey('Back to draft'),
  },
  paid: {
    title: tKey('Mark this run as paid?'),
    text: tKey(
      'Do this once everyone has been paid. A paid run can’t change any more, and staff can see their payslip.'
    ),
    label: tKey('Mark as paid'),
    color: 'success',
    fn: markPayrollRunPaid,
    done: tKey('Marked as paid'),
  },
  delete: {
    title: tKey('Delete this draft?'),
    text: tKey(
      'Its commissions, bonuses, deductions and advances go back to waiting for the next run.'
    ),
    label: tKey('Delete'),
    color: 'error',
    fn: deletePayrollRun,
    done: tKey('Draft deleted'),
  },
};

export function PayrollRunView() {
  const { t, currentLang } = useTranslate('staff');
  const { id } = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format } = useCurrencies();

  const [confirming, setConfirming] = useState(null);
  const [lineId, setLineId] = useState(null);
  const [printing, setPrinting] = useState(false);
  const [history, setHistory] = useState(false);

  const detail = useQuery({ queryKey: payrollKeys.run(id), queryFn: () => fetchPayrollRun(id) });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: payrollKeys.all });
    queryClient.invalidateQueries({ queryKey: commissionKeys.all });
  };

  const recalc = useMutation({
    mutationFn: () => recalculatePayrollRun(id),
    onSuccess: () => {
      invalidate();
      toast.success(t('Recalculated'));
    },
  });

  const action = useMutation({
    mutationFn: (key) => ACTIONS[key].fn(id),
    meta: { silent: true },
    onSuccess: (_d, key) => {
      invalidate();
      toast.success(t(ACTIONS[key].done));
      setConfirming(null);
      if (key === 'delete') router.push(paths.dashboard.staffPayroll);
    },
  });

  if (detail.isPending) {
    return (
      <DashboardContent sx={{ py: 10, alignItems: 'center' }}>
        <CircularProgress />
      </DashboardContent>
    );
  }
  if (detail.error) {
    return (
      <DashboardContent>
        <Alert severity="error">{getErrorMessage(detail.error)}</Alert>
      </DashboardContent>
    );
  }

  const { run, lines, warnings } = detail.data;
  const cur = run.currency;
  const run$ = (amount) => format(amount, cur);
  const manage = can('payroll.run');
  const isDraft = run.status === 'draft';
  const line = lines.find((l) => l.id === lineId);

  const printPayslips = async (only) => {
    setPrinting(only?.[0]?.id ?? 'all');
    try {
      const { downloadPayslips } = await import('../payroll-pdf');
      await downloadPayslips(detail.data, only);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setPrinting(false);
    }
  };

  const exportCsv = () =>
    downloadText(`${run.number}.csv`, toCsv(PAYROLL_CSV_COLUMNS, payrollCsvRows(detail.data)));

  return (
    <DashboardContent>
      <StaffHeader
        title={`${run.number} · ${formatPeriod(run.period_start, run.period_end, periodLocale(currentLang))}`}
        links={[{ name: t('Payroll'), href: paths.dashboard.staffPayroll }, { name: run.number }]}
        action={
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button
              color="inherit"
              variant="outlined"
              startIcon={<Iconify icon="solar:export-bold" />}
              onClick={exportCsv}
              disabled={lines.length === 0}
            >
              {t('Export')}
            </Button>
            <Button
              color="inherit"
              variant="outlined"
              loading={printing === 'all'}
              startIcon={<Iconify icon="solar:download-bold" />}
              onClick={() => printPayslips()}
              disabled={lines.length === 0}
            >
              {t('Payslips')}
            </Button>
            {manage && isDraft && (
              <>
                <Button
                  color="inherit"
                  variant="outlined"
                  loading={recalc.isPending}
                  startIcon={<Iconify icon="solar:restart-bold" />}
                  onClick={() => recalc.mutate()}
                >
                  {t('Recalculate')}
                </Button>
                <Button color="error" onClick={() => setConfirming('delete')}>
                  {t('Delete')}
                </Button>
                <Button variant="contained" onClick={() => setConfirming('approve')}>
                  {t('Approve')}
                </Button>
              </>
            )}
            {manage && run.status === 'approved' && (
              <>
                <Button color="warning" variant="outlined" onClick={() => setConfirming('reopen')}>
                  {t('Reopen')}
                </Button>
                <Button variant="contained" color="success" onClick={() => setConfirming('paid')}>
                  {t('Mark as paid')}
                </Button>
              </>
            )}
          </Stack>
        }
      />

      <Stack spacing={2} sx={{ mb: 3 }}>
        {warnings.open_shifts.length > 0 && (
          <Alert severity="warning">
            {t(
              'Still clocked in during this period: {{list}}. Their open shifts aren’t counted; clock them out in Staff › Time before approving.',
              {
                list: warnings.open_shifts
                  .map((s) =>
                    t('{{name}} (since {{time}})', {
                      name: s.staff_name,
                      time: fDateTime(s.clock_in),
                    })
                  )
                  .join(', '),
              }
            )}
          </Alert>
        )}
        {warnings.no_pay_setup.length > 0 && (
          <Alert severity="info">
            {t(
              'Hours without an hourly rate or salary (not paid): {{names}}. Set their pay in Staff › Team › Pay & commission.',
              { names: warnings.no_pay_setup.join(', ') }
            )}
          </Alert>
        )}
        {isDraft && (
          <Alert severity="info">
            {t(
              'Draft, calculated {{date}}. New sales, refunds, shifts and rates show after Recalculate (approving recalculates too).',
              { date: fDateTime(run.calculated_at) }
            )}
          </Alert>
        )}
      </Stack>

      <Card sx={{ mb: 3, p: 3 }}>
        <Box
          sx={{
            gap: 3,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' },
          }}
        >
          <Summary label={t('Status')}>
            <Label variant="soft" color={PAYROLL_STATUSES[run.status]?.color}>
              {PAYROLL_STATUSES[run.status] ? t(PAYROLL_STATUSES[run.status].label) : run.status}
            </Label>
          </Summary>
          <Summary label={t('People')}>{run.staff_count}</Summary>
          <Summary label={t('Gross')}>{run$(run.gross_total)}</Summary>
          <Summary label={t('Net to pay')}>
            <strong>{run$(run.net_total)}</strong>
            {(run.totals ?? []).length > 1 || run.totals?.[0]?.currency !== cur ? (
              <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>
                {(run.totals ?? [])
                  .map((total) => format(total.amount, total.currency))
                  .join(' + ')}
              </Typography>
            ) : null}
          </Summary>
        </Box>
        <Divider sx={{ my: 2, borderStyle: 'dashed' }} />
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {Object.entries(run.rates ?? {})
            .filter(([code]) => code !== cur)
            .map(([code, rate]) => `1 ${cur} = ${Number(rate).toLocaleString()} ${code}`)
            .join(' · ')}
          {run.overtime_rule?.after_hours &&
            ` · ${
              run.overtime_rule.period === 'day'
                ? t('Overtime after {{hours}} h per day', {
                    hours: Number(run.overtime_rule.after_hours),
                  })
                : t('Overtime after {{hours}} h per week', {
                    hours: Number(run.overtime_rule.after_hours),
                  })
            }`}
          {run.approved_at &&
            ` · ${t('Approved {{date}} by {{name}}', {
              date: fDateTime(run.approved_at),
              name: run.approved_by_name ?? '—',
            })}`}
          {run.paid_at &&
            ` · ${t('Paid {{date}} by {{name}}', {
              date: fDateTime(run.paid_at),
              name: run.paid_by_name ?? '—',
            })}`}
          {run.note && ` · ${run.note}`}
        </Typography>
        {can('audit.view') && (
          <Button size="small" color="inherit" sx={{ ml: 1 }} onClick={() => setHistory(true)}>
            {t('History')}
          </Button>
        )}
      </Card>

      <Card>
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{t('Who')}</TableCell>
                <TableCell align="right">{t('Hours')}</TableCell>
                <TableCell align="right">{t('Base')}</TableCell>
                <TableCell align="right">{t('Hours & overtime')}</TableCell>
                <TableCell align="right">{t('Commissions')}</TableCell>
                <TableCell align="right">{t('Bonuses')}</TableCell>
                <TableCell align="right">{t('Deductions & advances')}</TableCell>
                <TableCell align="right">{t('Net')}</TableCell>
                <TableCell align="right">{t('Paid in')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {lines.map((l) => (
                <TableRow
                  key={l.id}
                  hover
                  onClick={() => setLineId(l.id)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>
                    <Typography variant="subtitle2">{l.staff_name}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {PAY_TYPE_LABELS[l.pay_type] ? t(PAY_TYPE_LABELS[l.pay_type]) : l.pay_type}
                      {l.base_pay_manual != null && ` · ${t('base set by hand')}`}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    {formatMinutes(Number(l.regular_minutes) + Number(l.overtime_minutes))}
                    {Number(l.overtime_minutes) > 0 && (
                      <Typography
                        variant="caption"
                        sx={{ display: 'block', color: 'warning.main' }}
                      >
                        {t('{{time}} overtime', { time: formatMinutes(l.overtime_minutes) })}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">{run$(l.base_pay)}</TableCell>
                  <TableCell align="right">
                    {run$(Number(l.hours_pay) + Number(l.overtime_pay))}
                  </TableCell>
                  <TableCell align="right">{run$(l.commissions)}</TableCell>
                  <TableCell align="right">{run$(l.bonuses)}</TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      color:
                        Number(l.deductions) + Number(l.advances) ? 'error.main' : 'text.disabled',
                    }}
                  >
                    {Number(l.deductions) + Number(l.advances)
                      ? `−${run$(Number(l.deductions) + Number(l.advances))}`
                      : '—'}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ color: Number(l.net) < 0 ? 'error.main' : 'inherit' }}
                  >
                    <strong>{run$(l.net)}</strong>
                  </TableCell>
                  <TableCell align="right">
                    {(l.amounts ?? []).map((a) => (
                      <Typography key={a.currency} variant="body2" noWrap>
                        {format(a.amount, a.currency)}
                      </Typography>
                    ))}
                  </TableCell>
                </TableRow>
              ))}
              {lines.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} sx={{ py: 4, color: 'text.secondary' }}>
                    {t(
                      'Nobody to pay: set up pay in Staff › Team › Pay & commission, then recalculate.'
                    )}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Box>
      </Card>

      {line && (
        <LineDialog
          run={run}
          line={line}
          editable={manage && isDraft}
          printing={printing === line.id}
          onPrint={() => printPayslips([line])}
          onClose={() => setLineId(null)}
        />
      )}

      {confirming && (
        <ConfirmDialog
          open
          onClose={() => {
            action.reset();
            setConfirming(null);
          }}
          title={t(ACTIONS[confirming].title)}
          content={
            <Stack spacing={2}>
              <Typography variant="body2">{t(ACTIONS[confirming].text)}</Typography>
              {action.error && <Alert severity="error">{getErrorMessage(action.error)}</Alert>}
            </Stack>
          }
          action={
            <Button
              variant="contained"
              color={ACTIONS[confirming].color}
              loading={action.isPending}
              onClick={() => action.mutate(confirming)}
            >
              {t(ACTIONS[confirming].label)}
            </Button>
          }
        />
      )}

      <HistoryDialog
        open={history}
        onClose={() => setHistory(false)}
        title={`${t('History')} · ${run.number}`}
        table="payroll_runs"
        id={run.id}
        related={[{ table: 'payroll_lines', column: 'run_id', values: [run.id] }]}
      />
    </DashboardContent>
  );
}

function Summary({ label, children }) {
  return (
    <Box>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant="h6" component="div">
        {children}
      </Typography>
    </Box>
  );
}

// ----------------------------------------------------------------------

function LineDialog({ run, line, editable, printing, onPrint, onClose }) {
  const { t } = useTranslate('staff');
  const queryClient = useQueryClient();
  const { format } = useCurrencies();
  const cur = run.currency;
  const run$ = (amount) => format(amount, cur);

  const [basePay, setBasePay] = useState(
    line.base_pay_manual != null ? String(Number(line.base_pay_manual)) : ''
  );
  const [note, setNote] = useState(line.note ?? '');
  const [adjusting, setAdjusting] = useState(null);

  const save = useMutation({
    mutationFn: () =>
      updatePayrollLine(line.id, {
        base_pay: basePay === '' ? null : Number(basePay),
        note: note.trim() || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toast.success(t('Saved'));
    },
  });

  const remove = useMutation({
    mutationFn: (adjustmentId) => deletePayAdjustment(adjustmentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toast.success(t('Removed'));
    },
  });

  const paidInLabel = (a) => {
    const vars = {
      currency: a.currency,
      percent: Number(a.percent),
      rate: Number(a.rate).toLocaleString(),
    };
    const split = Number(a.percent) !== 100;
    if (a.currency !== cur) {
      return split
        ? t('Paid in {{currency}} ({{percent}}%) at {{rate}}', vars)
        : t('Paid in {{currency}} at {{rate}}', vars);
    }
    return split ? t('Paid in {{currency}} ({{percent}}%)', vars) : t('Paid in {{currency}}', vars);
  };

  const changed =
    basePay !== (line.base_pay_manual != null ? String(Number(line.base_pay_manual)) : '') ||
    note !== (line.note ?? '');

  const rows = [
    [
      line.base_pay_manual != null
        ? t('Base pay (set by hand)')
        : line.pay_type === 'salary'
          ? t('Salary {{salary}} × {{months}} month', {
              salary: run$(line.salary),
              months: Number(line.month_fraction),
            })
          : t('Base pay'),
      line.base_pay,
    ],
    line.pay_type === 'hourly' && [
      t('{{time}} × {{rate}} an hour', {
        time: formatMinutes(line.regular_minutes),
        rate: run$(line.hourly_rate),
      }),
      line.hours_pay,
    ],
    Number(line.overtime_minutes) > 0 && [
      t('Overtime {{time}} × {{rate}}', {
        time: formatMinutes(line.overtime_minutes),
        rate: run$(line.overtime_rate),
      }),
      line.overtime_pay,
    ],
    [
      t('Commissions ({{count}} entries)', { count: Number(line.commission_lines) }),
      line.commissions,
    ],
    [t('Bonuses'), line.bonuses],
    // `|| 0`: no "-$0.00"
    [t('Deductions'), -Number(line.deductions) || 0],
    [t('Advances'), -Number(line.advances) || 0],
  ].filter(Boolean);

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>{line.staff_name}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          {save.error && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}

          <Table size="small">
            <TableBody>
              {rows.map(([label, amount]) => (
                <TableRow key={label}>
                  <TableCell sx={{ pl: 0 }}>{label}</TableCell>
                  <TableCell align="right" sx={{ pr: 0 }}>
                    {run$(amount)}
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell sx={{ pl: 0, fontWeight: 700 }}>{t('Net')}</TableCell>
                <TableCell align="right" sx={{ pr: 0, fontWeight: 700 }}>
                  {run$(line.net)}
                </TableCell>
              </TableRow>
              {(line.amounts ?? []).map((a) => (
                <TableRow key={a.currency}>
                  <TableCell sx={{ pl: 0, color: 'text.secondary' }}>{paidInLabel(a)}</TableCell>
                  <TableCell align="right" sx={{ pr: 0, color: 'text.secondary' }}>
                    {format(a.amount, a.currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <Box>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography variant="subtitle2">{t('Bonuses, deductions & advances')}</Typography>
              {editable && (
                <Button
                  size="small"
                  startIcon={<Iconify icon="mingcute:add-line" />}
                  onClick={() => setAdjusting('new')}
                >
                  {t('Add')}
                </Button>
              )}
            </Stack>
            {line.adjustments.length === 0 && (
              <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>
                {t('None.')}
              </Typography>
            )}
            {line.adjustments.map((a) => (
              <Stack key={a.id} direction="row" alignItems="center" spacing={1} sx={{ mt: 1 }}>
                <Label variant="soft" color={ADJUSTMENT_KINDS[a.kind].color}>
                  {t(ADJUSTMENT_KINDS[a.kind].label)}
                </Label>
                <Typography variant="body2" sx={{ flex: 1 }} noWrap>
                  {fDate(a.effective_on)}
                  {a.note && ` · ${a.note}`}
                </Typography>
                <Typography variant="body2">
                  {format(a.amount, a.currency)}
                  {a.currency !== cur && ` (${run$(a.amount_base)})`}
                </Typography>
                {editable && (
                  <>
                    <IconButton
                      size="small"
                      onClick={() => setAdjusting({ ...a, staff_id: line.staff_id })}
                    >
                      <Iconify icon="solar:pen-bold" width={18} />
                    </IconButton>
                    <IconButton
                      size="small"
                      color="error"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(a.id)}
                    >
                      <Iconify icon="solar:trash-bin-trash-bold" width={18} />
                    </IconButton>
                  </>
                )}
              </Stack>
            ))}
          </Box>

          {editable && (
            <>
              <TextField
                type="number"
                label={t('Base pay set by hand')}
                value={basePay}
                onChange={(e) => setBasePay(e.target.value)}
                helperText={
                  line.pay_type === 'salary'
                    ? t(
                        'Blank: calculated (salary × share of the month). E.g. someone who started mid-month.'
                      )
                    : t('Blank: calculated (none). E.g. someone who started mid-month.')
                }
                slotProps={{ htmlInput: { min: 0, step: 'any' } }}
              />
              <TextField
                label={t('Note on the payslip')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 300 } }}
              />
            </>
          )}
          {!editable && line.note && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t('Note: {{note}}', { note: line.note })}
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          color="inherit"
          loading={printing}
          startIcon={<Iconify icon="solar:download-bold" />}
          onClick={onPrint}
          sx={{ mr: 'auto' }}
        >
          {t('Payslip')}
        </Button>
        <Button onClick={onClose}>{t('Close')}</Button>
        {editable && (
          <Button
            variant="contained"
            loading={save.isPending}
            disabled={!changed}
            onClick={() => save.mutate()}
          >
            {t('Save')}
          </Button>
        )}
      </DialogActions>

      {adjusting && (
        <PayAdjustmentDialog
          adjustment={adjusting === 'new' ? null : adjusting}
          staffId={line.staff_id}
          defaultDate={run.period_end}
          onClose={() => setAdjusting(null)}
        />
      )}
    </Dialog>
  );
}
