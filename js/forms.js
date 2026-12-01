/**
 * forms.js — The form sheet (openFormPanel) and the field builders shared by
 * the account, strategy and journal forms. Styling: css/forms.css.
 */

import { el, customSelect, confirmDialog, iconSVG, overlayAbove, topSheetOverlay } from './utils.js';

let activePanel = null;
let titleSeq = 0;
let fieldSeq = 0;

async function closePanel(force = false) {
  if (!activePanel) return;
  if (activePanel.submitting && !force) return;
  if (!force) {
    const isClean = !activePanel.dirty;
    if (!isClean) {
    const ok = await confirmDialog({
      title: activePanel.draftKey ? 'Keep this draft for later?' : 'Discard changes?',
      message: activePanel.draftKey ? 'Your draft stays in this browser until you save the entry.' : 'Your unsaved edits will be lost.',
      confirmLabel: activePanel.draftKey ? 'Keep draft & close' : 'Discard',
      cancelLabel: 'Keep editing',
      danger: !activePanel.draftKey,
    });
    if (!ok) return;
    }
  }
  if (!activePanel) return;
  activePanel.persistDraft?.();
  const { overlay, panel, onKey, releaseFocus, prevOverflow, prevFocus } = activePanel;
  document.removeEventListener('keydown', onKey, true);
  overlay.classList.remove('open');
  panel.classList.remove('open');
  document.body.style.overflow = prevOverflow;
  releaseFocus?.();
  setTimeout(() => {
    overlay.remove();
    if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
  }, 200);
  activePanel = null;
}

function trapFocus(panel) {
  const SEL = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function focusable() { return Array.from(panel.querySelectorAll(SEL)).filter(n => n.offsetParent !== null || n === document.activeElement); }
  function onKey(e) {
    if (e.key !== 'Tab') return;
    const items = focusable();
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  panel.addEventListener('keydown', onKey);
  return () => panel.removeEventListener('keydown', onKey);
}

export function openFormPanel({ title, body, onSubmit, submitLabel = 'Save', onDelete = null, width = 560, draftKey = null }) {
  closePanel(true);
  const titleId = 'form-modal-title-' + (++titleSeq);

  const closeBtn = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close' },
    el('span', { html: iconSVG('x') })
  );
  closeBtn.addEventListener('click', () => closePanel());

  const cancelBtn = el('button', { type: 'button', class: 'btn' }, 'Cancel');
  cancelBtn.addEventListener('click', () => closePanel());

  const submitBtn = el('button', { type: 'button', class: 'btn btn-primary' }, submitLabel);
  submitBtn.addEventListener('click', () => form.requestSubmit());

  const deleteBtn = onDelete
    ? el('button', { type: 'button', class: 'btn btn-ghost-danger' }, 'Delete')
    : null;
  if (deleteBtn) deleteBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Delete this entry?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    deleteBtn.disabled = true;
    submitBtn.disabled = true;
    if (activePanel) activePanel.submitting = true;
    try {
      await onDelete();
      saved = true;
      if (draftKey) localStorage.removeItem('tms-draft:' + draftKey);
      closePanel(true);
    } catch(err) {
      errorBox.textContent = err.message || 'Could not delete. Please retry.';
      errorBox.hidden = false;
      errorBox.focus();
    } finally {
      deleteBtn.disabled = false;
      submitBtn.disabled = false;
      if (activePanel) activePanel.submitting = false;
    }
  });

  const errorBox = el('div', { class: 'form-error', role: 'alert', tabindex: '-1', hidden: true });
  const draftStatus = el('div', { class: 'draft-status', role: 'status', 'aria-live': 'polite' }, draftKey ? 'Drafts stay in this browser until saved.' : '');
  let saved = false;
  let submitting = false;
  const form = el('form', { class: 'sheet-body form-body', noValidate: true, onSubmit: async (e) => {
    e.preventDefault();
    if (submitting || !form.reportValidity()) return;
    if (form.querySelector('.uploading')) {
      errorBox.textContent = 'Wait for your screenshot upload to finish before saving.';
      errorBox.hidden = false;
      return;
    }
    if (form.querySelector('.upload-error')) {
      errorBox.textContent = 'A screenshot upload failed. Choose the image again before saving.';
      errorBox.hidden = false;
      return;
    }
    submitting = true;
    if (activePanel?.form === form) activePanel.submitting = true;
    errorBox.hidden = true;
    submitBtn.disabled = true;
    if (deleteBtn) deleteBtn.disabled = true;
    submitBtn.classList.add('loading');
    try {
      const r = onSubmit(e.target);
      if (r && r.then) await r;
      saved = true;
      if (draftKey) localStorage.removeItem('tms-draft:' + draftKey);
      closePanel(true);
    } catch (err) {
      errorBox.textContent = err.message || 'Could not save. Your changes are still here; please try again.';
      errorBox.hidden = false;
      errorBox.focus();
    }
    finally {
      submitting = false;
      if (activePanel?.form === form) activePanel.submitting = false;
      submitBtn.disabled = false;
      if (deleteBtn) deleteBtn.disabled = false;
      submitBtn.classList.remove('loading');
    }
  } },
    errorBox, draftKey ? draftStatus : null, body,
  );

  // The footer stays outside the <form> so it never scrolls away.
  const footer = el('footer', { class: 'sheet-foot form-panel-footer' },
    deleteBtn,
    el('div', { class: 'sheet-foot-spacer' }),
    cancelBtn,
    submitBtn,
  );

  const panel = el('div', {
    class: 'sheet form-panel',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': titleId,
    style: { '--sheet-w': width + 'px' },
  },
    el('header', { class: 'sheet-head form-panel-header' },
      el('h2', { class: 'sheet-title', id: titleId }, title),
      closeBtn,
    ),
    form,
    footer,
  );

  const overlay = el('div', { class: 'sheet-overlay form-overlay' }, panel);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closePanel(); });

  const prevFocus = document.activeElement;
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  document.body.appendChild(overlay);

  const releaseFocus = trapFocus(panel);
  const onKey = (e) => {
    // A confirm dialog, lightbox, popover or sheet opened above this form owns the keyboard.
    if (overlayAbove() || topSheetOverlay() !== overlay) return;
    if (e.key === 'Escape') { e.preventDefault(); closePanel(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); form.requestSubmit(); }
  };
  document.addEventListener('keydown', onKey, true);

  function persistDraft() {
    if (!draftKey || saved || !activePanel?.dirty) return;
    try {
      const values = Object.fromEntries([...new FormData(form)].filter(([, value]) => typeof value === 'string'));
      localStorage.setItem('tms-draft:' + draftKey, JSON.stringify({ values, savedAt: Date.now() }));
      draftStatus.textContent = 'Draft saved on this device · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      draftStatus.textContent = 'Draft could not be stored. Keep this form open until you save.';
    }
  }
  activePanel = { overlay, panel, onKey, releaseFocus, prevOverflow, prevFocus, draftKey, persistDraft, dirty: false };

  // Track unsaved changes for the confirm-on-close guard
  const onEdit = () => { if (activePanel?.form === form) { activePanel.dirty = true; persistDraft(); } };
  activePanel.form = form;
  form.addEventListener('input', onEdit);
  form.addEventListener('change', onEdit);

  // Animate in + focus first field
  requestAnimationFrame(() => {
    overlay.classList.add('open');
    panel.classList.add('open');
    const firstInput = panel.querySelector('input:not([type=hidden]), textarea, select, [tabindex]:not([tabindex="-1"])');
    firstInput?.focus();
  });
  return { form, panel, overlay };
}

// ── Common form field builders ────────────────────────
/**
 * One labelled field: label, control, optional help line.
 * A control with a single native input gets a real <label for>; a compound
 * control (segmented choice, chips, swatches, upload) becomes a named group.
 */
export function field(label, control, help) {
  const id = 'field-' + (++fieldSeq);
  const NATIVE = 'input:not([type=hidden]):not([type=file]), select, textarea';
  const inputs = control?.matches?.(NATIVE) ? [control] : Array.from(control?.querySelectorAll?.(NATIVE) || []);
  const helpEl = help ? el('span', { class: 'field-hint form-help', id: id + '-hint' }, help) : null;
  if (inputs.length === 1) {
    const input = inputs[0];
    if (!input.id) input.id = id;
    if (helpEl) input.setAttribute('aria-describedby', helpEl.id);
    return el('div', { class: 'field form-field' },
      el('label', { class: 'field-label form-label', for: input.id }, label),
      control,
      helpEl
    );
  }
  return el('div', { class: 'field form-field', role: 'group', 'aria-labelledby': id + '-label', 'aria-describedby': helpEl ? helpEl.id : null },
    el('span', { class: 'field-label form-label', id: id + '-label' }, label),
    control,
    helpEl
  );
}

export function textInput({ name, value = '', placeholder = '', required = false, type = 'text' }) {
  return el('input', { type, name, value, placeholder, required: required ? 'required' : null, class: 'input text-input' });
}

export function numberInput({ name, value = '', placeholder = '', min, max, step = 'any', required = false }) {
  return el('input', { type: 'number', name, value, placeholder, min, max, step, required: required ? 'required' : null, class: 'input text-input number-input' });
}

export function textArea({ name, value = '', placeholder = '', rows = 4 }) {
  return el('textarea', { name, placeholder, rows, class: 'text-input textarea' }, value);
}

export function select({ name, value, options, required = false }) {
  const hidden = el('input', { type: 'hidden', name, value: value || '' });
  if (required) hidden.setAttribute('required', 'required');
  const dropdown = customSelect(options, value, (v) => { hidden.value = v; hidden.dispatchEvent(new Event('input', { bubbles: true })); });
  dropdown.removeAttribute('aria-label');
  if (required) dropdown.required = true;
  const wrap = el('div', { class: 'form-select-wrap' }, hidden, dropdown);
  return wrap;
}

export function multiChips({ options, values = [], name }) {
  const wrap = el('div', { class: 'chip-select', dataset: { name } });
  const selected = new Set(values);
  const hidden = el('input', { type: 'hidden', name, value: Array.from(selected).join(',') });
  options.forEach(opt => {
    const label = typeof opt === 'string' ? opt : opt.label;
    const val   = typeof opt === 'string' ? opt : opt.value;
    const chip = el('button', { type: 'button', class: 'chip' + (selected.has(val) ? ' active' : ''), 'aria-pressed': String(selected.has(val)), onClick: () => {
      if (selected.has(val)) { selected.delete(val); chip.classList.remove('active'); }
      else                   { selected.add(val);    chip.classList.add('active'); }
      hidden.value = Array.from(selected).join(',');
      chip.setAttribute('aria-pressed', String(selected.has(val)));
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    } }, label);
    wrap.appendChild(chip);
  });
  wrap.appendChild(hidden);
  return wrap;
}

/**
 * Round colour swatches. `colors` are CSS colours (tokens such as
 * 'var(--cat-1)' work). A saved value that is not in the list keeps its own
 * swatch, so editing a record never silently changes its colour.
 */
export function colorPicker({ name, value, colors }) {
  const wrap = el('div', { class: 'swatches color-picker' });
  const hidden = el('input', { type: 'hidden', name, value });
  const choices = value && !colors.includes(value) ? [value, ...colors] : colors;
  choices.forEach((c, index) => {
    const s = el('button', {
      type: 'button',
      class: 'swatch color-swatch' + (c === value ? ' active' : ''),
      style: { '--swatch': c },
      'aria-label': 'Color ' + (index + 1),
      'aria-pressed': String(c === value),
    });
    s.addEventListener('click', () => {
      hidden.value = c;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
      wrap.querySelectorAll('.color-swatch').forEach(x => { x.classList.remove('active'); x.setAttribute('aria-pressed', 'false'); });
      s.classList.add('active');
      s.setAttribute('aria-pressed', 'true');
    });
    wrap.appendChild(s);
  });
  wrap.appendChild(hidden);
  return wrap;
}

export function imageUpload({ name, value = '', onChange }) {
  const wrap = el('div', { class: 'image-upload' });
  const hidden = el('input', { type: 'hidden', name, value });
  const preview = el('div', { class: 'image-upload-preview' + (value ? ' has-image' : '') });
  if (value) {
    if (value.startsWith('idb://')) {
      // IDB-stored screenshots aren't browser-renderable; resolve to a blob URL for display
      // while keeping the canonical idb:// path on the hidden input for save.
      (async () => {
        try {
          const { resolveScreenshotUrl } = await import('./db.js');
          const url = await resolveScreenshotUrl(value);
          if (url) preview.style.backgroundImage = `url(${url})`;
        } catch (err) { console.error('Preview resolve failed', err); }
      })();
    } else {
      preview.style.backgroundImage = `url(${value})`;
    }
  }
  // The prompt inside the dropzone; its wording follows the upload state.
  const prompt = el('span', { class: 'image-upload-text' });
  const placeholder = el('div', { class: 'image-upload-placeholder' },
    el('span', { class: 'icon', html: iconSVG('image', 24) }),
    prompt
  );
  function describe(state) {
    const text = state === 'uploading' ? 'Uploading…'
      : state === 'error' ? 'Upload failed. Choose the image again.'
      : preview.classList.contains('has-image') ? 'Replace image'
      : 'Drop, paste or choose an image';
    prompt.textContent = text;
    preview.setAttribute('aria-label', state === 'error' ? 'Screenshot upload failed. Activate to retry.' : text);
  }
  preview.appendChild(placeholder);
  const fileInput = el('input', { type: 'file', accept: 'image/*', class: 'image-upload-input' });
  // Make preview focusable so it can own paste events + keyboard activation
  preview.setAttribute('tabindex', '0');
  preview.setAttribute('role', 'button');
  describe();

  async function handle(file) {
    if (!file) return;
    const localUrl = URL.createObjectURL(file);
    preview.classList.remove('upload-error');
    preview.style.backgroundImage = `url(${localUrl})`;
    preview.classList.add('has-image', 'uploading');
    describe('uploading');
    let failed = false;
    try {
      const { uploadScreenshot, resolveScreenshotUrl } = await import('./db.js');
      const serverPath = await uploadScreenshot(file);
      hidden.value = serverPath;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
      // IDB returns `idb://...` (not browser-renderable); resolve to blob URL for preview.
      const displayUrl = serverPath.startsWith('idb://')
        ? await resolveScreenshotUrl(serverPath)
        : serverPath;
      if (displayUrl) preview.style.backgroundImage = `url(${displayUrl})`;
      onChange?.(serverPath);
    } catch (err) {
      console.error('Upload failed', err);
      failed = true;
      preview.classList.add('upload-error');
    } finally {
      URL.revokeObjectURL(localUrl);
      preview.classList.remove('uploading');
      describe(failed ? 'error' : undefined);
    }
  }
  fileInput.addEventListener('change', (e) => handle(e.target.files[0]));
  preview.addEventListener('click', () => fileInput.click());
  preview.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  preview.addEventListener('dragover', (e) => { e.preventDefault(); preview.classList.add('dragover'); });
  preview.addEventListener('dragleave', () => preview.classList.remove('dragover'));
  preview.addEventListener('drop', (e) => { e.preventDefault(); preview.classList.remove('dragover'); handle(e.dataTransfer.files[0]); });

  // --- Paste-from-clipboard support ---
  // Arm the global paste listener only while the cursor is over (or focus is in) the dropzone,
  // so pasting into other inputs on the form still works normally.
  function extractImage(e) {
    const items = e.clipboardData?.items;
    if (!items) return null;
    for (const it of items) {
      if (it.kind === 'file' && it.type.startsWith('image/')) return it.getAsFile();
    }
    return null;
  }
  function onPaste(e) {
    const file = extractImage(e);
    if (!file) return;
    e.preventDefault();
    handle(file);
    preview.classList.add('pasted');
    setTimeout(() => preview.classList.remove('pasted'), 450);
  }
  let armed = false;
  function arm()   { if (!armed) { document.addEventListener('paste', onPaste); armed = true;  preview.classList.add('armed'); } }
  function disarm(){ if (armed)  { document.removeEventListener('paste', onPaste); armed = false; preview.classList.remove('armed'); } }
  preview.addEventListener('mouseenter', arm);
  preview.addEventListener('mouseleave', () => { if (document.activeElement !== preview) disarm(); });
  preview.addEventListener('focus', arm);
  preview.addEventListener('blur',  () => { if (!preview.matches(':hover')) disarm(); });

  wrap.appendChild(preview);
  wrap.appendChild(fileInput);
  wrap.appendChild(hidden);
  return wrap;
}

/** A segmented control: one choice out of a few. */
export function toggleGroup({ name, value, options }) {
  const wrap = el('div', { class: 'segmented toggle-group' });
  const hidden = el('input', { type: 'hidden', name, value });
  options.forEach(opt => {
    const btn = el('button', { type: 'button', class: 'toggle-btn' + (opt.value === value ? ' active' : ''), 'aria-pressed': String(opt.value === value) }, opt.label);
    btn.addEventListener('click', () => {
      hidden.value = opt.value;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
      wrap.querySelectorAll('.toggle-btn').forEach(x => { x.classList.remove('active'); x.setAttribute('aria-pressed', 'false'); });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    });
    wrap.appendChild(btn);
  });
  wrap.appendChild(hidden);
  return wrap;
}

/**
 * Reads a form's values into a plain object.
 *  - chipFields: comma-separated chip inputs become arrays
 *  - jsonFields: hidden inputs whose value is a JSON string become parsed objects
 */
export function readForm(form, chipFields = [], jsonFields = []) {
  const fd = new FormData(form);
  const obj = {};
  for (const [k, v] of fd.entries()) {
    if (chipFields.includes(k))      obj[k] = v ? v.split(',').filter(Boolean) : [];
    else if (jsonFields.includes(k)) { try { obj[k] = v ? JSON.parse(v) : null; } catch { obj[k] = null; } }
    else                             obj[k] = v;
  }
  return obj;
}
