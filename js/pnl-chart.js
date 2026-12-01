import { data, journalHasStrategy, accountById } from './store.js';
import { el, fmtMoney, fmtDate, iconSVG, customSelect, openSheet } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs))
    if (v !== null && v !== undefined && v !== false) node.setAttribute(k, String(v));
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    if (typeof c === 'string' || typeof c === 'number') node.appendChild(document.createTextNode(String(c)));
    else node.appendChild(c);
  }
  return node;
}

function computePnlData(journals, filters) {
  const { range, accountId, strategyId, status } = filters;

  let filtered = journals.filter(j => {
    if (accountId && accountId !== 'all' && j.accountId !== accountId) return false;
    if (strategyId && strategyId !== 'all' && !journalHasStrategy(j, strategyId)) return false;
    if (status && status !== 'all') {
      const acct = accountById(j.accountId);
      if (!acct || acct.status !== status) return false;
    }
    return true;
  });

  if (range && range !== 'all') {
    const now = Date.now();
    const cutoffs = {
      '7d':  now - 7  * 86400000,
      '30d': now - 30 * 86400000,
      '90d': now - 90 * 86400000,
      'ytd': new Date(new Date().getFullYear(), 0, 1).getTime(),
    };
    const cutoff = cutoffs[range];
    if (cutoff) filtered = filtered.filter(j => (j.entryDate || j.createdAt || 0) >= cutoff);
  }

  const sorted = [...filtered].sort((a, b) => (a.entryDate || a.createdAt || 0) - (b.entryDate || b.createdAt || 0));

  let cumPnl = 0;
  let runningMax = 0;
  let maxDd = 0;
  let winCount = 0;
  let lossCount = 0;
  let winTotal = 0;
  let lossTotal = 0;
  const points = [];

  for (const j of sorted) {
    const amt = Math.abs(parseFloat(j.amount) || 0);
    let delta = 0;
    if (j.result === 'win')  { delta = amt;  winCount++;  winTotal += amt; }
    if (j.result === 'loss') { delta = -amt; lossCount++; lossTotal += amt; }
    cumPnl += delta;
    if (cumPnl > runningMax) runningMax = cumPnl;
    const dd = cumPnl - runningMax;
    if (dd < maxDd) maxDd = dd;
    points.push({ date: j.entryDate || j.createdAt || 0, cumPnl, delta, result: j.result || 'be' });
  }

  const totalTrades = sorted.length;
  const winRate = (winCount + lossCount) > 0 ? (winCount / (winCount + lossCount)) * 100 : 0;
  const avgWin = winCount > 0 ? winTotal / winCount : 0;
  const avgLoss = lossCount > 0 ? -(lossTotal / lossCount) : 0;
  const profitFactor = lossTotal > 0 ? winTotal / lossTotal : (winTotal > 0 ? 99 : 0);

  return {
    points,
    stats: {
      currentPnl: cumPnl,
      ath: runningMax,
      maxDd,
      totalTrades,
      winRate,
      avgWin,
      avgLoss,
      profitFactor,
    },
  };
}

// ── Formatting ───────────────────────────────────────────────────────────

const RANGES = [
  { key: '7d',  label: '7D',  name: 'last 7 days' },
  { key: '30d', label: '30D', name: 'last 30 days' },
  { key: '90d', label: '90D', name: 'last 90 days' },
  { key: 'ytd', label: 'YTD', name: 'year to date' },
  { key: 'all', label: 'All', name: 'all time' },
];

/** Cents below $1,000, whole dollars above: enough precision without noise. */
function money(n, sign = false) {
  return fmtMoney(n, { dp: Math.abs(n) >= 1000 ? 0 : 2, sign });
}

function toneOf(n) {
  return n > 0 ? 'profit' : n < 0 ? 'loss' : 'neutral';
}

function niceAxis(min, max, ticks) {
  if (min === max) { min -= 100; max += 100; }
  const range = max - min;
  const rough = range / (ticks - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const nice = [1, 2, 5, 10].find(n => n * mag >= rough) * mag;
  const lo = Math.floor(min / nice) * nice;
  const hi = Math.ceil(max / nice) * nice;
  const vals = [];
  for (let v = lo; v <= hi + nice * 0.01; v += nice) vals.push(Math.round(v * 100) / 100);
  return vals;
}

/** One label style per axis: in full below $10,000, compact once the axis reaches it. */
function axisFormatter(ticks) {
  const maxAbs = Math.max(...ticks.map(Math.abs));
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  if (maxAbs >= 10000) {
    return v => {
      const k = Math.abs(v) / 1000;
      return (v < 0 ? '-' : '') + '$' + (Number.isInteger(k) ? k : k.toFixed(1)) + 'K';
    };
  }
  const dp = step < 1 ? 2 : 0;
  return v => fmtMoney(v, { dp });
}

/** Day and month while the range stays inside one year; month and year once it spans two. */
function fmtAxisDate(ts, sameYear) {
  const d = new Date(ts);
  if (sameYear) return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

// SVG text can't be measured before it is in the document; this is close
// enough for tabular figures and short dates to reserve room and avoid overlaps.
const textWidth = (text, size = 12) => String(text).length * size * 0.58;

// ── Chart ────────────────────────────────────────────────────────────────

let chartSeq = 0;

/**
 * Draws the cumulative P&L line at real pixel size (no scaling, so type stays
 * crisp). Colours come from css/pnl-chart.css: SVG attributes can't read tokens.
 * The line starts at $0 before the first trade of the range.
 */
function buildChartSVG(points, { width, height, label }) {
  const W = width;
  const H = height;
  const vals = points.map(p => p.cumPnl);
  const yTicks = niceAxis(Math.min(0, ...vals), Math.max(0, ...vals), 4);
  const fmtTick = axisFormatter(yTicks);
  const tickLabels = yTicks.map(fmtTick);
  const yMin = yTicks[0];
  const yMax = yTicks[yTicks.length - 1];
  const yRange = yMax - yMin || 1;

  const PAD = {
    top: 20,
    right: 12,
    bottom: 28,
    left: Math.max(36, Math.ceil(Math.max(...tickLabels.map(t => textWidth(t)))) + 14),
  };
  const cw = Math.max(1, W - PAD.left - PAD.right);
  const ch = Math.max(1, H - PAD.top - PAD.bottom);
  const bottom = PAD.top + ch;
  const right = PAD.left + cw;

  const n = points.length;
  const toX = (i) => PAD.left + (i / n) * cw;
  const toY = (v) => PAD.top + (1 - (v - yMin) / yRange) * ch;
  const zeroY = toY(0);

  // Index 0 is the $0 starting point; trades are 1..n.
  const pts = [{ x: toX(0), y: zeroY, origin: true }, ...points.map((p, i) => ({ ...p, x: toX(i + 1), y: toY(p.cumPnl) }))];

  const svg = svgEl('svg', { class: 'pnl-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });

  // Area fade: strongest at the extremes, gone at the zero baseline.
  const gradId = 'pnl-area-' + (++chartSeq);
  const zeroAt = Math.min(1, Math.max(0, (zeroY - PAD.top) / ch));
  const stops = [];
  if (zeroAt > 0) stops.push(svgEl('stop', { class: 'pnl-area-stop', offset: 0, 'stop-opacity': 0.2 }));
  stops.push(svgEl('stop', { class: 'pnl-area-stop', offset: zeroAt, 'stop-opacity': 0.02 }));
  if (zeroAt < 1) stops.push(svgEl('stop', { class: 'pnl-area-stop', offset: 1, 'stop-opacity': 0.2 }));
  svg.appendChild(svgEl('defs', {},
    svgEl('linearGradient', { id: gradId, gradientUnits: 'userSpaceOnUse', x1: 0, y1: PAD.top, x2: 0, y2: bottom }, stops)
  ));

  // Gridlines, zero baseline and y-axis labels
  yTicks.forEach((v, i) => {
    const y = Math.round(toY(v)) + 0.5;
    svg.appendChild(svgEl('line', { class: v === 0 ? 'pnl-zero' : 'pnl-grid', x1: PAD.left, y1: y, x2: right, y2: y }));
    svg.appendChild(svgEl('text', { class: 'pnl-axis-label pnl-y-label', x: PAD.left - 8, y }, tickLabels[i]));
  });

  // X-axis: a few dates, never repeated, never overlapping
  const sameYear = new Date(points[0].date).getFullYear() === new Date(points[n - 1].date).getFullYear();
  const want = Math.min(n, Math.max(2, Math.min(6, Math.floor(cw / 96))));
  const xLabels = [];
  for (let k = 0; k < want; k++) {
    const idx = want === 1 ? n : 1 + Math.round((k / (want - 1)) * (n - 1));
    const text = fmtAxisDate(pts[idx].date, sameYear);
    const half = textWidth(text) / 2;
    const x = Math.min(W - 2 - half, Math.max(2 + half, pts[idx].x));
    const item = { text, left: x - half, right: x + half, x };
    const isLast = k === want - 1;
    if (isLast) {
      // The latest date always shows; earlier labels give way to it.
      while (xLabels.length && (xLabels[xLabels.length - 1].right + 10 > item.left || xLabels[xLabels.length - 1].text === text)) xLabels.pop();
      xLabels.push(item);
    } else {
      const prev = xLabels[xLabels.length - 1];
      if (!prev || (prev.text !== text && prev.right + 10 <= item.left)) xLabels.push(item);
    }
  }
  for (const item of xLabels) {
    svg.appendChild(svgEl('text', { class: 'pnl-axis-label pnl-x-label', x: item.x.toFixed(1), y: H - 8 }, item.text));
  }

  // Area and line
  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const lastPt = pts[n];
  svg.appendChild(svgEl('path', { class: 'pnl-area', d: `${lineD} L${lastPt.x.toFixed(1)} ${zeroY.toFixed(1)} L${pts[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`, fill: `url(#${gradId})` }));
  svg.appendChild(svgEl('path', { class: 'pnl-line', d: lineD }));

  // Crosshair and hover marker (shown by .is-active on the svg)
  const crosshair = svgEl('line', { class: 'pnl-crosshair', x1: 0, y1: PAD.top, x2: 0, y2: bottom });
  svg.appendChild(crosshair);

  // End point and its direct label, placed on the side the line does not come from
  const rising = lastPt.y <= pts[n - 1].y;
  let labelY = rising ? lastPt.y - 12 : lastPt.y + 20;
  if (labelY < 12) labelY = lastPt.y + 20;
  if (labelY > bottom - 4) labelY = lastPt.y - 12;
  svg.appendChild(svgEl('circle', { class: 'pnl-end-dot', cx: lastPt.x.toFixed(1), cy: lastPt.y.toFixed(1), r: 4 }));
  svg.appendChild(svgEl('text', { class: 'pnl-end-label', x: (lastPt.x + 5).toFixed(1), y: labelY.toFixed(1) }, money(lastPt.cumPnl, true)));

  const dot = svgEl('circle', { class: 'pnl-hover-dot', cx: 0, cy: 0, r: 5 });
  svg.appendChild(dot);

  return { svg, pts, crosshair, dot, left: PAD.left, plotWidth: cw };
}

// Only one plot shows a readout at a time; a tap outside dismisses it (touch
// has no pointerleave to do that).
let hideActiveReadout = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    if (hideActiveReadout && !(e.target instanceof Element && e.target.closest('.pnl-plot'))) hideActiveReadout();
  });
}

/**
 * The plot area: sized by CSS, drawn to fit, redrawn when its box changes.
 * Pointer and keyboard share one readout (crosshair, marker, tooltip).
 */
function createPlot() {
  const id = ++chartSeq;
  const tipDate = el('div', { class: 'pnl-tooltip-date' });
  const tipCum = el('strong', { class: 'pnl-tooltip-value num' });
  const tipTrade = el('strong', { class: 'pnl-tooltip-value num' });
  const tooltip = el('div', { class: 'pnl-tooltip', hidden: '', 'aria-hidden': 'true' },
    tipDate,
    el('div', { class: 'pnl-tooltip-row' },
      el('span', { class: 'pnl-tooltip-label' }, el('span', { class: 'pnl-tooltip-key' }), 'Cumulative'),
      tipCum
    ),
    el('div', { class: 'pnl-tooltip-row' },
      el('span', { class: 'pnl-tooltip-label' }, 'This trade'),
      tipTrade
    )
  );
  const empty = el('p', { class: 'pnl-empty', hidden: '' });
  const live = el('div', { class: 'sr-only', 'aria-live': 'polite' });
  const hint = el('span', { class: 'sr-only', id: `pnl-hint-${id}` }, 'Use the left and right arrow keys to read each trade.');
  const node = el('div', { class: 'pnl-plot', role: 'group', 'aria-label': 'Equity chart' }, tooltip, empty, live, hint);

  let points = [];
  let label = '';
  let geom = null;
  let active = -1;
  let drawnW = 0;
  let drawnH = 0;

  function hide() {
    active = -1;
    tooltip.hidden = true;
    if (geom) geom.svg.classList.remove('is-active');
    if (hideActiveReadout === hide) hideActiveReadout = null;
  }

  function show(i, announce) {
    if (!geom) return;
    const last = geom.pts.length - 1;
    i = Math.min(last, Math.max(1, i));
    const p = geom.pts[i];
    if (hideActiveReadout && hideActiveReadout !== hide) hideActiveReadout();
    hideActiveReadout = hide;
    active = i;

    geom.crosshair.setAttribute('x1', p.x.toFixed(1));
    geom.crosshair.setAttribute('x2', p.x.toFixed(1));
    geom.dot.setAttribute('cx', p.x.toFixed(1));
    geom.dot.setAttribute('cy', p.y.toFixed(1));
    geom.svg.classList.add('is-active');

    tipDate.textContent = fmtDate(p.date);
    tipCum.textContent = money(p.cumPnl, true);
    tipTrade.textContent = money(p.delta, true);
    tipTrade.className = 'pnl-tooltip-value num ' + toneOf(p.delta);
    tooltip.hidden = false;
    const tw = tooltip.offsetWidth;
    const th = tooltip.offsetHeight;
    let left = p.x + 14;
    if (left + tw > drawnW) left = p.x - 14 - tw;
    tooltip.style.left = Math.max(0, left) + 'px';
    tooltip.style.top = Math.min(Math.max(0, p.y - th / 2), Math.max(0, drawnH - th)) + 'px';

    if (announce) {
      live.textContent = `${fmtDate(p.date)}. This trade ${money(p.delta, true)}. Cumulative ${money(p.cumPnl, true)}. Trade ${i} of ${last}.`;
    }
  }

  function showAt(clientX) {
    if (!geom) return;
    const rect = node.getBoundingClientRect();
    const scale = rect.width > 0 ? drawnW / rect.width : 1;
    const x = (clientX - rect.left) * scale;
    const last = geom.pts.length - 1;
    show(Math.round(((x - geom.left) / geom.plotWidth) * last), false);
  }

  function draw() {
    const W = Math.round(node.clientWidth);
    const H = Math.round(node.clientHeight);
    if (!W || !H) return;
    drawnW = W;
    drawnH = H;
    if (geom) geom.svg.remove();
    geom = null;
    if (!points.length) return;
    geom = buildChartSVG(points, { width: W, height: H, label });
    node.prepend(geom.svg);
    if (active >= 0) show(active, false);
  }

  node.addEventListener('pointermove', (e) => showAt(e.clientX));
  node.addEventListener('pointerdown', (e) => showAt(e.clientX));
  node.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') hide(); });
  node.addEventListener('pointercancel', hide);
  node.addEventListener('focus', () => {
    if (geom && node.matches(':focus-visible')) show(active >= 1 ? active : geom.pts.length - 1, true);
  });
  node.addEventListener('blur', hide);
  node.addEventListener('keydown', (e) => {
    if (!geom) return;
    const last = geom.pts.length - 1;
    const from = active >= 1 ? active : last;
    let next;
    if (e.key === 'ArrowLeft') next = active >= 1 ? from - 1 : last;
    else if (e.key === 'ArrowRight') next = active >= 1 ? from + 1 : last;
    else if (e.key === 'Home') next = 1;
    else if (e.key === 'End') next = last;
    else if (e.key === 'Escape' && active >= 0) { hide(); return; }
    else return;
    e.preventDefault();
    show(next, true);
  });

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => {
      // A removed node reports a 0×0 box: the dashboard rebuilt itself, so stop watching.
      if (!node.isConnected) { observer.disconnect(); hide(); return; }
      if (Math.round(node.clientWidth) !== drawnW || Math.round(node.clientHeight) !== drawnH) draw();
    });
    observer.observe(node);
  } else {
    requestAnimationFrame(draw);
  }

  return {
    node,
    update(nextPoints, nextLabel, emptyText) {
      hide();
      points = nextPoints;
      label = nextLabel;
      live.textContent = '';
      empty.textContent = emptyText;
      empty.hidden = points.length > 0;
      if (points.length) {
        node.tabIndex = 0;
        node.setAttribute('aria-describedby', hint.id);
      } else {
        node.removeAttribute('tabindex');
        node.removeAttribute('aria-describedby');
      }
      draw();
    },
  };
}

// ── Controls and figures ─────────────────────────────────────────────────

let chartFilters = { range: 'all', accountId: 'all', strategyId: 'all', status: 'all' };

function stat(label, value, tone, hint) {
  return el('div', { class: 'stat', title: hint || null },
    el('div', { class: 'stat-label' }, label),
    el('div', { class: 'stat-value num' + (tone ? ' ' + tone : '') }, value)
  );
}

function statNodes(stats) {
  const has = stats.totalTrades > 0;
  return [
    stat('P&L', has ? money(stats.currentPnl, true) : '—', has ? toneOf(stats.currentPnl) : '', 'Cumulative P&L of the trades shown'),
    stat('Peak', has ? money(stats.ath, true) : '—', '', 'Highest cumulative P&L reached'),
    stat('Max drawdown', has ? money(stats.maxDd) : '—', has ? toneOf(stats.maxDd) : '', 'Largest fall from a peak'),
    stat('Profit factor', has ? stats.profitFactor.toFixed(2) : '—', '', 'Total won divided by total lost'),
    stat('Trades', has ? String(stats.totalTrades) : '—'),
    stat('Win rate', has ? stats.winRate.toFixed(0) + '%' : '—', '', 'Wins out of wins and losses'),
    stat('Avg win', has && stats.avgWin ? money(stats.avgWin, true) : '—', has && stats.avgWin ? 'profit' : ''),
    stat('Avg loss', has && stats.avgLoss ? money(stats.avgLoss) : '—', has && stats.avgLoss ? 'loss' : ''),
  ];
}

function rangeControl(onChange) {
  const buttons = RANGES.map(r => el('button', {
    'data-range': r.key,
    'aria-label': `${r.label}, ${r.name}`,
    onClick: () => onChange(r.key),
  }, r.label));
  const node = el('div', { class: 'segmented pnl-range', role: 'group', 'aria-label': 'Range' }, ...buttons);
  const sync = () => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.range === chartFilters.range)));
  sync();
  return { node, sync };
}

function filterRow(onChange) {
  const accOptions = [{ value: 'all', label: 'All accounts' }, ...data.accounts.map(a => ({ value: a.id, label: a.name }))];
  const stratOptions = [{ value: 'all', label: 'All strategies' }, ...data.strategies.map(s => ({ value: s.id, label: s.name }))];
  const statusOptions = [
    { value: 'all',    label: 'All statuses' },
    { value: 'active', label: 'Active' },
    { value: 'paused', label: 'Paused' },
    { value: 'passed', label: 'Passed' },
    { value: 'funded', label: 'Funded' },
    { value: 'blown',  label: 'Blown' },
  ];

  const fields = [
    ['accountId', 'Account', accOptions],
    ['strategyId', 'Strategy', stratOptions],
    ['status', 'Account status', statusOptions],
  ].map(([field, name, options]) => {
    const control = customSelect(options, chartFilters[field], (v) => onChange(field, v));
    control.setAttribute('aria-label', name);
    return { field, control };
  });

  return {
    node: el('div', { class: 'pnl-filters', role: 'group', 'aria-label': 'Chart filters' }, ...fields.map(f => f.control)),
    sync: () => fields.forEach(f => f.control.setValue(chartFilters[f.field])),
  };
}

function plotLabel(points, stats) {
  const range = RANGES.find(r => r.key === chartFilters.range)?.name || 'all time';
  if (!points.length) return `Cumulative P&L, ${range}: no trades.`;
  const count = points.length === 1 ? '1 trade' : `${points.length} trades`;
  return `Cumulative P&L, ${range}: ${count}, ending at ${money(stats.currentPnl, true)}. Peak ${money(stats.ath, true)}, max drawdown ${money(stats.maxDd)}.`;
}

function emptyLabel() {
  if (!data.journals.length) return 'No trades yet. Log a trade to start the curve.';
  const filtered = chartFilters.accountId !== 'all' || chartFilters.strategyId !== 'all' || chartFilters.status !== 'all';
  return filtered ? 'No trades match these filters.' : 'No trades in this range.';
}

/**
 * The parts of one chart view. They share the module-level `chartFilters`, so
 * the card and the expanded sheet always show the same slice; `update()`
 * re-reads it and redraws the figures and the plot (controls keep focus).
 */
function createChartView() {
  const statsRow = el('div', { class: 'pnl-stats' });
  const plot = createPlot();
  const range = rangeControl((key) => { chartFilters.range = key; update(); });
  const filters = filterRow((field, value) => { chartFilters[field] = value; update(); });

  function update() {
    const { points, stats } = computePnlData(data.journals, chartFilters);
    range.sync();
    filters.sync();
    statsRow.replaceChildren(...statNodes(stats));
    plot.update(points, plotLabel(points, stats), emptyLabel());
  }
  update();

  return { range: range.node, filters: filters.node, stats: statsRow, plot: plot.node, update };
}

function openPnlSheet(onClose) {
  const view = createChartView();
  openSheet({
    title: 'Equity',
    size: 'xl',
    className: 'pnl-sheet',
    content: el('div', { class: 'pnl-chart' },
      el('div', { class: 'pnl-sheet-bar' }, view.filters, view.range),
      view.stats,
      view.plot
    ),
    onClose,
  });
}

export function pnlChartSection() {
  const view = createChartView();
  return el('section', { class: 'card section pnl-chart pnl-chart-card', 'aria-label': 'Equity' },
    el('header', { class: 'card-head pnl-chart-head' },
      el('h2', { class: 'card-title' }, 'Equity'),
      view.range,
      el('button', { class: 'icon-btn pnl-expand', 'aria-label': 'Expand chart', title: 'Expand', onClick: () => openPnlSheet(view.update) },
        el('span', { html: iconSVG('expand') })
      )
    ),
    view.filters,
    view.stats,
    view.plot
  );
}
