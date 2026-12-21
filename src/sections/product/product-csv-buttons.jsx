import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import List from '@mui/material/List';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import ListItem from '@mui/material/ListItem';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import ListItemText from '@mui/material/ListItemText';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import LinearProgress from '@mui/material/LinearProgress';

import { today } from 'src/utils/format-time';
import { toCsv, parseCsv, csvToObjects, downloadText } from 'src/utils/csv';

import { useTranslate } from 'src/locales';
import {
  brandKeys,
  productKeys,
  categoryKeys,
  exportProducts,
  importProducts,
  getErrorMessage,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { usePermissions } from 'src/auth/hooks';

import { exportColumns, csvToImportPayloads, exportRowsToCsvObjects } from './product-csv';

// ----------------------------------------------------------------------

/** Products go to the database in batches (each one all or nothing) to stay under API time limits. */
const BATCH = 100;

const TEMPLATE_ROWS = [
  {
    type: 'product',
    name: 'T-shirt',
    category: 'Clothes > Tops',
    brand: 'Acme',
    option1_name: 'Size',
    option1_value: 'S',
    sku: 'TS-S',
    barcodes: '6291041500213',
    price: 12,
    cost: 5,
  },
  {
    type: 'product',
    name: 'T-shirt',
    option1_name: 'Size',
    option1_value: 'M',
    sku: 'TS-M',
    price: 12,
    cost: 5,
  },
  { type: 'service', name: 'Haircut', category: 'Services', price: 15 },
];

/** Export (filtered list) and Import buttons for the product list. */
export function ProductCsvButtons({ exportParams }) {
  const { t } = useTranslate('catalog');
  const { can } = usePermissions();
  const [importing, setImporting] = useState(false);
  const canCost = can('products.view_cost');

  const exporter = useMutation({
    mutationFn: () => exportProducts(exportParams),
    onSuccess: (rows) => {
      if (!rows.length) {
        toast.info(t('Nothing to export with these filters'));
        return;
      }
      downloadText(
        `products-${today('YYYY-MM-DD')}.csv`,
        toCsv(exportColumns({ canCost }), exportRowsToCsvObjects(rows))
      );
      toast.success(t('Exported {{count}} rows', { count: rows.length }));
    },
  });

  return (
    <>
      <Button
        color="inherit"
        startIcon={<Iconify icon="solar:export-bold" />}
        loading={exporter.isPending}
        onClick={() => exporter.mutate()}
      >
        {t('Export')}
      </Button>
      {can('products.manage') && (
        <Button
          color="inherit"
          startIcon={<Iconify icon="solar:import-bold" />}
          onClick={() => setImporting(true)}
        >
          {t('Import')}
        </Button>
      )}
      {importing && <ImportDialog canCost={canCost} onClose={() => setImporting(false)} />}
    </>
  );
}

// ----------------------------------------------------------------------

async function runBatches(payloads, dryRun, onProgress) {
  const summary = { created: 0, updated: 0, errors: 0, results: [], saved: !dryRun };
  for (let start = 0; start < payloads.length; start += BATCH) {
    const res = await importProducts(payloads.slice(start, start + BATCH), { dryRun });
    summary.created += res.created;
    summary.updated += res.updated;
    summary.errors += res.errors;
    summary.results.push(...res.results.map((r) => ({ ...r, index: r.index + start })));
    if (!dryRun && !res.saved) {
      summary.saved = false;
      summary.stoppedAt = start;
      break;
    }
    onProgress(Math.min(start + BATCH, payloads.length));
  }
  return summary;
}

function ImportDialog({ canCost, onClose }) {
  const { t } = useTranslate('catalog');
  const queryClient = useQueryClient();
  const input = useRef(null);

  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState(null); // { products, errors }
  const [check, setCheck] = useState(null); // dry-run summary
  const [done, setDone] = useState(null);
  const [progress, setProgress] = useState(0);

  const payloads = parsed?.products.map((p) => p.payload) ?? [];
  const blocking = (parsed?.errors ?? []).filter((e) => !e.warning);

  const dryRun = useMutation({
    mutationFn: (list) => runBatches(list, true, setProgress),
    onSuccess: setCheck,
  });

  const save = useMutation({
    mutationFn: () => runBatches(payloads, false, setProgress),
    onSuccess: (summary) => {
      setDone(summary);
      queryClient.invalidateQueries({ queryKey: productKeys.all });
      queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      queryClient.invalidateQueries({ queryKey: brandKeys.all });
      if (summary.saved)
        toast.success(
          t('Imported: {{created}} new, {{updated}} updated', {
            created: summary.created,
            updated: summary.updated,
          })
        );
    },
  });

  const readFile = async (file) => {
    setFileName(file.name);
    setCheck(null);
    setDone(null);
    setProgress(0);
    try {
      const result = csvToImportPayloads(csvToObjects(parseCsv(await file.text())), { canCost });
      setParsed(result);
      const errorsBlock = result.errors.some((e) => !e.warning);
      if (!errorsBlock && result.products.length)
        dryRun.mutate(result.products.map((p) => p.payload));
    } catch (error) {
      setParsed({ products: [], errors: [{ line: 0, message: getErrorMessage(error) }] });
    }
  };

  const failed = (check?.results ?? []).filter((r) => !r.ok);
  const linesOf = (index) => parsed?.products[index]?.lines ?? [];
  const busy = dryRun.isPending || save.isPending;

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={busy ? undefined : onClose}>
      <DialogTitle>{t('Import products')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
          {t(
            'One row per variant. Rows with the same name are one product; option columns (option1_name / option1_value…) make variants. Existing items are matched by SKU and updated; blank cells leave values unchanged; nothing is deleted. Barcodes are separated by “|”.'
          )}{' '}
          <Box
            component="button"
            type="button"
            onClick={() =>
              downloadText(
                'products-template.csv',
                toCsv(exportColumns({ canCost }), TEMPLATE_ROWS)
              )
            }
            sx={{
              p: 0,
              border: 0,
              bgcolor: 'transparent',
              color: 'primary.main',
              cursor: 'pointer',
              typography: 'body2',
            }}
          >
            {t('Download a template')}
          </Box>
        </Typography>

        <Button
          variant="outlined"
          color="inherit"
          disabled={busy}
          startIcon={<Iconify icon="eva:cloud-upload-fill" />}
          onClick={() => input.current?.click()}
        >
          {fileName ? t('Choose another file') : t('Choose a CSV file')}
        </Button>
        {fileName && (
          <Typography variant="body2" component="span" sx={{ ml: 2 }}>
            {fileName}
          </Typography>
        )}
        <input
          ref={input}
          hidden
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            if (e.target.files?.[0]) readFile(e.target.files[0]);
            e.target.value = '';
          }}
        />

        {busy && (
          <Box sx={{ mt: 3 }}>
            <Typography variant="body2" sx={{ mb: 1 }}>
              {dryRun.isPending
                ? t('Checking {{done}} / {{count}} products…', {
                    done: progress,
                    count: payloads.length,
                  })
                : t('Importing {{done}} / {{count}} products…', {
                    done: progress,
                    count: payloads.length,
                  })}
            </Typography>
            <LinearProgress
              variant="determinate"
              value={payloads.length ? (progress / payloads.length) * 100 : 0}
            />
          </Box>
        )}

        {(dryRun.error || save.error) && (
          <Alert severity="error" sx={{ mt: 3 }}>
            {getErrorMessage(dryRun.error ?? save.error)}
          </Alert>
        )}

        {parsed?.errors.length > 0 && (
          <Alert severity={blocking.length ? 'error' : 'warning'} sx={{ mt: 3 }}>
            {blocking.length ? t('Fix these rows and choose the file again:') : t('Note:')}
            <List dense disablePadding>
              {parsed.errors.slice(0, 50).map((e, i) => (
                <ListItem key={i} disableGutters disablePadding>
                  <ListItemText
                    primary={
                      e.line > 1
                        ? t('Line {{line}}: {{message}}', { line: e.line, message: e.message })
                        : e.message
                    }
                  />
                </ListItem>
              ))}
            </List>
            {parsed.errors.length > 50 &&
              t('…and {{count}} more', { count: parsed.errors.length - 50 })}
          </Alert>
        )}

        {parsed && !parsed.products.length && !parsed.errors.length && (
          <Alert severity="warning" sx={{ mt: 3 }}>
            {t('The file has no rows.')}
          </Alert>
        )}

        {check && !done && (
          <Alert severity={failed.length ? 'error' : 'success'} sx={{ mt: 3 }}>
            {failed.length ? (
              <>
                {t(
                  '{{count}} products can’t be imported, so nothing will be saved until they’re fixed:',
                  { count: failed.length }
                )}
                <List dense disablePadding>
                  {failed.slice(0, 50).map((r) => (
                    <ListItem key={r.index} disableGutters disablePadding>
                      <ListItemText
                        primary={
                          payloads[r.index]?.name
                            ? t('Line {{lines}} ({{name}}): {{error}}', {
                                lines: linesOf(r.index).join(', '),
                                name: payloads[r.index].name,
                                error: r.error,
                              })
                            : t('Line {{lines}}: {{error}}', {
                                lines: linesOf(r.index).join(', '),
                                error: r.error,
                              })
                        }
                      />
                    </ListItem>
                  ))}
                </List>
              </>
            ) : (
              t(
                'Ready to import {{count}} products ({{created}} new, {{updated}} updated). Nothing has been saved yet.',
                {
                  created: check.created,
                  updated: check.updated,
                  count: check.created + check.updated,
                }
              )
            )}
          </Alert>
        )}

        {done && (
          <Alert severity={done.saved ? 'success' : 'error'} sx={{ mt: 3 }}>
            {done.saved
              ? t('Imported {{count}} products ({{created}} new, {{updated}} updated).', {
                  created: done.created,
                  updated: done.updated,
                  count: done.created + done.updated,
                })
              : t(
                  'The import stopped at product {{number}}: the products before it were saved, the rest were not. Fix the errors and import the file again (saved rows are matched by SKU).',
                  { number: done.stoppedAt + 1 }
                )}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {done ? t('Close') : t('Cancel')}
        </Button>
        {!done && (
          <Button
            variant="contained"
            disabled={!check || failed.length > 0 || blocking.length > 0}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {t('Import')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
