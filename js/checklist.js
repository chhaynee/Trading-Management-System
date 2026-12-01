/**
 * checklist.js — Reusable editor for a list of checks.
 *
 * Renders a list of editable rows (label, description, must-pass switch, delete)
 * plus an "add" row. Fires the supplied callbacks for persistence.
 * Styling: css/forms.css (.checklist-*).
 *
 * Use cases:
 *  - Doctrine page editing globals: scope='global', strategyId=null
 *  - Strategy form editing per-strategy: scope='strategy', strategyId=<id>
 */

import { el, iconSVG } from './utils.js';
import { uid } from './db.js';

/**
 * @param {Object} opts
 * @param {Array<Check>} opts.checks       Current checks (already filtered to scope).
 * @param {'global'|'strategy'} opts.scope
 * @param {string|null} opts.strategyId
 * @param {(check: Check) => Promise<void>} opts.onSave
 * @param {(id: string) => Promise<void>} opts.onDelete
 * @returns {HTMLElement}
 */
export function checklistEditor({ checks, scope, strategyId, onSave, onDelete }) {
  const root = el('div', { class: 'checklist-editor' });

  function render() {
    root.innerHTML = '';
    const sorted = [...checks].sort((a, b) => (a.position||0) - (b.position||0));

    if (!sorted.length) {
      root.appendChild(el('div', { class: 'checklist-empty' },
        scope === 'global'
          ? 'No checks yet. Add the first one below.'
          : 'No checks for this strategy yet. Add setup conditions below.'));
    }

    sorted.forEach(c => root.appendChild(renderRow(c)));
    root.appendChild(renderAddRow());
  }

  function mustPassToggle(checked) {
    const input = el('input', { type: 'checkbox', class: 'switch', checked: checked ? 'checked' : null });
    const label = el('label', { class: 'check-label must-pass-toggle' }, input, el('span', {}, 'Must pass'));
    return { label, input };
  }

  function renderRow(c) {
    const labelInput = el('input', {
      type: 'text', class: 'input text-input', value: c.label, placeholder: 'Check label', 'aria-label': 'Check label',
    });
    const descInput = el('input', {
      type: 'text', class: 'input text-input', value: c.description || '', placeholder: 'Description (optional)', 'aria-label': 'Description',
    });
    const mustPass = mustPassToggle(!!c.mustPass);

    async function commit() {
      const label = labelInput.value.trim();
      if (!label) return;
      await onSave({
        ...c,
        label,
        description: descInput.value.trim(),
        mustPass: mustPass.input.checked,
      });
    }

    labelInput.addEventListener('blur', commit);
    descInput.addEventListener('blur', commit);
    mustPass.input.addEventListener('change', commit);

    return el('div', { class: 'checklist-row' },
      labelInput,
      descInput,
      mustPass.label,
      el('button', {
        type: 'button', class: 'icon-btn icon-btn-danger',
        'aria-label': 'Remove check',
        onClick: async () => { await onDelete(c.id); },
      }, el('span', { html: iconSVG('x') })),
    );
  }

  function renderAddRow() {
    const labelInput = el('input', { type: 'text', class: 'input text-input', placeholder: 'New check', 'aria-label': 'New check' });
    const mustPass = mustPassToggle(false);

    async function add() {
      const label = labelInput.value.trim();
      if (!label) return;
      await onSave({
        id: uid(),
        scope,
        strategyId: scope === 'strategy' ? strategyId : null,
        label,
        description: '',
        mustPass: mustPass.input.checked,
        position: (checks.length ? Math.max(...checks.map(c => c.position||0)) + 1 : 0),
      });
      labelInput.value = '';
      mustPass.input.checked = false;
    }

    labelInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });

    return el('div', { class: 'checklist-row checklist-add-row' },
      labelInput,
      mustPass.label,
      el('button', { type: 'button', class: 'btn btn-tinted', onClick: add },
        el('span', { html: iconSVG('plus') }), 'Add'),
    );
  }

  render();
  return root;
}
