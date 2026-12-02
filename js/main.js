/**
 * main.js — Entry point. Boots the DB, router, and calculator.
 */

import { loadState, state, saveState }  from './state.js';
import { render, restoreControls,
         setTrades, setRR, setMode, setRiskRule,
         setPerpMarket, setPerpSide }    from './ui.js';
import { initTheme }                     from './theme.js';

import { loadAll, data, subscribe }      from './store.js';
import { register, initRouter, current, go } from './router.js';
import { renderDashboardPage }           from './dashboard.js';
import { renderAccountsPage, renderAccountDetail } from './accounts.js';
import { renderStrategiesPage, renderStrategyDetail } from './strategies.js';
import { renderJournalPage, openJournalForm } from './journal.js';
import { renderCalendarPage } from './calendar.js';
import { renderPerformancePage } from './performance.js';
import { renderDoctrineChecklistPage } from './doctrine.js';
import { renderSniperPage } from './sniper.js';
import { fmtMoney } from './utils.js';
import { init as initDb, getMode } from './db.js';
import { openDataManager } from './data-manager.js';
import { initWorkspace, showConnectionError } from './workspace.js';

// Expose inline handlers (calculator uses onclick in JSX-free HTML)
window.setTrades   = setTrades;
window.setRR       = setRR;

// ── Register routes ─────────────────────────────────────
register('dashboard',   renderDashboardPage);
register('accounts',    (param) => param ? renderAccountDetail(param) : renderAccountsPage());
register('strategies',  (param) => param ? renderStrategyDetail(param) : renderStrategiesPage());
register('journal',     renderJournalPage);
register('calendar',    renderCalendarPage);
register('performance', renderPerformancePage);
register('sniper',      renderSniperPage);
register('doctrine',    (param) => {
  if (param === 'checklist') renderDoctrineChecklistPage();
  else go('dashboard');
});
register('calculator',  () => { syncCalcWithActiveAccount(); renderCalcMeta(); });

function renderCalcMeta() {
  const sub = document.getElementById('calc-page-sub');
  if (!sub) return;
  const active = data.accounts.find(a => a.id === data.activeAccountId);
  if (active) sub.textContent = `Synced with ${active.name}: ${fmtMoney(active.capital || 0, { dp: 0 })}`;
  else        sub.textContent = 'Position sizing. Add an account to sync its balance.';
}

// ── Shell: sidebar, tab bar and the More sheet ──────────
const COLLAPSED_KEY = 'tms-sidebar-collapsed';
const compactShell = window.matchMedia('(max-width: 860px)');   // tab bar replaces the sidebar
const TAB_ROUTES = new Set(['dashboard', 'journal', 'sniper', 'calculator']);

// Collapsed, the sidebar is an icon rail: every control needs a tooltip and a name.
function applySidebarCollapsed(collapsed) {
  if (collapsed) document.documentElement.dataset.sidebar = 'collapsed';
  else delete document.documentElement.dataset.sidebar;
  const toggle = document.getElementById('sidebar-collapse');
  toggle.setAttribute('aria-expanded', String(!collapsed));
  toggle.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
  toggle.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  document.querySelectorAll('#app-sidebar .nav-item, #sidebar-add').forEach(button => {
    const label = button.querySelector('.nav-label')?.textContent.trim();
    if (collapsed && label) { button.title = label; button.setAttribute('aria-label', label); }
    else { button.removeAttribute('title'); button.removeAttribute('aria-label'); }
  });
}

// Routes without a tab of their own live in the More sheet, so they light up "More".
function syncTabBar() {
  const route = current() || { name: 'dashboard' };
  document.getElementById('tabbar-more').classList.toggle('active', !TAB_ROUTES.has(route.name));
}

// On the compact shell the sidebar is the "More" bottom sheet.
function closeMobileSidebar() {
  const sidebar = document.getElementById('app-sidebar');
  const returnFocus = sidebar?.contains(document.activeElement);
  sidebar?.classList.remove('open');
  syncMobileSidebar();
  if (returnFocus && compactShell.matches) document.getElementById('tabbar-more')?.focus();
}

function syncMobileSidebar() {
  const sidebar = document.getElementById('app-sidebar');
  const mobile = compactShell.matches;
  const open = mobile && sidebar.classList.contains('open');
  sidebar.inert = mobile && !open;
  if (mobile && !open) sidebar.setAttribute('aria-hidden', 'true');
  else sidebar.removeAttribute('aria-hidden');
  document.querySelector('.app-main').inert = open;
  document.getElementById('tabbar-dock').inert = open;
  document.getElementById('tabbar-more').setAttribute('aria-expanded', String(open));
  document.getElementById('sidebar-backdrop').classList.toggle('open', open);
}

// ── Calculator input wiring ────────────────────────────
function clampPct(id, max) {
  const inputEl = document.getElementById(id);
  const v = parseFloat(inputEl.value);
  if (!isNaN(v) && v > max) inputEl.value = max;
  render();
}

function bindInputs() {
  document.getElementById('balance-input').addEventListener('input', render);
  document.getElementById('daily-input')  .addEventListener('input', () => clampPct('daily-input',   100));
  document.getElementById('maxloss-input').addEventListener('input', () => clampPct('maxloss-input', 100));
  document.getElementById('target-input') .addEventListener('input', () => clampPct('target-input',  1000));
  document.getElementById('risk-pct')     .addEventListener('input', render);
  document.getElementById('sl-pips')      .addEventListener('input', render);
  // RR and trades buttons: wire via delegation (replaces onclick)
  document.querySelectorAll('#rr-group .rr-btn').forEach(btn =>
    btn.addEventListener('click', () => setRR(parseInt(btn.dataset.rr)))
  );
  ['tb1','tb2','tb3'].forEach((id, i) =>
    document.getElementById(id).addEventListener('click', () => setTrades(i + 1))
  );
  // Market switch and the futures / perps fields
  document.querySelectorAll('#calc-mode [data-mode]').forEach(btn =>
    btn.addEventListener('click', () => setMode(btn.dataset.mode))
  );
  ['start-balance-input', 'losses-input', 'fut-contract', 'fut-stop', 'fut-tick-size', 'fut-tick-value', 'perp-entry', 'perp-sl', 'perp-lev', 'perp-fee'].forEach(id =>
    document.getElementById(id).addEventListener('input', render)
  );
  document.querySelectorAll('#risk-rule [data-rule]').forEach(btn =>
    btn.addEventListener('click', () => setRiskRule(btn.dataset.rule))
  );
  document.querySelectorAll('#perp-market [data-market]').forEach(btn =>
    btn.addEventListener('click', () => setPerpMarket(btn.dataset.market))
  );
  document.querySelectorAll('#perp-side [data-side]').forEach(btn =>
    btn.addEventListener('click', () => setPerpSide(btn.dataset.side))
  );
}

function syncCalcWithActiveAccount() {
  const a = data.accounts.find(x => x.id === data.activeAccountId);
  if (!a) return;
  state.balance = a.capital || state.balance;
  state.startBalance = a.startingCapital || a.capital || state.startBalance;
  if (a.rules?.dailyLossPct) state.dailyPct   = a.rules.dailyLossPct;
  if (a.rules?.maxLossPct)   state.maxlossPct = a.rules.maxLossPct;
  if (a.rules?.targetPct)    state.targetPct  = a.rules.targetPct;
  if (a.rules?.maxRiskPct)   state.riskPct    = Math.min(3, a.rules.maxRiskPct);
  saveState();
  restoreControls();
  render();
  renderCalcMeta();
}

// ── Boot ────────────────────────────────────────────────
// The page toolbar is clear at the top of a page and turns to glass once
// content scrolls under it (css/layout.css reads data-scrolled).
function syncScrolled() {
  document.documentElement.toggleAttribute('data-scrolled', window.scrollY > 4);
}

async function boot() {
  initTheme();
  initWorkspace();
  window.addEventListener('scroll', syncScrolled, { passive: true });
  syncScrolled();
  loadState();

  restoreControls();
  bindInputs();
  render();

  // Navigation: sidebar rows and tab bar tabs share [data-nav].
  document.querySelectorAll('[data-nav]').forEach(btn =>
    btn.addEventListener('click', () => { go(btn.dataset.nav); closeMobileSidebar(); })
  );
  // "Log trade" is the one global way to log a trade; it never depends on the route.
  document.getElementById('sidebar-add').addEventListener('click', () => { openJournalForm(); closeMobileSidebar(); });
  document.getElementById('tabbar-add').addEventListener('click', () => openJournalForm());
  document.getElementById('sidebar-data').addEventListener('click', () => { openDataManager(); closeMobileSidebar(); });

  // Skip link: move focus without touching the hash (the router owns it).
  document.getElementById('skip-link').addEventListener('click', event => {
    event.preventDefault();
    document.getElementById('main').focus();
  });

  // Sidebar collapse toggle (desktop). The inline script in index.html restores it before paint.
  applySidebarCollapsed(!!localStorage.getItem(COLLAPSED_KEY));
  document.getElementById('sidebar-collapse').addEventListener('click', () => {
    const collapsed = document.documentElement.dataset.sidebar !== 'collapsed';
    applySidebarCollapsed(collapsed);
    localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '');
  });

  // More sheet (compact shell): open from the tab bar, close with the button, the scrim or Esc.
  document.getElementById('sidebar-close').addEventListener('click', closeMobileSidebar);
  document.getElementById('tabbar-more').addEventListener('click', () => {
    const isOpen = document.getElementById('app-sidebar').classList.toggle('open');
    syncMobileSidebar();
    if (isOpen) document.getElementById('sidebar-close').focus();
  });
  document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);
  compactShell.addEventListener('change', () => {
    closeMobileSidebar();
    // The settings popover is an inline group in the More sheet; don't leave it floating across the switch.
    const settings = document.getElementById('settings-panel');
    if (settings.matches(':popover-open')) settings.hidePopover();
  });
  syncMobileSidebar();
  document.addEventListener('keydown', event => {
    const sidebar = document.getElementById('app-sidebar');
    if (!compactShell.matches || !sidebar.classList.contains('open') || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    if (event.key === 'Escape') { event.preventDefault(); closeMobileSidebar(); }
    if (event.key !== 'Tab') return;
    const items = [...sidebar.querySelectorAll('button:not(:disabled), select:not(:disabled), [tabindex="0"]')].filter(node => node.getClientRects().length);
    const first = items[0], last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });

  await initDb();
  console.log(`[tms] storage mode: ${getMode()}`);
  await loadAll();
  // Loading a workspace never deletes, seeds, or rewrites trading records.
  window.dispatchEvent(new Event('tms-data-ready'));

  // Subscribe — re-render whatever page is visible when data changes
  subscribe(() => {
    const r = current();
    if (!r) return;
    const routes = {
      dashboard: renderDashboardPage,
      accounts:  () => r.param ? renderAccountDetail(r.param) : renderAccountsPage(),
      strategies: () => r.param ? renderStrategyDetail(r.param) : renderStrategiesPage(),
      journal:   renderJournalPage,
      calendar:  renderCalendarPage,
      performance: renderPerformancePage,
      calculator: () => { syncCalcWithActiveAccount(); renderCalcMeta(); },
      doctrine:  () => r.param === 'checklist' ? renderDoctrineChecklistPage() : null,
    };
    routes[r.name]?.();
  });

  initRouter();
  syncTabBar();
  // Registered after the router's own listener, so current() is already the new route.
  window.addEventListener('hashchange', syncTabBar);
}

boot().catch(error => showConnectionError(error.message));
