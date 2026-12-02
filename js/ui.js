/**
 * ui.js — DOM render layer of the risk calculator.
 *
 * Reads from state, runs the sizing function for the chosen market (CFD,
 * futures or perps), then writes results into the static markup in index.html. Nothing here knows how values were changed; it only
 * knows how to display them. Colour is never set here: states go out as
 * attributes (data-state, aria-pressed) and css/calculator.css styles them.
 */

import { state, saveState } from './state.js';
import { calculate, calculateFutures, calculatePerps, challengeRisk,
         FUTURES_CONTRACTS, futuresContract } from './calc.js';
import { data }             from './store.js';
import { capStateInfo }     from './daily-cap-band.js';
import { fmtMoney }         from './utils.js';

// ── Helpers ───────────────────────────────────────────────

function el(id) { return document.getElementById(id); }

function setSliderFill(id) {
  const input = el(id);
  const pct   = (parseFloat(input.value) - parseFloat(input.min)) /
                (parseFloat(input.max)  - parseFloat(input.min)) * 100;
  input.style.setProperty('--fill', pct.toFixed(2) + '%');
}

function setPressed(button, on) {
  button.setAttribute('aria-pressed', String(on));
}

// en-US grouping so figures read the same on every machine.
function usd(value, dp = 2) {
  return '$' + value.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

// A market price: two decimals for large prices, more for small ones.
function price(value) {
  if (value >= 1000) return usd(value, 2);
  if (value >= 1) return '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return '$' + value.toLocaleString('en-US', { maximumSignificantDigits: 6 });
}

// A position size in units of the asset.
function qty(value) {
  if (value >= 1000) return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (value >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return value.toLocaleString('en-US', { maximumSignificantDigits: 6 });
}

function trim(value, dp = 4) {
  return Number(value.toFixed(dp)).toString();
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

const MODE_NOTES = {
  cfd:     'XAU/USD · 10 pips = $1 per 0.01 lot · Lot = risk $ ÷ (SL pips × $10)',
  futures: 'Contracts = risk $ ÷ (stop ticks × tick value), rounded down to whole contracts',
  perps:   'USD-margined perps · 1 unit = $1 per point · Order size = risk $ × entry ÷ stop points, with fees counted in the risk · Leverage changes the margin, not the risk',
};

const PERP_MARKETS = { GC: 'Gold', NQ: 'Nasdaq-100', ES: 'S&P 500' };

// The entry price, stop (points) and leverage of the perps market in use.
function currentPerp() {
  return state.perpMarkets[state.perpMarket];
}

function syncPerpControls() {
  document.querySelectorAll('#perp-market [data-market]').forEach(btn => setPressed(btn, btn.dataset.market === state.perpMarket));
  document.querySelectorAll('#perp-side [data-side]').forEach(btn => setPressed(btn, btn.dataset.side === state.perpSide));
  el('perp-market-hint').textContent = `${PERP_MARKETS[state.perpMarket]} · 1 unit = $1 per point`;
}

function fillPerpInputs() {
  const market = currentPerp();
  el('perp-entry').value = market.entry;
  el('perp-sl').value    = market.stopPts;
  el('perp-lev').value   = market.leverage;
}

// Shows the fields and result rows of the chosen market and hides the rest.
function syncMode() {
  el('calc-root').dataset.mode = state.mode;
  document.querySelectorAll('#calc-mode [data-mode]').forEach(btn => setPressed(btn, btn.dataset.mode === state.mode));
  document.querySelectorAll('[data-calc-mode]').forEach(node => { node.hidden = node.dataset.calcMode !== state.mode; });
  document.querySelectorAll('[data-fut-custom]').forEach(node => { node.hidden = state.futContract !== 'custom'; });
  el('calc-note').textContent = MODE_NOTES[state.mode];
  syncPerpControls();
}

// Shows the fields of the chosen risk rule (fixed % or challenge).
function syncRiskRule() {
  document.querySelectorAll('#risk-rule [data-rule]').forEach(btn => setPressed(btn, btn.dataset.rule === state.riskRule));
  document.querySelectorAll('[data-risk-rule]').forEach(node => { node.hidden = node.dataset.riskRule !== state.riskRule; });
}

function fillContracts() {
  const select = el('fut-contract');
  if (select.options.length) return;
  for (const [key, contract] of Object.entries(FUTURES_CONTRACTS)) select.add(new Option(contract.label, key));
  select.add(new Option('Custom contract', 'custom'));
}

function syncTrades() {
  [1, 2, 3].forEach(i => setPressed(el('tb' + i), i === state.tradesPerDay));
}

// The caption of the selected ratio is the one line under the control.
function syncRR() {
  let caption = '';
  document.querySelectorAll('#rr-group .rr-btn').forEach(btn => {
    const on = parseInt(btn.dataset.rr) === state.rr;
    setPressed(btn, on);
    if (on) caption = btn.dataset.caption || '';
  });
  el('rr-caption').textContent = caption;
}

// Share of the active account's personal daily cap used today, as attached to
// the account by the storage layer (the figure the dashboard shows as
// "Personal cap"). It is not measured against the daily limit typed above, so
// the caption names what it is a share of. Hidden when there is no figure.
function renderDailyUsage() {
  const account = data.accounts.find(a => a.id === data.activeAccountId);
  const known   = Boolean(account) && typeof account.personalCapPctUsed === 'number';
  const usage   = el('m-daily-usage');
  usage.hidden = !known;
  if (!known) return;

  const pct     = Math.round(account.personalCapPctUsed);
  const clamped = Math.min(100, Math.max(0, pct));
  const info    = capStateInfo(account.capState);
  const cap     = Math.abs(account.personalCapDollars);
  const basis   = cap > 0 ? `of ${fmtMoney(cap, { dp: 2 })} personal cap` : '';
  const meter   = el('m-daily-meter');
  meter.dataset.state = info.meter;
  meter.setAttribute('aria-valuenow', String(clamped));
  meter.setAttribute('aria-valuetext', `${pct}% used today${basis ? ' ' + basis : ''}, ${info.label}`);
  el('m-daily-fill').style.setProperty('--value', clamped + '%');
  el('m-daily-used').textContent  = `today: ${pct}% used`;
  el('m-daily-basis').textContent = basis;
  usage.title = info.label;
}

// ── State mutations from UI controls ─────────────────────

export function setTrades(n) {
  state.tradesPerDay = n;
  syncTrades();
  saveState();
  render();
}

export function setRR(n) {
  state.rr = n;
  syncRR();
  saveState();
  render();
}

// Switching markets keeps what was typed for the old one (render() has already
// saved it) and brings back the new market's own price, stop and leverage.
export function setPerpMarket(market) {
  if (!PERP_MARKETS[market]) return;
  state.perpMarket = market;
  fillPerpInputs();
  saveState();
  render();
}

export function setPerpSide(side) {
  state.perpSide = side === 'short' ? 'short' : 'long';
  saveState();
  render();
}

export function setRiskRule(rule) {
  state.riskRule = rule === 'challenge' ? 'challenge' : 'fixed';
  saveState();
  render();
}

export function setMode(mode) {
  state.mode = ['cfd', 'futures', 'perps'].includes(mode) ? mode : 'cfd';
  saveState();
  render();
}

// ── Result, per market ────────────────────────────────────

// The hero figure with its one-line note; `problem` turns it into a warning.
function renderHero(label, value, note, problem) {
  el('r-lot-label').textContent = label;
  el('r-lot').textContent       = value;
  el('r-lot-sub').textContent   = note;
  el('lot-card').dataset.state  = problem ? 'over' : 'ok';
}

function renderRows({ risk, riskSub, tp, tpSub, profit, profitSub }) {
  el('r-risk').textContent       = risk;
  el('r-risk-sub').textContent   = riskSub;
  el('r-tp').textContent         = tp;
  el('r-tp-sub').textContent     = tpSub;
  el('r-profit').textContent     = profit;
  el('r-profit-sub').textContent = profitSub;
}

// The sub-line of the Risk row: where the percentage came from.
function riskSub(s) {
  return `${s.riskPct.toFixed(2)}% of balance` + (state.riskRule === 'challenge' ? ' · Challenge rule' : '');
}

function renderCfd(s) {
  const r = calculate(s);
  const challenge = state.riskRule === 'challenge';
  const lot = challenge ? r.lotFloor : r.lotSize;
  const risk = challenge ? r.lotFloorRisk : r.riskDollar;
  const over = lot > r.maxLot;
  if (challenge && r.lotFloor === 0) {
    renderHero('Lot size', '0.00', `One 0.01 lot risks ${usd(0.01 * s.slPips * 10)}, above the ${usd(r.riskDollar)} budget`, true);
  } else {
    renderHero('Lot size', lot.toFixed(2), `${over ? 'exceeds max' : 'max'} ${r.maxLot.toFixed(2)} lot`, over);
  }
  renderRows({
    risk: '$' + risk.toFixed(2),          riskSub: riskSub(s),
    tp: r.tpPips + ' pips',               tpSub: `at 1:${state.rr} R:R`,
    profit: '$' + (challenge ? risk * state.rr : r.profit).toFixed(2), profitSub: `${state.rr}× risk`,
  });
  return r;
}

function renderFutures(s) {
  const r = calculateFutures(s);
  const contract = futuresContract(state);
  el('fut-contract-hint').textContent = contract.tickSize > 0 && contract.tickValue > 0
    ? `One tick of ${trim(contract.tickSize)} = ${usd(contract.tickValue)} per contract`
    : 'Enter the tick size and the tick value';
  el('fut-stop-hint').textContent = r.riskPerContract > 0
    ? `${trim(r.stopPoints)} points · ${usd(r.riskPerContract)} per contract`
    : '';

  let note, problem = true;
  if (r.riskPerContract <= 0)            note = 'Enter a stop and a tick value';
  else if (r.contracts === 0)            note = `One contract risks ${usd(r.riskPerContract)}, above the ${usd(r.riskDollar)} budget`;
  else if (r.contracts > r.maxContracts) note = `exceeds max ${plural(r.maxContracts, 'contract')}`;
  else { note = `max ${plural(r.maxContracts, 'contract')}`; problem = false; }
  renderHero('Contracts', String(r.contracts), note, problem);

  renderRows({
    risk: usd(r.actualRisk),
    riskSub: `${(r.actualRisk / s.balance * 100).toFixed(2)}% of balance, after rounding down` + (state.riskRule === 'challenge' ? ' · Challenge rule' : ''),
    tp: `${trim(r.tpTicks)} ticks`,
    tpSub: `${trim(r.tpPoints)} points at 1:${state.rr} R:R`,
    profit: usd(r.profit),
    profitSub: `${state.rr}× risk`,
  });
  return r;
}

function renderPerps(s) {
  const market = currentPerp();
  const r = calculatePerps({ ...s, perpEntry: market.entry, perpStopPts: market.stopPts, perpLeverage: market.leverage });
  el('perp-sl-hint').textContent = r.valid
    ? `Stop at ${price(r.stopPrice)}, ${r.stopPct.toFixed(2)}% from entry`
    : '';

  let note, problem = true;
  if (!r.valid)                    note = r.entry > 0 && r.points > 0 ? 'The stop is larger than the price' : 'Enter the entry price and a stop in points';
  else if (r.stopBeyondLiq)        note = 'Stop is beyond the estimated liquidation price: lower the leverage';
  else if (r.marginExceedsBalance) note = 'Margin needed exceeds the balance: raise the leverage';
  else if (r.units > r.maxUnits)   note = `exceeds max ${usd(r.maxOrderSize, 0)}`;
  else { note = `max ${usd(r.maxOrderSize, 0)}`; problem = false; }
  renderHero('Order size', usd(r.orderSize), note, problem);

  renderRows({
    risk: usd(r.valid ? r.riskDollar : 0),
    riskSub: riskSub(s) + (r.fees > 0 ? `, incl. ${usd(r.fees)} fees` : ''),
    tp: r.tpPrice === null ? '—' : price(r.tpPrice),
    tpSub: `${trim(r.tpPoints)} points at 1:${state.rr} R:R`,
    profit: usd(r.profit),
    profitSub: state.perpFeePct > 0 ? 'after fees' : `${state.rr}× risk`,
  });
  el('r-units').textContent      = `${qty(r.units)} units`;
  el('r-units-sub').textContent  = `${PERP_MARKETS[state.perpMarket]} · 1 unit = $1 per point`;
  el('r-stop').textContent       = r.stopPrice === null ? '—' : price(r.stopPrice);
  el('r-stop-sub').textContent   = r.valid ? `${trim(r.points)} points ${r.side === 'long' ? 'below' : 'above'} entry, ${r.side}` : '';
  el('r-margin').textContent     = usd(r.margin);
  el('r-margin-sub').textContent = `${(r.margin / s.balance * 100).toFixed(1)}% of balance at ${trim(r.leverage, 2)}×`;
  el('r-liq').textContent        = r.liqPrice === null ? '—' : price(Math.max(0, r.liqPrice));
  return r;
}

// The Challenge rule's risk figure and the line that explains where it came from.
function renderChallenge(c) {
  el('rule-risk-val').textContent = `${usd(c.risk)} · ${c.riskPct.toFixed(2)}%`;
  el('rule-risk-hint').textContent =
      c.status === 'breached' ? `At or below the ${usd(c.floor)} fail line`
    : c.status === 'reached'  ? `Target of ${usd(c.targetBalance)} reached`
    : c.capped ? `Capped: ${usd(c.toGo)} to the target ÷ 1:${state.rr} R:R`
    : `${usd(c.room)} above the ${usd(c.floor)} fail line ÷ ${c.losses}`;
}

// ── Main render ───────────────────────────────────────────

export function render() {
  // Sync account inputs → state
  state.balance    = Math.max(100,  parseFloat(el('balance-input').value)  || 2000);
  state.dailyPct   = Math.min(100,  Math.max(0.1, parseFloat(el('daily-input').value)    || 5));
  state.maxlossPct = Math.min(100,  Math.max(0.1, parseFloat(el('maxloss-input').value)  || 10));
  state.targetPct  = Math.min(1000, Math.max(0.1, parseFloat(el('target-input').value)   || 8));

  state.startBalance = parseFloat(el('start-balance-input').value) > 0
    ? parseFloat(el('start-balance-input').value) : state.balance;
  state.lossesToFail = parseFloat(el('losses-input').value);

  // Sync trade inputs → state
  state.riskPct = parseFloat(el('risk-pct').value);
  state.slPips  = parseInt(el('sl-pips').value);
  const number = id => parseFloat(el(id).value) || 0;
  state.futContract  = el('fut-contract').value || state.futContract;
  state.futStopTicks = Math.max(0, number('fut-stop'));
  state.futTickSize  = Math.max(0, number('fut-tick-size'));
  state.futTickValue = Math.max(0, number('fut-tick-value'));
  const perp = currentPerp();
  perp.entry         = Math.max(0, number('perp-entry'));
  perp.stopPts       = Math.max(0, number('perp-sl'));
  perp.leverage      = Math.min(125, Math.max(1, number('perp-lev') || 1));
  state.perpFeePct   = Math.min(1, Math.max(0, number('perp-fee')));

  // Update slider fill tracks
  setSliderFill('risk-pct');
  setSliderFill('sl-pips');

  // Update slider value labels (and what assistive tech reads for the slider)
  const riskLabel = state.riskPct.toFixed(2) + '%';
  const slLabel   = state.slPips + ' pips';
  el('risk-pct-val').textContent = riskLabel;
  el('sl-pips-val').textContent  = slLabel;
  el('risk-pct').setAttribute('aria-valuetext', riskLabel);
  el('sl-pips').setAttribute('aria-valuetext', slLabel);

  // Show the chosen market, then size the position for it (pure: no DOM
  // access inside the calc functions).
  syncMode();
  syncRiskRule();
  const challenge = state.riskRule === 'challenge';
  const c = challengeRisk(state);
  const snapshot = challenge ? { ...state, riskPct: c.riskPct } : state;
  const r = state.mode === 'futures' ? renderFutures(snapshot)
          : state.mode === 'perps'   ? renderPerps(snapshot)
          : renderCfd(snapshot);
  if (challenge) {
    renderChallenge(c);
    if (c.status !== 'ok' || c.risk <= 0) {
      const label = el('r-lot-label').textContent;
      const note = c.status === 'breached' ? 'At or below the fail line: no new trades'
                 : c.status === 'reached'  ? 'Target reached: no risk needed'
                 : 'Risk rounds to $0.00: no trade to size';
      renderHero(label, '—', note, c.status !== 'reached');
    }
  }

  // ── Account limits ────────────────────────────────────
  el('m-balance').textContent      = '$' + state.balance.toLocaleString('en-US');
  el('m-daily').textContent        = usd(r.dailyLimit, 0);
  el('m-daily-label').textContent  = `Daily limit (${state.dailyPct}%)`;
  if (challenge) {
    el('m-max-label').textContent    = 'Fail line';
    el('m-max').textContent          = usd(c.floor, Number.isInteger(c.floor) ? 0 : 2);
    el('m-max-sub').textContent      = usd(c.room) + ' left';
    el('m-target-label').textContent = 'Target';
    el('m-target').textContent       = usd(c.targetBalance, Number.isInteger(c.targetBalance) ? 0 : 2);
    el('m-target-sub').textContent   = usd(c.toGo) + ' to go';
  } else {
    el('m-max-label').textContent    = `Max loss (${state.maxlossPct}%)`;
    el('m-max').textContent          = usd(r.maxLoss, 0);
    el('m-max-sub').textContent      = '';
    el('m-target-label').textContent = `Target (${state.targetPct}%)`;
    el('m-target').textContent       = usd(r.target, 0);
    el('m-target-sub').textContent   = '';
  }
  renderDailyUsage();

  saveState();
}

// ── Restore UI controls from saved state ─────────────────

export function restoreControls() {
  el('balance-input').value  = Math.round(state.balance * 100) / 100;
  el('daily-input').value    = state.dailyPct;
  el('maxloss-input').value  = state.maxlossPct;
  el('target-input').value   = state.targetPct;
  el('start-balance-input').value = Math.round(state.startBalance * 100) / 100;
  el('losses-input').value   = state.lossesToFail;
  el('risk-pct').value       = state.riskPct;
  el('sl-pips').value        = state.slPips;

  fillContracts();
  el('fut-contract').value   = state.futContract === 'custom' || FUTURES_CONTRACTS[state.futContract] ? state.futContract : 'MGC';
  el('fut-stop').value       = state.futStopTicks;
  el('fut-tick-size').value  = state.futTickSize;
  el('fut-tick-value').value = state.futTickValue;
  fillPerpInputs();
  el('perp-fee').value       = state.perpFeePct;
  if (!['cfd', 'futures', 'perps'].includes(state.mode)) state.mode = 'cfd';
  syncMode();
  syncRiskRule();

  syncRR();
  syncTrades();
}
