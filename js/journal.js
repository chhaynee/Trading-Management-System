/**
 * journal.js — The trade journal: filterable table / gallery, the trade detail
 * sheet and the entry form. (Records live in the `journals` store.)
 */

import { data, savejournal, deletejournal, strategyById, accountById, saveAccount, journalStrategyIds, executePlan } from './store.js';
import { openFormPanel, field, textInput, numberInput, textArea, select, toggleGroup, imageUpload, multiChips, readForm } from './forms.js';
import { el, INSTRUMENTS, TIMEFRAMES, icon, iconSVG, toast, fmtDate, fmtMoney, customSelect, imageLightbox, accountLabel, makeCardAccessible, openSheet, confirmDialog } from './utils.js';
import { uid } from './db.js';
import { reviewTrades, signedPnl, signedR, entryTimestamp, localDateValue, dayBoundary, periodRange, balanceAdjustments, journalAmount } from './review-model.js';

const defaultFilters = () => ({ strategy: 'all', account: 'all', result: 'all', instrument: 'all', search: '', from: '', to: '', period: 'all', sort: 'newest' });
let filters = defaultFilters();
let journalView = 'table';
try { journalView = localStorage.getItem('tms-journal-view') === 'gallery' ? 'gallery' : 'table'; } catch { /* Storage may be unavailable in private browsing. */ }
// Phones fold the filters behind a button; whether it is open survives re-renders.
let filtersOpen = false;
// Phones show trades as list rows instead of a table; re-draw when the width crosses over.
let phoneQuery = null;
let refreshResults = null;

// Signed P&L delta a journal entry contributes to its account.
function signedDelta(result, amount) {
  const amt = Math.abs(parseFloat(amount) || 0);
  if (result === 'win')  return amt;
  if (result === 'loss') return -amt;
  return 0;
}

async function applyBalanceChange(accountId, delta) {
  if (!accountId || !delta) return;
  const acct = accountById(accountId);
  if (!acct) return;
  const updated = { ...acct, capital: (parseFloat(acct.capital) || 0) + delta };
  await saveAccount(updated);
}

// ── Shared pieces of a trade's presentation ─────────────────────────────
const RESULTS = {
  win:  { label: 'Win',       tone: 'green' },
  loss: { label: 'Loss',      tone: 'red' },
  be:   { label: 'Breakeven', tone: 'gray' },
};

function pnlTone(value) { return value > 0 ? 'profit' : value < 0 ? 'loss' : 'neutral'; }
function money(value) { return fmtMoney(value, { sign: true, dp: 2 }); }
function rLabel(trade) {
  const value = signedR(trade);
  return value === null ? '—' : `${value > 0 ? '+' : ''}${Number(value.toFixed(2))}R`;
}
function directionWord(trade) { return trade.direction === 'short' ? 'Short' : 'Long'; }
function tradeDate(trade) { return fmtDate(entryTimestamp(trade)); }
// One spoken phrase for a trade: "XAU/USD short on Dec 1, 2026".
function describeTrade(trade) {
  return `${trade.instrument || 'trade'} ${directionWord(trade).toLowerCase()} on ${tradeDate(trade)}`;
}

function resultBadge(result) {
  const meta = RESULTS[result];
  return meta
    ? el('span', { class: 'badge', 'data-tone': meta.tone }, meta.label)
    : el('span', { class: 'neutral' }, '—');
}

// Direction never relies on colour: an arrow plus the word.
function directionMark(trade) {
  return el('span', { class: 'journal-dir' }, icon(trade.direction === 'short' ? 'arrow-down' : 'arrow-up', 12), directionWord(trade));
}

function strategyChips(trade, emptyLabel = '') {
  const strategies = journalStrategyIds(trade).map(strategyById).filter(Boolean);
  if (!strategies.length) {
    return emptyLabel
      ? el('span', { class: 'neutral' }, emptyLabel)
      : el('span', { class: 'neutral' }, el('span', { 'aria-hidden': 'true' }, '—'), el('span', { class: 'sr-only' }, 'No strategy'));
  }
  return el('span', { class: 'chip-row' }, ...strategies.map(s =>
    el('span', { class: 'chip', style: s.color ? { '--chip-color': s.color } : {} }, el('span', { class: 'chip-dot' }), s.name)
  ));
}

function journalEmpty({ glyph, title, text, cta, onClick, primary = false, role = null }) {
  return el('div', { class: 'empty-state', role },
    el('div', { class: 'empty-state-icon', 'aria-hidden': 'true', html: iconSVG(glyph, 44) }),
    el('h2', { class: 'empty-state-title' }, title),
    el('p', { class: 'empty-state-text' }, text),
    cta ? el('button', { class: 'btn' + (primary ? ' btn-primary' : ''), onClick }, cta) : null
  );
}

function tradeCount(n) { return `${n} ${n === 1 ? 'trade' : 'trades'}`; }

// ── Page ────────────────────────────────────────────────────────────────
export function renderJournalPage() {
  const root = document.querySelector('[data-page="journal"]');
  root.replaceChildren();
  refreshResults = null;
  const total = data.journals.length;

  if (!total) {
    root.appendChild(el('div', { class: 'page-head' }, el('div', {}, el('h1', { class: 'page-title' }, 'Journal'))));
    root.appendChild(journalEmpty({
      glyph: 'journal', title: 'No trades yet', text: 'Log a trade to start your journal. Screenshots and notes can be added later.',
      cta: 'Log trade', onClick: () => openJournalForm(), primary: true,
    }));
    return;
  }

  if (!phoneQuery) {
    phoneQuery = window.matchMedia('(max-width: 640px)');
    phoneQuery.addEventListener('change', () => refreshResults?.());
  }

  const count = el('p', { class: 'page-sub', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const results = el('div', { class: 'journal-content' });

  // Toolbar: title, count, and the view switch as the only action.
  const viewToggle = el('div', { class: 'segmented', role: 'group', 'aria-label': 'View' });
  [['table', 'Table', 'journal'], ['gallery', 'Gallery', 'grid']].forEach(([view, label, glyph]) => viewToggle.appendChild(el('button', {
    'aria-pressed': String(journalView === view), dataset: { view },
    onClick: () => {
      journalView = view;
      try { localStorage.setItem('tms-journal-view', view); } catch { /* View remains available for this session. */ }
      viewToggle.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === view)));
      updateResults();
    },
  }, icon(glyph), label)));
  root.appendChild(el('div', { class: 'page-head' },
    el('div', {}, el('h1', { class: 'page-title' }, 'Journal'), count),
    el('div', { class: 'page-actions' }, viewToggle)
  ));

  // Filter bar: search, then pop-up selects. Phones fold the selects behind "Filters".
  const searchInput = el('input', { type: 'search', value: filters.search, placeholder: 'Search trades', 'aria-label': 'Search trades',
    title: 'Search by instrument, notes, tags, account or strategy',
    onInput: e => { filters.search = e.target.value; updateResults(); } });
  const group = el('div', { class: 'journal-filter-group', id: 'journal-filter-group' });
  const toggleCount = el('span', { class: 'badge', 'data-tone': 'blue', hidden: true });
  const filterToggle = el('button', { class: 'btn journal-filter-toggle', 'aria-expanded': String(filtersOpen), 'aria-controls': group.id,
    onClick: () => { filtersOpen = !filtersOpen; syncFilterToggle(); } }, icon('filter'), 'Filters', toggleCount);
  const syncFilterToggle = () => {
    filterToggle.setAttribute('aria-expanded', String(filtersOpen));
    group.toggleAttribute('data-open', filtersOpen);
  };
  syncFilterToggle();

  group.appendChild(filterSelect('Account', 'account', [{ value: 'all', label: 'All accounts' }, ...data.accounts.map(a => ({ value: a.id, label: accountLabel(a) }))], () => updateResults()));
  group.appendChild(filterSelect('Strategy', 'strategy', [{ value: 'all', label: 'All strategies' }, ...data.strategies.map(s => ({ value: s.id, label: s.name }))], () => updateResults()));
  group.appendChild(filterSelect('Result', 'result', [
    { value: 'all', label: 'All results' },
    { value: 'win',  label: 'Wins' },
    { value: 'loss', label: 'Losses' },
    { value: 'be',   label: 'Breakeven' },
  ], () => updateResults()));
  const instruments = [...new Set([...INSTRUMENTS, ...data.journals.map(b => b.instrument).filter(Boolean)])];
  group.appendChild(filterSelect('Instrument', 'instrument', [{ value: 'all', label: 'All instruments' }, ...instruments.map(i => ({ value: i, label: i }))], () => updateResults()));

  const fromInput = el('input', { type: 'date', class: 'input', value: filters.from, 'aria-label': 'Trade date from' });
  const toInput = el('input', { type: 'date', class: 'input', value: filters.to, 'aria-label': 'Trade date to' });
  const periodOptions = [{ value: 'all', label: 'All time' }, { value: 'today', label: 'Today' }, { value: '7d', label: 'Last 7 days' }, { value: '30d', label: 'Last 30 days' }, { value: 'month', label: 'This month' }, { value: 'custom', label: 'Custom dates' }];
  let periodControl;
  const updateDates = () => {
    filters.from = fromInput.value;
    filters.to = toInput.value;
    filters.period = 'custom';
    periodControl.setValue('custom');
    updateResults();
  };
  fromInput.addEventListener('change', updateDates);
  toInput.addEventListener('change', updateDates);
  periodControl = customSelect(periodOptions, filters.period, period => {
    filters.period = period;
    if (period !== 'custom') {
      Object.assign(filters, periodRange(period));
      fromInput.value = filters.from;
      toInput.value = filters.to;
    }
    updateResults();
  });
  periodControl.setAttribute('aria-label', 'Period');
  periodControl.classList.add('journal-filter');
  group.appendChild(periodControl);
  // The two date fields only matter for a custom period.
  const dateRange = el('div', { class: 'journal-date-range', role: 'group', 'aria-label': 'Custom dates' },
    el('div', { class: 'input-group' }, el('span', { class: 'input-affix', 'aria-hidden': 'true' }, 'From'), fromInput),
    el('div', { class: 'input-group' }, el('span', { class: 'input-affix', 'aria-hidden': 'true' }, 'To'), toInput)
  );
  group.appendChild(dateRange);

  group.appendChild(filterSelect('Sort by', 'sort', [
    { value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' },
    { value: 'pnl-high', label: 'P&L: high to low' }, { value: 'pnl-low', label: 'P&L: low to high' },
    { value: 'r-high', label: 'R: high to low' }, { value: 'r-low', label: 'R: low to high' },
  ], () => updateResults()));

  const clearFilters = () => {
    filters = defaultFilters();
    searchInput.value = '';
    group.querySelectorAll('[data-filter-key]').forEach(control => control.setValue(filters[control.dataset.filterKey]));
    fromInput.value = '';
    toInput.value = '';
    periodControl.setValue('all');
    updateResults();
    // The button that was pressed is gone now: hand focus to a control that is still there.
    (filterToggle.getClientRects().length ? filterToggle : searchInput).focus();
  };
  const clearButton = el('button', { class: 'btn btn-ghost journal-clear', hidden: true, onClick: clearFilters }, 'Clear');
  group.appendChild(clearButton);

  root.appendChild(el('div', { class: 'filter-bar journal-filters', role: 'search', 'aria-label': 'Filter trades' },
    el('label', { class: 'search-field journal-search' }, icon('search'), searchInput),
    filterToggle,
    group
  ));
  root.appendChild(results);

  // Only replace results while typing, keeping the search input and its focus intact.
  function updateResults() {
    const filtered = reviewTrades(data.journals, filters, data);
    const activeFilters = ['strategy', 'account', 'result', 'instrument'].filter(key => filters[key] !== 'all').length
      + Number(filters.period !== 'all' || !!(filters.from || filters.to)) + Number(filters.sort !== 'newest');
    count.textContent = filtered.length === total ? tradeCount(total) : `${filtered.length} of ${tradeCount(total)}`;
    dateRange.hidden = filters.period !== 'custom';
    clearButton.hidden = !activeFilters && !filters.search.trim();
    toggleCount.hidden = !activeFilters;
    toggleCount.textContent = String(activeFilters);
    filterToggle.setAttribute('aria-label', activeFilters ? `Filters, ${activeFilters} active` : 'Filters');

    results.replaceChildren();
    if (filters.from && filters.to && filters.from > filters.to) {
      results.appendChild(journalEmpty({ glyph: 'calendar', title: 'End date is before the start date', text: 'Choose an end date on or after the start date.', role: 'status' }));
    } else if (!filtered.length) {
      results.appendChild(journalEmpty({ glyph: 'search', title: 'No trades match these filters', text: 'Try a wider date range or fewer filters.', cta: 'Clear filters', onClick: clearFilters }));
    } else if (journalView === 'gallery') {
      const grid = el('div', { class: 'grid-auto journal-gallery' });
      filtered.forEach(b => grid.appendChild(journalCard(b)));
      results.appendChild(grid);
    } else results.appendChild(phoneQuery.matches ? journalList(filtered) : journalTable(filtered));
  }
  refreshResults = updateResults;
  updateResults();
}

// Back-compat alias for any old imports.
export const renderjournalPage = renderJournalPage;

function filterSelect(label, key, options, onChange) {
  const control = customSelect(options, filters[key], (v) => { filters[key] = v; onChange(); });
  control.setAttribute('aria-label', label);
  control.classList.add('journal-filter');
  control.dataset.filterKey = key;
  return control;
}

// Desktop: one row per trade. The date is a real button (the row's keyboard
// handle); a click anywhere else on the row opens the same detail.
function journalTable(trades) {
  const body = el('tbody');
  trades.forEach(b => {
    const pnl = signedPnl(b);
    const account = accountLabel(accountById(b.accountId));
    body.appendChild(el('tr', { class: 'is-clickable', onClick: () => openJournalDetail(b) },
      el('td', {}, el('button', { class: 'journal-open', 'aria-label': `Open ${describeTrade(b)}` }, tradeDate(b))),
      el('td', { class: 'journal-cell-account' }, el('span', { class: 'truncate', title: account }, account)),
      el('td', {}, el('span', { class: 'journal-instrument' },
        el('span', { class: 'journal-inst' }, b.instrument || '—'),
        b.timeframe ? el('span', { class: 'journal-tf' }, b.timeframe) : null,
        directionMark(b)
      )),
      el('td', {}, strategyChips(b)),
      el('td', {}, resultBadge(b.result)),
      el('td', { class: 'num ' + pnlTone(pnl) }, money(pnl)),
      el('td', { class: 'num ' + pnlTone(signedR(b)) }, rLabel(b)),
      el('td', { class: 'journal-cell-edit' },
        el('button', { class: 'icon-btn', title: 'Edit trade', 'aria-label': `Edit ${describeTrade(b)}`,
          onClick: e => { e.stopPropagation(); openJournalForm(b); } }, el('span', { html: iconSVG('edit') }))
      )
    ));
  });
  const th = (label, cls = '') => el('th', { scope: 'col', class: cls }, label);
  return el('div', { class: 'table-wrap' }, el('table', { class: 'data-table journal-trades', 'aria-label': 'Trades' },
    el('thead', {}, el('tr', {},
      th('Date'), th('Account'), th('Instrument'), th('Strategy'), th('Result'), th('P&L', 'num'), th('R', 'num'),
      el('th', { scope: 'col' }, el('span', { class: 'sr-only' }, 'Edit'))
    )),
    body
  ));
}

// Phones: one list row per trade; a tap opens the detail (which holds Edit).
function journalList(trades) {
  const list = el('div', { class: 'list journal-trade-list', role: 'group', 'aria-label': 'Trades' });
  trades.forEach(b => {
    const pnl = signedPnl(b);
    const open = () => openJournalDetail(b);
    list.appendChild(makeCardAccessible(el('div', { class: 'list-row is-clickable', onClick: open },
      el('div', { class: 'list-row-main' },
        el('div', { class: 'list-row-title' }, el('span', { class: 'journal-row-title' },
          el('span', { class: 'journal-inst' }, b.instrument || '—'), directionMark(b), resultBadge(b.result)
        )),
        el('div', { class: 'list-row-sub' }, `${tradeDate(b)} · ${accountLabel(accountById(b.accountId))}`)
      ),
      el('div', { class: 'list-row-trail' }, el('span', { class: 'journal-row-figures' },
        el('span', { class: 'journal-row-pnl num ' + pnlTone(pnl) }, money(pnl)),
        el('span', { class: 'journal-row-r num' }, rLabel(b))
      ))
    ), open));
  });
  return list;
}

function journalCard(b) {
  const pnl = signedPnl(b);
  const src = b.screenshotPathUrl || b.screenshotPath;
  const open = () => openJournalDetail(b);
  return makeCardAccessible(el('article', { class: 'card card-flush is-clickable journal-card', onClick: open },
    el('div', { class: 'journal-card-shot' },
      src
        ? el('img', { src, loading: 'lazy', decoding: 'async', alt: '' })
        : el('div', { class: 'journal-card-noshot' }, icon('image', 24), el('span', {}, 'No screenshot'))
    ),
    el('div', { class: 'journal-card-body' },
      el('div', { class: 'journal-card-line' },
        el('span', { class: 'journal-card-title' }, el('span', { class: 'truncate' }, b.instrument || '—'), directionMark(b), resultBadge(b.result)),
        el('span', { class: 'journal-card-pnl num ' + pnlTone(pnl) }, money(pnl))
      ),
      el('div', { class: 'journal-card-line journal-card-meta' },
        el('span', { class: 'truncate' }, `${tradeDate(b)} · ${accountLabel(accountById(b.accountId))}`),
        el('span', { class: 'num' }, rLabel(b))
      )
    )
  ), open);
}

// ── Trade detail sheet ──────────────────────────────────────────────────
export function openJournalDetail(b) {
  const pnl = signedPnl(b);
  const shots = [
    b.screenshotPath ? { src: b.screenshotPathUrl || b.screenshotPath, caption: 'Entry', alt: 'Entry screenshot' } : null,
    b.exitScreenshotPath ? { src: b.exitScreenshotPathUrl || b.exitScreenshotPath, caption: 'Exit', alt: 'Exit screenshot' } : null,
  ].filter(Boolean);
  const stat = (label, value, extra = '') => el('div', { class: 'journal-stat' + (extra ? ' ' + extra : '') }, el('dt', {}, label), el('dd', {}, value));

  const errorBox = el('div', { class: 'form-error', role: 'alert', tabindex: '-1', hidden: true });
  const content = el('div', { class: 'journal-detail-content' },
    errorBox,
    shots.length
      ? el('div', { class: 'journal-shots' }, ...shots.map(shot => el('figure', { class: 'journal-shot' },
          el('figcaption', {}, shot.caption),
          el('button', { class: 'journal-shot-btn', 'aria-label': `Enlarge ${shot.alt.toLowerCase()}`, onClick: () => imageLightbox(shot.src, shot.alt) },
            el('img', { src: shot.src, alt: shot.alt, decoding: 'async' })
          )
        )))
      : el('div', { class: 'journal-shots-empty' }, icon('image', 20), 'No screenshots'),
    el('dl', { class: 'journal-stats' },
      stat('Result', resultBadge(b.result)),
      stat('P&L', el('span', { class: 'num ' + pnlTone(pnl) }, money(pnl))),
      stat('R', el('span', { class: 'num ' + pnlTone(signedR(b)) }, rLabel(b))),
      stat('Timeframe', b.timeframe || '—'),
      stat('Strategy', strategyChips(b, 'No strategy'), 'journal-stat-wide')
    ),
    el('section', { class: 'journal-notes' },
      el('h3', { class: 'journal-detail-label' }, 'Notes'),
      b.description
        ? el('p', { class: 'journal-notes-text' }, b.description)
        : el('p', { class: 'journal-notes-text neutral' }, 'No notes.'),
      (b.tags || []).length ? el('div', { class: 'chip-row journal-tags', 'aria-label': 'Tags' },
        ...b.tags.map(t => el('span', { class: 'chip' }, '#' + t))
      ) : null
    )
  );

  const deleteBtn = el('button', { class: 'btn btn-ghost-danger' }, 'Delete trade');
  const editBtn = el('button', { class: 'btn btn-primary', autofocus: '' }, 'Edit trade');
  const sheet = openSheet({
    title: `${b.instrument || 'Trade'} · ${directionWord(b)}`,
    content,
    footer: [deleteBtn, el('div', { class: 'sheet-foot-spacer' }), editBtn],
    size: 'lg',
    className: 'journal-detail',
  });

  // Date and account sit under the title in the sheet head.
  const title = sheet.sheet.querySelector('.sheet-title');
  const sub = el('p', { class: 'journal-detail-sub', id: title.id + '-sub' }, `${tradeDate(b)} · ${accountLabel(accountById(b.accountId))}`);
  const heading = el('div', { class: 'journal-detail-heading' });
  title.replaceWith(heading);
  heading.append(title, sub);
  sheet.sheet.setAttribute('aria-describedby', sub.id);

  editBtn.addEventListener('click', () => { sheet.close(); openJournalForm(b); });

  // Deleting here is the same two writes as deleting from the entry form: the
  // journal, then the account balance. The ledger keeps a retry from repeating
  // a step that already succeeded.
  const applied = new Map(b.accountId ? [[b.accountId, signedDelta(b.result, b.amount)]] : []);
  let deleted = false;
  let busy = false;
  deleteBtn.addEventListener('click', async () => {
    if (busy) return;
    if (!deleted) {
      const ok = await confirmDialog({ title: 'Delete this trade?', message: 'This cannot be undone.', confirmLabel: 'Delete trade', danger: true });
      if (!ok) return;
    }
    busy = true;
    deleteBtn.disabled = true;
    editBtn.disabled = true;
    errorBox.hidden = true;
    try {
      if (!deleted) { await deletejournal(b.id); deleted = true; }
      for (const step of balanceAdjustments(applied, null, 0)) {
        await applyBalanceChange(step.accountId, step.delta);
        applied.set(step.accountId, step.contribution);
      }
      toast('Trade deleted');
      sheet.close();
    } catch (err) {
      errorBox.textContent = deleted
        ? 'The trade was deleted, but the account balance was not updated. Press "Finish deleting" to retry.'
        : (err.message || 'Could not delete. Please retry.');
      errorBox.hidden = false;
      errorBox.focus();
      if (deleted) deleteBtn.textContent = 'Finish deleting';
    } finally {
      busy = false;
      deleteBtn.disabled = false;
      editBtn.disabled = deleted;
    }
  });
}

export function openJournalForm(existing = null, defaults = {}) {
  const base = existing ? { ...existing } : { result: 'win', direction: 'long', timeframe: 'H1', instrument: 'XAU/USD', accountId: data.activeAccountId || '', tags: [], strategyIds: [], ...defaults };
  // Keep one identity and a ledger of completed balance steps while this form is open.
  // A retry after a later request fails must not create a second journal or debit twice.
  const entryId = existing?.id || uid();
  const appliedContributions = new Map(existing?.accountId ? [[existing.accountId, signedDelta(existing.result, existing.amount)]] : []);
  let planLinked = false;
  let deleted = false;
  let operationInProgress = false;
  async function reconcileBalance(accountId = null, contribution = 0) {
    for (const step of balanceAdjustments(appliedContributions, accountId, contribution)) {
      await applyBalanceChange(step.accountId, step.delta);
      appliedContributions.set(step.accountId, step.contribution);
    }
  }
  const draftKey = `journal:${existing?.id || 'new'}`;
  let draft = {};
  try {
    const stored = JSON.parse(localStorage.getItem(`tms-draft:${draftKey}`) || 'null');
    const values = stored?.values;
    if (values && typeof values === 'object') {
      // Only hydrate form fields. Record identity, timestamps and metadata always come from the saved record.
      for (const key of ['accountId', 'instrument', 'timeframe', 'direction', 'entryDate', 'result', 'amount', 'rAchieved', 'screenshotPath', 'exitScreenshotPath', 'description', 'tagPending']) {
        if (typeof values[key] === 'string') draft[key] = values[key];
      }
      for (const key of ['strategyIds', 'tags']) {
        if (typeof values[key] === 'string') draft[key] = values[key].split(',').filter(Boolean);
      }
    }
  } catch { /* Malformed or unavailable drafts cannot prevent entry. */ }
  const b = { ...base, ...draft };
  if (Object.hasOwn(draft, 'strategyIds')) b.strategyId = draft.strategyIds[0] || null;
  const planId = defaults.planId || (existing && existing.planId) || null;
  const initialStrategyIds = journalStrategyIds(b);
  const stratOpts = data.strategies.map(s => ({ value: s.id, label: s.name }));
  const instrumentOptions = [...new Set([...INSTRUMENTS, b.instrument].filter(Boolean))].map(value => ({ value, label: value }));
  const timeframeOptions = [...new Set([...TIMEFRAMES, b.timeframe].filter(Boolean))].map(value => ({ value, label: value }));
  const acctOpts = [{ value: '', label: 'Unassigned' }, ...data.accounts.map(a => ({ value: a.id, label: accountLabel(a) }))];
  const resultToggle = toggleGroup({ name: 'result', value: b.result || 'win', options: [
    { value: 'win',  label: 'Win' },
    { value: 'loss', label: 'Loss' },
    { value: 'be',   label: 'Breakeven' }
  ]});

  const amountField = field('Amount', el('div', { class: 'input-group' },
    el('span', { class: 'input-affix', 'aria-hidden': 'true' }, '$'),
    numberInput({ name: 'amount', value: b.amount != null && b.amount !== '' ? Math.abs(Number(b.amount)) : '', step: 'any', min: 0, placeholder: '150' })
  ), 'Leave blank if unknown. Breakeven counts as zero in reviews.');
  const rAchievedField = field('R achieved', el('div', { class: 'input-group' },
    numberInput({ name: 'rAchieved', value: b.rAchieved != null && b.rAchieved !== '' ? Math.abs(Number(b.rAchieved)) : '', step: 'any', min: 0, placeholder: '2.8' }),
    el('span', { class: 'input-affix', 'aria-hidden': 'true' }, 'R')
  ), 'A loss with no R counts as -1R in reviews.');
  const amountRow = el('div', { class: 'form-row' }, amountField, rAchievedField);

  function syncResultFields(result) {
    rAchievedField.style.display = result === 'be' ? 'none' : '';
    const amountLabel = amountField.querySelector('.form-label');
    if (amountLabel) {
      amountLabel.textContent = result === 'loss' ? 'Amount lost' : result === 'be' ? 'Amount' : 'Amount won';
    }
  }
  syncResultFields(b.result || 'win');
  resultToggle.querySelectorAll('.toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const v = resultToggle.querySelector('input[type=hidden]').value;
      syncResultFields(v);
    });
  });

  const body = el('div', {},
    Object.keys(draft).length ? el('p', { class: 'form-help', role: 'status' }, 'Your unsaved draft was restored.') : null,
    field('Account', select({ name: 'accountId', value: b.accountId || '', options: acctOpts })),
    row(
      field('Instrument', select({ name: 'instrument', value: b.instrument || 'XAU/USD', options: instrumentOptions })),
      field('Timeframe',  select({ name: 'timeframe',  value: b.timeframe || 'H1', options: timeframeOptions }))
    ),
    row(
      field('Direction', toggleGroup({ name: 'direction', value: b.direction || 'long', options: [
        { value: 'long', label: 'Long' }, { value: 'short', label: 'Short' }
      ]})),
      field('Entry date', textInput({ name: 'entryDate', type: 'date', required: true, value: typeof b.entryDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.entryDate) ? b.entryDate : localDateValue(b.entryDate || Date.now()) }))
    ),
    field('Result', resultToggle),
    amountRow,
    field('Strategies', stratOpts.length
      ? multiChips({ name: 'strategyIds', values: initialStrategyIds, options: stratOpts })
      : el('div', { class: 'form-empty-note' }, 'No strategies yet. Add one on the Strategies page.')),
    el('details', { class: 'form-details', open: !!(b.screenshotPath || b.exitScreenshotPath) },
      el('summary', {}, 'Screenshots'),
      row(
        field('Entry screenshot', imageUpload({ name: 'screenshotPath', value: b.screenshotPath || '' })),
        field('Exit screenshot', imageUpload({ name: 'exitScreenshotPath', value: b.exitScreenshotPath || '' }), 'You can add this later.')
      )
    ),
    el('details', { class: 'form-details', open: !!(b.description || b.tags?.length) },
      el('summary', {}, 'Notes and tags'),
      field('Notes', textArea({ name: 'description', value: b.description || '', rows: 4, placeholder: 'What you saw, why you entered, how it played out…' })),
      field('Tags', tagInput({ name: 'tags', values: b.tags || [], pending: b.tagPending || '' }), 'Press Enter to add a tag.')
    )
  );
  openFormPanel({
    title: existing ? 'Edit trade' : 'Log trade',
    body,
    width: 760,
    draftKey,
    submitLabel: 'Save trade',
    onDelete: existing ? async () => {
      if (operationInProgress) throw new Error('Wait for the current save to finish.');
      operationInProgress = true;
      try {
        if (!deleted) { await deletejournal(entryId); deleted = true; }
        await reconcileBalance();
        toast('Trade deleted');
      } finally { operationInProgress = false; }
    } : null,
    onSubmit: async (form) => {
      if (operationInProgress) throw new Error('Wait for the current request to finish.');
      if (deleted) throw new Error('This trade was deleted. Retry Delete to finish updating the account balance.');
      operationInProgress = true;
      try {
        const raw = readForm(form, ['tags', 'strategyIds'], []);
        if (!['win', 'loss', 'be'].includes(raw.result)) throw new Error('Choose a trade result.');
        const entryDate = dayBoundary(raw.entryDate);
        if (entryDate === null) throw new Error('Choose a valid trade date.');
        if (raw.accountId && !accountById(raw.accountId)) throw new Error('Choose an existing account or Unassigned.');
        if (raw.rAchieved && (!Number.isFinite(Number(raw.rAchieved)) || Number(raw.rAchieved) < 0)) throw new Error('Enter an R value of zero or more.');

        const newResult = raw.result;
        const newAmount = journalAmount(raw.amount);
        const newAccountId = raw.accountId || null;
        const newStrategyIds = Array.isArray(raw.strategyIds) ? raw.strategyIds.filter(Boolean) : [];

        const obj = {
          ...base,
          id: entryId,
          planId: planId || b.planId || null,
          strategyIds: newStrategyIds,
          strategyId: newStrategyIds[0] || null,
          accountId: newAccountId,
          instrument: raw.instrument,
          timeframe: raw.timeframe,
          direction: raw.direction,
          entryDate: existing && raw.entryDate === localDateValue(existing.entryDate || existing.createdAt) ? existing.entryDate || entryDate : entryDate,
          result: newResult,
          rAchieved: newResult === 'be' ? 0 : newResult === 'loss' ? (Math.abs(parseFloat(raw.rAchieved)) || 0) : (parseFloat(raw.rAchieved) || 0),
          amount: newAmount,
          screenshotPath: raw.screenshotPath || '',
          exitScreenshotPath: raw.exitScreenshotPath || '',
          description: raw.description,
          tags: [...new Set([...(raw.tags || []), (raw.tagPending || '').trim().replace(/^#/, '')].filter(Boolean))],
        };
        const savedJournal = await savejournal(obj);

        // Link once per successful request, keeping retries safe if a later balance request fails.
        if (planId && !existing && !planLinked) {
          await executePlan(planId, savedJournal.id);
          planLinked = true;
        }

        await reconcileBalance(newAccountId, signedDelta(newResult, newAmount));
        toast(existing ? 'Trade updated' : 'Trade saved');
      } finally { operationInProgress = false; }
    }
  });
}

// Back-compat alias for older imports.
export const openjournalForm = openJournalForm;

function tagInput({ name, values = [], pending = '' }) {
  const selected = new Set(values);
  const wrap = el('div', { class: 'tag-input' });
  const hidden = el('input', { type: 'hidden', name, value: Array.from(selected).join(',') });
  const list = el('div', { class: 'tag-list' });
  const input = el('input', { type: 'text', class: 'text-input tag-text', name: 'tagPending', value: pending, 'aria-label': 'New tag', placeholder: 'patient' });
  function render() {
    list.innerHTML = '';
    Array.from(selected).forEach(t => {
      list.appendChild(el('span', { class: 'chip' }, '#' + t,
        el('button', { type: 'button', class: 'chip-remove', 'aria-label': `Remove tag ${t}`, onClick: () => { selected.delete(t); hidden.value = Array.from(selected).join(','); hidden.dispatchEvent(new Event('change', { bubbles: true })); render(); input.focus(); } }, el('span', { html: iconSVG('x', 10) }))
      ));
    });
  }
  function addTag() {
    const value = input.value.trim().replace(/^#/, '');
    if (value) { selected.add(value); input.value = ''; hidden.value = Array.from(selected).join(','); hidden.dispatchEvent(new Event('change', { bubbles: true })); render(); }
    input.focus();
  }
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } });
  wrap.appendChild(list);
  wrap.appendChild(el('div', { class: 'tag-entry-row', style: { display: 'flex', gap: '8px' } }, input,
    el('button', { type: 'button', class: 'btn', onClick: addTag }, 'Add')
  ));
  wrap.appendChild(hidden);
  render();
  return wrap;
}

function row(...c) { return el('div', { class: 'form-row' }, ...c); }
