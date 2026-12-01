// Accessibility is part of the design tokens: this suite reads css/tokens.css
// and fails when a colour pair drops below its WCAG 2.2 AA contrast ratio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Comments are stripped first so prose that mentions a token is never read as a declaration.
const css = readFileSync(new URL('../css/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function declarations(marker) {
  const start = css.indexOf(marker);
  assert.notEqual(start, -1, `tokens.css must contain a "${marker}" block`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  const out = {};
  for (const [, name, value] of css.slice(open + 1, close).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    out[name] = value.trim();
  }
  return out;
}

const light = declarations(':root {');
const dark = { ...light, ...declarations(':root[data-theme="dark"] {') };

function parseColour(value, tokens, name) {
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (ref) return parseColour(tokens[ref[1]], tokens, ref[1]);
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgb = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)\s*)?\)$/.exec(value);
  if (rgb) return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: rgb[4] === undefined ? 1 : +rgb[4] };
  assert.fail(`${name}: "${value}" must be #RRGGBB or rgb(R G B / A) so its contrast can be checked`);
}

const colour = (tokens, name) => {
  assert.ok(tokens[name], `tokens.css must define ${name}`);
  return parseColour(tokens[name], tokens, name);
};

// Paint `top` over an opaque `base`.
const over = (top, base) => ({
  r: top.a * top.r + (1 - top.a) * base.r,
  g: top.a * top.g + (1 - top.a) * base.g,
  b: top.a * top.b + (1 - top.a) * base.b,
  a: 1,
});

function luminance({ r, g, b }) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// `layers` are painted bottom-up: the first is an opaque surface, the rest are tints.
// Failures are collected so one run lists every pair that needs fixing.
function checker(theme, tokens) {
  const failures = [];
  const check = (ink, layers, minimum) => {
    const background = layers.slice(1).reduce((base, name) => over(colour(tokens, name), base), colour(tokens, layers[0]));
    const ratio = contrast(over(colour(tokens, ink), background), background);
    if (ratio < minimum) failures.push(`${ink} on ${layers.join(' + ')} is ${ratio.toFixed(2)}:1, needs ${minimum}:1`);
  };
  const done = () => assert.deepEqual(failures, [], `${theme} theme contrast failures`);
  return { check, done };
}

const HUES = ['blue', 'green', 'red', 'orange', 'yellow', 'teal', 'indigo', 'purple', 'pink', 'gray'];
const THEMES = [['light', light], ['dark', dark]];

for (const [theme, tokens] of THEMES) {
  test(`${theme}: text inks reach 4.5:1 on the page and card surfaces`, () => {
    const { check, done } = checker(theme, tokens);
    for (const ink of ['--text', '--text-2', '--text-3', '--accent-text', '--profit', '--loss', ...HUES.map((h) => `--${h}-text`)]) {
      for (const surface of ['--bg', '--surface', '--surface-raised']) check(ink, [surface], 4.5);
    }
    for (const ink of ['--text', '--text-2', '--text-3']) check(ink, ['--surface-2'], 4.5);
    done();
  });

  test(`${theme}: coloured text stays readable on its own soft tint`, () => {
    const { check, done } = checker(theme, tokens);
    for (const hue of HUES) {
      for (const surface of ['--bg', '--surface']) check(`--${hue}-text`, [surface, `--${hue}-soft`], 4.5);
    }
    for (const surface of ['--bg', '--surface']) check('--accent-text', [surface, '--accent-soft'], 4.5);
    done();
  });

  test(`${theme}: primary text stays readable on control fills and chart tints`, () => {
    const { check, done } = checker(theme, tokens);
    for (const fill of ['--fill-1', '--fill-2', '--fill-3', '--fill-4']) {
      for (const surface of ['--bg', '--surface']) check('--text', [surface, fill], 4.5);
    }
    for (const fill of ['--fill-2', '--fill-3', '--fill-4']) check('--text-2', ['--surface', fill], 4.5);
    for (const pole of ['pos', 'neg']) {
      for (const step of [1, 2, 3]) {
        check('--text', ['--surface', `--chart-${pole}-soft-${step}`], 4.5);
        check('--text-2', ['--surface', `--chart-${pole}-soft-${step}`], 4.5);
      }
    }
    done();
  });

  test(`${theme}: filled accent controls and text fields are readable`, () => {
    const { check, done } = checker(theme, tokens);
    for (const fill of ['--accent', '--accent-hover', '--accent-press', '--danger-fill']) check('--text-on-accent', [fill], 4.5);
    check('--text', ['--field'], 4.5);
    check('--text-3', ['--field'], 4.5);
    done();
  });

  test(`${theme}: marks, control boundaries and focus rings reach 3:1`, () => {
    const { check, done } = checker(theme, tokens);
    const marks = [
      ...HUES.map((h) => `--${h}`),
      '--chart-pos', '--chart-neg', '--chart-neutral',
      '--status-safe', '--status-caution', '--status-warning', '--status-serious', '--status-critical',
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `--cat-${n}`),
    ];
    for (const mark of marks) check(mark, ['--surface'], 3);
    for (const surface of ['--bg', '--surface', '--field']) check('--control-border', [surface], 3);
    for (const surface of ['--bg', '--surface']) check('--focus', [surface], 3);
    check('--chart-label', ['--surface'], 4.5);
    done();
  });
}

test('both themes define the same set of colour tokens', () => {
  const darkOnly = Object.keys(declarations(':root[data-theme="dark"] {')).filter((name) => !(name in light));
  assert.deepEqual(darkOnly, [], 'every dark token must override a light token');
});
