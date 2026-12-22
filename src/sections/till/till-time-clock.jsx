import { useState, useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';

import { formatMinutes } from 'src/payroll';
import { tillTimeClock, getErrorMessage } from 'src/api';
import { tKey, useTranslate, translateDbMessage } from 'src/locales';

import { PinPad } from 'src/components/pin-pad';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

// translated where shown: t(DONE[action], { name })
const DONE = {
  in: tKey('Clocked in, {{name}}'),
  out: tKey('Clocked out, {{name}}'),
  break_start: tKey('Enjoy your break, {{name}}'),
  break_end: tKey('Welcome back, {{name}}'),
};

const time = (iso, locale) =>
  new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

/**
 * The time clock on the till's lock screen: PIN -> where you stand -> clock in / out, breaks.
 * Nobody signs in: the PIN only says who it is (checked and rate-limited on the server).
 */
export function TillTimeClock({ person, deviceToken, onDone }) {
  const { t, currentLang } = useTranslate('till');
  const locale = currentLang.numberFormat.code;
  const [pin, setPin] = useState('');
  const [status, setStatus] = useState(null); // the server's answer once the PIN is right

  const call = useMutation({
    mutationFn: (action) => tillTimeClock({ token: deviceToken, staffId: person.id, pin, action }),
    meta: { silent: true },
    onSuccess: (result, action) => {
      if (!status && !result.ok) {
        setPin('');
        return;
      }
      setStatus(result);
      if (action && result.ok) setTimeout(onDone, 2500);
    },
    onError: () => setPin(''),
  });

  // forget the PIN if nothing happens for a while
  useEffect(() => {
    if (!status) return undefined;
    const timer = setTimeout(onDone, 45_000);
    return () => clearTimeout(timer);
  }, [status, onDone]);

  const first = person.name.split(' ')[0];
  const refused = call.data && !call.data.ok ? translateDbMessage(call.data.message) : null;

  const avatar = (
    <Avatar
      sx={{ width: 56, height: 56, bgcolor: person.color ?? 'primary.main', color: 'common.white' }}
    >
      {person.name?.[0]?.toUpperCase()}
    </Avatar>
  );

  if (!status) {
    return (
      <Box
        sx={{
          width: 1,
          maxWidth: 320,
          gap: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {avatar}
        <Typography variant="h6">
          {t('Time clock · {{name}}, enter your PIN', { name: first })}
        </Typography>
        {(refused || call.error) && (
          <Alert severity="error" sx={{ width: 1 }}>
            {refused ?? getErrorMessage(call.error)}
          </Alert>
        )}
        <PinPad
          value={pin}
          onChange={setPin}
          onSubmit={() => call.mutate(null)}
          submitLabel={t('Continue')}
          onCancel={onDone}
          loading={call.isPending}
        />
        <Button
          color="inherit"
          onClick={onDone}
          startIcon={
            <Iconify
              icon="eva:arrow-ios-back-fill"
              sx={{ '[dir="rtl"] &': { transform: 'scaleX(-1)' } }}
            />
          }
        >
          {t('Back')}
        </Button>
      </Box>
    );
  }

  const done = status.action && status.ok;
  const entry = status.entry;

  return (
    <Card
      sx={{
        p: 4,
        width: 1,
        maxWidth: 420,
        gap: 2,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
      }}
    >
      {avatar}
      <Typography variant="h5">
        {done ? t(DONE[status.action], { name: first }) : status.staff?.name}
      </Typography>
      {done && <Typography variant="h3">{time(status.at, locale)}</Typography>}

      {!done && (
        <Typography sx={{ color: 'text.secondary' }}>
          {status.status === 'out' && t('You’re clocked out.')}
          {status.status === 'in' &&
            (entry.location_name
              ? t('Clocked in since {{time}} at {{place}}.', {
                  time: time(entry.clock_in, locale),
                  place: entry.location_name,
                })
              : t('Clocked in since {{time}}.', { time: time(entry.clock_in, locale) }))}
          {status.status === 'break' && t('You’re on a break.')}
        </Typography>
      )}
      {Number(status.today_minutes) > 0 && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('Worked today: {{time}}', { time: formatMinutes(status.today_minutes) })}
        </Typography>
      )}
      {status.message && (
        <Alert severity="warning" sx={{ width: 1 }}>
          {translateDbMessage(status.message)}
        </Alert>
      )}
      {call.error && (
        <Alert severity="error" sx={{ width: 1 }}>
          {getErrorMessage(call.error)}
        </Alert>
      )}

      {!done && (
        <Box sx={{ gap: 1.5, width: 1, display: 'flex', flexDirection: 'column', mt: 1 }}>
          {status.status === 'out' && (
            <Button
              size="large"
              variant="contained"
              color="success"
              loading={call.isPending}
              startIcon={<Iconify icon="solar:play-circle-bold" />}
              onClick={() => call.mutate('in')}
            >
              {t('Clock in')}
            </Button>
          )}
          {status.status === 'in' && (
            <>
              <Button
                size="large"
                variant="contained"
                color="error"
                loading={call.isPending}
                startIcon={<Iconify icon="solar:stop-circle-bold" />}
                onClick={() => call.mutate('out')}
              >
                {t('Clock out')}
              </Button>
              <Button
                size="large"
                variant="outlined"
                color="inherit"
                disabled={call.isPending}
                startIcon={<Iconify icon="solar:tea-cup-bold" />}
                onClick={() => call.mutate('break_start')}
              >
                {t('Start a break')}
              </Button>
            </>
          )}
          {status.status === 'break' && (
            <>
              <Button
                size="large"
                variant="contained"
                loading={call.isPending}
                startIcon={<Iconify icon="solar:play-circle-bold" />}
                onClick={() => call.mutate('break_end')}
              >
                {t('End the break')}
              </Button>
              <Button
                size="large"
                variant="outlined"
                color="error"
                disabled={call.isPending}
                startIcon={<Iconify icon="solar:stop-circle-bold" />}
                onClick={() => call.mutate('out')}
              >
                {t('Clock out')}
              </Button>
            </>
          )}
          <Button color="inherit" onClick={onDone}>
            {t('Done')}
          </Button>
        </Box>
      )}
    </Card>
  );
}
