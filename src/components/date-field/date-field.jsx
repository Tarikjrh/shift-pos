import dayjs from 'dayjs';
import { useState } from 'react';

import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker';

// ----------------------------------------------------------------------

/** The value strings the app stores (same as the native inputs gave): a day, or a local time. */
export const DATE_VALUE = 'YYYY-MM-DD';
export const DATE_TIME_VALUE = 'YYYY-MM-DDTHH:mm';

/** What people type and read: day first everywhere (Lebanon / France), whatever the language. */
const DATE_DISPLAY = 'DD/MM/YYYY';
const DATE_TIME_DISPLAY = 'DD/MM/YYYY hh:mm a';

/** The pickers' own default minimum; earlier years are taken as half typed. */
const MIN_YEAR = 1900;

function parse(value) {
  if (!value) return null;
  const d = dayjs(value);
  return d.isValid() ? d : null;
}

/**
 * A MUI X picker that reads and writes a plain string ('' when empty), so it drops in where a
 * `<TextField type="date">` was. While a date is half typed the field keeps it and reports ''.
 */
function useStringValue(value, onChange, valueFormat) {
  const [inner, setInner] = useState(() => parse(value));
  const [seen, setSeen] = useState(value ?? '');

  // The value changed from outside (reset, URL filter cleared…): show it.
  if ((value ?? '') !== seen) {
    setSeen(value ?? '');
    setInner(parse(value));
  }

  const handleChange = (next) => {
    // A year still being typed ("0002", "0020"…) is a valid date: wait for a real one.
    const str = next?.isValid() && next.year() >= MIN_YEAR ? next.format(valueFormat) : '';
    setInner(next);
    if (str === seen) return;
    setSeen(str);
    onChange?.(str);
  };

  return [inner, handleChange];
}

/**
 * "Clear" lives in the calendar's action bar, not in the field: the field's clear button keeps its
 * room even when hidden and cuts the date off in narrow columns. (Select all + Backspace clears too.)
 */
function fieldSlotProps({ required, error, helperText, size, fullWidth, sx, slotProps, accept }) {
  const actions = [...(required ? [] : ['clear']), 'today', ...(accept ? ['accept'] : [])];
  return {
    ...slotProps,
    actionBar: { actions, ...slotProps?.actionBar },
    textField: {
      required,
      error,
      helperText,
      size,
      fullWidth,
      sx,
      ...slotProps?.textField,
    },
  };
}

// ----------------------------------------------------------------------

/**
 * A date. `value` / `onChange` use 'YYYY-MM-DD' strings; `min` / `max` too.
 *   <DateField label={t('Date')} value={day} onChange={setDay} required />
 */
export function DateField({
  value,
  onChange,
  min,
  max,
  required,
  error,
  helperText,
  size,
  fullWidth,
  sx,
  slotProps,
  ...other
}) {
  const [inner, handleChange] = useStringValue(value, onChange, DATE_VALUE);

  return (
    <DatePicker
      format={DATE_DISPLAY}
      value={inner}
      onChange={handleChange}
      minDate={parse(min) ?? undefined}
      maxDate={parse(max) ?? undefined}
      slotProps={fieldSlotProps({ required, error, helperText, size, fullWidth, sx, slotProps })}
      {...other}
    />
  );
}

/**
 * A local date and time. `value` / `onChange` use 'YYYY-MM-DDTHH:mm' strings (what
 * `<input type="datetime-local">` gave).
 */
export function DateTimeField({
  value,
  onChange,
  min,
  max,
  required,
  error,
  helperText,
  size,
  fullWidth,
  sx,
  slotProps,
  ...other
}) {
  const [inner, handleChange] = useStringValue(value, onChange, DATE_TIME_VALUE);

  return (
    <DateTimePicker
      format={DATE_TIME_DISPLAY}
      value={inner}
      onChange={handleChange}
      minDateTime={parse(min) ?? undefined}
      maxDateTime={parse(max) ?? undefined}
      slotProps={fieldSlotProps({
        required,
        error,
        helperText,
        size,
        fullWidth,
        sx,
        slotProps,
        accept: true,
      })}
      {...other}
    />
  );
}
