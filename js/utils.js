/**
 * utils.js — Shared rendering helpers used across pages.
 */

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  if (tag === 'button' && !attrs.type) node.type = 'button';
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class')     node.className = v;
    else if (k === 'style') {
      for (const [sk, sv] of Object.entries(v || {})) {
        if (sk.startsWith('--')) node.style.setProperty(sk, sv);
        else node.style[sk] = sv;
      }
    }
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    if (typeof c === 'string' || typeof c === 'number') {
      node.appendChild(document.createTextNode(String(c)));
    } else {
      node.appendChild(c);
    }
  }
  return node;
}

export function fmtMoney(n, opts = {}) {
  if (n === null || n === undefined || isNaN(n)) return '—';
  const abs = Math.abs(n);
  const sign = opts.sign && n > 0 ? '+' : (n < 0 ? '-' : '');
  return sign + '$' + abs.toLocaleString(undefined, { minimumFractionDigits: opts.dp ?? 0, maximumFractionDigits: opts.dp ?? 2 });
}

export function accountLabel(account) {
  if (!account) return 'Unassigned';
  return `${account.displayName || account.name || 'Untitled account'} · #${String(account.id || '').slice(-5)}`;
}

export function accountIdentity(account) {
  return [account.company, account.phase, account.accountNumber ? `••${String(account.accountNumber).slice(-4)}` : null,
    `ID ${String(account.id || '').slice(-5)}`].filter(Boolean).join(' · ');
}

export function makeCardAccessible(node, activate) {
  node.tabIndex = 0;
  node.setAttribute('role', 'button');
  node.addEventListener('keydown', event => {
    if (event.target !== node || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    activate();
  });
  return node;
}

export function fmtPct(n, dp = 1) {
  if (n === null || n === undefined || isNaN(n)) return '—';
  return n.toFixed(dp) + '%';
}

export function fmtDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function fmtRelative(ts) {
  if (!ts) return '—';
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ago';
  const d = Math.floor(h / 24);
  if (d < 30) return d + 'd ago';
  return fmtDate(ts);
}

export function initials(str) {
  if (!str) return '??';
  return str.split(/[\s\-_]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || str.slice(0, 2).toUpperCase();
}

// Colours are tokens from css/tokens.css. `tone` is the name the chip, badge
// and banner components take in data-tone; `color` is the vivid mark colour
// (dots, chart marks), `bg` / `fg` the soft fill and its text ink.
export const ACCOUNT_TYPES = {
  'prop-challenge': { label: 'Prop Challenge', tone: 'orange', color: 'var(--cat-2)', bg: 'var(--orange-soft)', fg: 'var(--orange-text)' },
  'prop-instant':   { label: 'Prop Instant',   tone: 'blue',   color: 'var(--cat-1)', bg: 'var(--blue-soft)',   fg: 'var(--blue-text)' },
  'own-funds':      { label: 'Own Funds',      tone: 'green',  color: 'var(--cat-3)', bg: 'var(--green-soft)',  fg: 'var(--green-text)' },
  'ea-robot':       { label: 'EA Robot',       tone: 'purple', color: 'var(--cat-4)', bg: 'var(--purple-soft)', fg: 'var(--purple-text)' },
  'backtest':       { label: 'Backtest',       tone: 'teal',   color: 'var(--cat-5)', bg: 'var(--teal-soft)',   fg: 'var(--teal-text)' },
};

export const ACCOUNT_STATUSES = {
  'active': { label: 'Active', tone: 'green',  color: 'var(--green)' },
  'paused': { label: 'Paused', tone: 'yellow', color: 'var(--yellow)' },
  'passed': { label: 'Passed', tone: 'blue',   color: 'var(--blue)' },
  'funded': { label: 'Funded', tone: 'orange', color: 'var(--orange)' },
  'blown':  { label: 'Blown',  tone: 'red',    color: 'var(--red)' },
};

export const ENTRY_METHODS = ['Order Block', 'Fair Value Gap', 'Break of Structure', 'Change of Character', 'Liquidity Sweep', 'Support / Resistance'];
export const TIMEFRAMES    = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
export const INSTRUMENTS   = ['XAU/USD', 'US30', 'NAS100', 'EUR/USD', 'GBP/USD', 'USD/JPY', 'BTC/USD'];

// The colour a strategy is tagged with is stored on its record, so these are
// data values, not styling: saved strategies hold exactly these strings. Pages
// show a strategy colour only as a dot (.chip-dot / --chip-color), never as
// text or as a tint built by string concatenation.
export const STRATEGY_COLORS = ['#F59E0B', '#60A5FA', '#4ADE80', '#A78BFA', '#F472B6', '#FB923C', '#22D3EE', '#FDE68A'];

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Small inline sparkline from an array of numbers.
 * The line and its area are drawn in the element's `color`: pass a CSS colour
 * (a token such as 'var(--chart-pos)' works) or leave it out for the accent.
 * Styling lives in css/components.css (.sparkline).
 */
export function sparkline(values, w = 120, h = 34, color = null) {
  const svg = svgNode('svg', {
    width: w, height: h, viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: 'none',
    class: 'sparkline', 'aria-hidden': 'true', focusable: 'false',
  });
  if (color) svg.style.setProperty('--spark-color', color);
  if (!values || values.length < 2) {
    svg.classList.add('empty');
    svg.appendChild(svgNode('line', { class: 'sparkline-flat', x1: 0, y1: h / 2, x2: w, y2: h / 2 }));
    return svg;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const step = w / (values.length - 1);
  const pts = values.map((v, i) => [i * step, h - 2 - ((v - min) / range) * (h - 4)]);
  const d = 'M ' + pts.map(p => p.map(n => n.toFixed(1)).join(' ')).join(' L ');
  svg.appendChild(svgNode('path', { class: 'sparkline-area', d: d + ` L ${w} ${h} L 0 ${h} Z` }));
  svg.appendChild(svgNode('path', { class: 'sparkline-line', d }));
  return svg;
}

/** Build equity curve from journals (assumes R values represent units of risk). */
export function equityCurve(journals, startAt = 0) {
  if (!journals.length) return [];
  const sorted = [...journals].sort((a, b) => (a.createdAt||0) - (b.createdAt||0));
  let eq = startAt;
  const out = [eq];
  for (const b of sorted) {
    const r = parseFloat(b.rAchieved) || 0;
    if (b.result === 'win')  eq += r;
    else if (b.result === 'loss') eq -= Math.abs(r || 1);
    // be = no change
    out.push(eq);
  }
  return out;
}

// ── Icons ────────────────────────────────────────────────────────────────
// One style: 24px grid, 1.75 stroke, round caps and joins, currentColor.
// Solid parts (dots, triangles) opt in with class "f".
const DOT = (cx, cy, r = 1) => `<circle class="f" cx="${cx}" cy="${cy}" r="${r}"/>`;
const ICONS = {
  // navigation
  dashboard:  '<rect x="3.5" y="3.5" width="7" height="9" rx="1.75"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.75"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.75"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.75"/>',
  home:       '<path d="M4 10.8 12 4l8 6.8V19a1.5 1.5 0 0 1-1.5 1.5h-4v-6h-5v6h-4A1.5 1.5 0 0 1 4 19z"/>',
  accounts:   '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18"/>',
  strategies: '<path d="M12 6.6C10.4 5.1 7.9 4.5 4 4.5v13c3.9 0 6.4.6 8 2.1 1.6-1.5 4.1-2.1 8-2.1v-13c-3.9 0-6.4.6-8 2.1zM12 6.6v13"/>',
  journal:    '<path d="M9 6.5h11M9 12h11M9 17.5h11"/>' + DOT(4.5, 6.5) + DOT(4.5, 12) + DOT(4.5, 17.5),
  performance:'<path d="M4 4v16h16"/><path d="M8.5 16v-4M13 16V8M17.5 16v-6"/>',
  calendar:   '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7"/>' + DOT(8.5, 12, 0.6) + DOT(12, 12, 0.6) + DOT(15.5, 12, 0.6) + DOT(8.5, 16.5, 0.6) + DOT(12, 16.5, 0.6) + DOT(15.5, 16.5, 0.6),
  target:     '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22"/>',
  database:   '<ellipse cx="12" cy="6" rx="7.5" ry="3"/><path d="M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6"/>',
  settings:   '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>',
  sidebar:    '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>',
  menu:       '<path d="M4 7h16M4 12h16M4 17h16"/>',
  ellipsis:   DOT(5, 12, 1.1) + DOT(12, 12, 1.1) + DOT(19, 12, 1.1),
  // actions
  plus:       '<path d="M12 5v14M5 12h14"/>',
  minus:      '<path d="M5 12h14"/>',
  x:          '<path d="M6 6l12 12M18 6 6 18"/>',
  check:      '<path d="M5 12.5 9.5 17 19 7.5"/>',
  search:     '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>',
  filter:     '<path d="M4 6.5h16M7 12h10M10 17.5h4"/>',
  edit:       '<path d="M4 20h4L19.5 8.5l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  trash:      '<path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7M10 11v5M14 11v5"/>',
  upload:     '<path d="M12 15.5V4M7.5 8.5 12 4l4.5 4.5M5 15.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2.5"/>',
  download:   '<path d="M12 4v11.5M7.5 11l4.5 4.5 4.5-4.5M5 15.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2.5"/>',
  image:      '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 17 4.5-4.5 3.5 3.5 3-3 5 5"/>',
  external:   '<path d="M14 4h6v6M20 4l-9 9M18 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4.5"/>',
  expand:     '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  refresh:    '<path d="M19.5 12a7.5 7.5 0 0 1-13.2 4.9M4.5 12a7.5 7.5 0 0 1 13.2-4.9"/><path d="M18 3.5v4h-4M6 20.5v-4h4"/>',
  grid:       '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  sparkle:    '<path d="m12 3.5 2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2z"/>',
  'clipboard-check': '<path d="M9 5H7.5A2.5 2.5 0 0 0 5 7.5v11A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 16.5 5H15"/><rect x="9" y="3" width="6" height="4" rx="1.5"/><path d="m9 14 2 2 4-4"/>',
  // arrows
  'chevron-right':   '<path d="m9 5 7 7-7 7"/>',
  'chevron-left':    '<path d="m15 5-7 7 7 7"/>',
  'chevron-down':    '<path d="m5 9 7 7 7-7"/>',
  'chevron-up':      '<path d="m5 15 7-7 7 7"/>',
  'chevron-up-down': '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>',
  'arrow-up':        '<path d="M12 19V5M6 11l6-6 6 6"/>',
  'arrow-down':      '<path d="M12 5v14M6 13l6 6 6-6"/>',
  'arrow-up-right':  '<path d="M7 17 17 7M9 7h8v8"/>',
  'triangle-up':     '<path class="f" d="M12 6.5 19 17H5z"/>',
  'triangle-down':   '<path class="f" d="M12 17.5 5 7h14z"/>',
  // status
  info:           '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/>' + DOT(12, 7.75, 0.5),
  warning:        '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5"/>' + DOT(12, 16.9, 0.5),
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>',
  'x-circle':     '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
};
// Names older call sites use.
const ICON_ALIASES = { close: 'x', chevron: 'chevron-right', 'alert-triangle': 'warning', sniper: 'target', more: 'ellipsis', list: 'journal', data: 'database' };

/**
 * Markup for one icon, for `el('span', { html: iconSVG('plus') })`.
 * Returns '' for a name that does not exist, so `iconSVG(name) || fallback` works.
 */
export function iconSVG(name, size = 16) {
  const body = ICONS[ICON_ALIASES[name] || name];
  if (!body) return '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body.replaceAll('class="f"', 'fill="currentColor"')}</svg>`;
}

/** An icon as an element: `icon('plus')`. */
export function icon(name, size = 16) {
  return el('span', { class: 'icon', 'aria-hidden': 'true', html: iconSVG(name, size) });
}

// ── Overlay plumbing shared by sheets, alerts and popovers ───────────────
const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function focusableIn(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(node => node.getClientRects().length || node === document.activeElement);
}

function asNodes(content) {
  return (Array.isArray(content) ? content : [content]).flat().filter(c => c !== null && c !== undefined && c !== false);
}

function popoverIsOpen(node) {
  if (!node.isConnected) return false;
  try { if (node.matches(':popover-open')) return true; } catch { /* no Popover API */ }
  return 'fallbackOpen' in node.dataset;   // opened by openPopover() without the Popover API
}

/** True while something sits above sheets: a confirm dialog, the lightbox or an open popover. */
export function overlayAbove() {
  if (document.querySelector('.alert-overlay, .lightbox')) return true;
  return Array.from(document.querySelectorAll('[popover], [data-fallback-open]')).some(popoverIsOpen);
}

/** The sheet (or older detail modal) nearest the viewer. */
export function topSheetOverlay() {
  const all = document.querySelectorAll('.sheet-overlay, .bt-detail-overlay');
  return all[all.length - 1] || null;
}

let overlaySeq = 0;

/** Glass pill at the top of the window (above the tab bar on phones). */
let toastTimer = null;
export function toast(msg, kind = '') {
  let t = document.querySelector('.toast');
  if (!t) {
    t = el('div', { role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(t);
  }
  const mark = kind === 'success' ? 'check-circle' : kind === 'error' ? 'warning' : '';
  t.replaceChildren(...asNodes([
    mark ? el('span', { class: 'toast-icon', html: iconSVG(mark) }) : null,
    el('span', {}, String(msg)),
  ]));
  t.className = 'toast show' + (kind ? ' ' + kind : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

/**
 * A modal sheet: centred on desktop, docked to the bottom on the compact shell.
 * Traps focus, closes on Esc and on a backdrop click when `dismissible`,
 * returns focus to the opener and locks page scroll while it is open.
 *
 * @param {Object} opts
 * @param {string} opts.title
 * @param {Node|string|Array} [opts.content]   Goes into the scrolling body.
 * @param {Node|Array} [opts.footer]           Action buttons; right-aligned.
 * @param {'sm'|'md'|'lg'|'xl'} [opts.size]    420 / 560 / 760 / 1040px wide.
 * @param {string} [opts.className]            Extra classes for the sheet.
 * @param {boolean} [opts.dismissible]         false: only close() closes it.
 * @param {(result:any) => void} [opts.onClose]
 * @returns {{ overlay, sheet, body, footer, setTitle(text), close(result) }}
 */
export function openSheet({ title = '', content = null, footer = null, size = 'md', className = '', dismissible = true, onClose } = {}) {
  const titleId = 'sheet-title-' + (++overlaySeq);
  const titleEl = el('h2', { class: 'sheet-title', id: titleId }, title);
  const closeBtn = dismissible
    ? el('button', { class: 'icon-btn', 'aria-label': 'Close', onClick: () => close() }, el('span', { html: iconSVG('x') }))
    : null;
  const body = el('div', { class: 'sheet-body' }, ...asNodes(content));
  const foot = el('footer', { class: 'sheet-foot' }, ...asNodes(footer));
  const sheet = el('div', {
    class: 'sheet' + (className ? ' ' + className : ''),
    role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, 'data-size': size, tabindex: '-1',
  }, el('header', { class: 'sheet-head' }, titleEl, closeBtn), body, foot);
  const overlay = el('div', { class: 'sheet-overlay' }, sheet);

  let closed = false;
  const prevFocus = document.activeElement;
  const prevOverflow = document.body.style.overflow;

  function close(result) {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    overlay.classList.remove('open');
    overlay.inert = true;
    document.body.style.overflow = prevOverflow;
    if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') prevFocus.focus();
    setTimeout(() => overlay.remove(), 220);
    onClose?.(result);
  }

  function onKey(e) {
    // Whatever is stacked above this sheet handles its own keys first.
    if (overlayAbove() || topSheetOverlay() !== overlay) return;
    if (e.key === 'Escape') {
      if (!dismissible) return;
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = focusableIn(sheet);
    const active = document.activeElement;
    if (!items.length) { e.preventDefault(); sheet.focus(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    if (!sheet.contains(active)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && (active === first || active === sheet)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  overlay.addEventListener('click', (e) => { if (dismissible && e.target === overlay) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.style.overflow = 'hidden';
  document.body.appendChild(overlay);
  requestAnimationFrame(() => {
    overlay.classList.add('open');
    const target = sheet.querySelector('[autofocus]') || focusableIn(body)[0] || focusableIn(foot)[0] || closeBtn || sheet;
    target.focus();
  });

  return { overlay, sheet, body, footer: foot, setTitle(text) { titleEl.textContent = text; }, close };
}

// ── Popover ──────────────────────────────────────────────────────────────
const openPopovers = new WeakMap();   // anchor → { handle, isOpen } of the popover it has open
const dismissedAt = new WeakMap();    // anchor → when its popover last closed

/**
 * A small floating panel next to `anchor` (menus, option panels).
 * Uses the native Popover API, so a click outside or Esc closes it. Calling it
 * again for an anchor whose popover is open closes that popover (toggle).
 *
 * @param {Element} anchor
 * @param {Node|string|Array} content
 * @param {Object} [opts]
 * @param {'bottom-start'|'bottom-end'|'bottom'|'top-start'|'top-end'|'top'} [opts.placement]
 * @param {string} [opts.className]
 * @param {() => void} [opts.onClose]
 * @returns {{ el: HTMLElement, close(): void }}
 */
export function openPopover(anchor, content, { placement = 'bottom-start', className = '', onClose } = {}) {
  const existing = openPopovers.get(anchor);
  if (existing) {
    const wasOpen = existing.isOpen();
    existing.handle.close();
    if (wasOpen) return existing.handle;
  }

  const node = el('div', { class: 'popover' + (className ? ' ' + className : ''), 'data-placement': placement }, ...asNodes(content));
  const handle = { el: node, close };
  // A click on the anchor first light-dismisses its open popover; that same
  // click must not open a new one.
  if (performance.now() - (dismissedAt.get(anchor) ?? -Infinity) < 250) return handle;

  const native = typeof node.showPopover === 'function';
  const tethered = native && typeof CSS !== 'undefined' && CSS.supports('position-area: block-end') && CSS.supports('anchor-name: --a');
  const prevAnchorName = anchor.style.getPropertyValue('anchor-name');
  let closed = false;

  function place() {
    const a = anchor.getBoundingClientRect();
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    const gap = 6;
    const pad = 8;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const [side, align = 'center'] = placement.split('-');
    const below = a.bottom + gap;
    const above = a.top - h - gap;
    let top = side === 'top' ? above : below;
    if (side !== 'top' && below + h > vh - pad && above >= pad) top = above;
    if (side === 'top' && above < pad && below + h <= vh - pad) top = below;
    let left = align === 'start' ? a.left : align === 'end' ? a.right - w : a.left + (a.width - w) / 2;
    left = Math.max(pad, Math.min(left, vw - w - pad));
    top = Math.max(pad, Math.min(top, vh - h - pad));
    node.style.left = left + 'px';
    node.style.top = top + 'px';
  }

  function cleanup() {
    if (closed) return;
    closed = true;
    if (openPopovers.get(anchor)?.handle === handle) openPopovers.delete(anchor);
    anchor.setAttribute('aria-expanded', 'false');
    if (tethered) {
      if (prevAnchorName) anchor.style.setProperty('anchor-name', prevAnchorName);
      else anchor.style.removeProperty('anchor-name');
    }
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', place, true);
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onEsc, true);
    // Leave time for the closing transition, then drop the node.
    setTimeout(() => node.remove(), 220);
    onClose?.();
  }

  function close() {
    if (closed) return;
    if (native && popoverIsOpen(node)) { node.hidePopover(); return; }   // → beforetoggle → cleanup
    dismissedAt.set(anchor, performance.now());
    node.classList.remove('open');
    delete node.dataset.fallbackOpen;
    cleanup();
  }

  // Light dismiss for browsers without the Popover API.
  function onOutside(e) { if (!node.contains(e.target) && !anchor.contains(e.target)) close(); }
  function onEsc(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus?.(); } }

  // Inside a dialog the popover joins it, so the dialog's focus trap includes it.
  (anchor.closest('.sheet, .bt-detail-modal') || document.body).appendChild(node);
  anchor.setAttribute('aria-expanded', 'true');
  openPopovers.set(anchor, { handle, isOpen: () => !closed && popoverIsOpen(node) });

  if (tethered) {
    const name = '--popover-anchor-' + (++overlaySeq);
    anchor.style.setProperty('anchor-name', name);
    node.style.setProperty('position-anchor', name);
    node.classList.add('is-anchored');
  } else {
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
  }

  if (native) {
    node.setAttribute('popover', 'auto');
    node.addEventListener('beforetoggle', (e) => {
      if (e.newState !== 'closed') return;
      dismissedAt.set(anchor, performance.now());
      cleanup();
    });
    try { node.showPopover({ source: anchor }); } catch { node.showPopover(); }
  } else {
    node.classList.add('open');
    node.dataset.fallbackOpen = '';
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onEsc, true);
  }
  if (!tethered) place();

  return handle;
}

/**
 * In-app confirm dialog — replaces the native browser confirm().
 * Returns Promise<boolean>. Safe defaults: Escape / overlay click / Cancel → false.
 * For destructive actions pass `danger: true` (red CTA + autofocus on Cancel).
 */
export function confirmDialog({
  title = 'Are you sure?',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    function settle(result) {
      if (settled) return;
      settled = true;
      overlay.classList.remove('open');
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      setTimeout(() => {
        overlay.remove();
        if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
        resolve(result);
      }, 180);
    }

    const titleId = 'confirm-' + (++overlaySeq);
    const titleEl   = el('h2', { class: 'alert-title', id: titleId }, title);
    const messageEl = message ? el('p', { class: 'alert-message', id: titleId + '-description' }, message) : null;

    const cancelBtn = el('button', { type: 'button', class: 'btn' }, cancelLabel);
    cancelBtn.addEventListener('click', () => settle(false));

    const confirmBtn = el('button', { type: 'button', class: 'btn ' + (danger ? 'btn-danger' : 'btn-primary') }, confirmLabel);
    confirmBtn.addEventListener('click', () => settle(true));

    const panel = el('div', {
      class: 'alert',
      role: 'alertdialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      'aria-describedby': message ? titleId + '-description' : null,
    },
      titleEl,
      messageEl,
      el('div', { class: 'alert-actions' }, cancelBtn, confirmBtn),
    );

    const overlay = el('div', { class: 'alert-overlay' }, panel);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) settle(false); });

    const prevFocus = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e) => {
      if (e.key === 'Tab') {
        if (e.shiftKey && document.activeElement === cancelBtn) { e.preventDefault(); confirmBtn.focus(); }
        else if (!e.shiftKey && document.activeElement === confirmBtn) { e.preventDefault(); cancelBtn.focus(); }
      }
      if (e.key === 'Escape')    { e.preventDefault(); settle(false); }
      else if (e.key === 'Enter' && !danger) { e.preventDefault(); settle(true); }
    };
    document.addEventListener('keydown', onKey, true);

    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      overlay.classList.add('open');
      (danger ? cancelBtn : confirmBtn).focus();
    });
  });
}

/** Back-compat wrapper — delegates to confirmDialog. */
export function confirmAction(message) {
  return confirmDialog({ message });
}

/**
 * Fullscreen image lightbox with zoom (wheel + buttons + double-click) and drag-pan.
 * Close: ESC, backdrop click, or × button.
 */
export function imageLightbox(src, alt = '') {
  if (!src) return Promise.resolve();
  return new Promise((resolve) => {
    let scale = 1;
    let panX = 0, panY = 0;
    let dragging = false;
    let dragStart = null;
    const MIN_SCALE = 1;
    const MAX_SCALE = 8;

    const img = el('img', { class: 'lightbox-image', src, alt, draggable: 'false' });
    function applyTransform() {
      img.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
      img.classList.toggle('is-zoomed', scale > 1);
    }

    const setScale = (next, anchorX = null, anchorY = null) => {
      const clamped = Math.max(MIN_SCALE, Math.min(MAX_SCALE, next));
      if (clamped === scale) return;
      if (clamped === 1) { panX = 0; panY = 0; }
      else if (anchorX != null && anchorY != null) {
        const r = img.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dx = anchorX - cx;
        const dy = anchorY - cy;
        const factor = clamped / scale - 1;
        panX -= dx * factor;
        panY -= dy * factor;
      }
      scale = clamped;
      applyTransform();
      if (pctEl) pctEl.textContent = Math.round(scale * 100) + '%';
    };

    const reset = () => { scale = 1; panX = 0; panY = 0; applyTransform(); if (pctEl) pctEl.textContent = '100%'; };
    const zoomIn  = (ax, ay) => setScale(scale * 1.4, ax, ay);
    const zoomOut = (ax, ay) => setScale(scale / 1.4, ax, ay);
    let pctEl;

    img.addEventListener('wheel', (e) => {
      e.preventDefault();
      (e.deltaY < 0 ? zoomIn : zoomOut)(e.clientX, e.clientY);
    }, { passive: false });

    img.addEventListener('dblclick', (e) => {
      e.preventDefault();
      if (scale > 1) reset();
      else setScale(2.5, e.clientX, e.clientY);
    });

    img.addEventListener('mousedown', (e) => {
      if (scale <= 1) return;
      dragging = true;
      dragStart = { x: e.clientX - panX, y: e.clientY - panY };
      img.classList.add('is-dragging');
      e.preventDefault();
    });
    const onMove = (e) => {
      if (!dragging) return;
      panX = e.clientX - dragStart.x;
      panY = e.clientY - dragStart.y;
      applyTransform();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      img.classList.remove('is-dragging');
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);

    // Controls: zoom out · % · zoom in · reset · close
    pctEl = el('span', { class: 'lightbox-zoom', 'aria-live': 'polite' }, '100%');
    const btnOut   = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Zoom out' }, el('span', { html: iconSVG('minus') }));
    const btnIn    = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Zoom in'  }, el('span', { html: iconSVG('plus') }));
    const btnReset = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Reset zoom' }, 'Reset');
    const btnClose = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close' }, el('span', { html: iconSVG('x') }));
    btnOut.addEventListener('click',   () => zoomOut(window.innerWidth/2, window.innerHeight/2));
    btnIn.addEventListener('click',    () => zoomIn(window.innerWidth/2, window.innerHeight/2));
    btnReset.addEventListener('click', () => reset());
    btnClose.addEventListener('click', () => close());

    const toolbar = el('div', { class: 'lightbox-bar', onClick: (e) => e.stopPropagation() },
      btnOut, pctEl, btnIn, btnReset, el('span', { class: 'lightbox-bar-sep', 'aria-hidden': 'true' }), btnClose,
    );

    const stage = el('div', { class: 'lightbox-stage' }, img);
    stage.addEventListener('click', (e) => { if (e.target === stage) close(); });

    const overlay = el('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': alt || 'Image viewer' },
      stage,
      toolbar,
    );
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    const prevFocus = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomIn(window.innerWidth/2, window.innerHeight/2); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomOut(window.innerWidth/2, window.innerHeight/2); }
      else if (e.key === '0')                   { e.preventDefault(); reset(); }
    }
    document.addEventListener('keydown', onKey, true);

    function close() {
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      overlay.classList.remove('open');
      document.body.style.overflow = prevOverflow;
      setTimeout(() => {
        overlay.remove();
        if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
        resolve();
      }, 180);
    }

    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      overlay.classList.add('open');
      btnClose.focus();
    });
  });
}

/**
 * A native <select> with the pop-up button look. `control.setValue(v)` sets it
 * without firing `onSelect`.
 */
export function customSelect(options, activeValue, onSelect) {
  const control = el('select', { class: 'select native-select', 'aria-label': 'Choose an option' },
    ...options.map(option => el('option', { value: option.value }, option.label))
  );
  control.value = String(activeValue ?? options[0]?.value ?? '');
  control.addEventListener('change', () => onSelect(control.value));
  control.setValue = value => { control.value = String(value ?? ''); };
  return control;
}
