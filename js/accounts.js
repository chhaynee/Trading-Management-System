/**
 * accounts.js — CRUD + list / detail rendering for trading accounts.
 */

import { data, saveAccount, deleteAccount, strategyById, setActiveAccount, journalStrategyIds } from './store.js';
import { openFormPanel, field, textInput, numberInput, select, multiChips, toggleGroup, readForm } from './forms.js';
import { el, ACCOUNT_TYPES, ACCOUNT_STATUSES, initials, fmtMoney, fmtPct, fmtDate, icon, iconSVG, toast, sparkline, confirmDialog } from './utils.js';
import { accountStatus, accountPnl, accountPhase, canSelectAccount, ACCOUNT_PHASES, filterAccounts } from './account-model.js';
import { go, current } from './router.js';
import { openJournalForm, openJournalDetail } from './journal.js';

const defaultAccountFilters = () => ({ search: '', status: 'all', type: 'all', company: 'all', phase: 'all', strategy: 'all', sort: 'newest' });
let accountFilters = defaultAccountFilters();
let accountFiltersExpanded = null;

const EXTRA_FILTERS = ['type', 'company', 'phase', 'strategy'];
const RESULT_LABELS = { win: 'Win', loss: 'Loss', be: 'Breakeven' };

// ── Shared pieces of the list card and the detail page ───────────────────

function accountType(a) { return ACCOUNT_TYPES[a.type] || ACCOUNT_TYPES['own-funds']; }
function accountTitle(a) { return a.displayName || a.name || 'Untitled'; }
function countLabel(n, word) { return `${n} ${word}${n === 1 ? '' : 's'}`; }
function cents(n) { return Math.round((Number(n) || 0) * 100) / 100 || 0; }

/** Company and a masked number; the record id stands in when there is no number. */
function accountSubline(a) {
  const number = a.accountNumber ? '••' + String(a.accountNumber).slice(-4) : '#' + String(a.id || '').slice(-5);
  return [a.company || a.broker, number].filter(Boolean).join(' · ');
}

function accountAvatar(a) {
  const type = accountType(a);
  return el('span', { class: 'account-avatar', 'aria-hidden': 'true', style: { background: type.bg, color: type.fg } }, initials(a.company || a.name));
}

function accountStatusBadge(a) {
  const status = ACCOUNT_STATUSES[accountStatus(a)];
  return el('span', { class: 'badge', 'data-tone': status.tone }, status.label);
}

function activeBadge() {
  return el('span', { class: 'badge', 'data-tone': 'blue', title: 'New trades are logged to this account by default' }, icon('check', 12), 'Active account');
}

function signedPct(n) {
  const rounded = Math.round(n * 10) / 10 || 0;
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

/** Change since the starting balance: a direction mark, a sign and the figure. */
function balanceChange(pnl, pct) {
  const tone = pnl > 0 ? 'profit' : pnl < 0 ? 'loss' : 'neutral';
  return el('span', { class: 'delta ' + tone },
    pnl ? icon(pnl > 0 ? 'triangle-up' : 'triangle-down', 9) : null,
    fmtMoney(pnl, { sign: true, dp: 2 }) + (pct === null ? '' : ` (${signedPct(pct)})`)
  );
}

// Drawdown-used calculation — mirrors dashboard.accountStripCard.
// Returns { ddUsed: 0..100, maxLossDollars: number|null }.
function computeDDUsed(a) {
  const pnl = (a.capital || 0) - (a.startingCapital || 0);
  const maxLossDollars = a.rules?.maxLossPct
    ? (a.startingCapital * a.rules.maxLossPct / 100)
    : null;
  const ddUsed = a.startingCapital && maxLossDollars
    ? Math.min(100, Math.max(0, Math.abs(Math.min(0, pnl)) / maxLossDollars * 100))
    : 0;
  return { ddUsed, maxLossDollars };
}

function meterBlock({ label, pct, state = null, valueText }) {
  return el('div', { class: 'account-meter' },
    el('div', { class: 'account-meter-head' },
      el('span', { class: 'account-meter-label' }, label),
      el('span', { class: 'num' }, valueText)
    ),
    el('div', { class: 'meter', 'data-state': state, role: 'meter', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct)), 'aria-valuetext': valueText },
      el('div', { class: 'meter-fill', style: { '--value': pct.toFixed(1) + '%' } })
    )
  );
}

/**
 * The account's rules as "used of limit" meters, plus chips for the rules
 * that have no dollar figure to compare with. The meter colour is display
 * only: the figures beside it carry the information.
 */
function accountRules(a) {
  const rules = a.rules || {};
  const start = Number(a.startingCapital) || 0;
  const pnl = accountPnl(a);
  const meters = [];
  const chips = [];
  const { ddUsed, maxLossDollars } = computeDDUsed(a);
  if (start && maxLossDollars) {
    const used = Math.abs(Math.min(0, pnl));
    meters.push(meterBlock({
      label: `Max loss ${rules.maxLossPct}%`,
      pct: ddUsed,
      state: ddUsed >= 100 ? 'critical' : ddUsed >= 80 ? 'warning' : ddUsed >= 50 ? 'caution' : 'safe',
      valueText: `${fmtMoney(used, { dp: 0 })} used of ${fmtMoney(maxLossDollars, { dp: 0 })}`,
    }));
  } else if (rules.maxLossPct) {
    chips.push(`Max loss ${rules.maxLossPct}%`);
  }
  if (start && rules.targetPct) {
    const target = start * rules.targetPct / 100;
    const made = Math.max(0, pnl);
    meters.push(meterBlock({
      label: `Profit target ${rules.targetPct}%`,
      pct: Math.min(100, made / target * 100),
      valueText: `${fmtMoney(made, { dp: 0 })} of ${fmtMoney(target, { dp: 0 })}`,
    }));
  } else if (rules.targetPct) {
    chips.push(`Profit target ${rules.targetPct}%`);
  }
  if (rules.dailyLossPct) chips.unshift(`Daily loss ${rules.dailyLossPct}%`);
  if (rules.maxRiskPct) chips.push(`Max risk ${rules.maxRiskPct}%`);
  return { meters, chips: chips.map(text => el('span', { class: 'chip' }, text)) };
}

function strategyChipContent(s) {
  return [el('span', { class: 'chip-dot' }), el('span', { class: 'truncate' }, s.name)];
}

function activateAccount(a) {
  setActiveAccount(a.id);
  toast(`${accountTitle(a)} is now the active account`);
}

// ── List ─────────────────────────────────────────────────────────────────

export function renderAccountsPage() {
  const root = document.querySelector('[data-page="accounts"]');
  root.innerHTML = '';
  const resultCount = el('p', { class: 'page-sub', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  root.appendChild(el('div', { class: 'page-head' },
    el('div', {},
      el('h1', { class: 'page-title' }, 'Accounts'),
      data.accounts.length ? resultCount : null
    ),
    el('div', { class: 'page-actions' },
      el('button', { class: 'btn btn-primary', onClick: () => openAccountForm() }, icon('plus'), 'New account')
    )
  ));

  if (!data.accounts.length) {
    root.appendChild(emptyState('No accounts yet', 'Add a challenge, funded or personal account to track its balance and rules.', 'New account', () => openAccountForm(), { icon: 'accounts' }));
    return;
  }
  const companies = [...new Set(data.accounts.flatMap(a => [a.company, a.broker]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  // An edited/deleted option must never leave a hidden, impossible filter behind.
  if (accountFilters.company !== 'all' && !companies.includes(accountFilters.company)) accountFilters.company = 'all';
  if (accountFilters.strategy !== 'all' && !data.strategies.some(s => s.id === accountFilters.strategy)) accountFilters.strategy = 'all';

  // Scope bar: every status that has accounts (and the one in use, so it can always be switched off).
  const statusButtons = new Map();
  const scope = el('div', { class: 'segmented accounts-scope-track', role: 'group', 'aria-label': 'Filter accounts by status' });
  for (const [value, label] of [['all', 'All'], ...Object.entries(ACCOUNT_STATUSES).map(([key, status]) => [key, status.label])]) {
    const count = value === 'all' ? data.accounts.length : data.accounts.filter(a => accountStatus(a) === value).length;
    if (!count && value !== 'all' && accountFilters.status !== value) continue;
    const button = el('button', { 'aria-label': `${label}: ${countLabel(count, 'account')}`, 'aria-pressed': String(accountFilters.status === value), onClick: () => {
      accountFilters.status = value;
      updateResults();
    } }, label, el('span', { class: 'accounts-scope-count num' }, count));
    statusButtons.set(value, button);
    scope.appendChild(button);
  }

  const results = el('div', { class: 'accounts-results', id: 'accounts-results' });
  const reset = el('button', { class: 'btn btn-ghost', onClick: clearFilters }, 'Reset filters');
  const selects = new Map();
  const search = el('input', { type: 'search', name: 'accountSearch', value: accountFilters.search, 'aria-label': 'Search accounts',
    placeholder: 'Search accounts', autocomplete: 'off', 'aria-controls': 'accounts-results', onInput: event => {
      accountFilters.search = event.target.value;
      updateResults();
    } });
  const extraCount = () => EXTRA_FILTERS.filter(key => accountFilters[key] !== 'all').length;
  const more = el('div', { class: 'accounts-more-filters', id: 'accounts-more-filters', role: 'group', 'aria-label': 'More filters' },
    filterControl('Account type', 'type', [['all', 'All types'], ...Object.entries(ACCOUNT_TYPES).map(([key, type]) => [key, type.label])]),
    filterControl('Company or broker', 'company', [['all', 'All companies'], ...companies.map(company => [company, company])]),
    filterControl('Challenge phase', 'phase', [['all', 'All phases'], ...Object.entries(ACCOUNT_PHASES), ['none', 'No challenge phase']]),
    filterControl('Strategy', 'strategy', [['all', 'All strategies'], ...data.strategies.map(strategy => [strategy.id, strategy.name])])
  );
  const moreButton = el('button', { class: 'btn', 'aria-controls': 'accounts-more-filters', onClick: () => {
    accountFiltersExpanded = more.hidden;
    syncMore();
  } });
  if (accountFiltersExpanded === null && extraCount() > 0) accountFiltersExpanded = true;

  root.appendChild(el('section', { class: 'filter-bar', 'aria-label': 'Search and filter accounts' },
    el('div', { class: 'accounts-scope' }, scope),
    el('label', { class: 'search-field accounts-search' }, icon('search'), search),
    filterControl('Sort accounts', 'sort', [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['name', 'Name A–Z'], ['balance-high', 'Highest balance'], ['pnl-high', 'Highest P&L'], ['pnl-low', 'Lowest P&L']]),
    moreButton,
    reset,
    more
  ));
  root.appendChild(results);
  updateResults();

  function filterControl(label, key, options) {
    const control = el('select', { class: 'select accounts-filter-select', name: `account-${key}`, 'aria-label': label, 'aria-controls': 'accounts-results', onChange: event => {
      accountFilters[key] = event.target.value;
      updateResults();
    } }, ...options.map(([value, text]) => el('option', { value }, text)));
    control.value = accountFilters[key];
    selects.set(key, control);
    return control;
  }

  function syncMore() {
    const open = Boolean(accountFiltersExpanded);
    const count = extraCount();
    more.hidden = !open;
    moreButton.setAttribute('aria-expanded', String(open));
    moreButton.replaceChildren(icon('filter'), 'More filters',
      count ? el('span', { class: 'badge', 'data-tone': 'blue' }, count, el('span', { class: 'sr-only' }, ' in use')) : '');
  }

  function clearFilters() {
    accountFilters = defaultAccountFilters();
    search.value = '';
    selects.forEach((control, key) => { control.value = accountFilters[key]; });
    updateResults();
    search.focus({ preventScroll: true });
  }

  function updateResults() {
    const matches = filterAccounts(data.accounts, accountFilters, data.strategies);
    const total = data.accounts.length;
    const activeCount = extraCount() + Number(accountFilters.status !== 'all') + Number(Boolean(accountFilters.search.trim()));
    resultCount.textContent = matches.length === total ? countLabel(total, 'account') : `${matches.length} of ${countLabel(total, 'account')}`;
    reset.hidden = !activeCount && accountFilters.sort === 'newest';
    syncMore();
    statusButtons.forEach((button, status) => button.setAttribute('aria-pressed', String(status === accountFilters.status)));
    results.replaceChildren();
    if (!matches.length) {
      results.appendChild(emptyState('No matching accounts', 'Try another search, or reset the filters to see every account.', 'Reset filters', clearFilters, { icon: 'search', ctaIcon: null, primary: false }));
      return;
    }
    results.appendChild(el('div', { class: 'grid-auto' }, ...matches.map(accountCard)));
  }
}

function accountCard(a) {
  const pnl = cents(accountPnl(a));
  const start = Number(a.startingCapital) || 0;
  const strategies = (a.strategyIds || []).map(strategyById).filter(Boolean);
  const isActive = data.activeAccountId === a.id;
  const phase = accountPhase(a);
  const { meters, chips } = accountRules(a);

  return el('article', { class: 'card is-clickable account-card', 'data-account-id': a.id },
    el('header', { class: 'account-card-head' },
      accountAvatar(a),
      el('div', { class: 'account-card-id' },
        el('h2', { class: 'account-card-name' }, el('a', { class: 'account-card-link', href: '#accounts/' + a.id, title: a.name }, accountTitle(a))),
        el('p', { class: 'account-card-sub' }, accountSubline(a))
      ),
      accountStatusBadge(a)
    ),
    el('div', { class: 'stat' },
      el('span', { class: 'stat-label' }, 'Balance'),
      el('div', { class: 'account-card-figure' },
        el('span', { class: 'stat-value' }, fmtMoney(a.capital || 0, { dp: 2 })),
        balanceChange(pnl, start ? pnl / start * 100 : null)
      )
    ),
    meters.length ? el('div', { class: 'account-meters' }, ...meters) : null,
    chips.length || strategies.length ? el('div', { class: 'chip-row' },
      ...chips,
      ...strategies.slice(0, 3).map(s => el('span', { class: 'chip', style: { '--chip-color': s.color } }, ...strategyChipContent(s))),
      strategies.length > 3 ? el('span', { class: 'chip', title: strategies.slice(3).map(s => s.name).join(', ') }, `+${strategies.length - 3}`) : null
    ) : null,
    el('footer', { class: 'card-actions account-card-foot' },
      el('span', { class: 'account-card-type' }, [accountType(a).label, ACCOUNT_PHASES[phase] || phase].filter(Boolean).join(' · ')),
      isActive
        ? activeBadge()
        : canSelectAccount(a)
          ? el('button', { class: 'btn btn-tinted btn-sm account-card-action', title: 'Log new trades to this account by default', onClick: () => {
              activateAccount(a);
              // The page re-renders on the store change: put focus back on this account.
              document.querySelector(`[data-account-id="${CSS.escape(a.id)}"] .account-card-link`)?.focus({ preventScroll: true });
            } }, 'Set active')
          : null
    )
  );
}

// ── Form ─────────────────────────────────────────────────────────────────

export function openAccountForm(existing = null) {
  const a = existing || { type: 'prop-challenge', status: 'active', strategyIds: [], rules: {} };
  const typeOpts = Object.entries(ACCOUNT_TYPES).map(([v, c]) => ({ value: v, label: c.label }));
  const statusOpts = Object.entries(ACCOUNT_STATUSES).map(([v, c]) => ({ value: v, label: c.label }));
  const strategyOptions = data.strategies.map(s => ({ value: s.id, label: s.name }));

  // Dynamic type-specific fields container
  const typeSpecific = el('div', { class: 'form-type-specific' });
  const typeInput = toggleGroup({ name: 'type', value: a.type, options: typeOpts });

  function renderTypeFields(type) {
    typeSpecific.innerHTML = '';
    const r = a.rules || {};
    const common = [];
    if (type === 'prop-challenge') {
      common.push(
        field('Challenge tier', textInput({ name: 'tier', value: a.tier || '', placeholder: 'e.g. 10K / 25K / 100K' })),
        field('Phase', select({ name: 'phase', value: a.phase || 'phase1', options: [
          { value: 'phase1', label: 'Phase 1' }, { value: 'phase2', label: 'Phase 2' }, { value: 'funded', label: 'Funded' }
        ]})),
        row(
          field('Daily loss %',  numberInput({ name: 'dailyLossPct', value: r.dailyLossPct ?? 5, step: '0.1' })),
          field('Max loss %',    numberInput({ name: 'maxLossPct',   value: r.maxLossPct ?? 10, step: '0.1' }))
        ),
        row(
          field('Profit target %', numberInput({ name: 'targetPct',  value: r.targetPct ?? 8, step: '0.1' })),
          field('Max risk per trade %', numberInput({ name: 'maxRiskPct', value: r.maxRiskPct ?? 1, step: '0.1' }))
        )
      );
    } else if (type === 'prop-instant') {
      common.push(
        row(
          field('Daily loss %', numberInput({ name: 'dailyLossPct', value: r.dailyLossPct ?? 3, step: '0.1' })),
          field('Max loss %',   numberInput({ name: 'maxLossPct', value: r.maxLossPct ?? 6, step: '0.1' }))
        ),
        row(
          field('Payout schedule', select({ name: 'payoutSchedule', value: r.payoutSchedule || 'biweekly', options: [
            { value: 'weekly',  label: 'Weekly' },
            { value: 'biweekly', label: 'Bi-weekly' },
            { value: 'monthly', label: 'Monthly' },
          ]})),
          field('Payout split %', numberInput({ name: 'payoutSplit', value: r.payoutSplit ?? 80, step: '1' }))
        )
      );
    } else if (type === 'own-funds') {
      common.push(
        field('Risk appetite', toggleGroup({ name: 'riskAppetite', value: a.riskAppetite || 'moderate', options: [
          { value: 'conservative', label: 'Conservative' },
          { value: 'moderate', label: 'Moderate' },
          { value: 'aggressive', label: 'Aggressive' },
        ]})),
        field('Personal daily stop %', numberInput({ name: 'dailyLossPct', value: r.dailyLossPct ?? 3, step: '0.1' }))
      );
    } else if (type === 'ea-robot') {
      common.push(
        field('EA name', textInput({ name: 'eaName', value: a.eaName || '', placeholder: 'e.g. GoldPulse v2' })),
        field('Broker', textInput({ name: 'broker', value: a.broker || '', placeholder: 'e.g. ICMarkets' })),
        field('VPS host', textInput({ name: 'vps', value: a.vps || '', placeholder: 'Optional' })),
        field('Daily loss %', numberInput({ name: 'dailyLossPct', value: r.dailyLossPct ?? 5, step: '0.1' }))
      );
    }
    common.forEach(c => typeSpecific.appendChild(c));
    typeSpecific.hidden = !common.length;
  }

  // Hook toggle changes
  const toggleWrap = typeInput;
  toggleWrap.addEventListener('click', () => {
    setTimeout(() => {
      const t = toggleWrap.querySelector('input[type=hidden]').value;
      renderTypeFields(t);
    }, 0);
  });
  renderTypeFields(a.type);

  const body = el('div', {},
    field('Account name', textInput({ name: 'name', value: a.name || '', placeholder: 'e.g. FTMO 100K Phase 1', required: true })),
    field('Short display name', textInput({ name: 'displayName', value: a.displayName || '', placeholder: 'e.g. Prime 2K challenge 1' }), 'Optional. The account name and number are kept.'),
    field('Account type', typeInput),
    row(
      field('Company or broker', textInput({ name: 'company', value: a.company || '', placeholder: 'e.g. FTMO' })),
      field('Account number', textInput({ name: 'accountNumber', value: a.accountNumber || '', placeholder: 'Optional' }))
    ),
    row(
      field('Starting capital', numberInput({ name: 'startingCapital', value: a.startingCapital ?? '', placeholder: 'USD', step: '1', required: true })),
      field('Current balance',  numberInput({ name: 'capital',         value: a.capital         ?? '', placeholder: 'USD', step: '0.01' }))
    ),
    field('Account status', toggleGroup({ name: 'status', value: a.status || 'active', options: statusOpts }), 'Passed and blown accounts stay available for review.'),
    typeSpecific,
    sectionHeader('Strategies'),
    strategyOptions.length
      ? multiChips({ name: 'strategyIds', values: a.strategyIds || [], options: strategyOptions })
      : el('div', { class: 'form-empty-note' }, 'Create a strategy first to link it here.')
  );

  openFormPanel({
    title: existing ? 'Edit account' : 'New account',
    body,
    width: 600,
    submitLabel: existing ? 'Save changes' : 'Create account',
    onSubmit: async (form) => {
      const raw = readForm(form, ['strategyIds']);
      const obj = {
        ...a,
        name: raw.name,
        displayName: raw.displayName?.trim() || null,
        type: raw.type,
        company: raw.company,
        accountNumber: raw.accountNumber,
        startingCapital: parseFloat(raw.startingCapital) || parseFloat(raw.capital) || 0,
        capital: parseFloat(raw.capital || raw.startingCapital) || 0,
        status: raw.status,
        strategyIds: raw.strategyIds || [],
        tier: raw.tier,
        phase: raw.phase,
        riskAppetite: raw.riskAppetite,
        eaName: raw.eaName,
        broker: raw.broker,
        vps: raw.vps,
        rules: {
          dailyLossPct: parseFloat(raw.dailyLossPct) || null,
          maxLossPct:   parseFloat(raw.maxLossPct)   || null,
          targetPct:    parseFloat(raw.targetPct)    || null,
          maxRiskPct:   parseFloat(raw.maxRiskPct)   || null,
          payoutSchedule: raw.payoutSchedule,
          payoutSplit:  parseFloat(raw.payoutSplit)  || null,
        },
      };
      await saveAccount(obj);
      toast(existing ? 'Account updated' : 'Account created');
    }
  });
}

function row(...children) { return el('div', { class: 'form-row' }, ...children); }
function sectionHeader(label) { return el('div', { class: 'form-section' }, label); }

// ── Detail ───────────────────────────────────────────────────────────────

async function confirmDeleteAccount(a, tradeCount) {
  const ok = await confirmDialog({
    title: 'Delete this account?',
    message: `${accountTitle(a)} will be removed. ${tradeCount ? `Its ${countLabel(tradeCount, 'trade')} stay${tradeCount === 1 ? 's' : ''} in the journal without an account. ` : ''}This cannot be undone.`,
    confirmLabel: 'Delete account',
    danger: true,
  });
  if (!ok) return;
  try {
    await deleteAccount(a.id);
    toast('Account deleted');
    if (current()?.name === 'accounts' && current()?.param === a.id) go('accounts');
  } catch (err) {
    toast(err?.message || 'Could not delete the account. Please retry.', 'error');
  }
}

export function renderAccountDetail(id) {
  const root = document.querySelector('[data-page="accounts"]');
  const a = data.accounts.find(x => x.id === id);
  if (!a) { go('accounts'); return; }
  const type = accountType(a);
  const strategies = (a.strategyIds || []).map(strategyById).filter(Boolean);
  const trades = data.journals.filter(b => b.accountId === a.id);
  const wins = trades.filter(t => t.result === 'win').length;
  const losses = trades.filter(t => t.result === 'loss').length;
  const be = trades.filter(t => t.result === 'be').length;
  const decided = wins + losses;
  const winRate = decided ? (wins / decided) * 100 : 0;
  const rSum = trades.reduce((s, t) => s + (parseFloat(t.rAchieved) || 0) * (t.result === 'loss' ? -1 : t.result === 'be' ? 0 : 1), 0);
  const avgR = trades.length ? rSum / trades.length : 0;
  const amountSum = trades.reduce((s, t) => {
    const amt = Math.abs(parseFloat(t.amount) || 0);
    if (t.result === 'win') return s + amt;
    if (t.result === 'loss') return s - amt;
    return s;
  }, 0);
  const pnl = cents((a.capital || 0) - (a.startingCapital || 0));
  const pnlPct = a.startingCapital ? (pnl / a.startingCapital) * 100 : 0;
  const isActive = data.activeAccountId === a.id;
  const phase = accountPhase(a);
  const { meters, chips } = accountRules(a);
  const signedR = n => (n > 0 ? '+' : '') + n.toFixed(2) + 'R';
  const logTrade = () => openJournalForm(null, { accountId: a.id });

  const curve = accountEquityCurve(trades, a.startingCapital || 0);

  root.innerHTML = '';
  root.appendChild(el('div', { class: 'page-head account-detail-head' },
    el('button', { class: 'back-link account-detail-back', onClick: () => go('accounts') }, icon('chevron-left', 14), 'Accounts'),
    el('div', { class: 'strategy-detail-title account-detail-title' },
      accountAvatar(a),
      el('h1', { class: 'page-title', title: a.name }, accountTitle(a))
    ),
    el('div', { class: 'page-actions account-detail-actions' },
      !isActive && canSelectAccount(a)
        ? el('button', { class: 'btn btn-tinted', title: 'Log new trades to this account by default', onClick: () => activateAccount(a) }, 'Set active')
        : null,
      el('button', { class: 'btn account-detail-action', 'aria-label': 'Edit account', onClick: () => openAccountForm(a) },
        icon('edit'), el('span', { class: 'account-detail-action-label' }, 'Edit')),
      el('button', { class: 'btn btn-ghost-danger account-detail-action', 'aria-label': 'Delete account', onClick: () => confirmDeleteAccount(a, trades.length) },
        icon('trash'), el('span', { class: 'account-detail-action-label' }, 'Delete'))
    )
  ));

  const pnlTone = pnl > 0 ? 'profit' : pnl < 0 ? 'loss' : 'neutral';
  const detail = el('div', { class: 'account-detail' },
    el('div', { class: 'chip-row' },
      isActive ? activeBadge() : null,
      accountStatusBadge(a),
      el('span', { class: 'chip', 'data-tone': type.tone }, type.label),
      phase ? el('span', { class: 'chip' }, ACCOUNT_PHASES[phase] || phase) : null,
      a.company ? el('span', { class: 'chip' }, a.company) : null,
      a.accountNumber ? el('span', { class: 'chip num' }, '#' + a.accountNumber) : null
    ),
    el('div', { class: 'stat-group account-stats' },
      detailStat('Balance', fmtMoney(a.capital || 0, { dp: 2 }), `Started at ${fmtMoney(a.startingCapital || 0, { dp: 2 })}`),
      detailStat('P&L since start', fmtMoney(pnl, { sign: true, dp: 2 }), a.startingCapital ? signedPct(pnlPct) : null, pnlTone),
      detailStat('Win rate', trades.length ? fmtPct(winRate, 1) : '—', `${wins} won, ${losses} lost, ${be} breakeven`),
      detailStat('Average R', trades.length ? signedR(avgR) : '—', `Net ${signedR(rSum)}`),
      detailStat('Trades', trades.length, `Net P&L ${fmtMoney(amountSum, { sign: true, dp: 2 })}`)
    ),
    el('div', { class: 'account-detail-grid' },
      meters.length || chips.length ? el('section', { class: 'card' },
        el('h2', { class: 'card-label' }, 'Rules'),
        meters.length ? el('div', { class: 'account-meters account-meters-wide' }, ...meters) : null,
        chips.length ? el('div', { class: 'chip-row account-rule-chips' }, ...chips) : null
      ) : null,
      el('section', { class: 'card' },
        el('h2', { class: 'card-label' }, 'Strategies'),
        strategies.length
          ? el('div', { class: 'chip-row' },
              ...strategies.map(s => el('button', { class: 'chip', style: { '--chip-color': s.color }, 'aria-label': `Open strategy ${s.name}`, onClick: () => go('strategies/' + s.id) }, ...strategyChipContent(s)))
            )
          : el('p', { class: 'muted-text' }, 'No strategies linked. Edit the account to attach some.')
      )
    ),
    el('section', { class: 'card' },
      el('h2', { class: 'card-label' }, 'Equity curve'),
      trades.length
        ? el('div', { class: 'account-equity', role: 'img', 'aria-label': `Equity curve over ${countLabel(trades.length, 'trade')}, ${pnl > 0 ? 'up' : pnl < 0 ? 'down' : 'flat'} since the starting balance` },
            sparkline(curve, 720, 180, pnl >= 0 ? 'var(--chart-pos)' : 'var(--chart-neg)'))
        : el('p', { class: 'muted-text' }, 'No trades logged for this account yet.')
    )
  );
  root.appendChild(detail);

  const tradesSection = el('section', { class: 'section account-trades' },
    el('div', { class: 'section-head' },
      el('h2', { class: 'section-title' }, 'Trades', trades.length ? el('span', { class: 'account-trades-count num' }, trades.length) : null),
      el('button', { class: 'btn btn-ghost', onClick: logTrade }, icon('plus'), 'Log trade')
    )
  );
  if (trades.length) {
    tradesSection.appendChild(el('div', { class: 'card' }, el('div', { class: 'bt-thumb-grid' }, ...trades.map(tradeThumb))));
  } else {
    tradesSection.appendChild(el('div', { class: 'card' }, el('p', { class: 'empty-inline' }, 'No trades for this account yet.')));
  }
  root.appendChild(tradesSection);
}

function tradeThumb(t) {
  const s = strategyById(journalStrategyIds(t)[0]);
  const result = Object.hasOwn(RESULT_LABELS, t.result) ? t.result : 'be';
  const sign = result === 'loss' ? '-' : result === 'win' ? '+' : '';
  const amt = Math.abs(parseFloat(t.amount) || 0);
  const amtLabel = amt
    ? sign + fmtMoney(amt, { dp: 0 })
    : (t.rAchieved ? sign + t.rAchieved + 'R' : '');
  const shot = t.screenshotPathUrl || t.screenshotPath;
  const summary = [RESULT_LABELS[result], amtLabel, t.instrument, t.entryDate ? fmtDate(t.entryDate) : null, s?.name].filter(Boolean).join(', ');
  return el('button', { class: 'bt-thumb account-trade', 'aria-label': `Open trade: ${summary}`, title: summary, onClick: () => openJournalDetail(t) },
    shot ? el('img', { class: 'account-trade-shot', src: shot, alt: '', loading: 'lazy', decoding: 'async' }) : null,
    s ? el('span', { class: 'account-trade-strategy', style: { '--chip-color': s.color } }, ...strategyChipContent(s)) : null,
    el('span', { class: 'bt-thumb-label' },
      el('span', { class: 'bt-result' + (result === 'be' ? '' : ' ' + result) }, RESULT_LABELS[result]),
      el('span', {}, amtLabel)
    )
  );
}

function detailStat(label, value, sub = null, tone = '') {
  return el('div', { class: 'stat' },
    el('span', { class: 'stat-label' }, label),
    el('span', { class: 'stat-value' + (tone ? ' ' + tone : '') }, String(value)),
    sub ? el('span', { class: 'stat-sub num' }, sub) : null
  );
}

function accountEquityCurve(trades, startAt) {
  if (!trades.length) return [startAt];
  const sorted = [...trades].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  let eq = startAt;
  const out = [eq];
  for (const t of sorted) {
    const amt = Math.abs(parseFloat(t.amount) || 0);
    const r = Math.abs(parseFloat(t.rAchieved) || 0);
    const delta = amt || r * 100;  // fall back to R×100 approximation when no dollar amount recorded
    if (t.result === 'win') eq += delta;
    else if (t.result === 'loss') eq -= delta || 1;
    out.push(eq);
  }
  return out;
}

/**
 * The shared empty state (also used by the journal and strategies pages).
 * `opts.icon` names the illustration, `opts.ctaIcon` the icon on the button
 * (null for none) and `opts.primary` picks the accent or the grey button.
 */
export function emptyState(title, sub, cta, onClick, { icon: iconName = 'sparkle', ctaIcon = 'plus', primary = true } = {}) {
  return el('div', { class: 'empty-state' },
    el('span', { class: 'empty-state-icon', 'aria-hidden': 'true', html: iconSVG(iconName, 44) }),
    el('h2', { class: 'empty-state-title' }, title),
    el('p', { class: 'empty-state-text' }, sub),
    cta ? el('button', { class: 'btn' + (primary ? ' btn-primary' : ''), onClick }, ctaIcon ? icon(ctaIcon) : null, cta) : null
  );
}
