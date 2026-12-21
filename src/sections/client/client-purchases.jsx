import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Alert from '@mui/material/Alert';
import Table from '@mui/material/Table';
import Tooltip from '@mui/material/Tooltip';
import TableRow from '@mui/material/TableRow';
import Skeleton from '@mui/material/Skeleton';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import IconButton from '@mui/material/IconButton';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDateTime } from 'src/utils/format-time';

import { useCurrencies } from 'src/hooks';
import { posKeys, SALE_STATUSES, getErrorMessage, fetchClientSales } from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { EmptyContent } from 'src/components/empty-content';

import { printSaleCopy } from 'src/sections/sale/sale-print';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

/** A client's sales (the ones the viewer may see: all with sales.view_all, else their own). */
export function ClientPurchases({ clientId }) {
  const router = useRouter();
  const { canAny } = usePermissions();
  const { format } = useCurrencies();
  const canOpen = canAny(['sales.view_all', 'sales.view_own', 'pos.sell']);
  const sales = useQuery({
    queryKey: [...posKeys.all, 'client-sales', clientId],
    queryFn: () => fetchClientSales(clientId),
  });

  if (sales.isPending) return <Skeleton variant="rounded" height={160} />;
  if (sales.error) return <Alert severity="error">{getErrorMessage(sales.error)}</Alert>;
  if (!sales.data.length) {
    return (
      <EmptyContent
        title="No purchases yet"
        description="Sales made at the till with this client attached are listed here."
        sx={{ py: 6 }}
      />
    );
  }

  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Receipt</TableCell>
            <TableCell>Date</TableCell>
            <TableCell align="right">Items</TableCell>
            <TableCell align="right">Total</TableCell>
            <TableCell />
            <TableCell />
          </TableRow>
        </TableHead>
        <TableBody>
          {sales.data.map((s) => (
            <TableRow
              key={s.id}
              hover={canOpen}
              onClick={canOpen ? () => router.push(paths.dashboard.sales.detail(s.id)) : undefined}
              sx={canOpen ? { cursor: 'pointer' } : undefined}
            >
              <TableCell>{s.number}</TableCell>
              <TableCell>{fDateTime(s.completed_at)}</TableCell>
              <TableCell align="right">{Number(s.item_count)}</TableCell>
              <TableCell align="right">{format(s.total, s.currency)}</TableCell>
              <TableCell>
                <Label variant="soft" color={SALE_STATUSES[s.status]?.color ?? 'default'}>
                  {SALE_STATUSES[s.status]?.label ?? s.status}
                </Label>
              </TableCell>
              <TableCell align="right">
                <Tooltip title="Print receipt">
                  <IconButton
                    size="small"
                    aria-label={`Print receipt ${s.number}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      printSaleCopy(s.id).catch((err) => toast.error(getErrorMessage(err)));
                    }}
                  >
                    <Iconify icon="solar:printer-minimalistic-bold" width={18} />
                  </IconButton>
                </Tooltip>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
