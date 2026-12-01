/**
 * calendar.js — P&L calendar page + dashboard mini calendar.
 *
 * Aggregates journal entries by browser-local day and renders:
 *   - The month view at #calendar: month navigation, account filter, summary
 *     figures, and a day sheet listing that day's trades.
 *   - A display-only mini calendar for the dashboard (current month).
 */

import { data, journalStrategyIds } from './store.js';
import { go } from './router.js';
import { openJournalDetail } from './journal.js';
import { signedR } from './review-model.js';
import { el, fmtMoney, fmtPct, accountLabel, icon, iconSVG, customSelect, openSheet } from './utils.js';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const state = { year: null, month: null, accountId: 'all' };

function todayParts() {
  const d = new Date();
  return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
}

function pad2(n) { return n < 10 ? '0' + n : '' + n; }

function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function makeDayKey(year, month, day) {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

function pnlOf(j) {
  const amt = Math.abs(parseFloat(j.amount) || 0);
  if (j.result === 'win')  return amt;
  if (j.result === 'loss') return -amt;
  return 0;
}

// Returns the Monday-anchored start date for the calendar grid.
// JS Date.getDay(): Sun=0, Mon=1, ..., Sat=6. We want Monday-first.
function gridStart(year, month) {
  const first = new Date(year, month, 1);
  const dow = first.getDay();           // 0..6, Sun..Sat
  const offset = (dow + 6) % 7;          // 0..6 where Mon=0
  return new Date(year, month, 1 - offset);
}

export function aggregateByDay({ journals, accountId, year, month }) {
  const days = new Map();
  const monthStart = new Date(year, month, 1).getTime();
  const monthEnd = new Date(year, month + 1, 1).getTime();

  for (const j of journals) {
    if (accountId !== 'all' && j.accountId !== accountId) continue;
    const ts = j.entryDate || j.createdAt;
    if (!ts || ts < monthStart || ts >= monthEnd) continue;
    const key = dayKey(ts);
    let bucket = days.get(key);
    if (!bucket) { bucket = { pnl: 0, trades: [] }; days.set(key, bucket); }
    bucket.pnl += pnlOf(j);
    bucket.trades.push(j);
  }

  let netPnl = 0, wins = 0, losses = 0, breakeven = 0;
  let bestDay = null, worstDay = null;
  for (const [key, b] of days.entries()) {
    netPnl += b.pnl;
    for (const t of b.trades) {
      if (t.result === 'win') wins++;
      else if (t.result === 'loss') losses++;
      else breakeven++;
    }
    if (!bestDay || b.pnl > bestDay.pnl)  bestDay = { key, pnl: b.pnl };
    if (!worstDay || b.pnl < worstDay.pnl) worstDay = { key, pnl: b.pnl };
  }
  const tradeCount = wins + losses + breakeven;
  const decisive = wins + losses;
  const winRate = decisive ? (wins / decisive) * 100 : 0;

  return {
    days,
    summary: {
      netPnl,
      tradeCount,
      wins, losses, breakeven,
      winRate,
      bestDay,
      worstDay,
      tradingDays: days.size,
    }
  };
}

function maxAbsPnl(days) {
  let max = 0;
  for (const b of days.values()) {
    const a = Math.abs(b.pnl);
    if (a > max) max = a;
  }
  return max;
}

// Heat step for a day cell: 0 (none) or 1..3 by |pnl| relative to the month's largest day.
function heatLevel(pnl, max) {
  if (!max || !pnl) return 0;
  const t = Math.abs(pnl) / max;
  return t > 2 / 3 ? 3 : t > 1 / 3 ? 2 : 1;
}

// ── Formatting ────────────────────────────────────────
// Sums of cents drift in floating point; settle them before choosing a sign.
function roundCents(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function pnlClass(n) { return n > 0 ? 'profit' : n < 0 ? 'loss' : 'neutral'; }

function fmtPnl(n) { return fmtMoney(n, { dp: 2, sign: true }); }

// Day cell figure: cents until the amount gets too long for the cell.
function fmtPnlCell(n) { return fmtMoney(n, { dp: Math.abs(n) >= 1000 ? 0 : 2, sign: true }); }

// Narrow cells: sign and magnitude only, at most five characters ("+12.4", "-207", "+1.2k").
function fmtPnlShort(n) {
  const a = Math.abs(n);
  const sign = n > 0 ? '+' : n < 0 ? '-' : '';
  const trim = (v) => String(Number(v.toFixed(1)));
  let body;
  if (a >= 999500) body = trim(a / 1e6) + 'M';
  else if (a >= 9950) body = Math.round(a / 1000) + 'k';
  else if (a >= 999.5) body = trim(a / 1000) + 'k';
  else if (a >= 99.95) body = String(Math.round(a));
  else if (a >= 9.995) body = trim(a);
  else body = a.toFixed(2);
  return sign + body;
}

function spokenPnl(n) {
  const money = fmtMoney(Math.abs(n), { dp: 2 });
  return n > 0 ? 'plus ' + money : n < 0 ? 'minus ' + money : money;
}

function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }

function fmtR(r) { return (r > 0 ? '+' : '') + Number(r.toFixed(2)) + 'R'; }

function monthLabel(year, month) { return `${MONTH_NAMES[month]} ${year}`; }

function fmtKeyShort(key) {
  const [, m, d] = key.split('-').map(Number);
  return MONTH_NAMES[m - 1].slice(0, 3) + ' ' + d;
}

function fmtKeyToLong(key) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

// ── Page ──────────────────────────────────────────────
export function renderCalendarPage() {
  const root = document.querySelector('[data-page="calendar"]');
  if (!root) return;
  if (state.year === null) {
    const t = todayParts();
    state.year = t.y; state.month = t.m;
  }
  if (state.accountId !== 'all' && !data.accounts.some(a => a.id === state.accountId)) state.accountId = 'all';

  const { days, summary } = aggregateByDay({
    journals: data.journals,
    accountId: state.accountId,
    year: state.year,
    month: state.month,
  });

  // The page is rebuilt on every change: put keyboard focus back where it was.
  const active = document.activeElement;
  const focusKey = active && root.contains(active) ? active.dataset.calFocus : null;

  root.innerHTML = '';
  root.appendChild(pageHead());
  root.appendChild(filterBar());
  root.appendChild(summaryStats(summary));
  root.appendChild(monthView({ year: state.year, month: state.month, days, interactive: true }));

  if (focusKey) {
    const target = Array.from(root.querySelectorAll('[data-cal-focus]')).find(node => node.dataset.calFocus === focusKey);
    if (target) target.focus();
  }
}

function pageHead() {
  const prev = state.month === 0 ? monthLabel(state.year - 1, 11) : monthLabel(state.year, state.month - 1);
  const next = state.month === 11 ? monthLabel(state.year + 1, 0) : monthLabel(state.year, state.month + 1);

  return el('div', { class: 'page-head' },
    el('div', {}, el('h1', { class: 'page-title' }, 'Calendar')),
    el('div', { class: 'page-actions cal-nav' },
      el('button', {
        class: 'icon-btn', title: 'Previous month', 'aria-label': `Previous month, ${prev}`,
        'data-cal-focus': 'prev', onClick: () => stepMonth(-1),
      }, icon('chevron-left')),
      el('span', { class: 'cal-nav-label num' }, monthLabel(state.year, state.month)),
      el('button', {
        class: 'icon-btn', title: 'Next month', 'aria-label': `Next month, ${next}`,
        'data-cal-focus': 'next', onClick: () => stepMonth(1),
      }, icon('chevron-right')),
      el('button', { class: 'btn cal-nav-today', 'data-cal-focus': 'today', onClick: () => goToday() }, 'Today')
    )
  );
}

function filterBar() {
  const options = [{ value: 'all', label: 'All accounts' }, ...data.accounts.map(a => ({ value: a.id, label: accountLabel(a) }))];
  const accountSelect = customSelect(options, state.accountId, (v) => {
    state.accountId = v;
    renderCalendarPage();
  });
  accountSelect.setAttribute('aria-label', 'Account');
  accountSelect.dataset.calFocus = 'account';
  return el('div', { class: 'filter-bar' }, el('div', { class: 'cal-account' }, accountSelect));
}

function stepMonth(delta) {
  let y = state.year, m = state.month + delta;
  if (m < 0)  { m = 11; y--; }
  if (m > 11) { m = 0;  y++; }
  state.year = y; state.month = m;
  renderCalendarPage();
}

function goToday() {
  const t = todayParts();
  state.year = t.y; state.month = t.m;
  renderCalendarPage();
}

function summaryStats(s) {
  const net = roundCents(s.netPnl);
  const best = s.bestDay ? roundCents(s.bestDay.pnl) : null;
  const worst = s.worstDay ? roundCents(s.worstDay.pnl) : null;

  return el('div', { class: 'stat-group cal-stats' },
    stat('Net P&L', fmtPnl(net), null, pnlClass(net)),
    stat('Trades', String(s.tradeCount), s.tradeCount ? `${fmtPct(s.winRate, 0)} win rate` : null),
    stat('Trading days', String(s.tradingDays)),
    stat('Best day', best === null ? '—' : fmtPnl(best), s.bestDay ? fmtKeyShort(s.bestDay.key) : null, best === null ? '' : pnlClass(best)),
    stat('Worst day', worst === null ? '—' : fmtPnl(worst), s.worstDay ? fmtKeyShort(s.worstDay.key) : null, worst === null ? '' : pnlClass(worst)),
  );
}

function stat(label, value, sub = null, tone = '') {
  return el('div', { class: 'stat' },
    el('div', { class: 'stat-label' }, label),
    el('div', { class: 'stat-value num' + (tone ? ' ' + tone : '') }, value),
    sub ? el('div', { class: 'stat-sub num' }, sub) : null
  );
}

// ── Month grid (page and dashboard mini) ──────────────
// Always six weeks, so the grid keeps its height from month to month.
function monthView({ year, month, days, interactive }) {
  const maxAbs = maxAbsPnl(days);
  const start = gridStart(year, month);
  const today = todayParts();

  const view = el('div', {
    class: 'card card-flush cal-month' + (interactive ? '' : ' cal-month-mini'),
    role: 'table', 'aria-label': `${monthLabel(year, month)}, profit and loss by day`,
  },
    el('div', { class: 'cal-weekdays', role: 'row' },
      ...WEEKDAYS.map((w, i) => el('span', { class: 'cal-weekday', role: 'columnheader', 'aria-label': WEEKDAY_NAMES[i] }, w))
    )
  );

  for (let w = 0; w < 6; w++) {
    const week = el('div', { class: 'cal-week', role: 'row' });
    for (let i = 0; i < 7; i++) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
      const key = makeDayKey(date.getFullYear(), date.getMonth(), date.getDate());
      week.appendChild(el('div', { class: 'cal-cell', role: 'cell' }, dayTile({
        date, key,
        inMonth: date.getMonth() === month && date.getFullYear() === year,
        isToday: date.getFullYear() === today.y && date.getMonth() === today.m && date.getDate() === today.d,
        bucket: days.get(key),
        maxAbs, interactive,
      })));
    }
    view.appendChild(week);
  }
  return view;
}

function dayTile({ date, key, inMonth, isToday, bucket, maxAbs, interactive }) {
  const pnl = bucket ? roundCents(bucket.pnl) : 0;
  const level = bucket ? heatLevel(pnl, maxAbs) : 0;
  const heat = level ? (pnl > 0 ? 'pos-' : 'neg-') + level : null;
  const dateLabel = `${MONTH_NAMES[date.getMonth()]} ${date.getDate()}`;
  const cls = 'cal-day' + (inMonth ? '' : ' is-outside') + (isToday ? ' is-today' : '');
  const num = el('span', { class: 'cal-day-num num' }, String(date.getDate()));

  if (!bucket) {
    return el('div', { class: cls, 'aria-current': isToday ? 'date' : null },
      num,
      isToday ? el('span', { class: 'sr-only' }, 'Today') : null
    );
  }

  const count = plural(bucket.trades.length, 'trade', 'trades');
  const label = `${isToday ? 'Today, ' : ''}${dateLabel}: ${spokenPnl(pnl)}, ${count}`;
  const children = [
    num,
    el('span', { class: 'cal-day-pnl num' }, fmtPnlCell(pnl)),
    el('span', { class: 'cal-day-short num' }, fmtPnlShort(pnl)),
    el('span', { class: 'cal-day-mark' }, icon(pnl > 0 ? 'triangle-up' : pnl < 0 ? 'triangle-down' : 'minus', 10)),
    el('span', { class: 'cal-day-count' }, count),
  ];

  if (!interactive) {
    return el('div', { class: cls, 'data-heat': heat, title: label, 'aria-current': isToday ? 'date' : null },
      ...children,
      isToday ? el('span', { class: 'sr-only' }, 'Today') : null
    );
  }
  return el('button', {
    class: cls, 'data-heat': heat, 'aria-label': label, 'aria-haspopup': 'dialog',
    'aria-current': isToday ? 'date' : null,
    'data-cal-focus': 'day:' + key,
    onClick: () => openDaySheet(key, bucket.trades),
  }, ...children);
}

// ── Day sheet (that day's trades; a row opens the journal detail) ──
function openDaySheet(key, trades) {
  const total = roundCents(trades.reduce((s, t) => s + pnlOf(t), 0));
  const wins = trades.filter(t => t.result === 'win').length;
  const losses = trades.filter(t => t.result === 'loss').length;
  const breakeven = trades.length - wins - losses;
  const outcome = [
    wins ? plural(wins, 'win', 'wins') : null,
    losses ? plural(losses, 'loss', 'losses') : null,
    breakeven ? `${breakeven} breakeven` : null,
  ].filter(Boolean).join(', ');

  let sheet = null;
  const list = el('div', { class: 'list' },
    ...[...trades]
      .sort((a, b) => (a.entryDate || a.createdAt || 0) - (b.entryDate || b.createdAt || 0))
      .map(t => dayTradeRow(t, () => { sheet.close(); openJournalDetail(t); }))
  );

  sheet = openSheet({
    title: fmtKeyToLong(key),
    className: 'cal-day-sheet',
    content: [
      el('div', { class: 'cal-day-summary' },
        el('div', { class: 'stat' },
          el('div', { class: 'stat-label' }, 'Net P&L'),
          el('div', { class: 'stat-value num ' + pnlClass(total) }, fmtPnl(total))
        ),
        el('div', { class: 'cal-day-outcome' },
          el('div', {}, plural(trades.length, 'trade', 'trades')),
          el('div', {}, outcome)
        )
      ),
      list,
    ],
  });
}

function dayTradeRow(t, open) {
  const strategies = journalStrategyIds(t).map(id => data.strategies.find(x => x.id === id)).filter(Boolean);
  const primary = strategies[0];
  const stratLabel = strategies.length ? strategies.map(s => s.name).join(' + ') : 'No strategy';
  const a = data.accounts.find(x => x.id === t.accountId);
  const src = t.screenshotPathUrl || t.screenshotPath;
  const result = t.result === 'win' ? { label: 'Win', tone: 'green' }
    : t.result === 'loss' ? { label: 'Loss', tone: 'red' }
    : { label: 'Breakeven', tone: 'gray' };
  const pnl = roundCents(pnlOf(t));
  // A win or loss saved without an amount has no cash figure to show.
  const amountKnown = result.tone === 'gray' || Number.isFinite(parseFloat(t.amount));
  const r = signedR(t);

  return el('button', { class: 'list-row cal-trade', onClick: open },
    el('span', { class: 'cal-trade-thumb' },
      src ? el('img', { src, alt: '', loading: 'lazy' }) : icon('image', 18)
    ),
    el('span', { class: 'list-row-main' },
      el('span', { class: 'list-row-title cal-trade-title' },
        el('span', { class: 'cal-trade-inst' }, t.instrument || 'No instrument'),
        ' ',
        el('span', { class: 'text-2' }, [t.direction === 'short' ? 'Short' : 'Long', t.timeframe].filter(Boolean).join(' · '))
      ),
      el('span', { class: 'list-row-sub cal-trade-sub' },
        primary ? el('span', { class: 'journal-strat-dot cal-trade-dot', style: { '--chip-color': primary.color || null } }) : null,
        `${stratLabel} · ${a ? (a.displayName || a.name || 'Untitled account') : 'Unassigned'}`
      )
    ),
    el('span', { class: 'cal-trade-figures' },
      amountKnown
        ? el('span', { class: 'cal-trade-pnl num ' + pnlClass(pnl) }, fmtPnl(pnl))
        : el('span', { class: 'cal-trade-pnl neutral', title: 'Amount not recorded' }, '—'),
      el('span', { class: 'cal-trade-meta' },
        el('span', { class: 'badge', 'data-tone': result.tone }, result.label),
        r !== null ? el('span', { class: 'num' }, fmtR(r)) : null
      )
    ),
    el('span', { class: 'list-row-chevron cal-trade-chevron', 'aria-hidden': 'true', html: iconSVG('chevron-right', 14) })
  );
}

// ── Dashboard mini (current month, display only) ──────
export function dashboardMiniCalendar(accountFilter = 'all') {
  const t = todayParts();
  const { days, summary } = aggregateByDay({
    journals: data.journals,
    accountId: accountFilter,
    year: t.y,
    month: t.m,
  });
  const net = roundCents(summary.netPnl);

  return el('section', { class: 'section cal-mini-section' },
    el('div', { class: 'section-head' },
      el('div', { class: 'cal-mini-head' },
        el('h2', { class: 'section-title' }, monthLabel(t.y, t.m)),
        el('span', { class: 'cal-mini-net' }, 'Net P&L ', el('span', { class: 'num ' + pnlClass(net) }, fmtPnl(net)))
      ),
      el('button', { class: 'btn btn-ghost btn-sm', onClick: () => go('calendar') }, 'View calendar')
    ),
    monthView({ year: t.y, month: t.m, days, interactive: false })
  );
}
