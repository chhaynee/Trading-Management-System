/**
 * strategies.js — CRUD + list / detail for trading strategies.
 * Styling: css/strategies.css.
 */

import { data, saveStrategy, deleteStrategy, strategyStats, accountsUsingStrategy, journalHasStrategy, strategyChecks, saveCheck, deleteCheck, accountById } from './store.js';
import { checklistEditor } from './checklist.js';
import { openFormPanel, field, textInput, numberInput, textArea, multiChips, colorPicker, readForm } from './forms.js';
import { el, ENTRY_METHODS, TIMEFRAMES, INSTRUMENTS, STRATEGY_COLORS, ACCOUNT_TYPES, icon, toast, fmtPct, fmtDate, sparkline, equityCurve, initials, makeCardAccessible, confirmDialog } from './utils.js';
import { entryTimestamp } from './review-model.js';
import { emptyState } from './accounts.js';
import { openJournalDetail } from './journal.js';
import { go } from './router.js';

const RESULT_LABELS = { win: 'Win', loss: 'Loss', be: 'Breakeven' };

// ── Shared pieces of the list card and the detail page ───────────────────

function plural(n, one, many = one + 's') { return `${n} ${n === 1 ? one : many}`; }
function strategyTitle(s) { return s.name || 'Untitled'; }
function accountTitle(a) { return a.displayName || a.name || 'Untitled'; }
function strategyTrades(s) { return data.journals.filter(b => journalHasStrategy(b, s.id)); }

/**
 * The colour a strategy is tagged with is user data: it only ever fills this
 * dot. A strategy without one gets the neutral dot from the stylesheet.
 */
function colourDot(s, size = '') {
  return el('span', { class: 'strategy-dot' + (size ? ' ' + size : ''), 'aria-hidden': 'true', style: s.color ? { '--chip-color': s.color } : {} });
}

function accountAvatar(a, size = '') {
  const type = ACCOUNT_TYPES[a.type] || ACCOUNT_TYPES['own-funds'];
  return el('span', { class: 'account-avatar' + (size ? ' ' + size : ''), 'aria-hidden': 'true', style: { background: type.bg, color: type.fg } }, initials(a.company || a.name));
}

/** The strategyStats() figures as text; null where there is nothing to show yet. */
function strategyFigures(stats, winRateDp) {
  return {
    winRate: stats.total ? fmtPct(stats.winRate, winRateDp) : null,
    avgR: stats.avgR ? stats.avgR.toFixed(2) + 'R' : null,
    profitFactor: stats.profitFactor ? stats.profitFactor.toFixed(2) : null,
  };
}

/** An en dash stands in for a missing figure; screen readers get words. */
function noFigure() {
  return [el('span', { 'aria-hidden': 'true' }, '—'), el('span', { class: 'sr-only' }, 'No data')];
}

/** Date of the most recent trade, or null when there are none. */
function lastTradeDate(trades) {
  const latest = Math.max(0, ...trades.map(entryTimestamp));
  return latest ? fmtDate(latest) : null;
}

// ── List ─────────────────────────────────────────────────────────────────

export function renderStrategiesPage() {
  const root = document.querySelector('[data-page="strategies"]');
  root.replaceChildren(el('div', { class: 'page-head' },
    el('div', {},
      el('h1', { class: 'page-title' }, 'Strategies'),
      data.strategies.length ? el('p', { class: 'page-sub' }, plural(data.strategies.length, 'strategy', 'strategies')) : null
    ),
    el('div', { class: 'page-actions' },
      el('button', { class: 'btn btn-primary', onClick: () => openStrategyForm() }, icon('plus'), 'New strategy')
    )
  ));

  if (!data.strategies.length) {
    root.appendChild(emptyState('No strategies yet', 'Describe a setup to track its win rate and link it to accounts.', 'New strategy', () => openStrategyForm(), { icon: 'strategies' }));
    return;
  }
  root.appendChild(el('div', { class: 'grid-auto' }, ...data.strategies.map(strategyCard)));
}

function cardFigure(label, value) {
  return el('div', { class: 'strategy-figure' },
    el('span', { class: 'strategy-figure-label' }, label),
    el('span', { class: 'strategy-figure-value num' }, value ?? noFigure())
  );
}

/**
 * Two siblings share the card: the region that opens the strategy (it fills
 * the card) and the edit button laid over its corner, so neither control is
 * nested inside the other.
 */
function strategyCard(s) {
  const stats = strategyStats(s.id);
  const figures = strategyFigures(stats, 0);
  const accounts = accountsUsingStrategy(s.id);
  const lastTrade = lastTradeDate(strategyTrades(s));
  const timeframes = s.timeframes || [];
  const instruments = s.instruments || [];
  const tags = [...timeframes.slice(0, 4), ...instruments.slice(0, 3)];
  const hiddenTags = [...timeframes.slice(4), ...instruments.slice(3)];
  const description = (s.description || '').trim().split('\n')[0];
  const nameId = 'strategy-name-' + s.id;
  const open = () => go('strategies/' + s.id);

  return el('article', { class: 'card is-clickable strategy-card' },
    makeCardAccessible(el('div', { class: 'strategy-card-open', onClick: open },
      el('header', { class: 'strategy-card-head' },
        colourDot(s),
        el('h2', { class: 'strategy-card-name', id: nameId }, strategyTitle(s))
      ),
      el('p', { class: 'strategy-card-desc' + (description ? '' : ' is-empty') }, description || 'No description'),
      tags.length ? el('div', { class: 'chip-row' },
        ...tags.map(tag => el('span', { class: 'chip' }, tag)),
        hiddenTags.length ? el('span', { class: 'chip', title: hiddenTags.join(', ') }, `+${hiddenTags.length}`) : null
      ) : null,
      el('div', { class: 'strategy-card-figures' },
        cardFigure('Win rate', figures.winRate),
        cardFigure('Trades', stats.total),
        cardFigure('Average R', figures.avgR),
        cardFigure('Profit factor', figures.profitFactor)
      ),
      el('footer', { class: 'strategy-card-foot' },
        accounts.length
          ? el('span', { class: 'strategy-card-accounts', title: accounts.map(accountTitle).join(', ') },
              ...accounts.slice(0, 3).map(a => accountAvatar(a, 'strategy-avatar-sm')),
              accounts.length > 3 ? el('span', { class: 'num', 'aria-hidden': 'true' }, `+${accounts.length - 3}`) : null,
              el('span', { class: 'sr-only' }, 'Linked to ' + accounts.map(accountTitle).join(', '))
            )
          : el('span', {}, 'No linked accounts'),
        el('span', { class: 'num' }, lastTrade ? 'Last trade ' + lastTrade : 'No trades yet')
      )
    ), open),
    el('button', { class: 'icon-btn icon-btn-sm strategy-card-edit', 'aria-label': 'Edit strategy', 'aria-describedby': nameId, title: 'Edit strategy', onClick: () => openStrategyForm(s) }, icon('edit'))
  );
}

// ── Detail ───────────────────────────────────────────────────────────────

async function confirmDeleteStrategy(s, tradeCount, accountCount) {
  const effects = [
    tradeCount ? `${plural(tradeCount, 'trade')} ${tradeCount === 1 ? 'stays' : 'stay'} in the journal without it` : null,
    accountCount ? `${plural(accountCount, 'account')} ${accountCount === 1 ? 'is' : 'are'} unlinked` : null,
  ].filter(Boolean).join(' and ');
  const ok = await confirmDialog({
    title: 'Delete this strategy?',
    message: `${strategyTitle(s)} will be removed. ${effects ? effects + '. ' : ''}This cannot be undone.`,
    confirmLabel: 'Delete strategy',
    danger: true,
  });
  if (!ok) return;
  try {
    await deleteStrategy(s.id);
    toast('Strategy deleted');
    go('strategies');
  } catch (err) {
    toast(err?.message || 'Could not delete the strategy. Please retry.', 'error');
  }
}

export function renderStrategyDetail(id) {
  const root = document.querySelector('[data-page="strategies"]');
  const s = data.strategies.find(x => x.id === id);
  if (!s) { go('strategies'); return; }
  const stats = strategyStats(s.id);
  const figures = strategyFigures(stats, 1);
  const accounts = accountsUsingStrategy(s.id);
  const trades = strategyTrades(s);
  const checks = strategyChecks(s.id);
  const lastTrade = lastTradeDate(trades);
  const curve = equityCurve(trades);
  const netR = curve.length ? curve[curve.length - 1] : 0;

  root.replaceChildren(el('div', { class: 'page-head strategy-head' },
    el('button', { class: 'back-link strategy-head-back', onClick: () => go('strategies') }, icon('chevron-left', 14), 'Strategies'),
    el('div', { class: 'strategy-detail-title strategy-head-title' },
      colourDot(s, 'strategy-dot-lg'),
      el('h1', { class: 'page-title' }, strategyTitle(s))
    ),
    el('div', { class: 'page-actions strategy-head-actions' },
      el('button', { class: 'btn strategy-head-action', 'aria-label': 'Edit strategy', onClick: () => openStrategyForm(s) },
        icon('edit'), el('span', { class: 'strategy-head-action-label' }, 'Edit')),
      el('button', { class: 'btn btn-ghost-danger strategy-head-action', 'aria-label': 'Delete strategy', onClick: () => confirmDeleteStrategy(s, trades.length, accounts.length) },
        icon('trash'), el('span', { class: 'strategy-head-action-label' }, 'Delete'))
    )
  ));

  const tags = [
    ...(s.timeframes || []),
    ...(s.instruments || []),
    s.preferredRR ? 'Preferred R:R 1:' + s.preferredRR : null,
    s.maxSLPips ? `Max SL ${s.maxSLPips} pips` : null,
  ].filter(Boolean);

  root.appendChild(el('div', { class: 'strategy-detail' },
    tags.length ? el('div', { class: 'chip-row' }, ...tags.map(tag => el('span', { class: 'chip' }, tag))) : null,
    el('div', { class: 'stat-group' },
      detailStat('Win rate', figures.winRate, stats.total ? `${stats.wins} won, ${stats.losses} lost, ${stats.be} breakeven` : null),
      detailStat('Trades', stats.total, lastTrade ? 'Last trade ' + lastTrade : null),
      detailStat('Average R', figures.avgR),
      detailStat('Profit factor', figures.profitFactor)
    ),
    el('div', { class: 'strategy-detail-grid' },
      el('section', { class: 'card' },
        el('h2', { class: 'card-label' }, 'Description'),
        s.description
          ? el('p', { class: 'strategy-text' }, s.description)
          : el('p', { class: 'muted-text' }, 'No description yet.'),
        (s.entryMethods || []).length ? [
          el('h3', { class: 'strategy-sub-label' }, 'Entry methods'),
          el('div', { class: 'chip-row' }, ...s.entryMethods.map(m => el('span', { class: 'chip' }, m))),
        ] : null,
        s.notes ? [
          el('h3', { class: 'strategy-sub-label' }, 'Notes'),
          el('p', { class: 'strategy-text' }, s.notes),
        ] : null
      ),
      el('section', { class: 'card' },
        el('h2', { class: 'card-label' }, 'Linked accounts'),
        accounts.length
          ? el('div', { class: 'strategy-accounts' }, ...accounts.map(accountRow))
          : el('p', { class: 'muted-text' }, 'Not linked to any account yet. Edit an account to attach this strategy.')
      ),
      trades.length ? el('section', { class: 'card strategy-curve-card' },
        el('h2', { class: 'card-label' }, 'Cumulative R'),
        el('div', { class: 'strategy-curve', role: 'img', 'aria-label': `Cumulative R over ${plural(trades.length, 'trade')}, ${netR > 0 ? 'up' : netR < 0 ? 'down' : 'flat'} overall` },
          sparkline(curve, 720, 180, netR >= 0 ? 'var(--chart-pos)' : 'var(--chart-neg)'))
      ) : null,
      el('section', { class: 'card' },
        el('h2', { class: 'card-label' }, 'Setup checklist'),
        checks.length
          ? el('ul', { class: 'strategy-checks' }, ...checks.map(checkRow))
          : el('p', { class: 'muted-text' }, 'No setup checks yet. Edit the strategy to add them.')
      )
    )
  ));

  root.appendChild(el('section', { class: 'section' },
    el('div', { class: 'section-head' },
      el('h2', { class: 'section-title' }, 'Trades', trades.length ? el('span', { class: 'strategy-trades-count num' }, trades.length) : null)
    ),
    el('div', { class: 'card' },
      trades.length
        ? el('div', { class: 'bt-thumb-grid' }, ...trades.map(tradeThumb))
        : el('p', { class: 'empty-inline' }, 'No trades logged with this strategy yet.')
    )
  ));
}

function detailStat(label, value, sub = null) {
  return el('div', { class: 'stat' },
    el('span', { class: 'stat-label' }, label),
    el('span', { class: 'stat-value' }, value ?? noFigure()),
    sub ? el('span', { class: 'stat-sub num' }, sub) : null
  );
}

function accountRow(a) {
  const sub = [a.company || a.broker, ACCOUNT_TYPES[a.type]?.label].filter(Boolean).join(' · ');
  return el('button', { class: 'strategy-account', onClick: () => go('accounts/' + a.id) },
    accountAvatar(a),
    el('span', { class: 'strategy-account-main' },
      el('span', { class: 'strategy-account-name', title: a.name }, accountTitle(a)),
      sub ? el('span', { class: 'strategy-account-sub truncate' }, sub) : null
    ),
    icon('chevron-right', 14)
  );
}

function checkRow(c) {
  return el('li', { class: 'strategy-check' },
    el('div', { class: 'strategy-check-main' },
      el('span', {}, c.label),
      c.description ? el('span', { class: 'strategy-check-desc' }, c.description) : null
    ),
    c.mustPass ? el('span', { class: 'badge' }, 'Must pass') : null
  );
}

function tradeThumb(t) {
  const result = Object.hasOwn(RESULT_LABELS, t.result) ? t.result : null;
  const sign = result === 'loss' ? '-' : result === 'win' ? '+' : '';
  const rLabel = t.rAchieved ? sign + t.rAchieved + 'R' : '';
  const shot = t.screenshotPathUrl || t.screenshotPath;
  const account = accountById(t.accountId);
  const summary = [RESULT_LABELS[result], rLabel, t.instrument, fmtDate(entryTimestamp(t)), account ? accountTitle(account) : null].filter(Boolean).join(', ');
  return el('button', { class: 'bt-thumb strategy-trade', 'aria-label': `Open trade: ${summary}`, title: summary, onClick: () => openJournalDetail(t) },
    shot ? el('img', { class: 'strategy-trade-shot', src: shot, alt: '', loading: 'lazy', decoding: 'async' }) : null,
    el('span', { class: 'bt-thumb-label' },
      el('span', { class: 'bt-result' + (result && result !== 'be' ? ' ' + result : '') }, RESULT_LABELS[result] || ''),
      el('span', {}, rLabel)
    )
  );
}

// ── Form ─────────────────────────────────────────────────────────────────

/**
 * The checklist editor for one strategy. The editor draws its rows once, so
 * it is rebuilt when a check is added or removed; an edit to an existing row
 * is already on screen and must not take the focus away from it.
 */
function setupChecklist(strategyId) {
  const mount = el('div', { tabindex: '-1' });
  // Checks are saved as they change, so they are never "unsaved edits" of the
  // form around them: keep them out of its discard-changes prompt.
  for (const type of ['input', 'change']) mount.addEventListener(type, event => event.stopPropagation());
  const draw = () => mount.replaceChildren(checklistEditor({
    checks: strategyChecks(strategyId),
    scope: 'strategy',
    strategyId,
    onSave: async (check) => {
      const added = !data.checks.some(c => c.id === check.id);
      await saveCheck(check);
      if (!added) return;
      draw();
      mount.querySelector('.checklist-add-row input[type="text"]')?.focus();
    },
    onDelete: async (id) => {
      await deleteCheck(id);
      draw();
      mount.focus({ preventScroll: true });
    },
  }));
  draw();
  return mount;
}

export function openStrategyForm(existing = null) {
  const s = existing || { color: STRATEGY_COLORS[0], entryMethods: [], timeframes: ['H1'], instruments: ['XAU/USD'], preferredRR: 2, maxSLPips: 20 };
  const body = el('div', {},
    field('Strategy name', textInput({ name: 'name', value: s.name || '', placeholder: 'e.g. London OB Retracement', required: true })),
    field('Color tag', colorPicker({ name: 'color', value: s.color, colors: STRATEGY_COLORS })),
    field('Description', textArea({ name: 'description', value: s.description || '', placeholder: 'Entry logic, confluence factors, market context…', rows: 3 })),
    field('Entry confirmation', multiChips({ name: 'entryMethods', values: s.entryMethods || [], options: ENTRY_METHODS })),
    field('Timeframes', multiChips({ name: 'timeframes', values: s.timeframes || [], options: TIMEFRAMES })),
    field('Instruments', multiChips({ name: 'instruments', values: s.instruments || [], options: INSTRUMENTS })),
    row(
      field('Preferred R:R', numberInput({ name: 'preferredRR', value: s.preferredRR ?? 2, min: 0.5, step: 0.5 })),
      field('Max SL (pips)', numberInput({ name: 'maxSLPips',  value: s.maxSLPips ?? 20, min: 1 }))
    ),
    field('Notes', textArea({ name: 'notes', value: s.notes || '', placeholder: 'Any extra rules, filters, session preferences…', rows: 3 })),
    field('Setup checklist',
      existing && existing.id
        ? setupChecklist(existing.id)
        : el('div', { class: 'form-empty-note' }, 'Create the strategy first, then edit it to add setup checks.'),
      'Conditions that should be in place before you take this setup. Checks are saved as you add or change them.'),
  );

  openFormPanel({
    title: existing ? 'Edit strategy' : 'New strategy',
    body,
    width: 640,
    submitLabel: existing ? 'Save changes' : 'Create strategy',
    onDelete: existing ? async () => { await deleteStrategy(existing.id); toast('Strategy deleted'); go('strategies'); } : null,
    onSubmit: async (form) => {
      const raw = readForm(form, ['entryMethods', 'timeframes', 'instruments']);
      const obj = {
        ...s,
        name: raw.name,
        color: raw.color,
        description: raw.description,
        entryMethods: raw.entryMethods || [],
        timeframes: raw.timeframes || [],
        instruments: raw.instruments || [],
        preferredRR: parseFloat(raw.preferredRR) || 2,
        maxSLPips: parseFloat(raw.maxSLPips) || 20,
        notes: raw.notes,
      };
      await saveStrategy(obj);
      toast(existing ? 'Strategy updated' : 'Strategy created');
    }
  });
}

function row(...c) { return el('div', { class: 'form-row' }, ...c); }
