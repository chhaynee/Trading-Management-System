/**
 * calc.js — Pure position-sizing functions for the risk calculator.
 *
 * No DOM, no side-effects, no imports. Each function takes a state snapshot
 * and returns everything the UI shows for one market type:
 *
 *   calculate()        CFD (XAU/USD lots)
 *   calculateFutures() futures (whole contracts)
 *   calculatePerps()   perpetual swaps margined in USD stablecoins (linear),
 *                      sized from a stop in points
 *   challengeRisk()    risk per trade that keeps a prop challenge alive
 *
 * The three sizing functions share the account side: the risk budget is a
 * percentage of the balance, and the daily loss limit caps the size of each of
 * the day's trades. In Challenge mode, challengeRisk() works out that risk
 * budget instead of a fixed percentage.
 */

// XAU/USD: $10 per pip per 1.00 lot (10 pips = $1 per 0.01 lot).
const PIP_VAL = 10;

// A perp is liquidated a little before the margin is fully lost. Exchanges
// publish their own maintenance rates per tier; 0.5% is a common first tier,
// so the liquidation price here is an estimate, not a quote.
const PERP_MAINTENANCE = 0.005;

// Keeps an exact multiple such as 0.3 / 0.1 from flooring to 2.
const EPSILON = 1e-9;

/** Exchange contract specs: the smallest price step and what one step is worth. */
export const FUTURES_CONTRACTS = {
  MGC: { label: 'Micro Gold (MGC)',              tickSize: 0.1,  tickValue: 1 },
  GC:  { label: 'Gold (GC)',                     tickSize: 0.1,  tickValue: 10 },
  MES: { label: 'Micro E-mini S&P 500 (MES)',    tickSize: 0.25, tickValue: 1.25 },
  ES:  { label: 'E-mini S&P 500 (ES)',           tickSize: 0.25, tickValue: 12.5 },
  MNQ: { label: 'Micro E-mini Nasdaq-100 (MNQ)', tickSize: 0.25, tickValue: 0.5 },
  NQ:  { label: 'E-mini Nasdaq-100 (NQ)',        tickSize: 0.25, tickValue: 5 },
  MCL: { label: 'Micro Crude Oil (MCL)',         tickSize: 0.01, tickValue: 1 },
  CL:  { label: 'Crude Oil (CL)',                tickSize: 0.01, tickValue: 10 },
};

/** The dollar figures every mode derives from the account settings. */
function accountLimits(s) {
  return {
    dailyLimit: s.balance * (s.dailyPct   / 100),
    maxLoss:    s.balance * (s.maxlossPct / 100),
    target:     s.balance * (s.targetPct  / 100),
    riskDollar: s.balance * (s.riskPct    / 100),
  };
}

/**
 * Risk per trade for a prop challenge with a static drawdown: the fail line
 * stays at startBalance × (1 − maxloss%) however much the account gains.
 *
 *   room = balance − floor           what is left before the account fails
 *   risk = min(room ÷ losses, toGo ÷ rr)
 *
 * The first term lets `losses` losing trades in a row stay above the line; the
 * second stops the risk from overshooting the target, since one win at the
 * chosen R:R already pays what is left (`capped`). The result is floored to
 * the cent. A breached or reached account has no risk to take.
 * @param {object} s — { balance, startBalance, maxlossPct, targetPct, rr, lossesToFail }
 */
export function challengeRisk(s) {
  const balance       = s.balance;
  const start         = s.startBalance > 0 ? s.startBalance : balance;
  const floor         = Math.round(start * (100 - s.maxlossPct)) / 100;
  const targetBalance = Math.round(start * (100 + s.targetPct)) / 100;
  const room          = Math.max(0, balance - floor);
  const toGo          = Math.max(0, targetBalance - balance);
  const wholeLosses   = Math.floor(Number(s.lossesToFail));
  const losses        = wholeLosses >= 1 ? wholeLosses : 6;
  const status        = balance <= floor ? 'breached' : balance >= targetBalance ? 'reached' : 'ok';

  const bySurvival = room / losses;
  const byTarget   = toGo / s.rr;
  const ok         = status === 'ok';
  const risk       = ok ? Math.floor(Math.min(bySurvival, byTarget) * 100 + EPSILON) / 100 : 0;

  return {
    floor, room, targetBalance, toGo, losses, risk,
    riskPct: balance > 0 ? risk / balance * 100 : 0,
    capped: ok && byTarget < bySurvival,
    status,
  };
}

/**
 * CFD lots for XAU/USD: lot = risk $ ÷ (stop-loss pips × $10).
 * @param {object} s — state snapshot
 */
export function calculate(s) {
  const { dailyLimit, maxLoss, target, riskDollar } = accountLimits(s);
  const lotSize = riskDollar / (s.slPips * PIP_VAL);
  const tpPips  = s.slPips * s.rr;
  const profit  = riskDollar * s.rr;
  const maxLot  = dailyLimit / (s.tradesPerDay * s.slPips * PIP_VAL);

  // Challenge sizing rounds the lot down so the trade never risks more than the budget.
  const lotFloor     = Math.floor(lotSize * 100 + EPSILON) / 100;
  const lotFloorRisk = lotFloor * s.slPips * PIP_VAL;

  return { dailyLimit, maxLoss, target, riskDollar, lotSize, lotFloor, lotFloorRisk, tpPips, profit, maxLot };
}

/** The tick size and value in force: a preset, or the user's own contract. */
export function futuresContract(s) {
  const preset = FUTURES_CONTRACTS[s.futContract];
  if (preset) return preset;
  return { label: 'Custom contract', tickSize: Number(s.futTickSize) || 0, tickValue: Number(s.futTickValue) || 0 };
}

/**
 * Futures: contracts = risk $ ÷ (stop ticks × tick value), rounded DOWN,
 * because a contract can't be split. `actualRisk` is what those whole
 * contracts really risk, which is at most the budget.
 */
export function calculateFutures(s) {
  const { dailyLimit, maxLoss, target, riskDollar } = accountLimits(s);
  const { tickSize, tickValue } = futuresContract(s);
  const stopTicks = Math.max(0, Number(s.futStopTicks) || 0);
  const riskPerContract = stopTicks * tickValue;
  const whole = budget => (riskPerContract > 0 ? Math.floor(budget / riskPerContract + EPSILON) : 0);

  const contracts    = whole(riskDollar);
  const actualRisk   = contracts * riskPerContract;
  const tpTicks      = stopTicks * s.rr;
  const maxContracts = whole(dailyLimit / s.tradesPerDay);

  return {
    dailyLimit, maxLoss, target, riskDollar,
    tickSize, tickValue, riskPerContract, contracts, actualRisk,
    stopPoints: stopTicks * tickSize,
    tpTicks,
    tpPoints: tpTicks * tickSize,
    profit: actualRisk * s.rr,
    maxContracts,
  };
}

/**
 * Perpetual swaps margined in USD stablecoins (linear), sized from a stop in
 * points. One unit of size gains or loses $1 for every point the price moves,
 * so:
 *
 *   units      = risk $ ÷ (stop points + fees per unit)
 *   order size = units × entry price        (the USD amount to enter)
 *              = risk $ × entry ÷ stop points, before fees
 *   margin     = order size ÷ leverage
 *
 * Fees per unit are the opening and the stop-out fee: fee% × (entry + stop).
 * Leverage does not change the size or the risk, only the margin it ties up
 * and how close the liquidation price sits.
 */
export function calculatePerps(s) {
  const { dailyLimit, maxLoss, target, riskDollar } = accountLimits(s);
  const entry    = Number(s.perpEntry) || 0;
  const points   = Number(s.perpStopPts) || 0;
  const side     = s.perpSide === 'short' ? 'short' : 'long';
  const leverage = Math.max(1, Number(s.perpLeverage) || 1);
  const fee      = Math.max(0, Number(s.perpFeePct) || 0) / 100;
  const stop     = side === 'long' ? entry - points : entry + points;
  const valid    = entry > 0 && points > 0 && stop > 0;
  const empty    = { dailyLimit, maxLoss, target, riskDollar, valid, side, leverage,
    entry, points, stopPrice: valid ? stop : null, stopPct: 0, tpPoints: points * s.rr, tpPrice: null,
    units: 0, orderSize: 0, margin: 0, profit: 0, fees: 0,
    liqPrice: null, stopBeyondLiq: false, marginExceedsBalance: false, maxUnits: 0, maxOrderSize: 0 };
  if (!valid) return empty;

  const lossPerUnit = points + (entry + stop) * fee;
  const units       = riskDollar / lossPerUnit;
  const orderSize   = units * entry;
  const margin      = orderSize / leverage;
  const target1     = side === 'long' ? entry + points * s.rr : entry - points * s.rr;
  const tpPrice     = target1 > 0 ? target1 : null;   // a short can't target zero or below
  const liqPrice    = side === 'long'
    ? entry * (1 - 1 / leverage + PERP_MAINTENANCE)
    : entry * (1 + 1 / leverage - PERP_MAINTENANCE);
  const maxUnits    = dailyLimit / (s.tradesPerDay * lossPerUnit);

  return {
    ...empty,
    stopPct: points / entry * 100,
    tpPrice,
    units, orderSize, margin,
    profit: tpPrice === null ? 0 : units * (points * s.rr - (entry + tpPrice) * fee),
    fees: units * (entry + stop) * fee,
    liqPrice,
    stopBeyondLiq: side === 'long' ? stop <= liqPrice : stop >= liqPrice,
    marginExceedsBalance: margin > s.balance,
    maxUnits,
    maxOrderSize: maxUnits * entry,
  };
}
