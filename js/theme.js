/**
 * theme.js — Appearance preference: Auto (follow the system), Light or Dark.
 *
 * localStorage['rc-theme'] holds 'light' or 'dark'; a missing key means Auto.
 * The resolved theme is always written to <html data-theme="light|dark">
 * (the inline script in index.html does the same before first paint), and the
 * theme-color meta follows the page background token.
 */

const STORAGE_KEY = 'rc-theme';
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
let sessionPreference = null;   // used only when localStorage is unavailable

/** @returns {'auto' | 'light' | 'dark'} */
export function getThemePreference() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'auto';
  } catch {
    return sessionPreference || 'auto';
  }
}

/** @returns {'light' | 'dark'} the theme currently in effect */
export function resolvedTheme() {
  const preference = getThemePreference();
  return preference === 'auto' ? (systemDark.matches ? 'dark' : 'light') : preference;
}

function syncThemeColor() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (bg) meta.setAttribute('content', bg);
}

function applyTheme() {
  const theme = resolvedTheme();
  const changed = document.documentElement.dataset.theme !== theme;
  document.documentElement.dataset.theme = theme;
  syncThemeColor();
  if (changed) window.dispatchEvent(new CustomEvent('tms-theme', { detail: { theme, preference: getThemePreference() } }));
}

/** @param {'auto' | 'light' | 'dark'} preference */
export function setThemePreference(preference) {
  try {
    if (preference === 'light' || preference === 'dark') localStorage.setItem(STORAGE_KEY, preference);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    sessionPreference = preference;   // storage unavailable: the choice lasts until reload
  }
  applyTheme();
}

export function initTheme() {
  applyTheme();
  // Auto follows the system while the app is open.
  systemDark.addEventListener('change', applyTheme);
  // Another tab changed the preference.
  window.addEventListener('storage', event => { if (event.key === STORAGE_KEY || event.key === null) applyTheme(); });
}
