import { useState, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { getTillDevice } from 'src/tenant';
import { useTranslate } from 'src/locales';
import { pinLogin, registerKeys, fetchTillInfo, getErrorMessage } from 'src/api';

import { Logo } from 'src/components/logo';
import { PinPad } from 'src/components/pin-pad';
import { Iconify } from 'src/components/iconify';

import { useAuthContext } from 'src/auth/hooks';

import { TillTimeClock } from '../till-time-clock';

// ----------------------------------------------------------------------

export function TillLockView() {
  const { t } = useTranslate('till');
  const device = getTillDevice();

  const info = useQuery({
    queryKey: registerKeys.till(device?.token),
    queryFn: () => fetchTillInfo(device.token),
    enabled: !!device,
    refetchInterval: 60 * 1000,
  });

  const [selected, setSelected] = useState(null);
  // 'signin': start working at the till; 'clock': clock in / out, breaks (no sign-in)
  const [mode, setMode] = useState('signin');
  const backToStart = useCallback(() => {
    setSelected(null);
    setMode('signin');
  }, []);

  if (!device) {
    return (
      <Shell>
        <Typography variant="h4">{t('This device isn’t a till')}</Typography>
        <Typography sx={{ color: 'text.secondary', maxWidth: 420, textAlign: 'center' }}>
          {t(
            'A manager can register it in Settings → Tills. Then staff sign in here with their PIN.'
          )}
        </Typography>
        <Button component={RouterLink} href={paths.auth.signIn} variant="outlined">
          {t('Sign in with email')}
        </Button>
      </Shell>
    );
  }

  if (info.isPending) {
    return (
      <Shell>
        <CircularProgress />
      </Shell>
    );
  }

  if (info.error) {
    return (
      <Shell>
        <Alert severity="error" sx={{ maxWidth: 480 }}>
          {getErrorMessage(info.error)}
        </Alert>
        <Button component={RouterLink} href={paths.auth.signIn} variant="outlined">
          {t('Sign in with email')}
        </Button>
      </Shell>
    );
  }

  const { staff, location, register, business } = info.data;

  return (
    <Shell>
      <Box sx={{ textAlign: 'center' }}>
        <Typography variant="h4">{business?.name}</Typography>
        <Typography sx={{ color: 'text.secondary' }}>
          {location.name} · {register.name}
        </Typography>
        <Clock />
      </Box>

      {selected && mode === 'clock' && (
        <TillTimeClock person={selected} deviceToken={device.token} onDone={backToStart} />
      )}
      {selected && mode === 'signin' && (
        <PinLogin person={selected} deviceToken={device.token} onBack={() => setSelected(null)} />
      )}
      {!selected && (
        <>
          <Typography variant="h6">
            {mode === 'clock' ? t('Time clock: who are you?') : t('Who’s working?')}
          </Typography>
          {staff.length === 0 ? (
            <Typography sx={{ color: 'text.secondary', maxWidth: 420, textAlign: 'center' }}>
              {t(
                'Nobody can sign in here yet. Staff need a login and a PIN, and must work at this location (Staff page).'
              )}
            </Typography>
          ) : (
            <Box
              sx={{
                gap: 2,
                width: 1,
                maxWidth: 720,
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
              }}
            >
              {staff.map((person) => (
                <Card key={person.id}>
                  <ButtonBase
                    onClick={() => setSelected(person)}
                    sx={{ p: 2.5, width: 1, gap: 1, flexDirection: 'column' }}
                  >
                    <Avatar
                      sx={{
                        width: 64,
                        height: 64,
                        fontSize: 28,
                        bgcolor: person.color ?? 'primary.main',
                        color: 'common.white',
                      }}
                    >
                      {person.name?.[0]?.toUpperCase()}
                    </Avatar>
                    <Typography variant="subtitle1" noWrap sx={{ maxWidth: 1 }}>
                      {person.name}
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {person.role}
                    </Typography>
                  </ButtonBase>
                </Card>
              ))}
            </Box>
          )}
          {staff.length > 0 &&
            (mode === 'clock' ? (
              <Button color="inherit" onClick={backToStart}>
                {t('Cancel')}
              </Button>
            ) : (
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<Iconify icon="solar:clock-circle-bold" />}
                onClick={() => setMode('clock')}
              >
                {t('Clock in / out')}
              </Button>
            ))}
          {mode === 'signin' && (
            <Button component={RouterLink} href={paths.auth.signIn} size="small" color="inherit">
              {t('Sign in with email instead')}
            </Button>
          )}
        </>
      )}
    </Shell>
  );
}

// ----------------------------------------------------------------------

function PinLogin({ person, deviceToken, onBack }) {
  const { t } = useTranslate('till');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { checkUserSession } = useAuthContext();

  const [pin, setPin] = useState('');

  const login = useMutation({
    mutationFn: (value) => pinLogin({ deviceToken, staffId: person.id, pin: value }),
    meta: { silent: true },
    onSuccess: async () => {
      queryClient.clear();
      await checkUserSession?.();
      // the sale screen sends people who can't sell on to the back office
      router.replace(paths.pos);
    },
    onError: () => setPin(''),
  });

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
      <Avatar
        sx={{
          width: 56,
          height: 56,
          bgcolor: person.color ?? 'primary.main',
          color: 'common.white',
        }}
      >
        {person.name?.[0]?.toUpperCase()}
      </Avatar>
      <Typography variant="h6">
        {t('Hi {{name}}, enter your PIN', { name: person.name.split(' ')[0] })}
      </Typography>

      {login.error && (
        <Alert severity="error" sx={{ width: 1 }}>
          {getErrorMessage(login.error)}
        </Alert>
      )}

      <PinPad
        value={pin}
        onChange={setPin}
        onSubmit={() => login.mutate(pin)}
        onCancel={onBack}
        loading={login.isPending}
      />

      <Button
        color="inherit"
        onClick={onBack}
        startIcon={
          <Iconify
            icon="eva:arrow-ios-back-fill"
            sx={{ '[dir="rtl"] &': { transform: 'scaleX(-1)' } }}
          />
        }
      >
        {t('Not {{name}}?', { name: person.name.split(' ')[0] })}
      </Button>
    </Box>
  );
}

// ----------------------------------------------------------------------

function Clock() {
  const { currentLang } = useTranslate('till');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15 * 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Typography variant="h2" sx={{ mt: 1 }}>
      {now.toLocaleTimeString(currentLang.numberFormat.code, {
        hour: '2-digit',
        minute: '2-digit',
      })}
    </Typography>
  );
}

function Shell({ children }) {
  return (
    <Container
      sx={{
        py: 5,
        gap: 3,
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      <Logo sx={{ width: 48, height: 48 }} />
      {children}
    </Container>
  );
}
