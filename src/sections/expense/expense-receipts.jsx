import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';

import { useTranslate } from 'src/locales';
import {
  expenseKeys,
  RECEIPT_TYPES,
  getErrorMessage,
  RECEIPT_MAX_BYTES,
  expenseReceiptUrl,
  setExpenseReceipts,
  uploadExpenseReceipt,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { receiptPath } from './expense-utils';

// ----------------------------------------------------------------------

function ReceiptTile({ receipt, onRemove }) {
  const { t } = useTranslate('expenses');
  const isImage = receipt.type?.startsWith('image/') && receipt.type !== 'image/heic';
  const url = useQuery({
    queryKey: expenseKeys.receiptUrl(receipt.path),
    queryFn: () => expenseReceiptUrl(receipt.path),
    staleTime: 5 * 60_000,
  });

  return (
    <Box sx={{ position: 'relative', width: 104 }}>
      <ButtonBase
        onClick={() => url.data && window.open(url.data, '_blank', 'noopener')}
        disabled={!url.data}
        sx={{
          width: 104,
          height: 104,
          borderRadius: 1.5,
          overflow: 'hidden',
          border: (theme) => `1px solid ${theme.vars.palette.divider}`,
          bgcolor: 'background.neutral',
        }}
      >
        {isImage && url.data ? (
          <Box
            component="img"
            src={url.data}
            alt={receipt.name}
            sx={{ width: 1, height: 1, objectFit: 'cover' }}
          />
        ) : (
          <Iconify
            icon={
              receipt.type === 'application/pdf'
                ? 'solar:file-text-bold'
                : 'solar:gallery-wide-bold'
            }
            width={36}
          />
        )}
      </ButtonBase>
      <Typography
        variant="caption"
        noWrap
        component="div"
        sx={{ mt: 0.5, color: 'text.secondary' }}
      >
        {receipt.name}
      </Typography>
      {onRemove && (
        <Tooltip title={t('Remove')}>
          <IconButton
            size="small"
            onClick={onRemove}
            sx={{
              position: 'absolute',
              top: 4,
              insetInlineEnd: 4,
              bgcolor: 'background.paper',
              boxShadow: 1,
            }}
          >
            <Iconify icon="mingcute:close-line" width={14} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}

/** The receipt pictures / PDFs of an expense; people with expenses.manage add and remove them. */
export function ExpenseReceipts({ expense, canEdit }) {
  const { t } = useTranslate('expenses');
  const queryClient = useQueryClient();
  const input = useRef(null);
  const [receipts, setReceipts] = useState(expense.receipts ?? []);
  const [problem, setProblem] = useState(null);

  const save = useMutation({
    mutationFn: async ({ files = [], keep }) => {
      const added = [];
      for (const file of files) {
         
        const path = await uploadExpenseReceipt(receiptPath(expense.id, file.name), file);
        added.push({ path, name: file.name.slice(0, 160), type: file.type, size: file.size });
      }
      return setExpenseReceipts(expense.id, [...keep, ...added]);
    },
    meta: { silent: true },
    onSuccess: (result) => {
      setReceipts(result.receipts);
      queryClient.invalidateQueries({ queryKey: expenseKeys.all });
    },
    onError: (error) => setProblem(getErrorMessage(error)),
  });

  const onFiles = (list) => {
    setProblem(null);
    const files = Array.from(list ?? []);
    const bad = files.find((f) => !RECEIPT_TYPES.includes(f.type) || f.size > RECEIPT_MAX_BYTES);
    if (bad) {
      setProblem(t('{{name}}: use a picture or a PDF of at most 10 MB.', { name: bad.name }));
      return;
    }
    if (receipts.length + files.length > 10) {
      setProblem(t('At most 10 receipts per expense.'));
      return;
    }
    if (files.length) save.mutate({ files, keep: receipts });
  };

  return (
    <Stack spacing={1.5}>
      {problem && <Alert severity="error">{problem}</Alert>}
      {receipts.length === 0 && !canEdit && (
        <Typography variant="body2" sx={{ color: 'text.disabled' }}>
          {t('No receipts')}
        </Typography>
      )}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
        {receipts.map((r) => (
          <ReceiptTile
            key={r.path}
            receipt={r}
            onRemove={
              canEdit && !save.isPending
                ? () => {
                    save.mutate({ keep: receipts.filter((x) => x.path !== r.path) });
                    toast.info(t('Receipt removed'));
                  }
                : null
            }
          />
        ))}
      </Box>
      {canEdit && receipts.length < 10 && (
        <Box>
          <input
            ref={input}
            hidden
            multiple
            type="file"
            accept={RECEIPT_TYPES.join(',')}
            onChange={(e) => {
              onFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <Button
            size="small"
            variant="outlined"
            loading={save.isPending}
            startIcon={<Iconify icon="solar:camera-add-bold" />}
            onClick={() => input.current?.click()}
          >
            {t('Add receipt')}
          </Button>
        </Box>
      )}
    </Stack>
  );
}
