/**
 * daily-cap-band.js — How a daily-cap state reads on the dashboard.
 *
 * capStateInfo(state) gives the words, tone, icon and meter state the Today
 * card shows for a cap state. dailyCapBand(account) returns the warning banner
 * for the active account, or null while its state is safe.
 */

import { el, icon } from './utils.js';

// `tone` is a badge tone, `meter` a .meter data-state, `banner` a .banner tone.
const CAP_STATES = {
  safe:              { label: 'Within limits',     tone: 'green',  icon: 'check-circle', meter: 'safe' },
  caution:           { label: 'Caution',           tone: 'yellow', icon: 'info',         meter: 'caution',  banner: 'warning',
                       message: 'Approaching the personal daily cap. Stay disciplined.' },
  warning:           { label: 'Warning',           tone: 'orange', icon: 'warning',      meter: 'warning',  banner: 'warning',
                       message: 'Approaching the personal daily cap. Consider stopping for the day.' },
  breach_imminent:   { label: 'Breach imminent',   tone: 'red',    icon: 'warning',      meter: 'serious',  banner: 'danger',
                       message: 'Personal cap nearly hit. SOP Rule 5: 3 trades a day at most.' },
  personal_breached: { label: 'Daily cap reached', tone: 'red',    icon: 'x-circle',     meter: 'critical', banner: 'danger',
                       message: 'Personal cap reached. SOP Rule 5: stop trading.' },
  firm_breached:     { label: 'Firm cap breached', tone: 'red',    icon: 'x-circle',     meter: 'critical', banner: 'danger',
                       message: 'Firm cap breached. The account is at risk.' },
};

export function capStateInfo(state) {
  return CAP_STATES[state] || CAP_STATES.safe;
}

export function dailyCapBand(account) {
  if (!account) return null;
  const info = CAP_STATES[account.capState];
  if (!info || !info.message) return null;

  return el('div', { class: 'banner daily-cap-band', 'data-tone': info.banner },
    el('span', { class: 'banner-icon', 'aria-hidden': 'true' }, icon(info.icon, 18)),
    el('div', { class: 'banner-body' }, info.message)
  );
}
