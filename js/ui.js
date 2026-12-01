/**
 * ui.js — DOM render layer of the risk calculator.
 *
 * Reads from state, calls calculate(), then writes results into the static
 * markup in index.html. Nothing here knows how values were changed; it only
 * knows how to display them. Colour is never set here: states go out as
 * attributes (data-state, aria-pressed) and css/calculator.css styles them.
 */

import { state, saveState } from './state.js';
import { calculate }        from './calc.js';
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

// ── Main render ───────────────────────────────────────────

export function render() {
  // Sync account inputs → state
  state.balance    = Math.max(100,  parseFloat(el('balance-input').value)  || 2000);
  state.dailyPct   = Math.min(100,  Math.max(0.1, parseFloat(el('daily-input').value)    || 5));
  state.maxlossPct = Math.min(100,  Math.max(0.1, parseFloat(el('maxloss-input').value)  || 10));
  state.targetPct  = Math.min(1000, Math.max(0.1, parseFloat(el('target-input').value)   || 8));

  // Sync slider inputs → state
  state.riskPct = parseFloat(el('risk-pct').value);
  state.slPips  = parseInt(el('sl-pips').value);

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

  // Run calculations (pure — no DOM access inside)
  const r = calculate(state);

  // ── Result ────────────────────────────────────────────
  el('r-lot').textContent    = r.lotSize.toFixed(2);
  el('r-risk').textContent   = '$' + r.riskDollar.toFixed(2);
  el('r-tp').textContent     = r.tpPips + ' pips';
  el('r-profit').textContent = '$' + r.profit.toFixed(2);

  // Lot limit check: the state is styled through data-state, with the words
  // "exceeds max" and a warning icon so colour is not the only signal.
  const lotOk = r.lotSize <= r.maxLot;
  el('r-lot-sub').textContent = lotOk
    ? `max ${r.maxLot.toFixed(2)} lot`
    : `exceeds max ${r.maxLot.toFixed(2)} lot`;
  el('lot-card').dataset.state = lotOk ? 'ok' : 'over';

  // Sub-labels
  el('r-risk-sub').textContent   = `${state.riskPct.toFixed(2)}% of balance`;
  el('r-tp-sub').textContent     = `at 1:${state.rr} R:R`;
  el('r-profit-sub').textContent = `${state.rr}× risk`;

  // ── Account limits ────────────────────────────────────
  el('m-balance').textContent      = '$' + state.balance.toLocaleString();
  el('m-daily').textContent        = '$' + r.dailyLimit.toFixed(0);
  el('m-max').textContent          = '$' + r.maxLoss.toFixed(0);
  el('m-target').textContent       = '$' + r.target.toFixed(0);
  el('m-daily-label').textContent  = `Daily limit (${state.dailyPct}%)`;
  el('m-max-label').textContent    = `Max loss (${state.maxlossPct}%)`;
  el('m-target-label').textContent = `Target (${state.targetPct}%)`;
  renderDailyUsage();

  saveState();
}

// ── Restore UI controls from saved state ─────────────────

export function restoreControls() {
  el('balance-input').value  = Math.round(state.balance * 100) / 100;
  el('daily-input').value    = state.dailyPct;
  el('maxloss-input').value  = state.maxlossPct;
  el('target-input').value   = state.targetPct;
  el('risk-pct').value       = state.riskPct;
  el('sl-pips').value        = state.slPips;

  syncRR();
  syncTrades();
}
