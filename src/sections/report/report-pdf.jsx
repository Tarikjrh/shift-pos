import { pdf, Font, Page, Text, View, Document, StyleSheet } from '@react-pdf/renderer';

import { CONFIG } from 'src/global-config';

// ----------------------------------------------------------------------
// A report as a PDF table (@react-pdf/renderer), loaded on demand:
//   const { downloadReportPdf } = await import('./report-pdf');
// Cells are formatted by the screen (formatValue) so they match what's shown.
// ----------------------------------------------------------------------

Font.register({
  family: 'Roboto',
  fonts: [
    { src: `${CONFIG.assetsDir}/fonts/Roboto-Regular.ttf` },
    { src: `${CONFIG.assetsDir}/fonts/Roboto-Bold.ttf`, fontWeight: 700 },
  ],
});
Font.registerHyphenationCallback((word) => [word]);

const s = StyleSheet.create({
  page: { fontFamily: 'Roboto', fontSize: 7.5, lineHeight: 1.4, padding: 28, color: '#1C252E' },
  header: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  h1: { fontSize: 14, fontWeight: 700, lineHeight: 1.3 },
  muted: { color: '#637381' },
  head: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderColor: '#1C252E',
    paddingVertical: 3,
    fontWeight: 700,
  },
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderColor: '#E9ECEE', paddingVertical: 3 },
  total: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderColor: '#1C252E',
    paddingVertical: 4,
    fontWeight: 700,
  },
  cell: { paddingHorizontal: 3 },
  footer: {
    position: 'absolute',
    bottom: 16,
    left: 28,
    right: 28,
    fontSize: 6.5,
    color: '#919EAB',
  },
});

const weight = (c) => c.flex ?? (c.type === 'text' ? 1.2 : 1);

function Cells({ columns, values, numeric }) {
  return columns.map((c, i) => (
    <Text
      key={c.key}
      style={[s.cell, { flex: weight(c), textAlign: numeric[i] ? 'right' : 'left' }]}
    >
      {values[i]}
    </Text>
  ));
}

/**
 * columns: [{ key, label, type, flex }], rows: [[text]], totals: [text] | null,
 * numeric: [bool] (right-aligned columns)
 */
export function ReportDocument({
  business,
  title,
  subtitle,
  columns,
  rows,
  totals,
  numeric,
  truncated,
}) {
  const landscape = columns.length > 7;
  return (
    <Document title={title}>
      <Page size="A4" orientation={landscape ? 'landscape' : 'portrait'} style={s.page}>
        <View style={s.header} fixed>
          <View>
            <Text style={s.h1}>{title}</Text>
            <Text style={s.muted}>{subtitle}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontWeight: 700 }}>{business?.legal_name || business?.name}</Text>
            <Text style={s.muted}>
              Printed{' '}
              {new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
            </Text>
          </View>
        </View>

        <View style={s.head} fixed>
          <Cells columns={columns} values={columns.map((c) => c.label)} numeric={numeric} />
        </View>
        {rows.map((values, i) => (
          <View key={i} style={s.row} wrap={false}>
            <Cells columns={columns} values={values} numeric={numeric} />
          </View>
        ))}
        {!rows.length && (
          <Text style={[s.muted, { marginTop: 8 }]}>Nothing for these filters.</Text>
        )}
        {totals && (
          <View style={s.total} wrap={false}>
            <Cells columns={columns} values={totals} numeric={numeric} />
          </View>
        )}
        {truncated && (
          <Text style={[s.muted, { marginTop: 6 }]}>
            Only the first {rows.length} rows are printed; export CSV for all of them.
          </Text>
        )}

        <Text
          style={s.footer}
          fixed
          render={({ pageNumber, totalPages }) => `${title} · page ${pageNumber} of ${totalPages}`}
        />
      </Page>
    </Document>
  );
}

const safe = (text) => String(text ?? '').replace(/[^\w.-]+/g, '-');

export async function downloadReportPdf(props, fileName) {
  const blob = await pdf(<ReportDocument {...props} />).toBlob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safe(fileName)}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
