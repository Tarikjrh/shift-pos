import { useState } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import InputAdornment from '@mui/material/InputAdornment';

import { tKey, useTranslate } from 'src/locales';

import { Iconify } from 'src/components/iconify';

import { newKey } from './product-draft';

// ----------------------------------------------------------------------

// suggested names for a new option, in the user's language (they become data: editable)
const SUGGESTED = [tKey('Size'), tKey('Color'), tKey('Material'), tKey('Style')];

/** Up to 3 options (Size, Color…), each with values. Values can be renamed in place. */
export function ProductOptionsEditor({ options, onChange }) {
  const { t } = useTranslate('catalog');
  const update = (key, patch) =>
    onChange(options.map((o) => (o.key === key ? { ...o, ...patch } : o)));

  const addOption = () => {
    const used = new Set(options.map((o) => o.name.toLowerCase()));
    const name = SUGGESTED.map((s) => t(s)).find((s) => !used.has(s.toLowerCase())) ?? '';
    onChange([...options, { key: newKey('o'), id: null, name, values: [] }]);
  };

  return (
    <Stack spacing={2}>
      {options.map((option) => (
        <OptionCard
          key={option.key}
          option={option}
          onChange={(patch) => update(option.key, patch)}
          onRemove={() => onChange(options.filter((o) => o.key !== option.key))}
        />
      ))}

      {options.length < 3 && (
        <Button
          color="inherit"
          variant="outlined"
          startIcon={<Iconify icon="mingcute:add-line" />}
          onClick={addOption}
          sx={{ alignSelf: 'flex-start' }}
        >
          {options.length ? t('Add another option') : t('Add options like size or color')}
        </Button>
      )}
    </Stack>
  );
}

function OptionCard({ option, onChange, onRemove }) {
  const { t } = useTranslate('catalog');
  const [draftValue, setDraftValue] = useState('');

  const addValue = () => {
    const value = draftValue.trim();
    if (!value) return;
    if (!option.values.some((v) => v.value.trim().toLowerCase() === value.toLowerCase())) {
      onChange({ values: [...option.values, { key: newKey('val'), id: null, value }] });
    }
    setDraftValue('');
  };

  return (
    <Card variant="outlined" sx={{ p: 2 }}>
      <Box sx={{ gap: 1, display: 'flex', alignItems: 'center', mb: 2 }}>
        <TextField
          size="small"
          label={t('Option name')}
          value={option.name}
          onChange={(e) => onChange({ name: e.target.value })}
          sx={{ width: 220 }}
        />
        <Box sx={{ flex: 1 }} />
        <Button color="error" size="small" onClick={onRemove}>
          {t('Remove option')}
        </Button>
      </Box>

      <Typography variant="caption" sx={{ color: 'text.secondary', mb: 1, display: 'block' }}>
        {t('Values (rename them in place; removing one removes its variants)')}
      </Typography>
      <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap' }}>
        {option.values.map((value) => (
          <TextField
            key={value.key}
            size="small"
            value={value.value}
            onChange={(e) =>
              onChange({
                values: option.values.map((v) =>
                  v.key === value.key ? { ...v, value: e.target.value } : v
                ),
              })
            }
            sx={{ width: 140 }}
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      edge="end"
                      aria-label={t('Remove {{name}}', { name: value.value })}
                      onClick={() =>
                        onChange({ values: option.values.filter((v) => v.key !== value.key) })
                      }
                    >
                      <Iconify icon="mingcute:close-line" width={16} />
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
        ))}
        <TextField
          size="small"
          placeholder={option.values.length ? t('Add value') : t('e.g. Small, then Enter')}
          value={draftValue}
          onChange={(e) => setDraftValue(e.target.value)}
          onBlur={addValue}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addValue();
            }
          }}
          sx={{ width: 170 }}
        />
      </Box>
    </Card>
  );
}
