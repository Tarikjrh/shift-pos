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
import { formatPeriod, payrollCsvRows, PAYROLL_CSV_COLUMNS } from '../payroll-utils';

// ----------------------------------------------------------------------

const PAY_TYPE_LABELS = { salary: 'Salary', hourly: 'Hourly', none: 'Commission only' };

const ACTIONS = {
  approve: {
    title: 'Approve this payroll run?',
    text: 'It is calculated once more with today’s rates, then its numbers, the time in its period and its adjustments are locked. You can reopen it until it’s marked paid.',
    label: 'Approve',
    color: 'primary',
    fn: approvePayrollRun,
    done: 'Approved',
  },
  reopen: {
    title: 'Reopen this run?',
    text: 'It goes back to draft: time and adjustments can change again, and it will be recalculated when approved.',
    label: 'Reopen',
    color: 'warning',
    fn: reopenPayrollRun,
    done: 'Back to draft',
  },
  paid: {
    title: 'Mark this run as paid?',
    text: 'Do this once everyone has been paid. A paid run can’t change any more, and staff can see their payslip.',
    label: 'Mark as paid',
    color: 'success',
    fn: markPayrollRunPaid,
    done: 'Marked as paid',
  },
  delete: {
    title: 'Delete this draft?',
    text: 'Its commissions, bonuses, deductions and advances go back to waiting for the next run.',
    label: 'Delete',
    color: 'error',
    fn: deletePayrollRun,
    done: 'Draft deleted',
  },
};

export function PayrollRunView() {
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
      toast.success('Recalculated');
    },
  });

  const action = useMutation({
    mutationFn: (key) => ACTIONS[key].fn(id),
    meta: { silent: true },
    onSuccess: (_d, key) => {
      invalidate();
      toast.success(ACTIONS[key].done);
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
        title={`${run.number} · ${formatPeriod(run.period_start, run.period_end)}`}
        links={[{ name: 'Payroll', href: paths.dashboard.staffPayroll }, { name: run.number }]}
        action={
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button
              color="inherit"
              variant="outlined"
              startIcon={<Iconify icon="solar:export-bold" />}
              onClick={exportCsv}
              disabled={lines.length === 0}
            >
              Export
            </Button>
            <Button
              color="inherit"
              variant="outlined"
              loading={printing === 'all'}
              startIcon={<Iconify icon="solar:download-bold" />}
              onClick={() => printPayslips()}
              disabled={lines.length === 0}
            >
              Payslips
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
                  Recalculate
                </Button>
                <Button color="error" onClick={() => setConfirming('delete')}>
                  Delete
                </Button>
                <Button variant="contained" onClick={() => setConfirming('approve')}>
                  Approve
                </Button>
              </>
            )}
            {manage && run.status === 'approved' && (
              <>
                <Button color="warning" variant="outlined" onClick={() => setConfirming('reopen')}>
                  Reopen
                </Button>
                <Button variant="contained" color="success" onClick={() => setConfirming('paid')}>
                  Mark as paid
                </Button>
              </>
            )}
          </Stack>
        }
      />

      <Stack spacing={2} sx={{ mb: 3 }}>
        {warnings.open_shifts.length > 0 && (
          <Alert severity="warning">
            Still clocked in during this period:{' '}
            {warnings.open_shifts
              .map((s) => `${s.staff_name} (since ${fDateTime(s.clock_in)})`)
              .join(', ')}
            . Their open shifts aren’t counted; clock them out in Staff › Time before approving.
          </Alert>
        )}
        {warnings.no_pay_setup.length > 0 && (
          <Alert severity="info">
            Hours without an hourly rate or salary (not paid): {warnings.no_pay_setup.join(', ')}.
            Set their pay in Staff › Team › Pay & commission.
          </Alert>
        )}
        {isDraft && (
          <Alert severity="info">
            Draft, calculated {fDateTime(run.calculated_at)}. New sales, refunds, shifts and rates
            show after Recalculate (approving recalculates too).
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
          <Summary label="Status">
            <Label variant="soft" color={PAYROLL_STATUSES[run.status]?.color}>
              {PAYROLL_STATUSES[run.status]?.label}
            </Label>
          </Summary>
          <Summary label="People">{run.staff_count}</Summary>
          <Summary label="Gross">{run$(run.gross_total)}</Summary>
          <Summary label="Net to pay">
            <strong>{run$(run.net_total)}</strong>
            {(run.totals ?? []).length > 1 || run.totals?.[0]?.currency !== cur ? (
              <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>
                {(run.totals ?? []).map((t) => format(t.amount, t.currency)).join(' + ')}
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
            ` · Overtime after ${Number(run.overtime_rule.after_hours)}h per ${run.overtime_rule.period}`}
          {run.approved_at &&
            ` · Approved ${fDateTime(run.approved_at)} by ${run.approved_by_name ?? '—'}`}
          {run.paid_at && ` · Paid ${fDateTime(run.paid_at)} by ${run.paid_by_name ?? '—'}`}
          {run.note && ` · ${run.note}`}
        </Typography>
        {can('audit.view') && (
          <Button size="small" color="inherit" sx={{ ml: 1 }} onClick={() => setHistory(true)}>
            History
          </Button>
        )}
      </Card>

      <Card>
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Who</TableCell>
                <TableCell align="right">Hours</TableCell>
                <TableCell align="right">Base</TableCell>
                <TableCell align="right">Hours & overtime</TableCell>
                <TableCell align="right">Commissions</TableCell>
                <TableCell align="right">Bonuses</TableCell>
                <TableCell align="right">Deductions & advances</TableCell>
                <TableCell align="right">Net</TableCell>
                <TableCell align="right">Paid in</TableCell>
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
                      {PAY_TYPE_LABELS[l.pay_type]}
                      {l.base_pay_manual != null && ' · base set by hand'}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    {formatMinutes(Number(l.regular_minutes) + Number(l.overtime_minutes))}
                    {Number(l.overtime_minutes) > 0 && (
                      <Typography
                        variant="caption"
                        sx={{ display: 'block', color: 'warning.main' }}
                      >
                        {formatMinutes(l.overtime_minutes)} overtime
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
                    Nobody to pay: set up pay in Staff › Team › Pay & commission, then recalculate.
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
          title={ACTIONS[confirming].title}
          content={
            <Stack spacing={2}>
              <Typography variant="body2">{ACTIONS[confirming].text}</Typography>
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
              {ACTIONS[confirming].label}
            </Button>
          }
        />
      )}

      <HistoryDialog
        open={history}
        onClose={() => setHistory(false)}
        title={`History · ${run.number}`}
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
      toast.success('Saved');
    },
  });

  const remove = useMutation({
    mutationFn: (adjustmentId) => deletePayAdjustment(adjustmentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toast.success('Removed');
    },
  });

  const changed =
    basePay !== (line.base_pay_manual != null ? String(Number(line.base_pay_manual)) : '') ||
    note !== (line.note ?? '');

  const rows = [
    [
      line.base_pay_manual != null
        ? 'Base pay (set by hand)'
        : line.pay_type === 'salary'
          ? `Salary ${run$(line.salary)} × ${Number(line.month_fraction)} month`
          : 'Base pay',
      line.base_pay,
    ],
    line.pay_type === 'hourly' && [
      `${formatMinutes(line.regular_minutes)} × ${run$(line.hourly_rate)} an hour`,
      line.hours_pay,
    ],
    Number(line.overtime_minutes) > 0 && [
      `Overtime ${formatMinutes(line.overtime_minutes)} × ${run$(line.overtime_rate)}`,
      line.overtime_pay,
    ],
    [`Commissions (${line.commission_lines} entries)`, line.commissions],
    ['Bonuses', line.bonuses],
    // `|| 0`: no "-$0.00"
    ['Deductions', -Number(line.deductions) || 0],
    ['Advances', -Number(line.advances) || 0],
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
                <TableCell sx={{ pl: 0, fontWeight: 700 }}>Net</TableCell>
                <TableCell align="right" sx={{ pr: 0, fontWeight: 700 }}>
                  {run$(line.net)}
                </TableCell>
              </TableRow>
              {(line.amounts ?? []).map((a) => (
                <TableRow key={a.currency}>
                  <TableCell sx={{ pl: 0, color: 'text.secondary' }}>
                    Paid in {a.currency}
                    {Number(a.percent) !== 100 && ` (${Number(a.percent)}%)`}
                    {a.currency !== cur && ` at ${Number(a.rate).toLocaleString()}`}
                  </TableCell>
                  <TableCell align="right" sx={{ pr: 0, color: 'text.secondary' }}>
                    {format(a.amount, a.currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <Box>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography variant="subtitle2">Bonuses, deductions & advances</Typography>
              {editable && (
                <Button
                  size="small"
                  startIcon={<Iconify icon="mingcute:add-line" />}
                  onClick={() => setAdjusting('new')}
                >
                  Add
                </Button>
              )}
            </Stack>
            {line.adjustments.length === 0 && (
              <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>
                None.
              </Typography>
            )}
            {line.adjustments.map((a) => (
              <Stack key={a.id} direction="row" alignItems="center" spacing={1} sx={{ mt: 1 }}>
                <Label variant="soft" color={ADJUSTMENT_KINDS[a.kind].color}>
                  {ADJUSTMENT_KINDS[a.kind].label}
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
                label="Base pay set by hand"
                value={basePay}
                onChange={(e) => setBasePay(e.target.value)}
                helperText={`Blank: calculated (${line.pay_type === 'salary' ? 'salary × share of the month' : 'none'}). E.g. someone who started mid-month.`}
                slotProps={{ htmlInput: { min: 0, step: 'any' } }}
              />
              <TextField
                label="Note on the payslip"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 300 } }}
              />
            </>
          )}
          {!editable && line.note && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Note: {line.note}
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
          Payslip
        </Button>
        <Button onClick={onClose}>Close</Button>
        {editable && (
          <Button
            variant="contained"
            loading={save.isPending}
            disabled={!changed}
            onClick={() => save.mutate()}
          >
            Save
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
