/**
 * dashboard.js — Today's risk, performance, equity, recent trades and the portfolio at a glance.
 */

import { data, setActiveAccount, journalStrategyIds, journalHasStrategy } from './store.js';
import { el, icon, iconSVG, ACCOUNT_TYPES, ACCOUNT_STATUSES, initials, fmtMoney, fmtPct, fmtDate, customSelect, accountLabel } from './utils.js';
import { dailyCapBand, capStateInfo } from './daily-cap-band.js';
import { go } from './router.js';
import { canSelectAccount } from './account-model.js';
import { openAccountForm } from './accounts.js';
import { openStrategyForm } from './strategies.js';
import { openJournalForm, openJournalDetail } from './journal.js';
import { dashboardMiniCalendar } from './calendar.js';
import { pnlChartSection } from './pnl-chart.js';
import { reviewTrades, reviewMetrics, signedPnl, signedR, entryTimestamp, periodRange } from './review-model.js';

const dashFilters = { journalAccount: 'all', metricAccount: 'active', metricPeriod: 'all' };

const RESULTS = {
  win:  { label: 'Win',       tone: 'green' },
  loss: { label: 'Loss',      tone: 'red' },
  be:   { label: 'Breakeven', tone: 'gray' },
};

// The thresholds of the cap ladder in accountRisk(), marked on the personal meter.
const CAP_TICKS = [40, 70, 90];

const pageRoot = () => document.querySelector('[data-page="dashboard"]');
const toneClass = value => value > 0 ? 'profit' : value < 0 ? 'loss' : 'neutral';
const plural = (count, one, many = one + 's') => `${count} ${count === 1 ? one : many}`;

export function renderDashboardPage() {
  const root = pageRoot();
  root.innerHTML = '';

  const active = data.accounts.find(a => a.id === data.activeAccountId);
  const risk = active ? accountRisk(active) : null;

  root.append(
    el('div', { class: 'page-head' },
      el('div', {}, el('h1', { class: 'page-title' }, 'Dashboard'))
    ),
    todaySection(risk),
    performanceSummary(),
    el('div', { class: 'dash-equity' }, pnlChartSection()),
    el('div', { class: 'dash-columns' },
      el('div', { class: 'dash-col-main' }, recentTradesSection(), strategiesSection()),
      el('div', { class: 'dash-col-side' },
        accountsSection(),
        dashboardMiniCalendar(dashFilters.journalAccount)
      )
    ),
    referenceSection()
  );
}

function sectionHead(title, ...trailing) {
  return el('div', { class: 'section-head' }, el('h2', { class: 'section-title' }, title), ...trailing);
}

function emptyCard(text, actionLabel, onAction) {
  return el('div', { class: 'card dash-empty' },
    el('p', {}, text),
    actionLabel ? el('button', { class: 'btn', onClick: onAction }, actionLabel) : null
  );
}

// ── Today: the active account's risk day ────────────────────────────────

function accountRisk(account) {
  // Match the server's GMT+7 risk day and recalculate from current entries after each save.
  const riskOffset = 7 * 60 * 60 * 1000;
  const dayLength = 24 * 60 * 60 * 1000;
  const dayStart = Math.floor((Date.now() + riskOffset) / dayLength) * dayLength - riskOffset;
  const todayTrades = data.journals.filter(trade => trade.accountId === account.id && entryTimestamp(trade) >= dayStart && entryTimestamp(trade) < dayStart + dayLength);
  const pnl = reviewMetrics(todayTrades).pnl;
  const startingBalance = Number(account.startingCapital ?? account.capital) || 0;
  const personalPct = Number(account.personalDailyCapPct) || 3;
  const firmPct = Number(account.firmDailyCapPct) || 5;
  const personalCap = startingBalance * personalPct / 100;
  const firmCap = startingBalance * firmPct / 100;
  const loss = Math.max(0, -pnl);
  const personalUsed = personalCap ? loss / personalCap * 100 : 0;
  const firmUsed = firmCap ? loss / firmCap * 100 : 0;
  const capState = firmUsed >= 100 ? 'firm_breached' : personalUsed >= 100 ? 'personal_breached' : personalUsed >= 90 ? 'breach_imminent' : personalUsed >= 70 ? 'warning' : personalUsed >= 40 ? 'caution' : 'safe';
  return { ...account, startingCapital: startingBalance, dailyPnlToday: pnl, personalDailyCapPct: personalPct, firmDailyCapPct: firmPct, personalCapDollars: -personalCap, firmCapDollars: -firmCap, personalCapPctUsed: personalUsed, firmCapPctUsed: firmUsed, capState };
}

function todaySection(risk) {
  if (!risk) {
    return el('section', { class: 'section dash-today', 'aria-label': 'Today' },
      el('div', { class: 'card' },
        el('div', { class: 'empty-state' },
          el('span', { class: 'empty-state-icon', 'aria-hidden': 'true', html: iconSVG('accounts', 44) }),
          el('h2', { class: 'empty-state-title' }, 'No active account'),
          el('p', { class: 'empty-state-text' }, data.accounts.length
            ? 'Set an account active to track today’s risk against its daily caps.'
            : 'Add an account to track today’s risk against its daily caps.'),
          el('button', { class: 'btn btn-primary', onClick: () => go('accounts') }, 'Open accounts')
        )
      )
    );
  }
  return el('section', { class: 'section dash-today', 'aria-labelledby': 'dash-today-title' }, riskSummary(risk));
}

function riskSummary(account) {
  const pnl = account.dailyPnlToday;
  const personalCap = Math.abs(account.personalCapDollars);
  const firmCap = Math.abs(account.firmCapDollars);
  const used = Math.max(0, -pnl);
  const hasLimits = Boolean(account.startingCapital);
  const state = hasLimits ? capStateInfo(account.capState) : { label: 'No limits set', tone: 'gray', icon: 'info' };

  const limits = hasLimits
    ? el('div', { class: 'dash-caps' },
        capMeter({ id: 'dash-cap-personal', label: 'Personal cap', used, cap: personalCap, pctUsed: account.personalCapPctUsed,
          pct: account.personalDailyCapPct, state: state.meter, ticks: CAP_TICKS }),
        capMeter({ id: 'dash-cap-firm', label: 'Firm cap', used, cap: firmCap, pctUsed: account.firmCapPctUsed,
          pct: account.firmDailyCapPct, state: account.capState === 'firm_breached' ? 'critical' : 'safe', ticks: [] })
      )
    : el('div', { class: 'dash-caps dash-caps-missing' },
        el('p', {}, 'Risk limits need a starting balance.'),
        el('button', { class: 'btn', onClick: () => go('accounts/' + account.id) }, 'Open account')
      );

  return el('div', { class: 'card dash-today-card' },
    el('div', { class: 'card-head' },
      el('div', { class: 'dash-today-heading' },
        el('h2', { class: 'card-title', id: 'dash-today-title' }, 'Today'),
        el('p', { class: 'card-sub truncate' }, accountLabel(account))
      ),
      el('span', { class: 'badge', 'data-tone': state.tone }, icon(state.icon, 12), state.label)
    ),
    el('div', { class: 'dash-today-body' },
      el('div', { class: 'stat' },
        el('span', { class: 'stat-label' }, 'Closed P&L'),
        el('span', { class: 'stat-value dash-hero-value ' + toneClass(pnl) }, fmtMoney(pnl, { sign: true, dp: 2 })),
        el('span', { class: 'stat-sub' }, 'Risk day: GMT+7, closed trades only')
      ),
      limits
    ),
    dailyCapBand(account)
  );
}

function capMeter({ id, label, used, cap, pctUsed, pct, state, ticks }) {
  const clamped = Math.min(100, Math.max(0, pctUsed || 0));
  const usedLabel = fmtMoney(used, { dp: 2 });
  const capLabel = fmtMoney(cap, { dp: 2 });
  const pctLabel = `${Math.round(pctUsed || 0)}% used`;
  return el('div', { class: 'dash-cap' },
    el('div', { class: 'dash-cap-head' },
      el('span', { class: 'dash-cap-label', id }, label),
      el('span', { class: 'dash-cap-figures num' }, el('strong', {}, usedLabel), ` used of ${capLabel}`)
    ),
    el('div', { class: 'meter meter-lg', 'data-state': state, role: 'meter', 'aria-labelledby': id,
      'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(clamped)),
      'aria-valuetext': `${usedLabel} used of ${capLabel}, ${pctLabel}` },
      el('div', { class: 'meter-fill', style: { '--value': clamped + '%' } }),
      ticks.map(at => el('span', { class: 'meter-tick', style: { '--at': at + '%' } }))
    ),
    el('div', { class: 'meter-caption' },
      el('span', {}, pctLabel),
      el('span', {}, `${pct}% of starting balance`)
    )
  );
}

// ── Performance ─────────────────────────────────────────────────────────

function stat(label, value, sub, { tone = '', title = null } = {}) {
  return el('div', { class: 'stat', title },
    el('span', { class: 'stat-label' }, label),
    el('span', { class: 'stat-value' + (tone ? ' ' + tone : '') }, String(value)),
    el('span', { class: 'stat-sub' }, sub)
  );
}

function performanceSummary() {
  const periods = [{ value: 'all', label: 'All time' }, { value: 'today', label: 'Today' }, { value: '7d', label: 'Last 7 days' }, { value: '30d', label: 'Last 30 days' }, { value: 'month', label: 'This month' }];
  const accountOptions = [{ value: 'active', label: 'Active account' }, { value: 'all', label: 'All accounts' }, ...data.accounts.map(a => ({ value: a.id, label: accountLabel(a) }))];
  const metrics = el('div', { class: 'stat-group', 'aria-live': 'polite' });
  function update() {
    const account = dashFilters.metricAccount === 'active' ? data.activeAccountId : dashFilters.metricAccount;
    const range = periodRange(dashFilters.metricPeriod);
    const trades = reviewTrades(data.journals, { ...range, account: account || '__no_account__' });
    const summary = reviewMetrics(trades);
    const average = summary.averageR;
    metrics.replaceChildren(
      stat('Closed-trade P&L', fmtMoney(summary.pnl, { sign: true, dp: 2 }), 'Sum of recorded trade amounts',
        { tone: toneClass(summary.pnl), title: 'Open positions, fees and deposits are not included unless recorded in trade amounts.' }),
      stat('Win rate', summary.winRate === null ? '—' : fmtPct(summary.winRate, 1),
        `${plural(summary.wins, 'win')}, ${plural(summary.losses, 'loss', 'losses')}` + (summary.breakeven ? ` (${summary.breakeven} breakeven excluded)` : ''),
        { title: 'Wins as a share of wins and losses. Breakeven trades are excluded.' }),
      stat('Average R', average === null ? '—' : `${average > 0 ? '+' : ''}${average.toFixed(2)}R`,
        plural(summary.rCount, 'R value') + (summary.assumedLosses ? `, ${plural(summary.assumedLosses, 'loss', 'losses')} assumed -1R` : ''),
        { tone: average === null ? '' : toneClass(average), title: 'Breakeven counts as 0R. Wins with no R recorded are excluded. Losses with no R recorded use -1R.' }),
      stat('Closed trades', summary.total, 'Wins, losses and breakeven')
    );
  }
  const accountControl = customSelect(accountOptions, dashFilters.metricAccount, value => { dashFilters.metricAccount = value; update(); });
  accountControl.setAttribute('aria-label', 'Performance account');
  const periodControl = customSelect(periods, dashFilters.metricPeriod, value => { dashFilters.metricPeriod = value; update(); });
  periodControl.setAttribute('aria-label', 'Performance period');
  update();
  return el('section', { class: 'section', 'aria-label': 'Performance' },
    sectionHead('Performance', el('div', { class: 'dash-filters' }, accountControl, periodControl)),
    metrics
  );
}

// ── Recent trades ───────────────────────────────────────────────────────

function recentTradesSection() {
  const accountOptions = [{ value: 'all', label: 'All accounts' }, ...data.accounts.map(a => ({ value: a.id, label: accountLabel(a) }))];
  const accountSelect = customSelect(accountOptions, dashFilters.journalAccount, (v) => {
    dashFilters.journalAccount = v;
    renderDashboardPage();
    pageRoot().querySelector('.dash-trades-account')?.focus();
  });
  accountSelect.classList.add('dash-trades-account');
  accountSelect.setAttribute('aria-label', 'Account for recent trades and the calendar');
  accountSelect.title = 'Also filters the calendar';

  const section = el('section', { class: 'section', 'aria-label': 'Recent trades' },
    sectionHead('Recent trades',
      el('div', { class: 'dash-filters' },
        accountSelect,
        el('button', { class: 'btn btn-ghost', onClick: () => go('journal') }, 'View all')
      )
    )
  );

  if (!data.journals.length) {
    section.appendChild(emptyCard('No trades logged yet.', 'Log trade', () => openJournalForm()));
    return section;
  }

  const recent = [...data.journals]
    .filter(b => dashFilters.journalAccount === 'all' || b.accountId === dashFilters.journalAccount)
    .sort((a, b) => entryTimestamp(b) - entryTimestamp(a))
    .slice(0, 12);

  if (!recent.length) {
    section.appendChild(emptyCard('No trades for this account yet.'));
    return section;
  }

  section.appendChild(el('div', { class: 'table-wrap' },
    el('table', { class: 'data-table dash-trades' },
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col' }, 'Date'),
        el('th', { scope: 'col' }, 'Trade'),
        el('th', { scope: 'col' }, 'Strategy'),
        el('th', { scope: 'col' }, 'Result'),
        el('th', { scope: 'col', class: 'num' }, 'P&L'),
        el('th', { scope: 'col', class: 'num' }, 'R')
      )),
      el('tbody', {}, recent.map(tradeRow))
    )
  ));
  return section;
}

function tradeRow(b) {
  const strategies = journalStrategyIds(b).map(id => data.strategies.find(x => x.id === id)).filter(Boolean);
  const account = accountLabel(data.accounts.find(x => x.id === b.accountId));
  const result = RESULTS[b.result] || RESULTS.be;
  const direction = b.direction === 'short' ? 'Short' : 'Long';
  const date = fmtDate(entryTimestamp(b));
  const pnl = signedPnl(b);
  const r = signedR(b);
  const open = () => openJournalDetail(b);

  return el('tr', { class: 'is-clickable', title: account, onClick: (e) => { if (!e.target.closest('button')) open(); } },
    el('td', { class: 'dash-trade-date', title: date }, shortDate(entryTimestamp(b))),
    el('th', { scope: 'row', class: 'dash-trade-name' },
      el('button', { class: 'dash-trade-open', 'aria-label': `View ${b.instrument || 'trade'}, ${direction.toLowerCase()}, ${date}, ${account}`, onClick: open }, b.instrument || '—'),
      el('span', { class: 'dash-trade-dir' }, b.timeframe ? `${direction} · ${b.timeframe}` : direction)
    ),
    el('td', { class: 'dash-trade-strategy' }, strategyChips(strategies)),
    el('td', { class: 'dash-trade-result' }, el('span', { class: 'badge', 'data-tone': result.tone }, result.label)),
    el('td', { class: 'num dash-trade-pnl ' + toneClass(pnl) }, fmtMoney(pnl, { sign: true, dp: 2 })),
    el('td', { class: 'num dash-trade-r ' + (r === null ? 'neutral' : toneClass(r)) }, r === null ? '—' : `${r > 0 ? '+' : ''}${Number(r.toFixed(2))}R`)
  );
}

// Like Mail: the year only when it is not this year.
function shortDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (d.getFullYear() !== new Date().getFullYear()) return fmtDate(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function strategyChips(strategies) {
  if (!strategies.length) {
    return el('span', { class: 'text-3' }, el('span', { class: 'dash-trade-none', 'aria-hidden': 'true' }, '—'), el('span', { class: 'sr-only' }, 'No strategy'));
  }
  const [first, ...rest] = strategies;
  return el('span', { class: 'dash-trade-chips', title: strategies.map(s => s.name).join(' + ') },
    el('span', { class: 'chip', style: first.color ? { '--chip-color': first.color } : {} },
      el('span', { class: 'chip-dot' }),
      el('span', { class: 'truncate' }, first.name)
    ),
    rest.length ? el('span', { class: 'chip', 'aria-label': 'and ' + rest.map(s => s.name).join(', ') }, `+${rest.length}`) : null
  );
}

// ── Accounts ────────────────────────────────────────────────────────────

function accountsSection() {
  const section = el('section', { class: 'section', 'aria-label': 'Accounts' }, sectionHead('Accounts'));
  if (!data.accounts.length) {
    section.appendChild(emptyCard('No accounts yet.', 'Add account', () => openAccountForm()));
    return section;
  }
  section.appendChild(el('div', { class: 'list dash-accounts' }, data.accounts.map(accountRow)));
  return section;
}

function accountRow(a) {
  const type = ACCOUNT_TYPES[a.type] || ACCOUNT_TYPES['own-funds'];
  const status = ACCOUNT_STATUSES[a.status] || ACCOUNT_STATUSES.active;
  const isActive = data.activeAccountId === a.id;
  const selectable = canSelectAccount(a);
  const pnl = (a.capital || 0) - (a.startingCapital || 0);
  const pnlPct = a.startingCapital ? (pnl / a.startingCapital) * 100 : 0;
  const name = a.displayName || a.name || 'Untitled account';
  const change = `${fmtMoney(pnl, { sign: true, dp: 2 })} (${pnl > 0 ? '+' : ''}${fmtPct(pnlPct, 2)})`;

  const accessory = isActive
    ? el('span', { class: 'dash-account-active' }, icon('check', 16), el('span', { class: 'sr-only' }, 'Active account'))
    : selectable
      ? el('button', { class: 'btn btn-tinted btn-sm', 'aria-label': `Set ${name} active`, onClick: () => { setActiveAccount(a.id); focusAccountRow(a.id); } }, 'Set active')
      : el('span', { class: 'badge', 'data-tone': status.tone }, status.label);

  return el('div', { class: 'list-row is-clickable dash-account-row', 'data-account-row': a.id },
    el('span', { class: 'account-avatar', 'aria-hidden': 'true' }, initials(a.company || a.name)),
    el('div', { class: 'list-row-main' },
      el('button', { class: 'dash-row-link', title: accountLabel(a), onClick: () => go('accounts/' + a.id) }, name),
      el('div', { class: 'chip-row' },
        el('span', { class: 'chip', 'data-tone': type.tone }, type.label),
        selectable && a.status && a.status !== 'active' ? el('span', { class: 'badge', 'data-tone': status.tone }, status.label) : null
      )
    ),
    el('div', { class: 'dash-row-figures' },
      el('span', { class: 'dash-row-value num' }, fmtMoney(a.capital || 0, { dp: 2 })),
      el('span', { class: 'delta num ' + toneClass(pnl), title: 'Change since starting balance: ' + change },
        pnl ? icon(pnl > 0 ? 'triangle-up' : 'triangle-down', 9) : null,
        el('span', { 'aria-hidden': 'true' }, `${pnl > 0 ? '+' : ''}${fmtPct(pnlPct, 2)}`),
        el('span', { class: 'sr-only' }, 'Change since starting balance: ' + change)
      )
    ),
    el('div', { class: 'dash-row-accessory' }, accessory)
  );
}

// The page re-renders when the active account changes: keep keyboard focus on that account.
function focusAccountRow(id) {
  for (const row of pageRoot().querySelectorAll('[data-account-row]')) {
    if (row.dataset.accountRow === id) { row.querySelector('.dash-row-link')?.focus(); return; }
  }
}

// ── Strategies ──────────────────────────────────────────────────────────

function strategiesSection() {
  const section = el('section', { class: 'section', 'aria-label': 'Strategies' },
    sectionHead('Strategies', data.strategies.length ? el('span', { class: 'dash-head-note' }, 'Win rate, all time') : null)
  );
  if (!data.strategies.length) {
    section.appendChild(emptyCard('No strategies yet.', 'Add strategy', () => openStrategyForm()));
    return section;
  }
  section.appendChild(el('div', { class: 'list' }, data.strategies.map(strategyRow)));
  return section;
}

function strategyRow(s) {
  const metrics = reviewMetrics(data.journals.filter(b => journalHasStrategy(b, s.id)));
  return el('div', { class: 'list-row is-clickable' },
    el('span', { class: 'chip-dot', style: s.color ? { '--chip-color': s.color } : {} }),
    el('div', { class: 'list-row-main' },
      el('button', { class: 'dash-row-link', onClick: () => go('strategies/' + s.id) }, s.name),
      el('div', { class: 'list-row-sub' }, plural(metrics.total, 'closed trade'))
    ),
    el('span', { class: 'list-row-trail dash-row-value' },
      metrics.winRate !== null
        ? [fmtPct(metrics.winRate, 0), el('span', { class: 'sr-only' }, ' win rate')]
        : [el('span', { 'aria-hidden': 'true' }, '—'), el('span', { class: 'sr-only' }, 'No win rate yet')]
    )
  );
}

// ── Reference ───────────────────────────────────────────────────────────

function referenceSection() {
  const row = (href, title, sub) => el('a', { class: 'list-row', href, target: '_blank', rel: 'noopener' },
    el('div', { class: 'list-row-main' },
      el('div', { class: 'list-row-title' }, title),
      el('div', { class: 'list-row-sub' }, sub)
    ),
    el('span', { class: 'list-row-trail' }, icon('external', 14), el('span', { class: 'sr-only' }, 'Opens in a new tab'))
  );
  return el('section', { class: 'section dash-reference', 'aria-label': 'Reference' },
    sectionHead('Reference'),
    el('div', { class: 'list' },
      row('pages/blueprint.html', 'The trading manual', 'Foundation, technical mastery and the eight rules'),
      row('pages/risk_approach_comparison.html', 'Concentration vs distribution', 'One trade at 1% against three trades at 0.33%')
    ),
    el('p', { class: 'dash-copyright' }, `© ${new Date().getFullYear()} Chhaynee Seak · Tyche Capital`)
  );
}
