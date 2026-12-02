/**
 * state.js — Single source of truth for all calculator values.
 *
 * Centralising state here means future views (journal, charts, history)
 * can import the same object instead of reading the DOM directly.
 * localStorage persistence is handled here so every module benefits
 * automatically by calling saveState() after any mutation.
 */

const STORAGE_KEY = 'rc-state';

// Perps markets and the values each one starts with. Every market keeps its
// own entry price, stop (points) and leverage, so switching never retypes them.
export const PERP_MARKET_DEFAULTS = {
  GC: { entry: 4000,  stopPts: 10, leverage: 10 },
  NQ: { entry: 25000, stopPts: 50, leverage: 10 },
  ES: { entry: 6800,  stopPts: 10, leverage: 10 },
};

const perpMarketDefaults = () =>
  Object.fromEntries(Object.entries(PERP_MARKET_DEFAULTS).map(([key, values]) => [key, { ...values }]));

export const state = {
  // Account settings
  balance:    2000,
  dailyPct:   5,
  maxlossPct: 10,
  targetPct:  8,

  // Risk rule: 'fixed' (a % of balance) or 'challenge' (a share of the room
  // above a static fail line set from the starting balance)
  riskRule:     'fixed',
  startBalance: 2000,
  lossesToFail: 6,

  // Trade parameters (shared by every market)
  riskPct:     1,
  rr:          2,
  tradesPerDay: 1,

  // Which market the calculator sizes for: 'cfd' | 'futures' | 'perps'
  mode: 'cfd',

  // CFD (XAU/USD)
  slPips: 20,

  // Futures: a preset key from FUTURES_CONTRACTS, or 'custom' with its own tick
  futContract:  'MGC',
  futStopTicks: 50,
  futTickSize:  0.1,
  futTickValue: 1,

  // Perps (USD-margined): the market traded, the side, the fee, and per market
  // its last entry price, stop in points and leverage
  perpMarket:  'GC',
  perpSide:    'long',
  perpFeePct:  0.05,
  perpMarkets: perpMarketDefaults(),
};

/** Merge any previously saved values over the defaults. */
export function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const values = JSON.parse(saved);
      Object.assign(state, values);
      // Earlier versions sized perps from an entry and a stop price.
      delete state.perpEntry;
      delete state.perpStop;
      delete state.perpLeverage;
      const markets = values && typeof values.perpMarkets === 'object' && values.perpMarkets ? values.perpMarkets : {};
      state.perpMarkets = Object.fromEntries(Object.entries(perpMarketDefaults())
        .map(([key, defaults]) => [key, { ...defaults, ...(markets[key] || {}) }]));
      if (!PERP_MARKET_DEFAULTS[state.perpMarket]) state.perpMarket = 'GC';
      if (state.perpSide !== 'short') state.perpSide = 'long';
      if (state.riskRule !== 'challenge') state.riskRule = 'fixed';
      state.lossesToFail = Number(state.lossesToFail) >= 1 ? Math.floor(state.lossesToFail) : 6;
      if (!(values.startBalance > 0)) state.startBalance = state.balance;
    }
  } catch {
    // Silently ignore — corrupt or missing storage; defaults are fine.
  }
}

/** Persist current state so it survives page refresh. */
export function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage quota exceeded or private-mode restriction — non-fatal.
  }
}
