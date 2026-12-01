/**
 * workspace.js — The parts of the shell that reflect live state:
 * the account switcher (sidebar), the save / connection status line (sidebar
 * foot), the settings controls (Appearance, Density), the connection banner
 * and the 30 s server heartbeat.
 */

import { data, subscribe, setActiveAccount, loadAll } from './store.js';
import { getMode } from './db.js';
import { el, accountLabel, confirmDialog, customSelect, fmtMoney, fmtPct, initials, iconSVG, ACCOUNT_TYPES } from './utils.js';
import { storageStatus, subscribeStorageStatus, updateStorageStatus } from './storage-status.js';
import { canSelectAccount, accountPnl } from './account-model.js';
import { getThemePreference, setThemePreference } from './theme.js';

const DENSITY_KEY = 'tms-compact-mode';   // '1' = compact, anything else = comfortable

let accountControl;
let accountAvatar;
let accountName, accountMeta;
let accountFigures;
let accountBalance;
let accountDelta;
let accountSignature = '';

let statusLine;
let statusText;
let statusMeta;
let backupLabel = '';
let backupDetail = 'Checking backup status…';

export async function chooseBrowserCopy() {
  if (!await confirmDialog({ title: 'Open the separate browser workspace?', message: 'This browser has its own data. Your saved workspace stays untouched, and records are not automatically synchronized.', confirmLabel: 'Open browser copy' })) return;
  sessionStorage.setItem('tms-browser-choice', '1');
  location.reload();
}

export function showConnectionError(message, allowBrowser = true) {
  const banner = document.getElementById('connection-banner');
  if (!banner) return;
  if (!getMode() && statusLine) { statusText.textContent = 'Workspace unavailable'; statusLine.dataset.state = 'offline'; }
  banner.hidden = false;
  banner.replaceChildren(
    el('span', { class: 'banner-icon', 'aria-hidden': 'true', html: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l9 16H3z"/><path d="M12 10v4.5M12 17.5h.01"/></svg>' }),
    el('div', { class: 'banner-body' }, el('strong', { class: 'banner-title' }, 'Your saved workspace needs attention'), el('p', {}, message)),
    el('div', { class: 'banner-actions' },
      el('button', { class: 'btn btn-primary', onClick: () => { sessionStorage.removeItem('tms-browser-choice'); location.reload(); } }, 'Retry connection'),
      allowBrowser ? el('button', { class: 'btn btn-ghost', onClick: chooseBrowserCopy }, 'Open browser copy') : null,
    ),
  );
}

// ── Status line ─────────────────────────────────────────

function renderStatusMeta() {
  if (!statusLine) return;
  const mode = storageStatus.mode;
  const modeLabel = mode === 'http' ? 'Workspace' : mode === 'idb' ? 'Browser copy' : 'Checking storage';
  const modeDetail = mode === 'http' ? 'Saved to your workspace'
    : mode === 'idb' ? 'Browser copy: this data is separate and stays in this browser'
    : 'Checking your saved workspace';
  statusMeta.textContent = backupLabel ? `${modeLabel} · ${backupLabel}` : modeLabel;
  const saved = storageStatus.error
    || (storageStatus.lastSavedAt ? 'Last saved at ' + new Date(storageStatus.lastSavedAt).toLocaleString() : 'Your saved records are loaded');
  statusLine.title = [statusText.textContent, saved, modeDetail, backupDetail].filter(Boolean).join('\n');
}

function renderStatus(status) {
  if (!statusLine) return;
  statusLine.dataset.state = status.connected ? status.state : 'offline';
  statusText.textContent = !status.connected ? 'Connection lost'
    : status.state === 'saving' ? 'Saving…'
    : status.state === 'error' ? 'Save failed, try again'
    : status.state === 'loading' ? 'Connecting…'
    : 'All changes saved';
  renderStatusMeta();
  if (!status.connected) showConnectionError(status.error || 'We could not reach your saved workspace. The records already loaded on this screen are being kept.');
  else if (status.state !== 'error') document.getElementById('connection-banner').hidden = true;
}

export async function refreshBackupStatus() {
  if (!statusLine || !getMode()) return;
  try {
    const { getBackupStatus } = await import('./backup.js');
    const { lastBackupAt } = await getBackupStatus();
    if (lastBackupAt) {
      const when = new Date(lastBackupAt);
      backupLabel = 'backed up ' + when.toLocaleDateString([], { month: 'short', day: 'numeric' });
      backupDetail = 'Last backup: ' + when.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } else {
      backupLabel = 'no backup yet';
      backupDetail = 'No in-app backup yet';
    }
  } catch {
    backupLabel = '';
    backupDetail = 'Backup status unavailable';
  }
  renderStatusMeta();
}

function initStatusLine() {
  statusLine = document.getElementById('status-line');
  statusText = el('span', { class: 'status-text', role: 'status', 'aria-live': 'polite' });
  statusMeta = el('span', { class: 'status-meta' });
  statusLine.replaceChildren(el('span', { class: 'status-line-dot', 'aria-hidden': 'true' }), statusText, statusMeta);
}

// ── Account switcher ────────────────────────────────────

function renderAccounts() {
  if (!accountControl) return;
  const available = data.accounts.filter(canSelectAccount);
  const signature = JSON.stringify([data.accounts.length === 0, available.map(a => [a.id, a.name, a.displayName])]);
  if (signature !== accountSignature) {
    accountSignature = signature;
    accountControl.replaceChildren(...(available.length
      ? available.map(a => el('option', { value: a.id }, accountLabel(a)))
      : [el('option', { value: '' }, data.accounts.length ? 'No accounts available' : 'No accounts yet')]));
  }
  accountControl.disabled = !available.length;
  accountControl.setValue(data.activeAccountId || '');

  const active = data.accounts.find(a => a.id === data.activeAccountId);
  const type = active ? ACCOUNT_TYPES[active.type] : null;
  accountFigures.hidden = !active;
  accountAvatar.textContent = active ? initials(active.company || active.displayName || active.name || '') : '–';
  accountAvatar.style.background = type ? type.bg : '';
  accountAvatar.style.color = type ? type.fg : '';
  accountName.textContent = active ? (active.displayName || active.name || 'Untitled account')
    : available.length ? 'Choose an account' : data.accounts.length ? 'No accounts available' : 'No accounts yet';
  accountMeta.textContent = active ? [type?.label, '#' + String(active.id || '').slice(-5)].filter(Boolean).join(' · ') : '';
  accountMeta.hidden = !active;
  if (!active) {
    accountControl.title = 'Active account: the default for new trades';
    return;
  }
  const balance = fmtMoney(Number(active.capital) || 0, { dp: 2 });
  accountBalance.textContent = balance;
  accountControl.title = `${accountLabel(active)}: ${balance}. Active account: the default for new trades`;

  const start = Number(active.startingCapital) || 0;
  accountDelta.hidden = !start;
  if (start) {
    const pnl = accountPnl(active);
    const pct = (pnl / start) * 100;
    accountDelta.className = 'account-switcher-delta num ' + (pnl > 0 ? 'profit' : pnl < 0 ? 'loss' : 'neutral');
    accountDelta.replaceChildren(
      el('span', { class: 'sr-only' }, 'Change since starting balance: '),
      ...(pnl ? [el('span', { class: 'account-switcher-delta-icon', 'aria-hidden': 'true', html: iconSVG(pnl > 0 ? 'triangle-up' : 'triangle-down', 9) })] : []),
      `${fmtMoney(pnl, { sign: true, dp: 2 })} (${pnl > 0 ? '+' : ''}${fmtPct(pct, 2)})`,
    );
    accountDelta.title = `Change since the starting balance of ${fmtMoney(start, { dp: 2 })}`;
  }
}

function initAccountSwitcher() {
  const slot = document.getElementById('account-switcher');
  // The visible row (avatar, name, type) is plain markup. A native select lies
  // invisibly over it, so a click anywhere opens the system's own menu and the
  // row looks the same however a browser draws its selects.
  accountControl = customSelect([{ value: '', label: 'Loading accounts…' }], '', id => setActiveAccount(id));
  accountControl.disabled = true;
  accountControl.id = 'account-switcher-select';
  accountControl.className = 'account-switcher-select';
  accountControl.setAttribute('aria-label', 'Active account');
  accountAvatar = el('span', { class: 'account-switcher-avatar', 'aria-hidden': 'true' }, '–');
  accountName = el('span', { class: 'account-switcher-name truncate' }, 'Loading accounts…');
  accountMeta = el('span', { class: 'account-switcher-meta truncate', hidden: '' });
  accountBalance = el('span', { class: 'account-switcher-balance num' });
  accountDelta = el('span', { class: 'account-switcher-delta num' });
  accountFigures = el('div', { class: 'account-switcher-figures', hidden: '' }, accountBalance, accountDelta);
  slot.replaceChildren(
    el('div', { class: 'account-switcher-control' },
      accountAvatar,
      el('span', { class: 'account-switcher-text', 'aria-hidden': 'true' }, accountName, accountMeta),
      el('span', { class: 'account-switcher-chevron', 'aria-hidden': 'true', html: iconSVG('chevron-up-down', 14) }),
      accountControl),
    accountFigures,
  );
}

// ── Settings: Appearance and Density ────────────────────

function segmented(label, options, getValue, setValue) {
  const sync = () => buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.value === getValue())));
  const buttons = options.map(([value, text]) =>
    el('button', { dataset: { value }, onClick: () => { setValue(value); sync(); } }, text));
  const id = 'setting-' + label.toLowerCase();
  const group = el('div', { class: 'settings-group', dataset: { setting: label.toLowerCase() } },
    el('span', { class: 'settings-label', id }, label),
    el('div', { class: 'segmented', role: 'group', 'aria-labelledby': id }, buttons),
  );
  sync();
  return { group, sync };
}

function getDensity() {
  try { return localStorage.getItem(DENSITY_KEY) === '1' ? 'compact' : 'comfortable'; } catch { return 'comfortable'; }
}

function applyDensity(density) {
  if (density === 'compact') document.documentElement.dataset.density = 'compact';
  else delete document.documentElement.dataset.density;
}

function setDensity(density) {
  try { localStorage.setItem(DENSITY_KEY, density === 'compact' ? '1' : '0'); } catch { /* applies until reload */ }
  applyDensity(density);
  window.dispatchEvent(new Event('tms-view-preferences'));
}

function initSettings() {
  const panel = document.getElementById('settings-panel');
  applyDensity(getDensity());
  const appearance = segmented('Appearance', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], getThemePreference, setThemePreference);
  const density = segmented('Density', [['comfortable', 'Comfortable'], ['compact', 'Compact']],
    () => document.documentElement.dataset.density === 'compact' ? 'compact' : 'comfortable', setDensity);
  panel.replaceChildren(appearance.group, density.group);
  // Keep the control honest when the preference changes in another tab.
  window.addEventListener('storage', event => {
    if (event.key === DENSITY_KEY) applyDensity(getDensity());
    appearance.sync();
    density.sync();
  });
}

// ── Boot ────────────────────────────────────────────────

export function initWorkspace() {
  initAccountSwitcher();
  initStatusLine();
  initSettings();

  // Page-level <details data-responsive-details> open on wider screens and collapse on phones.
  const phone = window.matchMedia('(max-width: 640px)');
  phone.addEventListener('change', event => document.querySelectorAll('[data-responsive-details]').forEach(details => { details.open = !event.matches; }));

  subscribe(renderAccounts);
  subscribeStorageStatus(renderStatus);
  window.addEventListener('tms-backup', refreshBackupStatus);
  window.addEventListener('tms-data-ready', refreshBackupStatus);

  setInterval(async () => {
    if (getMode() !== 'http') return;
    try {
      const response = await fetch('/api/accounts', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(3000) });
      if (!response.ok) throw new Error('The saved workspace is unavailable.');
      const reconnecting = !storageStatus.connected;
      if (reconnecting) await loadAll();
      updateStorageStatus({ connected: true, state: storageStatus.state === 'saving' ? 'saving' : storageStatus.state === 'error' ? 'error' : 'saved' });
    } catch {
      updateStorageStatus({ connected: false, state: 'offline', error: 'Connection lost. Loaded records are still here. Reconnect before saving.' });
    }
  }, 30000);
}
