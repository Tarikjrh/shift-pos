import { useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';

import { useTranslate } from 'src/locales';

import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];

/**
 * Touch-friendly PIN keypad with dots. Also listens to the physical keyboard
 * (digits, Backspace, Enter, Escape) while mounted.
 *
 * <PinPad value={pin} onChange={setPin} onSubmit={() => …} onCancel={…} loading={…} />
 */
export function PinPad({
  value,
  onChange,
  onSubmit,
  onCancel,
  loading = false,
  disabled = false,
  submitLabel,
  minLength = 4,
  maxLength = 6,
  sx,
}) {
  const { t } = useTranslate('common');
  const blocked = disabled || loading;
  const canSubmit = !blocked && value.length >= minLength;

  const press = useCallback(
    (key) => {
      if (blocked) return;
      if (key === 'clear') onChange('');
      else if (key === 'back') onChange(value.slice(0, -1));
      else if (value.length < maxLength) onChange(value + key);
    },
    [blocked, onChange, value, maxLength]
  );

  useEffect(() => {
    const onKey = (event) => {
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === 'Backspace') press('back');
      else if (event.key === 'Escape') onCancel?.();
      else if (event.key === 'Enter' && canSubmit) onSubmit();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, onCancel, onSubmit, canSubmit]);

  return (
    <Box
      sx={[
        {
          width: 1,
          maxWidth: 320,
          gap: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Box
        role="status"
        aria-label={t('Digits entered: {{n}}', { n: value.length })}
        sx={{ gap: 1.5, height: 20, display: 'flex', alignItems: 'center' }}
      >
        {Array.from({ length: Math.max(minLength, value.length) }, (_, i) => (
          <Box
            key={i}
            sx={{
              width: 14,
              height: 14,
              borderRadius: '50%',
              border: (theme) => `2px solid ${theme.vars.palette.text.primary}`,
              bgcolor: i < value.length ? 'text.primary' : 'transparent',
            }}
          />
        ))}
      </Box>

      <Box sx={{ gap: 1.5, width: 1, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {KEYS.map((key) => (
          <Button
            key={key}
            variant="soft"
            size="large"
            disabled={blocked}
            onClick={() => press(key)}
            aria-label={key === 'back' ? t('Delete digit') : key === 'clear' ? t('Clear') : key}
            sx={{ height: 64, fontSize: 24 }}
          >
            {key === 'back' && <Iconify icon="solar:backspace-bold" width={28} />}
            {key === 'clear' && <Typography variant="button">{t('Clear')}</Typography>}
            {key.length === 1 && key}
          </Button>
        ))}
      </Box>

      <Button
        fullWidth
        size="large"
        variant="contained"
        disabled={!canSubmit}
        loading={loading}
        onClick={onSubmit}
      >
        {submitLabel ?? t('Sign in')}
      </Button>
    </Box>
  );
}
