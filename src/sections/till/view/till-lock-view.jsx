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
import { pinLogin, registerKeys, fetchTillInfo, getErrorMessage } from 'src/api';

import { Logo } from 'src/components/logo';
import { Iconify } from 'src/components/iconify';

import { useAuthContext } from 'src/auth/hooks';

// ----------------------------------------------------------------------

export function TillLockView() {
  const device = getTillDevice();

  const info = useQuery({
    queryKey: registerKeys.till(device?.token),
    queryFn: () => fetchTillInfo(device.token),
    enabled: !!device,
    refetchInterval: 60 * 1000,
  });

  const [selected, setSelected] = useState(null);

  if (!device) {
    return (
      <Shell>
        <Typography variant="h4">This device isn’t a till</Typography>
        <Typography sx={{ color: 'text.secondary', maxWidth: 420, textAlign: 'center' }}>
          A manager can register it in Settings → Tills. Then staff sign in here with their PIN.
        </Typography>
        <Button component={RouterLink} href={paths.auth.signIn} variant="outlined">
          Sign in with email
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
          Sign in with email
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

      {selected ? (
        <PinPad person={selected} deviceToken={device.token} onBack={() => setSelected(null)} />
      ) : (
        <>
          <Typography variant="h6">Who’s working?</Typography>
          {staff.length === 0 ? (
            <Typography sx={{ color: 'text.secondary', maxWidth: 420, textAlign: 'center' }}>
              Nobody can sign in here yet. Staff need a login and a PIN, and must work at this
              location (Staff page).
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
          <Button component={RouterLink} href={paths.auth.signIn} size="small" color="inherit">
            Sign in with email instead
          </Button>
        </>
      )}
    </Shell>
  );
}

// ----------------------------------------------------------------------

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];

function PinPad({ person, deviceToken, onBack }) {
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
      router.replace(paths.dashboard.root);
    },
    onError: () => setPin(''),
  });

  const press = useCallback(
    (key) => {
      if (login.isPending) return;
      if (key === 'clear') setPin('');
      else if (key === 'back') setPin((p) => p.slice(0, -1));
      else setPin((p) => (p.length < 6 ? p + key : p));
    },
    [login.isPending]
  );

  // Physical keyboard / numpad support.
  useEffect(() => {
    const onKey = (event) => {
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === 'Backspace') press('back');
      else if (event.key === 'Escape') onBack();
      else if (event.key === 'Enter' && pin.length >= 4) login.mutate(pin);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, onBack, pin, login]);

  return (
    <Box
      sx={{
        width: 1,
        maxWidth: 320,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 2,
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
      <Typography variant="h6">Hi {person.name.split(' ')[0]}, enter your PIN</Typography>

      <Box
        sx={{ gap: 1.5, display: 'flex', height: 20, alignItems: 'center' }}
        aria-label={`${pin.length} digits entered`}
      >
        {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
          <Box
            key={i}
            sx={{
              width: 14,
              height: 14,
              borderRadius: '50%',
              border: (theme) => `2px solid ${theme.vars.palette.text.primary}`,
              bgcolor: i < pin.length ? 'text.primary' : 'transparent',
            }}
          />
        ))}
      </Box>

      {login.error && (
        <Alert severity="error" sx={{ width: 1 }}>
          {getErrorMessage(login.error)}
        </Alert>
      )}

      <Box sx={{ gap: 1.5, width: 1, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {KEYS.map((key) => (
          <Button
            key={key}
            variant="soft"
            size="large"
            disabled={login.isPending}
            onClick={() => press(key)}
            aria-label={key === 'back' ? 'Delete digit' : key === 'clear' ? 'Clear' : key}
            sx={{ height: 64, fontSize: 24 }}
          >
            {key === 'back' && <Iconify icon="solar:backspace-bold" width={28} />}
            {key === 'clear' && <Typography variant="button">Clear</Typography>}
            {key.length === 1 && key}
          </Button>
        ))}
      </Box>

      <Button
        fullWidth
        size="large"
        variant="contained"
        disabled={pin.length < 4}
        loading={login.isPending}
        onClick={() => login.mutate(pin)}
      >
        Sign in
      </Button>
      <Button
        color="inherit"
        onClick={onBack}
        startIcon={<Iconify icon="eva:arrow-ios-back-fill" />}
      >
        Not {person.name.split(' ')[0]}?
      </Button>
    </Box>
  );
}

// ----------------------------------------------------------------------

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15 * 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Typography variant="h2" sx={{ mt: 1 }}>
      {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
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
