import { roundTo, cashAmount, roundToStep } from 'src/money';

// ----------------------------------------------------------------------

/**
 * Where a payment stands, with the same rules complete_sale applies on the server:
 * paid - change - total must be within the cash-rounding tolerance (half a cent, or the
 * largest cash step, in the base currency, of the currencies paid or given back in cash),
 * and change only comes out of cash.
 *
 * payments: [{ method, currency, amount }]; change: [{ currency, amount }]
 * byCode: { USD: { code, rate, cashRounding, decimals, isBase }, … } (useCurrencies().byCode)
 *
 * Returns { paidBase, cashPaidBase, changeBase, rounding, tolerance, dueBase, overBase,
 *           changeFromCash, isSettled }:
 *   dueBase  still to pay (0 when settled), overBase paid on top that should go back as change.
 */
export function settle({ totalBase, payments = [], change = [], byCode, baseDecimals = 2 }) {
  let tolerance = 0.5 * 10 ** -baseDecimals;
  let paidBase = 0;
  let cashPaidBase = 0;
  let changeBase = 0;

  payments.forEach((p) => {
    const currency = byCode[p.currency];
    if (!currency?.rate) return;
    const amount = roundTo(Number(p.amount) || 0, currency.decimals);
    const base = amount / currency.rate;
    paidBase += base;
    if (p.method === 'cash') {
      cashPaidBase += base;
      tolerance = Math.max(tolerance, currency.cashRounding / currency.rate);
    }
  });

  change.forEach((c) => {
    const currency = byCode[c.currency];
    const amount = roundTo(Number(c.amount) || 0, currency?.decimals ?? 2);
    if (!currency?.rate || amount <= 0) return;
    changeBase += amount / currency.rate;
    tolerance = Math.max(tolerance, currency.cashRounding / currency.rate);
  });

  const rounding = paidBase - changeBase - totalBase;
  const eps = 0.000001;
  const dueBase = rounding < -tolerance - eps ? roundTo(-rounding, 6) : 0;
  const overBase = rounding > tolerance + eps ? roundTo(rounding, 6) : 0;
  const changeFromCash = changeBase <= cashPaidBase + eps;

  return {
    paidBase: roundTo(paidBase, 6),
    cashPaidBase: roundTo(cashPaidBase, 6),
    changeBase: roundTo(changeBase, 6),
    rounding: roundTo(rounding, 4),
    tolerance,
    dueBase,
    overBase,
    changeFromCash,
    isSettled: !dueBase && !overBase && changeFromCash,
  };
}

/** Cash in `currency` that covers `amountBase` (rounded to its cash step). */
export function dueIn(amountBase, currency) {
  if (!currency?.rate || amountBase <= 0) return 0;
  return cashAmount(amountBase, currency, 'nearest');
}

/**
 * Change to hand back for `overBase` in one currency, rounded to the nearest cash step
 * (PLAN.md §8: $0.97 back is 85,000 LBP). The gap, under half a step either way, is within
 * the server's tolerance and recorded as the sale's rounding.
 */
export function changeIn(overBase, currency) {
  if (!currency?.rate || overBase <= 0) return 0;
  return cashAmount(overBase, currency, 'nearest');
}

/** The exact amount in `currency` (card, transfer…) for `amountBase`, rounded up to its decimals. */
export function exactIn(amountBase, currency) {
  if (!currency?.rate || amountBase <= 0) return 0;
  return roundToStep(amountBase * currency.rate, 10 ** -currency.decimals, 'up');
}

/** What to take for `amountBase` with this method: cash is rounded to the cash step. */
export function tenderFor(method, amountBase, currency) {
  return method === 'cash' ? dueIn(amountBase, currency) : exactIn(amountBase, currency);
}
