import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import CardActionArea from '@mui/material/CardActionArea';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';
import { reportKeys, getErrorMessage, fetchAvailableReports } from 'src/api';

import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { REPORTS, REPORT_GROUPS } from '../report-defs';

// ----------------------------------------------------------------------

/** Every report the person may run, by group. */
export function ReportsView() {
  const { t } = useTranslate('reports');
  const available = useQuery({ queryKey: reportKeys.available, queryFn: fetchAvailableReports });
  const allowed = new Set(available.data ?? []);

  const groups = REPORT_GROUPS.map((group) => ({
    ...group,
    reports: REPORTS.filter((r) => r.group === group.key && allowed.has(r.key)),
  })).filter((g) => g.reports.length);

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Reports')}
        links={[{ name: t('Dashboard'), href: paths.dashboard.root }, { name: t('Reports') }]}
        sx={{ mb: 3 }}
      />

      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 4, maxWidth: 760 }}>
        {t(
          'Amounts are in the base currency unless a report is about tenders or cash drawers, which keep each currency on its own. Days follow the business time zone. Voided sales are left out; refunds count against the sale they came from unless the report says otherwise.'
        )}
      </Typography>

      {available.error && <Alert severity="error">{getErrorMessage(available.error)}</Alert>}

      {available.isPending && (
        <Stack spacing={2}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="rounded" height={120} />
          ))}
        </Stack>
      )}

      {available.isSuccess && !groups.length && (
        <Alert severity="info">{t('You don’t have access to any report.')}</Alert>
      )}

      <Stack spacing={5}>
        {groups.map((group) => (
          <Box key={group.key}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
              <Iconify icon={group.icon} width={22} sx={{ color: 'primary.main' }} />
              <Typography variant="h6">{t(group.title)}</Typography>
            </Stack>
            <Box
              sx={{
                gap: 2,
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' },
              }}
            >
              {group.reports.map((report) => (
                <Card key={report.key} variant="outlined" sx={{ height: 1 }}>
                  <CardActionArea
                    component={RouterLink}
                    href={paths.dashboard.reports.report(report.key)}
                    sx={{ p: 2.5, height: 1, alignItems: 'flex-start', display: 'block' }}
                  >
                    <Typography variant="subtitle1">{t(report.title)}</Typography>
                    {report.description && (
                      <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
                        {t(report.description)}
                      </Typography>
                    )}
                  </CardActionArea>
                </Card>
              ))}
            </Box>
          </Box>
        ))}
      </Stack>
    </DashboardContent>
  );
}
