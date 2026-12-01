/**
 * sniper.js: the pre-trade "Adaptive flow" checklist (route "sniper").
 * State lives only in localStorage under `tms-sniper-state`; this page never
 * touches the database.
 */

import { el, icon } from './utils.js';

const STATE_KEY = 'tms-sniper-state';
const MAX_TRADES = 3;
const A_PLUS_MIN_PREMIUM = 3;
const TIMEFRAMES = ['M1', 'M5'];
let clockTimer = null;
let tierObserver = null;

const INDICATORS = [
  'Sn1P3r Premium 2.0',
  'Sn1P3r Oscillator',
  'Sn1P3r Order Flow',
  'Event Horizon',
  'VWAP Weekly',
];

// Cambodia time (GMT+7). `start` / `end` are hours; the end is exclusive.
const KILLZONES = [
  { id: 'asia',   name: 'Asian',    time: '07:00 – 10:00', start: 7,  end: 10 },
  { id: 'london', name: 'London',   time: '14:00 – 16:00', start: 14, end: 16 },
  { id: 'ny',     name: 'New York', time: '20:00 – 22:00', start: 20, end: 22 },
];

// A tick is stored by position (`p<phase>-<index>`), so the order of the
// items is part of the saved state: append, never reorder.
const PHASES = [
  {
    n: 1, title: 'Pre-trade setup', tag: 'Before any signal hunting',
    items: [
      { title: 'Timeframe locked',  detail: 'M1 or M5 is selected under Timeframe. Do not switch between timeframes mid-session.' },
      { title: 'Indicators loaded', detail: 'All five indicators visible and active on the chart: Premium 2.0, Oscillator, Order Flow, Event Horizon, VWAP Weekly.' },
      { title: 'Killzone active',   detail: 'Current time falls inside Asian (07 to 10), London (14 to 16) or New York (20 to 22), Cambodia time. Outside a window, no trade.' },
      { title: 'Bias defined',      detail: 'CDL present: buy setups only. CDS present: sell setups only. Trade only in the direction the indicator gives you.' },
      { title: 'S/R marked',        detail: 'Key support and resistance levels drawn on the chart. Signals near major S/R carry higher conviction; signals in open space carry less.' },
    ],
  },
  {
    n: 2, title: 'Entry conditions', tag: 'All 3 must be met',
    items: [
      { title: 'Condition 1: direction',   detail: 'CDL or CDS showing 2★ or 3★ strength in the trade direction. 1★ signals are a skip. No exceptions.' },
      { title: 'Condition 2: accelerator', detail: 'Bullish accelerator (BuAx+) present for a buy, bearish accelerator (BeAx+) present for a sell. No accelerator, skip.' },
      { title: 'Condition 3: FVG',         detail: 'FVG in the trade direction visible: Strong Bullish, Bull Bias or Bull FVG for a buy; Strong Bearish, Bear Bias or Bear FVG for a sell.' },
    ],
  },
  {
    n: 3, title: 'Entry confirmation', tag: 'The actual trigger sequence',
    items: [
      { title: 'Confluence',            detail: 'All 3 phase 2 conditions (direction stars, accelerator, FVG) point in the same direction. A mismatch means abort.' },
      { title: 'Retrace into FVG',      detail: 'Price has pulled back into the identified FVG zone. Do not chase the current candle: wait for the retrace.' },
      { title: 'Rejection at FVG',      detail: 'A clear rejection wick or reversal candle has printed at the FVG edge. No rejection, no entry.' },
      { title: 'Enter at candle close', detail: 'Only place the trade after the rejection candle has fully closed. Never enter on an open or forming candle.' },
    ],
  },
  {
    n: 4, title: 'Risk management', tag: 'Define before clicking buy or sell',
    items: [
      { title: 'Stop loss placed',    detail: 'Sell: SL above the recent swing high. Buy: SL below the recent swing low. At least 1 candle beyond the swing.' },
      { title: 'Lot size calculated', detail: 'Risk a maximum of 1 to 2% of the account, based on SL distance in points. Never increase lots to recover prior losses.' },
      { title: 'Take profit set',     detail: 'Minimum 1:1.5 R:R. Target the nearest S/R level, the previous swing high or low, or a fixed point target. Confirm before entry.' },
      { title: 'News cleared',        detail: 'No high-impact news within 15 min of entry. Check the economic calendar: NFP, FOMC, CPI, PCE, ECB, rate decisions.' },
      { title: 'Trade count under 3', detail: 'Fewer than 3 trades taken today (see Trades today). Once 3 are filled, win or loss, stop. No more signals are tradeable today.' },
    ],
  },
  {
    n: 5, title: 'Trade management', tag: 'After entry: the discipline phase',
    items: [
      { title: 'Breakeven at 1:1',         detail: 'Once price moves the same distance as your SL in your favor, slide the SL to the entry price. Lock in no loss.' },
      { title: 'Never widen the SL',       detail: 'Moving the SL further from entry to avoid being stopped is strictly prohibited. Honour your original SL. Always.' },
      { title: 'Partial close (optional)', detail: 'At 1:1 R:R you may close 50% of the position and let the remainder run to full TP with the SL at breakeven.' },
      { title: 'No martingale',            detail: 'Do not add to a losing position. No averaging down. No "doubling up to recover". Walk away from the chart.' },
      { title: 'Killzone exit',            detail: "If price hasn't moved meaningfully before the killzone window closes, close the trade manually. No aimless drift." },
    ],
  },
];

// Optional qualifiers, stored as `prem-<index>`. They never count toward the
// 22 checks; three or more on top of phases 1 to 4 make an A+ setup.
const PREMIUM = [
  { title: 'FVG rank #1–#3',        detail: 'Top three ranked FVG in the trade direction. Avoid #5 or below.' },
  { title: 'FVG strength ≥75%',     detail: 'Strength chip percentage. 85%+ is elite territory.' },
  { title: 'Sentiment not neutral', detail: 'Inside-FVG sentiment reads "Strong" or "Moderate" in the trade direction, never "Neutral" or counter-direction.' },
  { title: 'First touch only',      detail: 'Price has not previously tested this FVG. Second and third tests have meaningfully lower hit rates.' },
  { title: 'Ax ratios ≥2.0×',       detail: 'Range expansion and delta expansion both at or above 2.0× average. Premium accelerator quality.' },
  { title: 'UH / UL confluence',    detail: 'Un-auctioned High or Low ($) marker inside or adjacent to the FVG, or aligned with TP. Liquidity edge stacked.' },
  { title: '3★ CDL/CDS',            detail: 'The direction signal is at 3-star quality, not just 2-star. Maximum directional conviction.' },
];

const NO_TRADE = [
  { title: 'News window',          detail: '15 min before or after NFP, CPI, FOMC, PCE, ECB, rate decisions. Synthetic delta lies during spikes.' },
  { title: 'Outside killzone',     detail: 'Asian, London and New York only. No trades outside the 3 windows.' },
  { title: '3 trades reached',     detail: 'Daily cap hit. Win or loss, you are done for the day.' },
  { title: '1★ CDL/CDS',           detail: 'Bias signal at 1-star is too weak. Wait for 2★+ or stand down.' },
  { title: 'Counter-bias signals', detail: 'Direction stars, accelerator and FVG disagree. Confluence is non-negotiable.' },
  { title: 'No rejection at FVG',  detail: 'Price entered the FVG but did not show a clear rejection wick or reversal candle.' },
  { title: 'Spread widened',       detail: 'OANDA gold spread above 0.40 (common at the 23:00 GMT+7 rollover).' },
  { title: 'Tilt or revenge',      detail: 'Just took a loss and "feel" the next setup. Mood is not an edge. Walk away.' },
];

const GLOSSARY = [
  { title: 'CDL / CDS',            detail: 'Change Direction Long / Short. The bias signal. Stars indicate strength of the directional shift. 2★ minimum to trade.' },
  { title: 'BuAx+ / BeAx+',        detail: 'Bullish / Bearish Accelerator with Plus velocity (close past midpoint). Range and delta both expanded.' },
  { title: 'FVG',                  detail: 'Fair Value Gap. Three-candle imbalance left by aggressive moves. Categorized by direction and strength.' },
  { title: 'UH / UL · $',          detail: 'Un-auctioned High / Low. Wickless candle extremes: untested levels that act as liquidity magnets.' },
  { title: 'SH / SL',              detail: 'Swing High / Low. Structural reference points used for SL placement (at least 1 candle beyond).' },
  { title: 'BuBC / BeBC',          detail: 'Bullish / Bearish Block Candle. Auction state: teal (buyers dominated) or purple (sellers dominated).' },
  { title: 'Sentiment bar',        detail: 'In-FVG strength: Strong Bull, Weak Bull, Neutral, Weak Bear, Strong Bear. Reads conviction inside the zone.' },
  { title: 'Buyers / Sellers TGT', detail: 'Indicator-projected target levels based on structural break. Primary reference for take profit placement.' },
];

const TIERS = {
  done:     { label: 'Day done', tone: 'red',    reason: 'Daily cap reached. Stand down.' },
  aPlus:    { label: 'A+ setup', tone: 'purple', reason: 'Size up, toward 2% risk.' },
  baseline: { label: 'Baseline', tone: 'green',  reason: 'Valid trade at 1% risk.' },
  building: { label: 'Building', tone: 'orange', reason: 'Close to baseline: finish phases 3 and 4.' },
  skip:     { label: 'Skip',     tone: 'gray',   reason: 'Conditions not met.' },
};

// ── State helpers ────────────────────────────────────────
function itemId(phaseN, idx) { return `p${phaseN}-${idx}`; }
function premiumId(idx)      { return `prem-${idx}`; }

function defaultState() { return { ticked: {}, tf: null, trades: 0 }; }

function loadState() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return {
      ticked: parsed.ticked && typeof parsed.ticked === 'object' ? parsed.ticked : {},
      tf:     TIMEFRAMES.includes(parsed.tf) ? parsed.tf : null,
      trades: typeof parsed.trades === 'number' ? Math.max(0, Math.min(MAX_TRADES, parsed.trades)) : 0,
    };
  } catch {
    return defaultState();
  }
}

function saveState(state) {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch {}
}

function clearState() {
  try { localStorage.removeItem(STATE_KEY); } catch {}
}

// ── Time / killzone detection ────────────────────────────
function killzoneInfo(now = new Date()) {
  const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
  const local = new Date(utc + (7 * 3600000));
  const h = local.getHours();
  const m = local.getMinutes();
  const timeStr = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  const zone = KILLZONES.find(kz => h >= kz.start && h < kz.end) || null;
  return { zone, timeStr };
}

// ── Counts / tier ────────────────────────────────────────
function phaseCounts(state) {
  return PHASES.map(p => ({
    n: p.n,
    total: p.items.length,
    checked: p.items.reduce((a, _, idx) => a + (state.ticked[itemId(p.n, idx)] ? 1 : 0), 0),
  }));
}

function premiumCount(state) {
  return PREMIUM.reduce((a, _, idx) => a + (state.ticked[premiumId(idx)] ? 1 : 0), 0);
}

function overallProgress(state) {
  const c = phaseCounts(state);
  const total   = c.reduce((a, x) => a + x.total, 0);
  const checked = c.reduce((a, x) => a + x.checked, 0);
  return { checked, total, percent: total ? Math.round((checked / total) * 100) : 0 };
}

function computeTier(state) {
  if (state.trades >= MAX_TRADES) return TIERS.done;
  const [p1, p2, p3, p4] = phaseCounts(state);
  const prem = premiumCount(state);
  const allCore = p1.checked === p1.total && p2.checked === p2.total && p3.checked === p3.total && p4.checked === p4.total;
  if (allCore && prem >= A_PLUS_MIN_PREMIUM) return TIERS.aPlus;
  if (allCore)                               return TIERS.baseline;
  if (p2.checked === p2.total && p3.checked >= 2) return TIERS.building;
  return TIERS.skip;
}

// ── Small DOM helpers ────────────────────────────────────
// Live regions re-announce on any text change, so only write real changes.
function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

// A button that turns disabled while focused would drop keyboard focus.
function setDisabled(btn, disabled, fallback) {
  if (btn.disabled === disabled) return;
  const hadFocus = disabled && document.activeElement === btn;
  btn.disabled = disabled;
  if (hadFocus) fallback.focus();
}

function itemText(item) {
  return el('span', { class: 'sniper-item' },
    el('span', { class: 'sniper-item-title' }, item.title),
    el('span', { class: 'sniper-item-detail' }, item.detail),
  );
}

function groupHead({ mark = null, title, sub, chip = null, status = null }) {
  return el('div', { class: 'sniper-group-head' },
    el('h2', { class: 'section-title sniper-group-title' }, mark, mark ? ' ' : null, el('span', {}, title), chip),
    status,
    el('p', { class: 'sniper-group-sub' + (mark ? ' sniper-group-sub-inset' : '') }, sub),
  );
}

// ── Render ───────────────────────────────────────────────
export function renderSniperPage() {
  const root = document.querySelector('[data-page="sniper"]');
  if (!root) return;
  root.innerHTML = '';

  const state = loadState();

  // ── Toolbar ────────────────────────────────────────────
  // A copy of the tier, shown only while the summary's own badge is out of view.
  const headTier = el('span', { class: 'badge', 'aria-hidden': 'true', hidden: '' });
  const resetBtn = el('button', { class: 'btn btn-ghost-danger', type: 'button', 'aria-label': 'Reset all checks, trade count and timeframe' }, 'Reset');

  // ── Summary ────────────────────────────────────────────
  const tierBadge  = el('span', { class: 'badge', 'aria-live': 'polite' });
  const tierReason = el('p', { class: 'card-sub' });

  const progressFill  = el('div', { class: 'meter-fill' });
  const progressBar   = el('div', { class: 'meter', role: 'progressbar', 'aria-label': 'Checks complete', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, progressFill);
  const progressCount = el('span');
  const progressPct   = el('span');

  const kzName = el('span', { class: 'sniper-fact-value' });
  const kzTime = el('span', { class: 'sniper-fact-sub num' });

  const tradesVal = el('output', { class: 'stepper-value num sniper-trades-value' });
  const minusBtn  = el('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'Decrease trade count' }, icon('minus'));
  const plusBtn   = el('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'Increase trade count' }, icon('plus'));

  function syncTrades() {
    setText(tradesVal, `${state.trades} of ${MAX_TRADES}`);
    if (state.trades >= MAX_TRADES)          tradesVal.dataset.level = 'danger';
    else if (state.trades === MAX_TRADES - 1) tradesVal.dataset.level = 'warning';
    else delete tradesVal.dataset.level;
    setDisabled(minusBtn, state.trades <= 0, plusBtn);
    setDisabled(plusBtn, state.trades >= MAX_TRADES, minusBtn);
  }

  function adjustTrade(delta) {
    state.trades = Math.max(0, Math.min(MAX_TRADES, state.trades + delta));
    saveState(state);
    syncTrades();
    updateAll();
  }
  minusBtn.addEventListener('click', () => adjustTrade(-1));
  plusBtn .addEventListener('click', () => adjustTrade(1));

  // Timeframe: a radio group with a roving tab stop.
  const tfButtons = new Map();

  function syncTimeframe() {
    tfButtons.forEach((btn, tf) => {
      const selected = state.tf === tf;
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
      btn.tabIndex = selected || (!state.tf && tf === TIMEFRAMES[0]) ? 0 : -1;
    });
  }

  function selectTimeframe(tf) {
    state.tf = tf;
    saveState(state);
    syncTimeframe();
  }

  const tfGroup = el('div', {
    class: 'segmented',
    role: 'radiogroup',
    'aria-label': "Today's operating timeframe",
    title: 'Lock in before the session. No switching.',
  });
  TIMEFRAMES.forEach(tf => {
    const btn = el('button', { type: 'button', role: 'radio' }, tf);
    btn.addEventListener('click', () => selectTimeframe(tf));
    btn.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        ev.preventDefault();
        const other = tf === 'M1' ? 'M5' : 'M1';
        selectTimeframe(other);
        tfButtons.get(other)?.focus();
      }
    });
    tfButtons.set(tf, btn);
    tfGroup.appendChild(btn);
  });

  const fact = (label, ...body) => el('div', { class: 'sniper-fact' },
    el('span', { class: 'sniper-fact-label' }, label),
    el('div', { class: 'sniper-fact-body' }, ...body),
  );

  const summary = el('section', { class: 'card sniper-summary', 'aria-label': 'Setup readout' },
    el('div', { class: 'card-head sniper-tier-head' },
      el('div', {},
        el('h2', { class: 'card-title' }, 'Tier'),
        tierReason,
      ),
      tierBadge,
    ),
    progressBar,
    el('div', { class: 'meter-caption' }, progressCount, progressPct),
    el('div', { class: 'sniper-facts' },
      fact('Killzone', kzName, kzTime),
      fact('Trades today', el('div', { class: 'stepper', role: 'group', 'aria-label': 'Trades today' }, minusBtn, tradesVal, plusBtn)),
      fact('Timeframe', tfGroup),
    ),
  );

  // ── Killzones ──────────────────────────────────────────
  const clockEl = el('span', { class: 'sniper-clock num' });
  const kzRows = new Map();
  const killzones = el('section', { class: 'card' },
    el('div', { class: 'card-head' },
      el('div', {},
        el('h2', { class: 'card-title' }, 'Killzones'),
        el('p', { class: 'card-sub' }, 'Cambodia time, GMT+7'),
      ),
      clockEl,
    ),
    el('ul', { class: 'sniper-kz-list', role: 'list' },
      KILLZONES.map(kz => {
        const now = el('span', { class: 'badge', 'data-tone': 'blue', hidden: '' }, 'Now');
        const row = el('li', { class: 'sniper-kz' },
          el('span', { class: 'sniper-kz-name' }, kz.name),
          now,
          el('span', { class: 'sniper-kz-time num' }, kz.time),
        );
        kzRows.set(kz.id, { row, now });
        return row;
      }),
    ),
  );

  // ── Indicators ─────────────────────────────────────────
  const indicators = el('section', { class: 'card' },
    el('div', { class: 'card-head' }, el('h2', { class: 'card-title' }, 'Required indicators')),
    el('div', { class: 'chip-row' }, INDICATORS.map(name => el('span', { class: 'chip' }, name))),
  );

  // ── Checklist ──────────────────────────────────────────
  const checkInputs = [];

  function checkRow(id, item) {
    const input = el('input', { type: 'checkbox', class: 'check-round sniper-check-input' });
    input.checked = !!state.ticked[id];
    input.addEventListener('change', () => {
      state.ticked[id] = input.checked;
      saveState(state);
      updateAll();
    });
    // Space is native; Enter also ticked a check before the redesign.
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); input.click(); }
    });
    checkInputs.push(input);
    return el('li', { class: 'list-row is-clickable sniper-check' },
      el('label', { class: 'check-label sniper-check-label' }, input, itemText(item)),
    );
  }

  const checkList = (items, idFor) => el('ul', { class: 'list', role: 'list' },
    items.map((item, idx) => checkRow(idFor(idx), item)),
  );

  const main = el('div', { class: 'sniper-main' });

  const phaseStatus = new Map();
  PHASES.forEach(phase => {
    const status = el('span', { class: 'badge', 'data-tone': 'gray' });
    phaseStatus.set(phase.n, status);
    main.appendChild(el('section', { class: 'section sniper-phase', dataset: { phase: String(phase.n) } },
      groupHead({
        mark: el('span', { class: 'sniper-phase-num num' }, String(phase.n)),
        title: phase.title,
        sub: phase.tag,
        status,
      }),
      checkList(phase.items, idx => itemId(phase.n, idx)),
    ));
  });

  const premiumStatus = el('span', { class: 'badge', 'data-tone': 'gray' });
  main.appendChild(el('section', { class: 'section sniper-phase', dataset: { phase: 'premium' } },
    groupHead({
      mark: el('span', { class: 'sniper-phase-num', 'aria-hidden': 'true' }, icon('plus', 12)),
      title: 'A+ qualifiers',
      sub: `Optional. ${A_PLUS_MIN_PREMIUM} or more on top of phases 1 to 4 make an A+ setup: size toward 2% risk.`,
      chip: el('span', { class: 'chip', title: 'Personal filters built from backtest data.' }, 'Premium'),
      status: premiumStatus,
    }),
    checkList(PREMIUM, premiumId),
  ));

  // ── Do not trade / reference ───────────────────────────
  main.appendChild(el('section', { class: 'section' },
    groupHead({ title: 'Do not trade', sub: 'These override everything: skip even if every check passes.' }),
    el('ul', { class: 'list', role: 'list' },
      NO_TRADE.map(item => el('li', { class: 'list-row sniper-rule' },
        el('span', { class: 'sniper-rule-mark', 'aria-hidden': 'true' }, icon('x-circle', 18)),
        itemText(item),
      )),
    ),
  ));

  main.appendChild(el('section', { class: 'section' },
    groupHead({ title: 'Reference', sub: 'Sn1P3r vocabulary' }),
    el('dl', { class: 'list' },
      GLOSSARY.map(item => el('div', { class: 'list-row sniper-term' },
        el('dt', { class: 'sniper-item-title sniper-term-name' }, item.title),
        el('dd', { class: 'sniper-item-detail sniper-term-def' }, item.detail),
      )),
    ),
  ));

  // ── Reset ──────────────────────────────────────────────
  resetBtn.addEventListener('click', () => {
    state.ticked = {};
    state.tf = null;
    state.trades = 0;
    clearState();
    checkInputs.forEach(input => { input.checked = false; });
    syncTimeframe();
    syncTrades();
    updateAll();
  });

  // ── Unified update ─────────────────────────────────────
  function updateAll() {
    phaseCounts(state).forEach(c => {
      const status = phaseStatus.get(c.n);
      if (!status) return;
      const complete = c.checked === c.total;
      setText(status, complete ? 'Complete' : c.checked > 0 ? `${c.checked} of ${c.total}` : 'Pending');
      status.dataset.tone = complete ? 'green' : 'gray';
    });

    const prem = premiumCount(state);
    setText(premiumStatus, `${prem} of ${PREMIUM.length}`);
    premiumStatus.dataset.tone = prem >= A_PLUS_MIN_PREMIUM ? 'green' : 'gray';

    const tier = computeTier(state);
    [tierBadge, headTier].forEach(badge => {
      setText(badge, tier.label);
      badge.dataset.tone = tier.tone;
    });
    setText(tierReason, tier.reason);

    const p = overallProgress(state);
    const countText = `${p.checked} of ${p.total} checks`;
    progressFill.style.setProperty('--value', p.percent + '%');
    progressBar.setAttribute('aria-valuenow', String(p.percent));
    progressBar.setAttribute('aria-valuetext', countText);
    setText(progressCount, countText);
    setText(progressPct, p.percent + '%');
  }

  // ── Killzone clock ─────────────────────────────────────
  function refreshClock() {
    const { zone, timeStr } = killzoneInfo();
    setText(kzName, zone ? zone.name : 'Closed');
    setText(kzTime, zone ? `${zone.time} GMT+7` : 'No window open');
    setText(clockEl, `Now ${timeStr}`);
    kzRows.forEach(({ row, now }, id) => {
      const active = !!zone && zone.id === id;
      now.hidden = !active;
      if (active) row.setAttribute('aria-current', 'true');
      else row.removeAttribute('aria-current');
    });
  }
  if (clockTimer) clearInterval(clockTimer);
  refreshClock();
  clockTimer = setInterval(refreshClock, 30000);

  syncTimeframe();
  syncTrades();
  updateAll();

  root.appendChild(el('div', { class: 'page-head' },
    el('div', {},
      el('h1', { class: 'page-title' }, 'Sniper entry'),
      el('p', { class: 'page-sub' }, 'Adaptive flow checklist'),
    ),
    el('div', { class: 'page-actions' }, headTier, resetBtn),
  ));
  root.appendChild(el('div', { class: 'sniper-page' },
    el('div', { class: 'sniper-layout' },
      el('aside', { class: 'sniper-side', 'aria-label': 'Session status' }, summary, killzones, indicators),
      main,
    ),
  ));

  // The verdict stays on screen: once the summary's badge scrolls under the
  // toolbar (one-column layouts), the toolbar shows it instead.
  if (tierObserver) tierObserver.disconnect();
  tierObserver = new IntersectionObserver((entries) => {
    headTier.hidden = entries[entries.length - 1].isIntersecting;
  }, { rootMargin: '-56px 0px 0px 0px' });
  tierObserver.observe(tierBadge);
}
