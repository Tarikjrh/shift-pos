import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Card from '@mui/material/Card';
import Link from '@mui/material/Link';
import Tabs from '@mui/material/Tabs';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Tooltip from '@mui/material/Tooltip';
import Skeleton from '@mui/material/Skeleton';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDate, fDateTime } from 'src/utils/format-time';
import { phoneHref, formatPhone } from 'src/utils/phone';

import { useCurrencies } from 'src/hooks';
import { tKey, useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';
import {
  clientKeys,
  fetchClient,
  deleteClient,
  restoreClient,
  getErrorMessage,
  CLIENT_LANGUAGES,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { RecordHistory } from 'src/components/record-history';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { usePermissions } from 'src/auth/hooks';

import { ClientNotes } from '../client-notes';
import { ClientPurchases } from '../client-purchases';
import { ClientFormDialog } from '../client-form-dialog';
import { useClientTags, ClientTagLabels } from '../client-tags';
import { formatBirthday, CONSENT_CHANNELS } from '../client-utils';

// ----------------------------------------------------------------------

const TABS = [
  { value: 'notes', label: tKey('Notes') },
  { value: 'purchases', label: tKey('Purchases') },
  { value: 'history', label: tKey('History') },
];

const HISTORY_FIELD_LABELS = {
  tag_ids: tKey('Tags'),
  sms_consent: tKey('SMS consent'),
  whatsapp_consent: tKey('WhatsApp consent'),
  email_consent: tKey('Email consent'),
  birth_day: tKey('Birthday (day)'),
  birth_month: tKey('Birthday (month)'),
  birth_year: tKey('Birth year'),
  notes: tKey('Important notes'),
  is_pinned: tKey('Pinned'),
  body: tKey('Note'),
};

const HISTORY_HIDDEN = [
  'full_name',
  'search',
  'client_id',
  'staff_id',
  'sms_consent_at',
  'sms_consent_by',
  'whatsapp_consent_at',
  'whatsapp_consent_by',
  'email_consent_at',
  'email_consent_by',
  'total_spent',
  'total_refunded',
  'visit_count',
  'avg_ticket',
  'first_visit_at',
  'last_visit_at',
];

function Stat({ label, value, caption }) {
  return (
    <Card sx={{ p: 2.5 }}>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant="h5" sx={{ mt: 0.5 }}>
        {value}
      </Typography>
      {caption && (
        <Typography variant="caption" sx={{ color: 'text.disabled' }}>
          {caption}
        </Typography>
      )}
    </Card>
  );
}

function Row({ icon, label, children }) {
  return (
    <Box sx={{ gap: 1.5, display: 'flex', alignItems: 'flex-start' }}>
      <Iconify icon={icon} width={20} sx={{ mt: 0.25, flexShrink: 0, color: 'text.disabled' }} />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
          {label}
        </Typography>
        <Typography variant="body2" component="div" sx={{ wordBreak: 'break-word' }}>
          {children}
        </Typography>
      </Box>
    </Box>
  );
}

export function ClientDetailView({ id }) {
  const { t } = useTranslate('clients');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format, base } = useCurrencies();
  const { tags, byId: tagsById } = useClientTags();
  const [searchParams, setSearchParams] = useSearchParams();

  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const tab = TABS.some((item) => item.value === searchParams.get('tab'))
    ? searchParams.get('tab')
    : 'notes';

  const client = useQuery({ queryKey: clientKeys.detail(id), queryFn: () => fetchClient(id) });

  const refresh = () => queryClient.invalidateQueries({ queryKey: clientKeys.all });

  const remove = useMutation({
    mutationFn: () => deleteClient(id),
    onSuccess: () => {
      refresh();
      toast.success(t('{{name}} deleted', { name: client.data.full_name }));
      router.push(paths.dashboard.clients.root);
    },
  });
  const restore = useMutation({
    mutationFn: () => restoreClient(id),
    onSuccess: () => {
      refresh();
      toast.success(t('{{name}} restored', { name: client.data.full_name }));
    },
  });

  if (client.isPending) {
    return (
      <DashboardContent>
        <Skeleton height={320} />
      </DashboardContent>
    );
  }
  if (!client.data) {
    return (
      <DashboardContent>
        <Alert severity={client.error ? 'error' : 'warning'}>
          {client.error ? getErrorMessage(client.error) : t('This client doesn’t exist.')}
        </Alert>
      </DashboardContent>
    );
  }

  const c = client.data;
  const deleted = !!c.deleted_at;
  const money = (value) => format(value, base?.code);
  const birthday = formatBirthday(c);
  const historyFieldLabels = Object.fromEntries(
    Object.entries(HISTORY_FIELD_LABELS).map(([field, label]) => [field, t(label)])
  );
  const languageNames = Object.fromEntries(
    Object.entries(CLIENT_LANGUAGES).map(([code, name]) => [code, t(name)])
  );

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={c.full_name}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Clients'), href: paths.dashboard.clients.root },
          { name: c.full_name },
        ]}
        action={
          <Box sx={{ gap: 1, display: 'flex' }}>
            {can('clients.delete') && !deleted && (
              <Button
                color="error"
                variant="outlined"
                startIcon={<Iconify icon="solar:trash-bin-trash-bold" />}
                onClick={() => setDeleting(true)}
              >
                {t('Delete')}
              </Button>
            )}
            {can('clients.manage') && !deleted && (
              <Button
                variant="contained"
                startIcon={<Iconify icon="solar:pen-bold" />}
                onClick={() => setEditing(true)}
              >
                {t('Edit')}
              </Button>
            )}
          </Box>
        }
        sx={{ mb: 3 }}
      />

      {deleted && (
        <Alert
          severity="error"
          sx={{ mb: 3 }}
          action={
            can('clients.delete') && (
              <Button
                color="inherit"
                size="small"
                loading={restore.isPending}
                onClick={() => restore.mutate()}
              >
                {t('Restore')}
              </Button>
            )
          }
        >
          {t('This client was deleted on {{date}}.', { date: fDate(c.deleted_at) })}
        </Alert>
      )}

      {c.notes && (
        <Alert
          severity="warning"
          icon={<Iconify icon="solar:danger-triangle-bold" />}
          sx={{ mb: 3 }}
        >
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
            {c.notes}
          </Typography>
        </Alert>
      )}

      <Box
        sx={{
          mb: 3,
          gap: 2,
          display: 'grid',
          gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' },
        }}
      >
        <Stat
          label={t('Total spent')}
          value={money(c.total_spent)}
          caption={
            Number(c.total_refunded) > 0
              ? t('{{amount}} refunded', { amount: money(c.total_refunded) })
              : t('Net of refunds')
          }
        />
        <Stat
          label={t('Visits')}
          value={c.visit_count}
          caption={
            c.first_visit_at
              ? t('Since {{date}}', { date: fDate(c.first_visit_at) })
              : t('No visits yet')
          }
        />
        <Stat
          label={t('Average ticket')}
          value={c.avg_ticket === null ? '—' : money(c.avg_ticket)}
        />
        <Stat
          label={t('Last visit')}
          value={c.last_visit_at ? fDate(c.last_visit_at) : t('Never')}
          caption={c.last_visit_at ? fDateTime(c.last_visit_at, 'h:mm a') : undefined}
        />
      </Box>

      <Box
        sx={{
          gap: 3,
          display: 'grid',
          alignItems: 'start',
          gridTemplateColumns: { xs: '1fr', md: '320px 1fr' },
        }}
      >
        <Card>
          <CardHeader title={t('Details')} />
          <Stack spacing={2} sx={{ p: 3 }}>
            <Row icon="solar:phone-bold" label={t('Phone')}>
              {c.phone ? (
                <Link href={phoneHref(c.phone)} color="inherit">
                  {formatPhone(c.phone)}
                </Link>
              ) : (
                '—'
              )}
            </Row>
            <Row icon="solar:letter-bold" label={t('Email')}>
              {c.email ? (
                <Link href={`mailto:${c.email}`} color="inherit">
                  {c.email}
                </Link>
              ) : (
                '—'
              )}
            </Row>
            <Row icon="solar:calendar-date-bold" label={t('Birthday')}>
              {birthday || '—'}
            </Row>
            <Row icon="solar:chat-round-dots-bold" label={t('Language')}>
              {CLIENT_LANGUAGES[c.language]
                ? t(CLIENT_LANGUAGES[c.language])
                : t('Business default')}
            </Row>
            <Row icon="solar:tag-horizontal-bold-duotone" label={t('Tags')}>
              <ClientTagLabels tagIds={c.tag_ids} byId={tagsById} sx={{ mt: 0.5 }} />
              {!c.tag_ids?.some((tagId) => tagsById[tagId] && !tagsById[tagId].deleted_at) && '—'}
            </Row>
            <Row icon="solar:clock-circle-bold" label={t('Client since')}>
              {fDate(c.created_at)}
            </Row>

            <Divider sx={{ borderStyle: 'dashed' }} />

            <Typography variant="subtitle2">{t('Marketing messages')}</Typography>
            {CONSENT_CHANNELS.map((ch) => {
              const agreed = c[`${ch.key}_consent`];
              const at = c[`${ch.key}_consent_at`];
              return (
                <Box key={ch.key} sx={{ gap: 1.5, display: 'flex', alignItems: 'center' }}>
                  <Iconify
                    icon={ch.icon}
                    width={20}
                    sx={{ color: agreed ? 'success.main' : 'text.disabled' }}
                  />
                  <Typography variant="body2" sx={{ flex: 1 }}>
                    {t(ch.label)}
                  </Typography>
                  <Tooltip
                    title={
                      at ? t('Changed {{date}} (see History for who)', { date: fDateTime(at) }) : ''
                    }
                  >
                    <Label variant="soft" color={agreed ? 'success' : 'default'}>
                      {agreed ? t('Agreed') : t('Not agreed')}
                    </Label>
                  </Tooltip>
                </Box>
              );
            })}
          </Stack>
        </Card>

        <Card>
          <Tabs
            value={tab}
            onChange={(_e, value) =>
              setSearchParams(value === 'notes' ? {} : { tab: value }, { replace: true })
            }
            sx={{ px: 3, boxShadow: (theme) => `inset 0 -2px 0 0 ${theme.vars.palette.divider}` }}
          >
            {TABS.map((item) => (
              <Tab key={item.value} value={item.value} label={t(item.label)} />
            ))}
          </Tabs>
          <Box sx={{ p: 3 }}>
            {tab === 'notes' && <ClientNotes clientId={id} readOnly={deleted} />}
            {tab === 'purchases' && <ClientPurchases clientId={id} />}
            {tab === 'history' && (
              <RecordHistory
                table="clients"
                id={id}
                related={[{ table: 'client_notes', column: 'client_id', values: [id] }]}
                recordLabels={{ client_notes: () => t('Note') }}
                fieldLabels={historyFieldLabels}
                hiddenFields={HISTORY_HIDDEN}
                lookups={{
                  tag_ids: Object.fromEntries(tags.map((tag) => [tag.id, tag.name])),
                  language: languageNames,
                }}
              />
            )}
          </Box>
        </Card>
      </Box>

      {editing && <ClientFormDialog client={c} onClose={() => setEditing(false)} />}

      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t('Delete {{name}}?', { name: c.full_name })}
        content={t(
          'Their past sales stay. They can be restored from the client list’s Deleted filter; their phone number is free for another client meanwhile.'
        )}
        action={
          <Button
            variant="contained"
            color="error"
            loading={remove.isPending}
            onClick={() => remove.mutate()}
          >
            {t('Delete')}
          </Button>
        }
      />
    </DashboardContent>
  );
}
