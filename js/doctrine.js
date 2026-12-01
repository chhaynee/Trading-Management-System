/**
 * doctrine.js — The global checklist page (#doctrine/checklist).
 * Styling: css/strategies.css (.checklist-page-*); the editor itself is
 * js/checklist.js + css/forms.css.
 */

import { el, icon, confirmDialog } from './utils.js';
import { globalChecks, saveCheck, deleteCheck } from './store.js';
import { checklistEditor } from './checklist.js';
import { go } from './router.js';

let rowSaves = 0;     // edits to existing rows that are being saved right now
let shownIds = '';    // the checks the editor on screen was built from

function pageRoot() { return document.querySelector('[data-page="doctrine-checklist"]'); }

export function renderDoctrineChecklistPage() {
  const root = pageRoot();
  const checks = globalChecks();
  const ids = checks.map(c => c.id).join(' ');
  // main.js re-renders the page on every store change, and the editor saves a
  // row when it loses focus. That save changes nothing the row does not show
  // already; rebuilding here would drop the focus, or the click, that caused it.
  if (rowSaves > 0 && ids === shownIds && root.querySelector('.checklist-editor')) return;
  shownIds = ids;

  const editor = checklistEditor({
    checks,
    scope: 'global',
    strategyId: null,
    onSave: async (check) => {
      const added = !globalChecks().some(c => c.id === check.id);
      if (added) {
        await saveCheck(check);
        // The page was rebuilt with the new check: carry on in the "New check" field.
        pageRoot().querySelector('.checklist-add-row input[type="text"]')?.focus();
        return;
      }
      rowSaves++;
      try {
        await saveCheck(check);
      } finally {
        rowSaves--;
      }
    },
    onDelete: async (id) => {
      const check = globalChecks().find(c => c.id === id);
      const ok = await confirmDialog({
        title: 'Remove this check?',
        message: `${check?.label ? `“${check.label}” will be removed from the checklist. ` : ''}This cannot be undone.`,
        confirmLabel: 'Remove check',
        danger: true,
      });
      if (!ok) return;
      await deleteCheck(id);
      pageRoot().querySelector('.checklist-page-card')?.focus({ preventScroll: true });
    },
  });

  root.replaceChildren(
    el('div', { class: 'page-head' },
      el('div', {},
        el('button', { class: 'back-link', onClick: () => go('dashboard') }, icon('chevron-left', 14), 'Dashboard'),
        el('h1', { class: 'page-title' }, 'Checklist')
      )
    ),
    el('p', { class: 'checklist-page-intro' }, 'A reference list of the rules you confirm before every trade, whichever strategy it uses.'),
    el('div', { class: 'card checklist-page-card', tabindex: '-1' }, editor)
  );
}
