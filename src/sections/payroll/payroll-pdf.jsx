import { pdf, Font, Page, Text, View, Document, StyleSheet } from '@react-pdf/renderer';

import { formatMoney } from 'src/money';
import { CONFIG } from 'src/global-config';
import { formatMinutes } from 'src/payroll';
import { ADJUSTMENT_KINDS, COMMISSION_KINDS } from 'src/api';

import { formatPeriod } from './payroll-utils';

// ----------------------------------------------------------------------
// Payslips and commission statements as PDF (@react-pdf/renderer). This module is
// imported on demand: `const { downloadPayslips } = await import('./payroll-pdf')`.
// ----------------------------------------------------------------------

Font.register({
  family: 'Roboto',
  fonts: [
    { src: `${CONFIG.assetsDir}/fonts/Roboto-Regular.ttf` },
    { src: `${CONFIG.assetsDir}/fonts/Roboto-Bold.ttf`, fontWeight: 700 },
  ],
});
// keep words whole (react-pdf hyphenates by default)
Font.registerHyphenationCallback((word) => [word]);

const s = StyleSheet.create({
  page: { fontFamily: 'Roboto', fontSize: 9, lineHeight: 1.5, padding: 36, color: '#1C252E' },
  header: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18 },
  h1: { fontSize: 16, fontWeight: 700, lineHeight: 1.3, marginBottom: 4 },
  h2: { fontSize: 11, fontWeight: 700, marginTop: 14, marginBottom: 4 },
  muted: { color: '#637381' },
  right: { textAlign: 'right' },
  bold: { fontWeight: 700 },
  row: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderColor: '#E9ECEE',
    paddingVertical: 4,
  },
  total: { flexDirection: 'row', paddingVertical: 6, borderTopWidth: 1.5, borderColor: '#1C252E' },
  footer: { position: 'absolute', bottom: 24, left: 36, right: 36, fontSize: 7, color: '#919EAB' },
});

const money = (currencies) => (amount, code) => {
  const c = currencies?.find((x) => x.code === code) ?? { code: code ?? 'USD', decimals: 2 };
  return formatMoney(Number(amount) || 0, { ...c, decimals: Number(c.decimals) });
};

const day = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

function Row({ label, value, bold, muted }) {
  return (
    <View style={s.row}>
      <Text style={[{ flex: 1 }, bold && s.bold, muted && s.muted]}>{label}</Text>
      <Text style={[s.right, bold && s.bold, muted && s.muted]}>{value}</Text>
    </View>
  );
}

// Payslips --------------------------------------------------------------

function Payslip({ detail, line }) {
  const { run, business } = detail;
  const fmt = money(detail.currencies);
  const cur = run.currency;
  const hours = Number(line.regular_minutes) + Number(line.overtime_minutes);
  const byKind = (kind) => (line.adjustments ?? []).filter((a) => a.kind === kind);

  return (
    <Page size="A4" style={s.page}>
      <View style={s.header}>
        <View>
          <Text style={s.h1}>{business?.legal_name || business?.name}</Text>
          {business?.address && <Text style={s.muted}>{business.address}</Text>}
          {business?.phone && <Text style={s.muted}>{business.phone}</Text>}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={s.h1}>Payslip</Text>
          <Text>{formatPeriod(run.period_start, run.period_end)}</Text>
          <Text style={s.muted}>
            {run.number} · {run.status === 'paid' ? `Paid ${day(run.paid_at)}` : run.status}
          </Text>
        </View>
      </View>

      <Text style={s.h2}>{line.staff_name}</Text>
      <Text style={s.muted}>
        {{ salary: 'Monthly salary', hourly: 'Hourly', none: 'Commission only' }[line.pay_type]}
        {line.pay_type === 'salary' && ` · ${fmt(line.salary, cur)} a month`}
        {line.pay_type === 'hourly' && ` · ${fmt(line.hourly_rate, cur)} an hour`}
        {hours > 0 &&
          ` · ${formatMinutes(line.regular_minutes)} regular, ${formatMinutes(line.overtime_minutes)} overtime`}
      </Text>

      <Text style={s.h2}>Earnings</Text>
      {Number(line.base_pay) !== 0 && (
        <Row
          label={
            line.base_pay_manual != null
              ? 'Base pay (set by hand)'
              : `Base pay${Number(line.month_fraction) !== 1 ? ` (${Number(line.month_fraction)} of a month)` : ''}`
          }
          value={fmt(line.base_pay, cur)}
        />
      )}
      {Number(line.hours_pay) !== 0 && (
        <Row
          label={`Hours: ${formatMinutes(line.regular_minutes)} × ${fmt(line.hourly_rate, cur)}`}
          value={fmt(line.hours_pay, cur)}
        />
      )}
      {Number(line.overtime_pay) !== 0 && (
        <Row
          label={`Overtime: ${formatMinutes(line.overtime_minutes)} × ${fmt(line.overtime_rate, cur)}`}
          value={fmt(line.overtime_pay, cur)}
        />
      )}
      {Number(line.commissions) !== 0 && (
        <Row label="Commissions" value={fmt(line.commissions, cur)} />
      )}
      {byKind('bonus').map((a) => (
        <Row
          key={a.id}
          label={`Bonus${a.note ? `: ${a.note}` : ''}`}
          value={fmt(a.amount_base, cur)}
        />
      ))}
      <Row label="Gross pay" value={fmt(line.gross, cur)} bold />

      {(byKind('deduction').length > 0 || byKind('advance').length > 0) && (
        <>
          <Text style={s.h2}>Deductions</Text>
          {[...byKind('deduction'), ...byKind('advance')].map((a) => (
            <Row
              key={a.id}
              label={`${ADJUSTMENT_KINDS[a.kind].label}${a.note ? `: ${a.note}` : ''} (${day(a.effective_on)})${a.currency !== cur ? ` · ${fmt(a.amount, a.currency)}` : ''}`}
              value={`−${fmt(a.amount_base, cur)}`}
            />
          ))}
        </>
      )}

      <View style={[s.total, { marginTop: 12 }]}>
        <Text style={[{ flex: 1 }, s.h2, { marginTop: 0 }]}>Net pay</Text>
        <Text style={[s.h2, { marginTop: 0 }]}>{fmt(line.net, cur)}</Text>
      </View>

      {(line.amounts ?? []).length > 0 && (
        <>
          <Text style={s.h2}>Paid in</Text>
          {line.amounts.map((a) => (
            <Row
              key={a.currency}
              label={`${a.currency}${Number(a.percent) !== 100 ? ` (${Number(a.percent)}%)` : ''}${a.currency !== cur ? ` at ${Number(a.rate).toLocaleString('en-US')}` : ''}`}
              value={fmt(a.amount, a.currency)}
            />
          ))}
        </>
      )}

      {line.note && <Text style={[s.muted, { marginTop: 12 }]}>Note: {line.note}</Text>}

      <Text style={s.footer} fixed>
        {business?.name} · {run.number} · {line.staff_name} · Amounts in {cur} unless shown
      </Text>
    </Page>
  );
}

export function PayslipsDocument({ detail, lines }) {
  return (
    <Document title={`Payslips ${detail.run.number}`}>
      {(lines ?? detail.lines).map((line) => (
        <Payslip key={line.id} detail={detail} line={line} />
      ))}
    </Document>
  );
}

// Commission statement ----------------------------------------------------

export function CommissionStatementDocument({ business, staffName, period, entries, currencies }) {
  const fmt = money(currencies);
  const cur = entries[0]?.currency ?? 'USD';
  const sum = (filter) => entries.filter(filter).reduce((total, e) => total + Number(e.amount), 0);
  const earned = sum((e) => Number(e.amount) > 0);
  const reversed = sum((e) => Number(e.amount) < 0);

  return (
    <Document title={`Commission statement ${staffName}`}>
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View>
            <Text style={s.h1}>{business?.name}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.h1}>Commission statement</Text>
            <Text>{staffName}</Text>
            <Text style={s.muted}>{period}</Text>
          </View>
        </View>

        <View style={[s.row, s.bold]} fixed>
          <Text style={{ width: 62 }}>Date</Text>
          <Text style={{ width: 80 }}>Receipt</Text>
          <Text style={{ flex: 1 }}>Item</Text>
          <Text style={{ width: 70 }}>What</Text>
          <Text style={[{ width: 60 }, s.right]}>Sold</Text>
          <Text style={[{ width: 50 }, s.right]}>Rate</Text>
          <Text style={[{ width: 60 }, s.right]}>Commission</Text>
        </View>
        {entries.map((e) => (
          <View key={e.id} style={s.row} wrap={false}>
            <Text style={{ width: 62 }}>{day(e.earned_at)}</Text>
            <Text style={{ width: 80 }}>{e.refund_number ?? e.sale_number}</Text>
            <Text style={{ flex: 1 }}>
              {Number(e.quantity)} × {e.item_name}
            </Text>
            <Text style={{ width: 70 }}>{COMMISSION_KINDS[e.kind] ?? e.kind}</Text>
            <Text style={[{ width: 60 }, s.right]}>{fmt(e.base_amount, e.currency)}</Text>
            <Text style={[{ width: 50 }, s.right]}>
              {e.rate_type === 'percent'
                ? `${Number(e.rate)}%`
                : e.rate_type === 'fixed'
                  ? fmt(e.rate, e.currency)
                  : ''}
            </Text>
            <Text style={[{ width: 60 }, s.right]}>{fmt(e.amount, e.currency)}</Text>
          </View>
        ))}
        {entries.length === 0 && <Text style={[s.muted, { marginTop: 8 }]}>No commission.</Text>}

        <View style={{ marginTop: 12, marginLeft: 'auto', width: 220 }}>
          <Row label="Earned" value={fmt(earned, cur)} />
          <Row label="Refunds, voids, changes" value={fmt(reversed, cur)} />
          <Row label="Net" value={fmt(earned + reversed, cur)} bold />
        </View>

        <Text style={s.footer} fixed>
          {business?.name} · {staffName} · {period} · Amounts before tax, in {cur}
        </Text>
      </Page>
    </Document>
  );
}

// Download ------------------------------------------------------------------

async function downloadDocument(element, filename) {
  const blob = await pdf(element).toBlob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const safe = (text) => String(text ?? '').replace(/[^\w.-]+/g, '-');

export function downloadPayslips(detail, lines) {
  const name =
    lines?.length === 1
      ? `payslip-${safe(detail.run.number)}-${safe(lines[0].staff_name)}.pdf`
      : `payslips-${safe(detail.run.number)}.pdf`;
  return downloadDocument(<PayslipsDocument detail={detail} lines={lines} />, name);
}

export function downloadCommissionStatement({ business, staffName, period, entries, currencies }) {
  return downloadDocument(
    <CommissionStatementDocument
      business={business}
      staffName={staffName}
      period={period}
      entries={entries}
      currencies={currencies}
    />,
    `commissions-${safe(staffName)}-${safe(period)}.pdf`
  );
}
