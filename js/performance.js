/** Retrospective review, using the same cache in both storage modes. */
import { data } from './store.js';
import { go } from './router.js';
import { el, iconSVG, fmtMoney, fmtPct, accountLabel, customSelect } from './utils.js';
import { reviewTrades, periodRange } from './review-model.js';
import { performanceSummary, performanceGroups } from './performance-model.js';
import { openJournalForm } from './journal.js';

const filters = { account: 'all', period: 'all', dimension: 'instrument' };
const periods = [['all', 'All time'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month']];
// [key, label, tooltip]
const dimensions = [
  ['instrument', 'Instrument'],
  ['strategy', 'Strategy', 'A trade with several strategies counts once in each strategy.'],
  ['direction', 'Direction'],
  ['weekday', 'Weekday', 'Weekday of the entry date in your local time zone. Trades without a usable date are grouped as "Unknown date".'],
];
const money = value => fmtMoney(value, { sign: true, dp: 2 });
const tone = value => value > 0 ? 'profit' : value < 0 ? 'loss' : value === 0 ? 'neutral' : '';
const factor = summary => summary.noLosses ? 'No cash losses' : summary.profitFactor === null ? '—' : `${summary.profitFactor.toFixed(2)}×`;
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const classes = (...names) => names.filter(Boolean).join(' ');

function stat(label, value, sub, title, valueClass = 'perf-stat-value') {
  return el('div', { class: 'stat', title },
    el('span', { class: 'stat-label' }, label),
    el('span', { class: classes('stat-value', valueClass) }, value),
    el('span', { class: 'stat-sub' }, sub));
}

function summaryStats(summary) {
  return el('div', { class: 'stat-group perf-stats', role: 'group', 'aria-label': 'Summary' },
    stat('Recorded P&L', money(summary.pnl), plural(summary.measuredCount, 'measured result'),
      'Sum of recorded trade amounts, signed by result. Trades without a valid amount are left out; breakeven counts as $0. Balances, deposits and fees count only if they are part of a recorded amount.',
      classes('perf-stat-value', tone(summary.pnl))),
    stat('Average per trade', money(summary.expectancy), 'Recorded P&L ÷ measured trades',
      'Recorded P&L divided by the trades that have a cash result.',
      classes('perf-stat-value', tone(summary.expectancy))),
    stat('Win rate', fmtPct(summary.winRate), `${plural(summary.wins, 'win')} of ${plural(summary.wins + summary.losses, 'decided trade')}`,
      'Wins as a share of wins and losses. Breakeven trades are excluded.'),
    stat('Profit factor', factor(summary), 'Gross cash wins ÷ gross cash losses',
      'Gross cash wins divided by gross cash losses. "No cash losses" means winning amounts are recorded and no losing amounts are, not that every trade won.',
      summary.noLosses ? 'perf-stat-words' : 'perf-stat-value'));
}

function comparison(groups, dimension) {
  const heading = dimensions.find(([key]) => key === dimension)[1];
  const name = heading.toLowerCase();
  const columns = ['Trades', 'Win rate', 'P&L', 'Average per trade', 'Profit factor'];
  const cell = (index, value, extra = '') => el('td', { class: classes('num perf-cell', extra), 'data-label': columns[index] }, value);
  const rows = groups.map(group => el('tr', { class: 'perf-row' },
    el('th', { scope: 'row', class: 'perf-cell-group' }, group.label,
      // The trade count already says it when every trade in the group has a cash result.
      group.missingAmounts ? el('span', { class: 'perf-group-sub' }, `${group.measuredCount} with a cash result, ${group.missingAmounts} missing`) : null),
    cell(0, String(group.total)),
    cell(1, fmtPct(group.winRate)),
    cell(2, money(group.pnl), classes('perf-cell-pnl', tone(group.pnl))),
    cell(3, money(group.expectancy)),
    cell(4, factor(group))));
  return el('section', { class: 'card card-flush', 'aria-labelledby': 'perf-groups-title' },
    el('div', { class: 'card-head' },
      el('h2', { class: 'card-title', id: 'perf-groups-title' }, `By ${name}`),
      el('span', { class: 'perf-count' }, plural(groups.length, 'group'))),
    el('div', { class: 'table-wrap perf-table-wrap' },
      el('table', { class: 'data-table table-stack perf-table', 'aria-label': `Performance by ${name}, sorted by P&L, highest first` },
        el('thead', {}, el('tr', {},
          el('th', { scope: 'col' }, heading),
          columns.map(text => el('th', { scope: 'col', class: 'num' }, text)))),
        el('tbody', {}, rows))),
    el('p', { class: 'perf-groups-note' },
      (dimension === 'strategy' ? 'A trade with several strategies counts once in each, so group totals can overlap. ' : '')
      + 'Read each result with its trade count: a small sample can change quickly.'));
}

function outcomePanel(summary) {
  const outcomes = [['Wins', summary.wins, 'win'], ['Losses', summary.losses, 'loss'], ['Breakeven', summary.breakeven, 'be']];
  return el('section', { class: 'card perf-panel', 'aria-labelledby': 'perf-outcomes-title' },
    el('div', { class: 'card-head' }, el('div', {},
      el('h2', { class: 'card-title', id: 'perf-outcomes-title' }, 'Outcome mix'),
      el('p', { class: 'card-sub' }, el('strong', { class: 'perf-lead-figure num' }, String(summary.total)),
        ` closed ${summary.total === 1 ? 'trade' : 'trades'}, breakeven included`))),
    // The legend below carries the same figures as text.
    el('div', { class: 'perf-mix-bar', 'aria-hidden': 'true' }, outcomes.filter(([, count]) => count).map(([, count, key]) =>
      el('span', { class: `perf-mix-seg perf-mix-${key}`, style: { flexGrow: String(count) } }))),
    el('dl', { class: 'perf-mix-legend' }, outcomes.map(([label, count, key]) =>
      el('div', { class: `perf-mix-row perf-mix-${key}` },
        el('dt', { class: 'perf-mix-key' }, el('span', { class: 'perf-mix-dot', 'aria-hidden': 'true' }), label),
        el('dd', { class: 'perf-mix-count num' }, String(count)),
        el('dd', { class: 'perf-mix-share num' }, fmtPct(count / summary.total * 100, 0))))));
}

function qualityPanel(summary, excluded) {
  const missing = summary.missingAmounts;
  // Only a complete view may read as 100%.
  const share = missing ? Math.min(99, Math.round(summary.measuredCount / summary.total * 100)) : 100;
  const figure = `${summary.measuredCount} of ${summary.total}`;
  const rest = ` closed ${summary.total === 1 ? 'trade has' : 'trades have'} a cash result`;
  const note = (missing
    ? `Cash figures use measured trades only. Add the missing ${missing === 1 ? 'amount' : 'amounts'} in the journal.`
    : 'Breakeven trades count as $0.')
    + (excluded ? ` ${excluded} unclosed or unrecognized ${excluded === 1 ? 'entry is' : 'entries are'} left out.` : '');
  return el('section', { class: 'card perf-panel', 'aria-labelledby': 'perf-quality-title' },
    el('div', { class: 'card-head' }, el('div', {},
      el('h2', { class: 'card-title', id: 'perf-quality-title' }, 'Data quality'),
      el('p', { class: 'card-sub' }, el('strong', { class: 'perf-lead-figure num' }, figure), rest))),
    el('div', { class: 'meter meter-lg', role: 'meter', 'aria-labelledby': 'perf-quality-title',
      'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(share), 'aria-valuetext': figure + rest },
      el('div', { class: 'meter-fill', style: { '--value': share + '%' } })),
    el('div', { class: 'meter-caption' },
      el('span', {}, `${share}% measured`),
      el('span', {}, missing ? `${missing} missing an amount` : 'None missing')),
    el('p', { class: 'perf-note' }, note),
    el('button', { class: 'btn perf-panel-action', onClick: () => go('journal') }, 'Open journal'));
}

function emptyState(title, text, action) {
  return el('div', { class: 'empty-state' },
    el('span', { class: 'empty-state-icon', 'aria-hidden': 'true', html: iconSVG('performance', 44) }),
    el('h2', { class: 'empty-state-title' }, title),
    el('p', { class: 'empty-state-text' }, text),
    action);
}

export function renderPerformancePage() {
  const root = document.querySelector('[data-page="performance"]');
  if (filters.account !== 'all' && !data.accounts.some(account => account.id === filters.account)) filters.account = 'all';
  root.replaceChildren(el('div', { class: 'page-head' }, el('div', {}, el('h1', { class: 'page-title' }, 'Performance'))));
  const logTrade = () => el('button', { class: 'btn btn-primary', onClick: () => openJournalForm() }, 'Log trade');

  if (!data.journals.length) {
    root.appendChild(emptyState('No trades to review yet', 'Log a trade with its result and amount. Comparisons build up as the journal grows.', logTrade()));
    return;
  }

  const content = el('div', { class: 'perf-content' });
  // The selects already show the selection; this line announces the outcome of a change.
  const status = el('p', { class: 'sr-only', role: 'status', 'aria-atomic': 'true' });

  const accountControl = customSelect([{ value: 'all', label: 'All accounts' }, ...data.accounts.map(account => ({ value: account.id, label: accountLabel(account) }))],
    filters.account, value => { filters.account = value; update(); });
  accountControl.setAttribute('aria-label', 'Account');
  accountControl.classList.add('perf-filter');
  const periodControl = customSelect(periods.map(([value, label]) => ({ value, label })), filters.period, value => { filters.period = value; update(); });
  periodControl.setAttribute('aria-label', 'Period');
  periodControl.classList.add('perf-filter');
  periodControl.title = 'Uses each trade’s entry day in your local time zone, or the day it was logged when no entry date is saved.';

  const compare = el('div', { class: 'segmented perf-compare', role: 'group', 'aria-labelledby': 'perf-compare-label' });
  dimensions.forEach(([key, label, title]) => compare.appendChild(el('button', {
    class: 'perf-compare-option', 'aria-pressed': String(filters.dimension === key), title, dataset: { dimension: key },
    onClick: () => {
      filters.dimension = key;
      compare.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.dimension === key)));
      update();
    },
  }, label)));

  const clearFilters = () => {
    filters.account = 'all';
    filters.period = 'all';
    accountControl.setValue('all');
    periodControl.setValue('all');
    update();
    // The button that was pressed is gone now: hand focus to a control that is still there.
    accountControl.focus();
  };

  function update() {
    const trades = reviewTrades(data.journals, { account: filters.account, ...periodRange(filters.period) });
    const summary = performanceSummary(trades);
    const account = data.accounts.find(item => item.id === filters.account);
    status.textContent = `${account ? accountLabel(account) : 'All accounts'} · ${periods.find(([key]) => key === filters.period)[1]} · ${plural(summary.total, 'closed trade')}`;
    if (!summary.total) {
      const filtered = filters.account !== 'all' || filters.period !== 'all';
      content.replaceChildren(emptyState('No closed trades in this view',
        filtered ? 'Choose another account or a wider period.' : 'Results appear once a trade is logged as a win, a loss or breakeven.',
        filtered ? el('button', { class: 'btn', onClick: clearFilters }, 'Clear filters') : logTrade()));
      return;
    }
    content.replaceChildren(
      summaryStats(summary),
      comparison(performanceGroups(trades, filters.dimension, data.strategies), filters.dimension),
      el('div', { class: 'perf-pair' }, outcomePanel(summary), qualityPanel(summary, trades.length - summary.total)));
  }

  root.append(
    el('div', { class: 'filter-bar', role: 'group', 'aria-label': 'Performance filters' },
      accountControl, periodControl,
      el('div', { class: 'perf-compare-field' }, el('span', { class: 'perf-compare-label', id: 'perf-compare-label' }, 'Compare by'), compare)),
    status, content);
  update();
}
