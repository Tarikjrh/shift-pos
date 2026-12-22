import InputAdornment from '@mui/material/InputAdornment';

import { useCurrencies } from 'src/hooks';

// ----------------------------------------------------------------------

/**
 * slotProps for a price / cost field in the base currency: its symbol (else its code)
 * as the start adornment, never a hard-coded "$".
 */
export function useMoneySlotProps() {
  const { base } = useCurrencies();
  const unit = base?.symbol || base?.code;

  // Always an adornment (empty while the currencies load): MUI decides at mount whether the
  // label sits above the field, so one that appears later would overlap the label.
  return {
    htmlInput: { min: 0, step: '0.01' },
    input: { startAdornment: <InputAdornment position="start">{unit ?? ''}</InputAdornment> },
  };
}
