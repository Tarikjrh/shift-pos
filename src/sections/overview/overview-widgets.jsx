import { varAlpha } from 'minimal-shared/utils';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import List from '@mui/material/List';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import ListItem from '@mui/material/ListItem';
import { useTheme } from '@mui/material/styles';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import ListItemText from '@mui/material/ListItemText';

import { RouterLink } from 'src/routes/components';

import { fShortenNumber } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Chart, useChart } from 'src/components/chart';

// ----------------------------------------------------------------------

/** A KPI: title, big value, optional % change ("vs yesterday") and an icon. */
export function SummaryWidget({ title, value, change, caption, icon, color = 'primary', sx }) {
  const theme = useTheme();
  return (
    <Card
      sx={[
        { p: 3, display: 'flex', alignItems: 'center', gap: 2 },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" sx={{ color: 'text.secondary' }}>
          {title}
        </Typography>
        <Typography variant="h4" sx={{ my: 1 }} noWrap>
          {value}
        </Typography>
        {change !== undefined && (
          <Stack direction="row" spacing={0.5} alignItems="center" sx={{ typography: 'body2' }}>
            {change === null ? (
              <Box component="span" sx={{ color: 'text.disabled' }}>
                {caption}
              </Box>
            ) : (
              <>
                <Iconify
                  width={18}
                  icon={change < 0 ? 'eva:trending-down-fill' : 'eva:trending-up-fill'}
                  sx={{ color: change < 0 ? 'error.main' : 'success.main' }}
                />
                <Box component="span" sx={{ typography: 'subtitle2' }}>
                  {change > 0 && '+'}
                  {change}%
                </Box>
                <Box component="span" sx={{ color: 'text.secondary' }}>
                  {caption}
                </Box>
              </>
            )}
          </Stack>
        )}
        {change === undefined && caption && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {caption}
          </Typography>
        )}
      </Box>
      {icon && (
        <Box
          sx={{
            width: 56,
            height: 56,
            flexShrink: 0,
            display: 'flex',
            borderRadius: '50%',
            alignItems: 'center',
            justifyContent: 'center',
            color: `${color}.main`,
            bgcolor: varAlpha(theme.vars.palette[color].mainChannel, 0.12),
          }}
        >
          <Iconify icon={icon} width={28} />
        </Box>
      )}
    </Card>
  );
}

/** A bar / area chart card. chart: { categories, data, type }, formatY(v) -> text */
export function ChartWidget({ title, subheader, chart, formatY, action, height = 300 }) {
  const options = useChart({
    xaxis: { categories: chart.categories, labels: { hideOverlappingLabels: true } },
    yaxis: { labels: { formatter: (v) => fShortenNumber(v) } },
    plotOptions: { bar: { columnWidth: '50%', borderRadius: 3 } },
    stroke: { width: chart.type === 'bar' ? 0 : 2.5 },
    fill: chart.type === 'area' ? { type: 'gradient' } : {},
    tooltip: { y: { formatter: (v) => formatY(v) } },
    legend: { show: false },
  });
  return (
    <Card sx={{ height: 1 }}>
      <CardHeader title={title} subheader={subheader} action={action} />
      <Chart
        type={chart.type ?? 'bar'}
        series={[{ name: title, data: chart.data }]}
        options={options}
        sx={{ px: 2, py: 2, height }}
      />
    </Card>
  );
}

/** A card with a list and a "view all" link. */
export function ListWidget({ title, subheader, href, linkLabel, empty, children }) {
  const { t } = useTranslate('reports');
  const hasItems = Array.isArray(children) ? children.some(Boolean) : !!children;
  return (
    <Card sx={{ height: 1, display: 'flex', flexDirection: 'column' }}>
      <CardHeader title={title} subheader={subheader} />
      <List dense sx={{ flexGrow: 1, px: 1 }}>
        {hasItems ? (
          children
        ) : (
          <Typography variant="body2" sx={{ color: 'text.secondary', px: 2, py: 3 }}>
            {empty}
          </Typography>
        )}
      </List>
      {href && (
        <Box sx={{ p: 2, textAlign: 'right' }}>
          <Button
            size="small"
            color="inherit"
            component={RouterLink}
            href={href}
            endIcon={
              <Iconify
                icon="eva:arrow-ios-forward-fill"
                width={18}
                sx={{ '[dir="rtl"] &': { transform: 'scaleX(-1)' } }}
              />
            }
          >
            {linkLabel ?? t('View all')}
          </Button>
        </Box>
      )}
    </Card>
  );
}

export function ListRow({ primary, secondary, value, label, labelColor = 'default' }) {
  return (
    <ListItem
      secondaryAction={
        <Stack alignItems="flex-end">
          {value !== undefined && <Typography variant="subtitle2">{value}</Typography>}
          {label && (
            <Label variant="soft" color={labelColor}>
              {label}
            </Label>
          )}
        </Stack>
      }
      sx={{ pr: 16 }}
    >
      <ListItemText
        primary={primary}
        secondary={secondary}
        slotProps={{ primary: { noWrap: true, typography: 'subtitle2' } }}
      />
    </ListItem>
  );
}
