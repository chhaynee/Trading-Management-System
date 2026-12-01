/** The "Data & backups" sheet: complete backups and explicit, previewed imports for both storage modes. */
import { getMode } from './db.js';
import { el, icon, toast, confirmDialog, openSheet } from './utils.js';
import { data, loadAll } from './store.js';

const STORE_NAMES = { accounts: 'Accounts', strategies: 'Strategies', journals: 'Trades', trade_plans: 'Trade plans', checks: 'Checklist rules' };
const STORE_PREFIX = new RegExp('^(' + Object.keys(STORE_NAMES).join('|') + ')\\b');
const MODES = [['merge', 'Merge'], ['replace', 'Replace']];
const MODE_HINTS = {
  merge: 'Adds what is not here yet. Existing records never change, so a conflict blocks the import.',
  replace: 'Deletes every current record and loads this backup in its place. Screenshot files are kept.',
};
const TONE_ICONS = { info: 'info', success: 'check-circle', warning: 'warning', danger: 'x-circle' };
const MAX_FILE_BYTES = 150 * 1024 * 1024;
const MAX_LISTED_ERRORS = 12;

let sheetSeq = 0;

const num = (value) => Number(value || 0).toLocaleString();
const plural = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;

function workspaceCounts() {
  return `${plural(data.accounts.length, 'account')}, ${plural(data.strategies.length, 'strategy', 'strategies')} and ${plural(data.journals.length, 'trade')}`;
}

function banner(tone, title, ...body) {
  return el('div', { class: 'banner', 'data-tone': tone },
    el('span', { class: 'banner-icon', 'aria-hidden': 'true' }, icon(TONE_ICONS[tone], 18)),
    el('div', { class: 'banner-body' }, title ? el('strong', { class: 'banner-title' }, title) : null, ...body));
}

/** A place for one error message; empty (and out of the layout) until something fails. */
function alertSlot() {
  const node = el('div', { class: 'dm-alert', role: 'alert' });
  return {
    node,
    show(title, error) { node.replaceChildren(banner('danger', title, el('p', {}, error?.message || String(error)))); },
    clear() { node.replaceChildren(); },
  };
}

/** Validation messages name the store ("journals: 2 existing…"); the table calls it "Trades". */
function errorText(error) {
  return typeof error === 'string' ? error.replace(STORE_PREFIX, key => STORE_NAMES[key]) : JSON.stringify(error);
}

function previewRow(label, counts) {
  const cell = (value, flag = '') => el('td', { class: 'num' + (Number(value) ? flag : ' dm-zero') }, num(value));
  return el('tr', {},
    el('th', { scope: 'row' }, label, el('span', { class: 'dm-row-sub' }, `${num(counts.incoming)} in backup · ${num(counts.current)} here`)),
    cell(counts.added), cell(counts.identical), cell(counts.conflicts, ' dm-conflict'));
}

/** What a Replace import takes away: current records the backup lacks, and ones it holds differently. */
function replaceImpact(counts) {
  let removed = 0;
  let overwritten = 0;
  for (const c of Object.values(counts)) {
    removed += Math.max(0, Number(c.current || 0) - Number(c.identical || 0) - Number(c.conflicts || 0));
    overwritten += Number(c.conflicts || 0);
  }
  const parts = [];
  if (removed) parts.push(`deletes ${plural(removed, 'record')} that ${removed === 1 ? 'is' : 'are'} not in this backup`);
  if (overwritten) parts.push(`overwrites ${plural(overwritten, 'record')} that ${overwritten === 1 ? 'differs' : 'differ'}`);
  return parts.length ? `Replace ${parts.join(' and ')}.` : '';
}

function renderPreview(result, mode) {
  const errors = result.errors || [];
  const impact = mode === 'replace' && result.canImport ? replaceImpact(result.counts) : '';
  // Trade plans are a legacy store: their row appears only when there is something in it.
  const stores = Object.entries(result.counts).filter(([store, c]) => store !== 'trade_plans' || Number(c.incoming) || Number(c.current));
  return [
    errors.length ? banner('danger', 'This backup cannot be imported',
      el('ul', { class: 'dm-errors' },
        ...errors.slice(0, MAX_LISTED_ERRORS).map(error => el('li', {}, errorText(error))),
        errors.length > MAX_LISTED_ERRORS ? el('li', {}, `And ${num(errors.length - MAX_LISTED_ERRORS)} more.`) : null)) : null,
    impact ? banner('warning', '', el('p', {}, impact)) : null,
    el('div', { class: 'table-wrap' }, el('table', { class: 'data-table dm-preview-table' },
      el('caption', { class: 'sr-only' }, (mode === 'merge' ? 'Merge' : 'Replace') + ' preview: this backup compared with your current records'),
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col' }, 'Records'),
        el('th', { scope: 'col', class: 'num', title: 'In the backup, not here yet' }, 'New'),
        el('th', { scope: 'col', class: 'num', title: 'Already here, unchanged' }, 'Identical'),
        el('th', { scope: 'col', class: 'num', title: 'Same record here with different content' }, 'Conflicts'))),
      el('tbody', {},
        ...stores.map(([store, counts]) => previewRow(STORE_NAMES[store] || store, counts)),
        result.screenshots ? previewRow('Screenshots', result.screenshots) : null))),
  ].filter(Boolean);
}

async function readBackupFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error('This file exceeds the 150 MB import limit.');
  try { return JSON.parse(await file.text()); }
  catch { throw new Error('This file does not contain valid backup JSON.'); }
}

export function openDataManager() {
  const isServer = getMode() === 'http';
  const uid = 'dm-' + (++sheetSeq);
  let payload = null;
  let preview = null;
  let mode = 'merge';
  let busy = false;
  let sequence = 0;

  // ── Back up ──────────────────────────────────────────────────────────
  const contents = el('p', { class: 'dm-text' });
  const status = el('p', { class: 'dm-status num', role: 'status' }, 'Checking last backup…');
  const backupLabel = el('span', {}, 'Download backup');
  const backupBtn = el('button', { class: 'btn btn-primary', autofocus: '' }, icon('download'), backupLabel);
  const backupAlert = alertSlot();

  function renderContents() {
    contents.textContent = (isServer ? 'Your records are saved on the computer running TMS. ' : '')
      + `A backup is one JSON file with every record and screenshot, including ${workspaceCounts()}.`;
  }

  async function refreshStatus() {
    try {
      const api = await import('./backup.js');
      const { lastBackupAt } = await api.getBackupStatus();
      status.textContent = lastBackupAt
        ? 'Last backup: ' + new Date(lastBackupAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
        : 'No backup made in the app yet';
      if (isServer) status.title = 'Backups made on the command line are not counted here.';
    } catch { status.textContent = 'Last backup time unavailable'; }
  }

  backupBtn.addEventListener('click', async () => {
    backupBtn.disabled = true;
    backupLabel.textContent = 'Preparing backup…';
    backupAlert.clear();
    try {
      const api = await import('./backup.js');
      await api.downloadBackup();
      toast('Backup downloaded', 'success');
      await refreshStatus();
    } catch (error) { backupAlert.show('Backup failed', error); }
    finally { backupBtn.disabled = false; backupLabel.textContent = 'Download backup'; }
  });

  // ── Restore ──────────────────────────────────────────────────────────
  const fileInput = el('input', { type: 'file', id: uid + '-file', accept: '.json,application/json' });
  const modeHint = el('p', { class: 'dm-text', id: uid + '-mode-hint', 'aria-live': 'polite' }, MODE_HINTS[mode]);
  const modeButtons = MODES.map(([value, label]) => el('button', { value, 'aria-pressed': String(value === mode), onClick: () => setMode(value) }, label));
  const restoreAlert = alertSlot();
  const previewRoot = el('div', { class: 'dm-preview', 'aria-live': 'polite' });
  const importBtn = el('button', { class: 'btn btn-primary', disabled: '' }, 'Import');
  const progress = el('p', { class: 'dm-status', role: 'status' });
  const outcome = el('div', { class: 'dm-outcome' }, restoreAlert.node, previewRoot, el('div', { class: 'dm-action-row' }, importBtn, progress));

  function settle() {
    previewRoot.removeAttribute('aria-busy');
    progress.textContent = '';
  }

  // The previous preview stays in place (dimmed) while a new one is checked,
  // so switching Merge / Replace does not make the sheet jump.
  async function showPreview() {
    const requestId = ++sequence;
    preview = null;
    importBtn.disabled = true;
    if (!payload) return;
    previewRoot.setAttribute('aria-busy', 'true');
    progress.textContent = 'Checking records, links and screenshots…';
    restoreAlert.clear();
    try {
      const api = await import('./backup.js');
      const result = await api.previewBackup(payload, { mode });
      if (requestId !== sequence) return;
      preview = result;
      previewRoot.replaceChildren(...renderPreview(result, mode));
      importBtn.disabled = !result.canImport || busy;
    } catch (error) {
      if (requestId !== sequence) return;
      previewRoot.replaceChildren();
      restoreAlert.show('This backup could not be checked', error);
    }
    settle();
  }

  function setMode(next) {
    if (busy || next === mode) return;
    mode = next;
    for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.value === mode));
    modeHint.textContent = MODE_HINTS[mode];
    showPreview();
  }

  fileInput.addEventListener('change', async () => {
    if (busy) return;
    sequence++;   // a preview still in flight belongs to the previous file
    payload = null;
    preview = null;
    importBtn.disabled = true;
    previewRoot.replaceChildren();
    restoreAlert.clear();
    settle();
    const selected = fileInput.files?.[0];
    if (!selected) return;
    try {
      const parsed = await readBackupFile(selected);
      if (fileInput.files?.[0] !== selected) return;
      payload = parsed;
      await showPreview();
    } catch (error) { restoreAlert.show('This file cannot be used', error); }
    // The result sits below the fold on short windows: bring it into view.
    outcome.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });

  importBtn.addEventListener('click', async () => {
    if (busy || !preview?.canImport || !payload) return;
    const confirmed = preview;
    const importMode = mode;
    if (!await confirmDialog({
      title: importMode === 'merge' ? 'Merge this backup into your workspace?' : 'Replace your current records?',
      message: importMode === 'merge' ? 'New records and screenshots will be added. Existing records will be kept. A recovery snapshot is saved first.' : 'Your current records will be replaced with this backup. A complete recovery snapshot is saved before any changes.',
      confirmLabel: importMode === 'merge' ? 'Merge backup' : 'Replace records', danger: importMode === 'replace',
    })) return;
    if (busy || !payload || preview !== confirmed) return;
    setBusy(true);
    restoreAlert.clear();
    importBtn.disabled = true;
    progress.textContent = 'Saving a recovery snapshot and importing…';
    try {
      const api = await import('./backup.js');
      await api.importBackup(payload, { mode: importMode, previewToken: confirmed.previewToken });
      await loadAll();
      previewRoot.replaceChildren(banner('success', 'Import complete', el('p', {}, `Your workspace now has ${workspaceCounts()}. The recovery snapshot is kept.`)));
      payload = null;
      preview = null;
      fileInput.value = '';
      renderContents();
      toast('Backup imported', 'success');
      window.dispatchEvent(new Event('tms-backup'));
      await refreshStatus();
    } catch (error) {
      await showPreview();
      restoreAlert.show('Import failed', error);
    } finally {
      setBusy(false);
      settle();
      importBtn.disabled = !preview?.canImport;
    }
  });

  // ── Sheet ────────────────────────────────────────────────────────────
  const reconnectBtn = isServer ? null : el('button', { class: 'btn btn-sm', onClick: () => { sessionStorage.removeItem('tms-browser-choice'); location.reload(); } }, 'Reconnect to saved workspace');
  const browserNote = reconnectBtn ? el('div', { class: 'banner', 'data-tone': 'info' },
    el('span', { class: 'banner-icon', 'aria-hidden': 'true' }, icon('info', 18)),
    el('div', { class: 'banner-body' },
      el('strong', { class: 'banner-title' }, 'Browser copy'),
      el('p', {}, 'Records are saved in this browser on this device, separate from the saved workspace. Back up regularly.')),
    el('div', { class: 'banner-actions' }, reconnectBtn)) : null;

  const content = el('div', { class: 'dm' },
    browserNote,
    el('section', { class: 'dm-section', 'aria-labelledby': uid + '-backup' },
      el('div', { class: 'dm-head' },
        el('h3', { class: 'dm-title', id: uid + '-backup' }, 'Back up'),
        contents),
      el('div', { class: 'dm-action-row' }, backupBtn, status),
      backupAlert.node),
    el('section', { class: 'dm-section', 'aria-labelledby': uid + '-restore' },
      el('div', { class: 'dm-head' },
        el('h3', { class: 'dm-title', id: uid + '-restore' }, 'Restore'),
        el('p', { class: 'dm-text' }, 'Choose a backup to preview it. Nothing changes until you confirm the import, and a recovery snapshot is saved first.')),
      el('div', { class: 'field' },
        el('label', { class: 'field-label', for: fileInput.id }, 'Backup file (.json)'),
        fileInput),
      el('div', { class: 'field dm-mode' },
        el('span', { class: 'field-label', id: uid + '-mode-label' }, 'Import method'),
        el('div', { class: 'segmented', role: 'group', 'aria-labelledby': uid + '-mode-label', 'aria-describedby': modeHint.id }, ...modeButtons),
        modeHint),
      outcome));

  const sheet = openSheet({ title: 'Data & backups', content, size: 'lg', className: 'dm-sheet' });
  const closeBtn = sheet.sheet.querySelector('.sheet-head .icon-btn');

  // openSheet decides at opening whether Esc and a backdrop click dismiss it,
  // so a running import holds the sheet open from here: both are stopped
  // before the sheet's own handlers see them.
  function holdOpen(event) {
    const dismissing = event.type === 'keydown' ? event.key === 'Escape' : event.target === sheet.overlay;
    if (!dismissing) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function setBusy(on) {
    busy = on;
    for (const type of ['keydown', 'click']) {
      if (on) window.addEventListener(type, holdOpen, true);
      else window.removeEventListener(type, holdOpen, true);
    }
    for (const control of [fileInput, ...modeButtons, closeBtn, reconnectBtn]) if (control) control.disabled = on;
    if (on) sheet.sheet.focus();
  }

  renderContents();
  refreshStatus();
}
