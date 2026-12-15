/**
 * PDF Signature Mapper — plain browser JavaScript, documented with JSDoc.
 * Maintains PDF placements and signer assignments; does not create or send signing requests.
 * Dependencies: public Mozilla PDF.js and the public Jotform widget SDK.
 */
import * as pdfjs from './pdf.mjs';

// ── Mapping data and validation ──────────────────────────────────────────────
/** @typedef {{id:string, name:string, email:string}} Signer */
/** @typedef {{x:number,y:number,width:number,height:number}} Box Top-left, normalized to page size. */
/** @typedef {{id:string,type:string,label:string,signerId:string,required:boolean,pageIndex:number,box:Box,pdfRect:number[],options:string[]}} Placement */

/** Canonical field types. Compound Sign types are converted by the future backend adapter. */
export const FIELD_TYPES = Object.freeze({
  signature: 'Signature', initials: 'Initials', date: 'Date', text: 'Text', textarea: 'Long text',
  checkbox: 'Checkbox', dropdown: 'Dropdown', name: 'Full name', email: 'Email', number: 'Number'
});
/** Stable schema version for downstream services; this is not a Sign API request body. */
export const SCHEMA_VERSION = 1;

/** Validate restored local assignees; preserve IDs when contact details are edited. */
export function validateSigners(rows) {
  if (!Array.isArray(rows) || rows.length > 100) throw new Error('signers');
  const ids = new Set(), emails = new Set();
  return assignSignerColors(rows.map(row => {
    if (!row || typeof row.id !== 'string' || !row.id || row.id.length > 300 || ids.has(row.id)
      || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 200
      || typeof row.email !== 'string' || row.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email.trim())
      || emails.has(row.email.trim().toLowerCase())) throw new Error('signers');
    ids.add(row.id); emails.add(row.email.trim().toLowerCase());
    return { id: row.id, name: row.name.trim(), email: row.email.trim(), color: row.color };
  }));
}

/** Allocate distinct palette entries, retaining approved saved colors where possible. */
export const SIGNER_COLORS = Object.freeze([
  '#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#be185d', '#854d0e',
  ...Array.from({length: 92}, (_, i) => `hsl(${((i * 137.508 + 19) % 360).toFixed(2)} 68% ${i % 2 ? 32 : 43}%)`)
]);
export function assignSignerColors(signers) {
  const used = new Set();
  for (const signer of signers) {
    if (SIGNER_COLORS.includes(signer.color) && !used.has(signer.color)) used.add(signer.color);
    else signer.color = null;
  }
  for (const signer of signers) if (!signer.color) {
    signer.color = SIGNER_COLORS.find(color => !used.has(color)); used.add(signer.color);
  }
  return signers;
}
function signerColor(signer) { return signer?.color || '#6b7280'; }
const TYPE_MARKS = Object.freeze({signature: 'S', initials: 'I', text: 'T', date: 'D', textarea: 'T', checkbox: '✓', dropdown: '▾', name: 'N', email: '@', number: '#'});

/** Choose a short plain agreement title without changing the original PDF filename. */
export function agreementName(filename, preferred = '') {
  const name = String(preferred || '').trim() || String(filename || '').replace(/\.pdf$/i, '').trim() || 'Agreement';
  return Array.from(name).slice(0, 200).join('');
}

/** Clamp a normalized box within the page. @param {Box} box @returns {Box} */
export function clampBox(box) {
  const width = Math.min(1, Math.max(.015, box.width));
  const height = Math.min(1, Math.max(.01, box.height));
  return { x: Math.min(1 - width, Math.max(0, box.x)), y: Math.min(1 - height, Math.max(0, box.y)), width, height };
}

/** Resize from a corner, preserving the opposite edges and keeping the box on-page.
 * @param {Box} box @param {string} corner @param {number} dx @param {number} dy @returns {Box}
 */
export function resizeBox(box, corner, dx, dy) {
  const right = box.x + box.width, bottom = box.y + box.height;
  const left = corner.includes('w') ? Math.max(0, Math.min(right - .015, box.x + dx)) : box.x;
  const top = corner.includes('n') ? Math.max(0, Math.min(bottom - .01, box.y + dy)) : box.y;
  const nextRight = corner.includes('e') ? Math.max(left + .015, Math.min(1, right + dx)) : right;
  const nextBottom = corner.includes('s') ? Math.max(top + .01, Math.min(1, bottom + dy)) : bottom;
  return {x: left, y: top, width: nextRight - left, height: nextBottom - top};
}

/** Convert a top-left screen box to an unrotated PDF rectangle using PDF.js's viewport.
 * Handles page rotation, CropBox offsets, and bottom-left PDF coordinates.
 * @param {Box} box @param {{width:number,height:number,convertToPdfPoint:Function}} viewport
 * @returns {number[]} [left, bottom, right, top] in PDF user-space units.
 */
export function toPdfRect(box, viewport) {
  const a = viewport.convertToPdfPoint(box.x * viewport.width, box.y * viewport.height);
  const b = viewport.convertToPdfPoint((box.x + box.width) * viewport.width, (box.y + box.height) * viewport.height);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])].map(n => Math.round(n * 1000) / 1000);
}

/** Check restored/submitted placements at the trust boundary.
 * @param {unknown} fields @param {number} pageCount @returns {Placement[]}
 */
export function validatePlacements(fields, pageCount) {
  if (!Array.isArray(fields) || fields.length > 500) throw new Error('Invalid saved placement map.');
  const ids = new Set();
  return fields.map(f => {
    if (!f || typeof f !== 'object' || !Object.hasOwn(FIELD_TYPES, f.type) || typeof f.id !== 'string' || ids.has(f.id)
      || !Number.isInteger(f.pageIndex) || f.pageIndex < 0 || f.pageIndex >= pageCount
      || typeof f.label !== 'string' || typeof f.signerId !== 'string' || typeof f.required !== 'boolean'
      || !f.box || !['x', 'y', 'width', 'height'].every(k => Number.isFinite(f.box[k]))
      || f.box.x < 0 || f.box.y < 0 || f.box.width <= 0 || f.box.height <= 0
      || f.box.x + f.box.width > 1.00001 || f.box.y + f.box.height > 1.00001
      || !Array.isArray(f.pdfRect) || f.pdfRect.length !== 4 || !f.pdfRect.every(Number.isFinite)
      || f.pdfRect[0] >= f.pdfRect[2] || f.pdfRect[1] >= f.pdfRect[3]
      || !Array.isArray(f.options) || f.options.length > 100 || !f.options.every(v => typeof v === 'string')) {
      throw new Error('Invalid saved placement map.');
    }
    ids.add(f.id);
    return { id: f.id, type: f.type, label: f.label.slice(0, 200), signerId: f.signerId.slice(0, 300),
      required: f.required, pageIndex: f.pageIndex, box: { ...f.box }, pdfRect: [...f.pdfRect], options: f.options.map(v => v.slice(0, 200)) };
  });
}

/** Small stroke icons built with DOM APIs, with accessible labels on their buttons. */
const ICONS = Object.freeze({
  grip: ['M9 5h.01', 'M15 5h.01', 'M9 12h.01', 'M15 12h.01', 'M9 19h.01', 'M15 19h.01'],
  spinner: ['M21 12a9 9 0 1 1-9-9'],
  check: ['m5 12 4 4L19 6'],
  plus: ['M12 5v14', 'M5 12h14'],
  replace: ['M20 7v5h-5', 'M20 12a8 8 0 1 0-2.4 5.7', 'M20 7v5'],
  save: ['M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2Z', 'M7 3v6h10V3', 'M7 21v-8h10v8'],
  upload: ['M12 16V3', 'm7 8 5-5 5 5', 'M4 16v5h16v-5'],
  fileMinus: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z', 'M14 2v6h6', 'M8 15h8'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
  eyeOff: ['m3 3 18 18', 'M10.6 5.1 12 5c6.5 0 10 7 10 7a20 20 0 0 1-3 3.8', 'M6.3 6.3A21 21 0 0 0 2 12s3.5 7 10 7a13 13 0 0 0 5.7-1.3', 'M9.9 9.9a3 3 0 0 0 4.2 4.2'],
  maximize: ['M8 3H3v5', 'M16 3h5v5', 'M21 16v5h-5', 'M8 21H3v-5'],
  minimize: ['M3 8h5V3', 'M16 3v5h5', 'M21 16h-5v5', 'M8 21v-5H3'],
  chevronLeft: ['m15 6-6 6 6 6'], chevronRight: ['m9 6 6 6-6 6'],
  personPlus: ['M15 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0', 'M3 21v-2a6 6 0 0 1 12-1', 'M19 14v8', 'M15 18h8'],
  edit: ['m16 3 5 5-12 12-6 1 1-6Z', 'm14 5 5 5'],
  trash: ['M3 6h18', 'M9 6V3h6v3', 'M5 6l1 15h12l1-15', 'M10 10v7', 'M14 10v7'],
  close: ['m6 6 12 12', 'M18 6 6 18']
});

// ── Interface strings ───────────────────────────────────────────────────────
/** All widget-authored UI copy. User input/file names are never sent for translation. */
export const STRINGS = Object.freeze({
  title: 'Prepare signing fields', intro: 'Select a PDF, click or draw each input area, then choose its type and assignee.',
  refresh: 'Open PDF', openPdf: 'Open PDF', closePdf: 'Close PDF', pdfControls: 'PDF controls', expand: 'Expand PDF', collapse: 'Exit expanded view', fitPage: 'Fit page', mappingData: 'Mapping data', unassign: 'Remove assignment', fieldRemoved: 'Field deleted.', assignmentRemoved: 'Assignment removed.', save: 'Save mapping', saving: 'Saving mapping…', assign: 'Assign field to signer', close: 'Close', saved: 'Mapping saved.', waiting: '',
  loading: 'Opening agreement…', ready: '',
  error: 'Could not update the PDF mapper. Reopen the mapper and try again.',
  resizeField: 'Resize field', resizeTopRight: 'Top right', resizeBottomRight: 'Bottom right', resizeBottomLeft: 'Bottom left', resizeKeys: 'Use arrow keys to resize; hold Shift for larger steps', selectField: 'Select to resize; select again to edit',
  advanced: 'Advanced', assignees: 'Assignees', addSigner: 'Add assignee', editSigner: 'Edit assignee', deleteSigner: 'Remove assignee',
  signerName: 'Name', signerEmail: 'Email', saveSigner: 'Save assignee', cancel: 'Cancel', applyPicker: 'Apply field',
  duplicateSigner: 'Use a different email address for each assignee.', manySigners: 'The limit is 100 assignees.',
  emptySigners: 'No assignees.', reorderSigner: 'Drag to change signing order; use Up and Down arrow keys to move', signingOrder: 'Signing order', signingOrderChanged: 'Signing order updated.',
  markerHelp: 'Dot color identifies the assignee. S = signature, I = initials, T = text. Select a dot to resize; select again to edit. Hover for field details and coordinates.',
  agreementName: 'Agreement name', agreementNameInvalid: 'Use an agreement name of up to 200 characters without angle brackets.', pdfDocument: 'PDF', addPdf: 'Add PDF', replacePdf: 'Replace PDF', selectPdf: 'Add / replace PDF', clearPdf: 'Remove PDF',
  localHelp: "Select the same PDF you upload in the form's separate upload field. This selection is used for mapping only.",
  pdfSize: 'Choose one PDF no larger than 25 MiB.',
  signerInvalid: 'Complete each assignee name and email, and assign every field.',
  pdfError: 'Could not open the selected PDF. Choose a valid PDF that is not password protected.',
  changed: 'The PDF changed. Previous placements were cleared.', signersChanged: 'Signer details changed. Check the assignments; fields belonging to removed or changed emails need reassignment.',
  signer: 'Assignee', chooseSigner: 'Choose a signer', type: 'Field type', previous: 'Previous page', next: 'Next page',
  page: 'Page', of: 'of', zoom: 'Zoom', pdfPages: 'PDF pages', fieldPlacements: 'PDF field placements. Press Enter or Space to add a field.', add: 'Add field', fields: 'Placed fields', empty: 'No fields placed yet.',
  label: 'Field label', required: 'Required', options: 'Dropdown choices (one per line)', remove: 'Delete selected field',
  x: 'Left (%)', y: 'Top (%)', width: 'Width (%)', height: 'Height (%)', selected: 'Selected field',
  hint: 'Click or draw an input area. Select a dot to show its boundary. Drag the dot to move or a corner handle to resize; select the dot again to edit details.',
  unassigned: 'Unassigned', invalid: 'Add at least one field and assign every field to a current signer. Complete dropdown choices and field labels.',
  savedError: 'Saved placements could not be restored. Reload the agreement and place the fields again.',
  sourceMissing: 'Select the agreement PDF again before submitting.', manyFields: 'The placement limit is 500 fields.',
  signature: 'Signature', initials: 'Initials', date: 'Date', text: 'Text', textarea: 'Long text', checkbox: 'Checkbox', dropdown: 'Dropdown', name: 'Full name', email: 'Email', number: 'Number'
});

// ── PDF viewer and field editor ─────────────────────────────────────────────

/** PDF.js stays local; optional fonts, CMaps and decoders use the matching public release. */
const pdfResources = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/`;
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.mjs', import.meta.url).href;
const MAX_BYTES = 25 * 1024 * 1024;

/** PDF field mapper. Renders only; never creates/sends a Sign document or handles account credentials. */
export class PDFSignatureMapper {
  /** @param {object} sdk JFCustomWidget-compatible client @param {object} ready SDK ready payload. */
  constructor(sdk, ready) {
    this.sdk = sdk;
    this.settings = sdk.getWidgetSettings?.() || {};
    this.showMappingData = this.settings.showMappingData === true || this.settings.showMappingData === 'true';
    this.fields = []; this.signers = []; this.pdf = null; this.page = null; this.viewport = null;
    this.pageIndex = 0; this.selectedId = ''; this.sourceKey = ''; this.document = null;
    this.translation = null; this.validSources = false; this.busy = false; this.destroyed = false;
    this.renderVersion = 0; this.loadVersion = 0; this.saved = null; this.localUpload = null; this.mode = 'waiting'; this.lastType = 'signature'; this.lastSignerId = '';
    this.el = Object.fromEntries([...document.querySelectorAll('[id]')].map(el => [el.id, el]));
    try {
      const saved = typeof ready.value === 'string' && ready.value.trim() ? JSON.parse(ready.value) : null;
      if (saved) {
        if (saved.schemaVersion !== SCHEMA_VERSION || !saved.document || !/^[a-f0-9]{64}$/.test(saved.document.sha256)
          || !Number.isInteger(saved.document.pageCount) || saved.document.pageCount < 1) throw new Error('schema');
        saved.fields = validatePlacements(saved.fields, saved.document.pageCount);
        this.signers = validateSigners(saved.signers);
        this.saved = saved;
      }
    } catch { this.mode = 'savedError'; }
  }

  /** Start lifecycle listeners, translation support, resizing and source synchronization. */
  async init() {
    this.bind(); this.translate();
    this.sdk.subscribe('translatable', () => this.sdk.sendTranslatables?.(Object.values(STRINGS)));
    this.sdk.subscribe('translate', data => { this.translation = data; this.translate(); });
    this.sdk.subscribe('submit', () => { void this.submit(); });
    this.sdk.subscribe('clear', () => { this.signers = []; this.clear(); this.renderSigners(); this.started = false; this.el.workspace.hidden = true; this.status('waiting'); this.resize(); });
    this.resizeObserver = new ResizeObserver(() => {
      this.resize();
      const width = this.el.viewer.clientWidth;
      if (width !== this.viewerWidth) { this.viewerWidth = width; void this.renderPage(); }
    });
    this.resizeObserver.observe(this.el.root);
    this.resizeObserver.observe(this.el.viewer);
    this.fullscreenHandler = () => {
      const active = document.fullscreenElement === this.el.viewerShell;
      if (active || this.wasFullscreen) this.setExpanded(active);
      this.wasFullscreen = active;
    };
    this.escapeHandler = event => {
      if (event.key === 'Escape' && this.selectedId && !this.el.picker.open && !this.el.signerDialog.open) { this.selectedId = ''; this.drawFields(); return; }
      if (event.key === 'Escape' && this.expanded && !document.fullscreenElement && !this.el.picker.open && !this.el.signerDialog.open) this.setExpanded(false);
    };
    document.addEventListener('fullscreenchange', this.fullscreenHandler);
    document.addEventListener('keydown', this.escapeHandler);
    this.renderMapping();
    this.sdk.sendTranslate?.();
    this.resize();
  }

  /** Resolve current language safely. @param {string} key @returns {string} */
  t(key) {
    const text = STRINGS[key] ?? key;
    // The public helper dereferences data.dictionary before its internal try/catch.
    // Startup has no dictionary yet, and language events may omit one.
    if (!this.translation?.dictionary || typeof window.JFWidgetTranslation?.getTranslation !== 'function') return text;
    try {
      return window.JFWidgetTranslation.getTranslation(this.translation, text, this.translation.to) || text;
    } catch { return text; }
  }

  /** Re-render authored labels; translated text is always assigned through textContent. */
  translate() {
    document.querySelectorAll('[data-text]').forEach(el => { el.textContent = this.t(el.dataset.text); });
    document.querySelectorAll('[data-aria]').forEach(el => { el.setAttribute('aria-label', this.t(el.dataset.aria)); });
    this.renderIcons(); this.renderSigners(); this.status(this.mode); this.drawFields(); this.resize();
    if (this.el.picker.open) {
      const type = this.el.pickerType.value, signer = this.el.pickerSigner.value;
      this.openPicker(); this.el.pickerType.value = type; this.el.pickerSigner.value = signer; this.el.choices.hidden = type !== 'dropdown';
    }
    if (this.el.signerDialog.open) this.el.signerTitle.textContent = this.t(this.editingSignerId ? 'editSigner' : 'addSigner');
  }

  setIcon(button, icon, label) {
    button.classList.add('icon-button');
    button.title = label; button.setAttribute('aria-label', label);
    if (button.dataset.renderedIcon === icon) return;
    button.dataset.renderedIcon = icon;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [key, value] of Object.entries({viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false'})) svg.setAttribute(key, value);
    for (const d of ICONS[icon] || ICONS.close) { const path = document.createElementNS(svg.namespaceURI, 'path'); path.setAttribute('d', d); svg.append(path); }
    button.replaceChildren(svg);
  }

  renderIcons() {
    document.querySelectorAll('[data-icon][data-label]').forEach(button => this.setIcon(button, button.dataset.icon, this.t(button.dataset.label)));
  }

  /** All authored messages are shown at the bottom; errors also use the SDK. */
  status(key) {
    this.mode = key;
    const message = this.t(key);
    const error = ['error', 'pdfError', 'savedError', 'invalid', 'sourceMissing', 'duplicateSigner', 'manySigners', 'pdfSize', 'signerInvalid', 'agreementNameInvalid'].includes(key);
    this.el.status.textContent = message; this.el.status.hidden = !message;
    this.el.status.classList.toggle('error', error);
    if (error && message !== this.sdkError) {
      const show = this.sdk.showErrorMessage || this.sdk.showWidgetError;
      show?.call(this.sdk, message); this.sdkError = message;
    } else if (!error && this.sdkError) {
      const hide = this.sdk.hideErrorMessage || this.sdk.hideWidgetError;
      hide?.call(this.sdk); this.sdkError = '';
    }
    this.resize();
  }

  updateControls() {
    this.setIcon(this.el.selectPdf, this.localUpload ? 'replace' : 'plus', this.t(this.localUpload ? 'replacePdf' : 'addPdf'));
    this.el.agreementName.disabled = !this.document || this.busy;
    this.el.savePdf.disabled = !this.localUpload || this.busy || this.saving;
    const saveState = this.saveFeedback || '';
    const saveLabel = this.t(saveState === 'saving' ? 'saving' : saveState === 'saved' ? 'saved' : 'save');
    this.setIcon(this.el.savePdf, saveState === 'saving' ? 'spinner' : saveState === 'saved' ? 'check' : 'save', saveLabel);
    this.el.savePdf.classList.toggle('is-saving', saveState === 'saving');
    this.el.savePdf.classList.toggle('is-saved', saveState === 'saved');
    this.el.savePdf.setAttribute('aria-busy', String(Boolean(this.saving)));
    if (this.el.saveFeedback.textContent !== saveLabel) this.el.saveFeedback.textContent = saveLabel;
    this.el.expand.disabled = !this.pdf || this.el.workspace.hidden;
    this.setIcon(this.el.expand, this.expanded ? 'minimize' : 'maximize', this.t(this.expanded ? 'collapse' : 'expand'));
    this.el.expand.setAttribute('aria-pressed', String(Boolean(this.expanded)));
  }

  setExpanded(value) {
    this.expanded = value;
    this.el.viewerShell.classList.toggle('expanded', value);
    // A bounded screen-based height avoids iframe resize loops involving vh units.
    this.el.viewerShell.style.setProperty('--expanded-height', `${Math.max(640, Math.min(1200, screen.availHeight || 900))}px`);
    this.updateControls(); this.resize();
    requestAnimationFrame(() => { if (!this.destroyed) void this.renderPage(); });
  }

  async toggleExpanded() {
    if (this.expanded) {
      if (document.fullscreenElement === this.el.viewerShell) await document.exitFullscreen();
      this.setExpanded(false); return;
    }
    this.setExpanded(true);
    try { await this.el.viewerShell.requestFullscreen?.(); }
    catch { /* Embedded hosts may disallow fullscreen; keep the expanded inline view. */ }
  }

  renderMapping() {
    this.el.mappingPanel.hidden = !this.showMappingData;
    if (!this.showMappingData) { this.el.mappingData.textContent = ''; return; }
    this.el.mappingData.textContent = JSON.stringify(this.getData(), null, 2);
  }

  removeField() {
    const field = this.selected(); if (!field) return;
    this.fields = this.fields.filter(f => f.id !== field.id); this.selectedId = '';
    this.el.picker.close(); this.status('fieldRemoved'); this.commit();
  }

  /** Keep the parent iframe tall enough as pages, errors or translations change. */
  resize() {
    this.updateControls();
    const height = Math.ceil(this.el.root.getBoundingClientRect().height) + 8;
    if (height === this.lastHeight) return;
    this.lastHeight = height;
    this.sdk.requestFrameResize?.({ height });
  }

  /** Register controls once; zoom/page changes never change saved coordinates. */
  bind() {
    this.el.agreementName.addEventListener('input', () => {
      if (!this.document) return;
      this.document.title = agreementName(this.document.name, this.el.agreementName.value);
      this.commit();
    });
    this.el.selectPdf.addEventListener('click', () => this.el.agreement.click());
    this.el.expand.addEventListener('click', () => { void this.toggleExpanded(); });
    this.el.mappingPanel.addEventListener('toggle', () => this.resize());
    this.el.pickerRemove.addEventListener('click', () => this.removeField());
    this.el.pickerType.addEventListener('change', () => { this.el.choices.hidden = this.el.pickerType.value !== 'dropdown'; });
    this.el.agreement.addEventListener('change', () => {
      const file = this.el.agreement.files?.[0];
      // Cancelling a native file dialog does not discard the current mapping.
      if (!file) return;
      this.editRevision = (this.editRevision || 0) + 1; clearTimeout(this.saveFeedbackTimer); this.saveFeedback = '';
      this.localUpload = { file, name: file.name, size: file.size, key: crypto.randomUUID() };
      this.el.clearPdf.disabled = false;
      this.validSources = false;
      this.started = true;
      this.el.workspace.hidden = false;
      void this.refresh(true);
    });
    this.el.clearPdf.addEventListener('click', () => {
      this.clear(); this.el.workspace.hidden = true; this.status('waiting'); this.resize();
    });
    this.el.savePdf.addEventListener('click', () => { void this.saveMapping(); });
    this.el.closePicker.addEventListener('click', () => this.el.picker.close());
    this.el.applyPicker.addEventListener('click', () => {
      const field = this.selected();
      if (!field) return;
      if (!this.el.pickerSigner.checkValidity()) { this.status('signerInvalid'); return; }
      if (field.label === FIELD_TYPES[field.type]) field.label = FIELD_TYPES[this.el.pickerType.value];
      field.type = this.el.pickerType.value; field.signerId = this.el.pickerSigner.value;
      this.lastType = field.type; this.lastSignerId = field.signerId;
      this.editor(); this.status('ready'); this.commit(); this.el.picker.close();
    });
    this.el.addSigner.addEventListener('click', () => this.openSigner());
    this.el.pickerAddSigner.addEventListener('click', () => this.openSigner());
    this.el.cancelSigner.addEventListener('click', () => { this.el.signerDialog.close(); this.status(this.pdf ? 'ready' : 'waiting'); this.publish(); });
    this.el.signerDialog.addEventListener('cancel', () => { this.status(this.pdf ? 'ready' : 'waiting'); this.publish(); });
    this.el.signerForm.addEventListener('submit', event => { event.preventDefault(); this.saveSigner(); });
    this.el.previous.addEventListener('click', () => { this.pageIndex--; void this.renderPage(); });
    this.el.next.addEventListener('click', () => { this.pageIndex++; void this.renderPage(); });
    this.el.zoom.addEventListener('change', () => { void this.renderPage(); });
    for (const name of ['label', 'required', 'options']) this.el[name].addEventListener('input', () => {
      const field = this.selected(); if (!field) return;
      field.label = this.el.label.value;
      field.required = this.el.required.checked;
      field.options = this.el.options.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 100);
      this.commit();
    });
    for (const key of ['x', 'y', 'width', 'height']) this.el[key].addEventListener('change', () => {
      const field = this.selected(); const value = Number(this.el[key].value);
      if (field && Number.isFinite(value)) { field.box = clampBox({ ...field.box, [key]: value / 100 }); this.updateRect(field); this.commit(); this.editor(); }
    });
    this.el.layer.addEventListener('keydown', event => {
      if (event.target === this.el.layer && ['Enter', ' '].includes(event.key)) { event.preventDefault(); this.addField({x:.3,y:.3,width:.27,height:.045}); }
    });
    this.el.layer.addEventListener('pointerdown', event => this.pointerStart(event));
  }

  /** Show local saving/saved feedback; success is shown only after valid publication. */
  async saveMapping() {
    if (this.saving || this.destroyed) return;
    clearTimeout(this.saveFeedbackTimer);
    this.saving = true; this.saveFeedback = 'saving'; this.updateControls();
    const started = performance.now(); let success = false, savedRevision;
    try {
      await new Promise(requestAnimationFrame);
      while (this.busy && !this.destroyed) await new Promise(resolve => setTimeout(resolve, 30));
      if (this.destroyed) return;
      await this.refresh(true);
      if (this.busy || this.destroyed) return;
      if (!this.valid()) { this.status(this.document && !this.validAgreementName() ? 'agreementNameInvalid' : 'invalid'); return; }
      this.publish(); savedRevision = this.editRevision || 0; this.status('saved'); success = true;
    } finally {
      // Keep the progress state perceptible even for an in-memory save.
      await new Promise(resolve => setTimeout(resolve, Math.max(0, 300 - (performance.now() - started))));
      this.saving = false;
      if (!this.destroyed) {
        success = success && savedRevision === (this.editRevision || 0);
        this.saveFeedback = success ? 'saved' : ''; this.updateControls(); this.resize();
        if (success) this.saveFeedbackTimer = setTimeout(() => { this.saveFeedback = ''; if (!this.destroyed) this.updateControls(); }, 1500);
      }
    }
  }

  /** Read a source snapshot; automatically clear old boxes when a document is replaced.
   * @param {boolean} force Retry a previously failed PDF load.
   */
  async refresh(force = false) {
    if (this.destroyed) return;
    if (this.busy) { this.refreshPending ||= force; return; }
    this.busy = true;
    try {
      const upload = this.localUpload;
      this.validSources = false;
      if (!upload) { this.status('waiting'); return; }
      // PDF selection and assignees are both local to this widget.
      if (upload.key !== this.sourceKey || (force && !this.pdf)) await this.open(upload);
      if (!this.pdf || upload.key !== this.localUpload?.key) return;
      this.validSources = Boolean(this.pdf && this.sourceKey === this.localUpload?.key);
      if (this.validSources && ['error', 'invalid', 'sourceMissing', 'waiting'].includes(this.mode)) this.status('ready');
      this.publish();
    } catch (error) {
      this.validSources = false;
      if (this.localUpload && !this.destroyed) { this.status(Object.hasOwn(STRINGS, error.code) ? error.code : 'error'); this.publish(); }
    }
    finally {
      this.busy = false; this.updateControls();
      if (this.refreshPending && !this.destroyed) {
        this.refreshPending = false;
        queueMicrotask(() => { void this.refresh(true); });
      }
    }
  }

  /** Read only the PDF explicitly selected inside this widget. */
  async readBytes(upload) {
    if (!upload.file || upload.file.size > MAX_BYTES || !upload.file.size) throw Object.assign(new Error('size'), { code: 'pdfSize' });
    return new Uint8Array(await upload.file.arrayBuffer());
  }

  /** Load the selected upload and restore only mappings whose SHA-256 matches these exact bytes.
   * @param {object} upload
   */
  async open(upload) {
    const version = ++this.loadVersion;
    const hadFields = this.fields.length > 0;
    const previous = this.document && { document: this.document, fields: this.fields };
    this.renderVersion++;
    this.status('loading'); this.validSources = false; this.document = null;
    this.fields = []; this.annotations = []; this.selectedId = ''; this.el.picker.close(); this.el.layer.replaceChildren(); this.editor();
    this.renderTask?.cancel();
    this.page = null; this.viewport = null;
    this.el.canvas.replaceChildren(); this.el.paper.style.width = ''; this.el.paper.style.height = '';
    this.el.previous.disabled = true; this.el.next.disabled = true;
    this.el.page.textContent = ''; this.el.filename.textContent = upload.name;
   
    if (this.pdf) { await this.pdf.destroy(); this.pdf = null; }
    this.sourceKey = upload.key;
    try {
      const bytes = await this.readBytes(upload);
      if (!new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw new Error('format');
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
      const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false,
        cMapUrl: `${pdfResources}cmaps/`, cMapPacked: true,
        standardFontDataUrl: `${pdfResources}standard_fonts/`,
        wasmUrl: `${pdfResources}wasm/` });
      task.onPassword = () => { void task.destroy(); };
      const pdf = await task.promise;
      if (this.destroyed || version !== this.loadVersion) { await pdf.destroy(); return; }
      this.pdf = pdf;
      this.document = { name: String(upload.name || 'agreement.pdf'), sourceKey: upload.key,
        url: upload.url || null, sha256: hash, pageCount: pdf.numPages };
      const restore = this.saved?.document.sha256 === hash ? this.saved : previous?.document.sha256 === hash ? previous : null;
      const restoring = Boolean(restore);
      this.document.title = agreementName(this.document.name, restore?.document.title || this.settings.agreementName);
      this.el.agreementName.value = this.document.title;
      this.el.agreementName.placeholder = agreementName(this.document.name);
      if (restore) this.fields = validatePlacements(restore.fields, pdf.numPages);
      this.saved = null; this.pageIndex = 0;
      this.el.filename.textContent = this.document.name;
      await this.renderPage();
      this.status(hadFields && !restoring ? 'changed' : 'ready');
    } catch (error) {
      if (version !== this.loadVersion || this.destroyed) return;
      if (this.pdf) await this.pdf.destroy();
      this.pdf = null; this.document = null; this.fields = [];
      this.status(error.code === 'pdfSize' ? 'pdfSize' : 'pdfError');
    }
  }

  /** Cancel stale renders and draw the current page at the selected zoom. */
  async renderPage() {
    if (!this.pdf || this.destroyed || this.el.workspace.hidden) return;
    const version = ++this.renderVersion;
    this.renderTask?.cancel();
    this.el.layer.style.pointerEvents = 'none';
   
    try {
      this.pageIndex = Math.max(0, Math.min(this.pdf.numPages - 1, this.pageIndex));
      const page = await this.pdf.getPage(this.pageIndex + 1);
      if (version !== this.renderVersion) return;
      const base = page.getViewport({ scale: 1 });
      const available = Math.max(200, this.el.viewer.clientWidth - 24);
      const scale = this.el.zoom.value === 'page' ? Math.min(available / base.width, Math.max(100, this.el.viewer.clientHeight - 116) / base.height) : available / base.width * Number(this.el.zoom.value || 1);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.ceil(viewport.width * ratio); canvas.height = Math.ceil(viewport.height * ratio);
      canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`;
      const renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
      this.renderTask = renderTask; await renderTask.promise;
      if (version !== this.renderVersion) return;
      this.page = page; this.viewport = viewport;
      this.el.paper.style.width = `${viewport.width}px`; this.el.paper.style.height = `${viewport.height}px`;
      this.el.canvas.replaceChildren(canvas);
      this.el.page.textContent = `${this.t('page')} ${this.pageIndex + 1} ${this.t('of')} ${this.pdf.numPages}`;
      this.el.previous.disabled = this.pageIndex === 0; this.el.next.disabled = this.pageIndex === this.pdf.numPages - 1;
      this.el.layer.style.pointerEvents = '';
      this.drawFields(); this.resize();
    } catch (error) { if (error.name !== 'RenderingCancelledException' && version === this.renderVersion) this.status('pdfError'); }
  }

  /** @returns {Placement|undefined} */
  selected() { return this.fields.find(f => f.id === this.selectedId); }

  /** @param {Box} box */
  addField(box) {
    if (!this.viewport || !this.pdf) return;
    if (this.fields.length >= 500) { this.status('manyFields'); return; }
    const type = this.lastType;
    const field = { id: crypto.randomUUID(), type, label: FIELD_TYPES[type], signerId: this.signers.some(s => s.id === this.lastSignerId) ? this.lastSignerId : '',
      required: true, pageIndex: this.pageIndex, box: clampBox(box), pdfRect: [], options: [] };
    this.updateRect(field); this.fields.push(field); this.selectedId = field.id;
    this.editor(); this.commit(); this.openPicker(); this.sdk.sendTranslate?.();
  }

  /** @param {Placement} field */
  updateRect(field) { field.pdfRect = toPdfRect(field.box, this.viewport); }

  /** Pointer drawing/moving uses normalized coordinates, independent of screen density.
   * @param {PointerEvent} event
   */
  pointerStart(event) {
    if (event.button !== 0 || !event.isPrimary || !this.viewport || !this.pdf || this.fieldGesture) return;
    event.preventDefault();
    const layer = this.el.layer, bounds = layer.getBoundingClientRect();
    const point = e => ({ x: Math.max(0, Math.min(1, (e.clientX - bounds.left) / bounds.width)), y: Math.max(0, Math.min(1, (e.clientY - bounds.top) / bounds.height)) });
    const start = point(event), target = event.target.closest('[data-field-id]');
    const field = target ? this.fields.find(f => f.id === target.dataset.fieldId) : null;
    const resizing = target?.dataset.resize || '';
    const wasSelected = Boolean(field && this.selectedId === field.id);
    const hadSelection = Boolean(this.selectedId);
    this.fieldGesture = true;
    if (field) { this.selectedId = field.id; this.editor(); this.drawFields(); }
    const original = field ? { ...field.box } : null;
    const draft = document.createElement('div'); draft.className = 'selection-region';
    layer.setPointerCapture(event.pointerId);
    const move = e => {
      if (e.pointerId !== event.pointerId) return;
      const p = point(e);
      if (!field) {
        Object.assign(draft.style, {left: `${Math.min(p.x,start.x)*100}%`, top: `${Math.min(p.y,start.y)*100}%`, width: `${Math.abs(p.x-start.x)*100}%`, height: `${Math.abs(p.y-start.y)*100}%`});
        layer.append(draft);
      }
      if (field) { field.box = resizing ? resizeBox(original, resizing, p.x - start.x, p.y - start.y) : clampBox({ ...original, x: original.x + p.x - start.x, y: original.y + p.y - start.y }); this.updateRect(field); this.drawFields(); this.editor(); }
    };
    const finish = e => {
      if (e.pointerId !== event.pointerId) return;
      layer.removeEventListener('pointermove', move); layer.removeEventListener('pointerup', finish); layer.removeEventListener('pointercancel', cancel); layer.removeEventListener('lostpointercapture', cancel);
      this.fieldGesture = false; draft.remove();
      if (layer.hasPointerCapture(event.pointerId)) layer.releasePointerCapture(event.pointerId);
      if (!field) {
        const p = point(e), w = Math.abs(p.x - start.x), h = Math.abs(p.y - start.y);
        if (hadSelection && w <= .015 && h <= .01) { this.selectedId = ''; this.drawFields(); return; }
        this.addField(w > .015 && h > .01 ? { x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), width: w, height: h }
          : { x: start.x, y: start.y, width: ['checkbox', 'initials'].includes(this.lastType) ? .07 : .27, height: .045 });
      } else {
        this.commit();
        const end = point(e);
        if (!resizing && wasSelected && Math.abs(end.x - start.x) + Math.abs(end.y - start.y) < .01) this.openPicker();
      }
    };
    const cancel = e => {
      if (e.pointerId !== event.pointerId) return;
      this.fieldGesture = false; draft.remove();
      if (field) { field.box = original; this.updateRect(field); }
      layer.removeEventListener('pointermove', move); layer.removeEventListener('pointerup', finish); layer.removeEventListener('pointercancel', cancel); layer.removeEventListener('lostpointercapture', cancel);
      if (layer.hasPointerCapture(event.pointerId)) layer.releasePointerCapture(event.pointerId);
      this.drawFields(); this.editor();
    };
    layer.addEventListener('pointermove', move); layer.addEventListener('pointerup', finish); layer.addEventListener('pointercancel', cancel); layer.addEventListener('lostpointercapture', cancel);
  }

  /** Open the field picker; color is a visual key, not an assignment identifier. */
  openPicker() {
    this.el.pickerSigner.replaceChildren(new Option(this.t('chooseSigner'), ''));
    for (const signer of this.signers) this.el.pickerSigner.add(new Option(`${signer.name} (${signer.email})`, signer.id));
    this.el.pickerSigner.value = this.selected()?.signerId || '';
    this.el.pickerType.replaceChildren();
    for (const type of Object.keys(FIELD_TYPES)) this.el.pickerType.add(new Option(this.t(type), type));
    this.el.pickerType.value = this.selected()?.type || 'signature';
    this.editor();
    if (!this.el.picker.open) { this.el.advanced.open = false; this.el.picker.showModal(); }
    this.el.pickerType.focus();
  }

  /** Add/edit contacts without changing their stable assignment IDs. */
  openSigner(id = '') {
    this.editingSignerId = id;
    const signer = this.signers.find(s => s.id === id);
    this.el.signerName.value = signer?.name || ''; this.el.signerEmail.value = signer?.email || '';
    this.el.signerEmail.setCustomValidity('');
    this.el.signerTitle.textContent = this.t(signer ? 'editSigner' : 'addSigner');
    if (!this.el.signerDialog.open) this.el.signerDialog.showModal();
    this.el.signerName.focus();
  }

  saveSigner() {
    this.el.signerEmail.setCustomValidity('');
    const name = this.el.signerName.value.trim(), email = this.el.signerEmail.value.trim();
    if (!name) { this.el.signerName.value = ''; }
    if (!this.el.signerForm.checkValidity()) { this.status('signerInvalid'); return; }
    if (this.signers.some(s => s.id !== this.editingSignerId && s.email.toLowerCase() === email.toLowerCase())) {
      this.status('duplicateSigner'); return;
    }
    if (!this.editingSignerId && this.signers.length >= 100) { this.status('manySigners'); return; }
    const signer = this.signers.find(s => s.id === this.editingSignerId);
    const id = signer?.id || crypto.randomUUID();
    if (signer) Object.assign(signer, {name, email}); else this.signers.push({id, name, email});
    assignSignerColors(this.signers); this.lastSignerId = id; this.renderSigners();
    if (this.el.picker.open) {
      const selected = this.el.pickerType.value;
      this.openPicker(); this.el.pickerType.value = selected; this.el.pickerSigner.value = id; this.el.choices.hidden = selected !== 'dropdown';
    }
    this.el.signerDialog.close(); this.status(this.pdf ? 'ready' : 'waiting'); this.commit();
  }

  renderSigners() {
    this.el.signerList.replaceChildren();
    if (!this.signers.length) { this.el.signerList.textContent = this.t('emptySigners'); return; }
    for (const [index, signer] of this.signers.entries()) {
      const row = document.createElement('div'); row.className = 'signer-row'; row.dataset.signerId = signer.id;
      const order = document.createElement('span'); order.className = 'signer-order'; order.textContent = String(index + 1);
      order.setAttribute('aria-label', `${this.t('signingOrder')}: ${index + 1}`);
      const info = document.createElement('span'); info.className = 'signer-info';
      const dot = document.createElement('span'); dot.className = 'color-key'; dot.style.background = signerColor(signer); dot.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span'); text.textContent = `${signer.name} (${signer.email})`;
      info.append(dot, text);
      const edit = document.createElement('button'); edit.type = 'button'; this.setIcon(edit, 'edit', `${this.t('editSigner')}: ${signer.name}`);
      edit.addEventListener('click', () => this.openSigner(signer.id));
      const remove = document.createElement('button'); remove.type = 'button'; this.setIcon(remove, 'trash', `${this.t('deleteSigner')}: ${signer.name}`);
      remove.addEventListener('click', () => {
        this.signers = this.signers.filter(s => s.id !== signer.id);
        if (this.lastSignerId === signer.id) this.lastSignerId = '';
        for (const field of this.fields) if (field.signerId === signer.id) field.signerId = '';
        this.renderSigners(); this.editor(); this.commit();
      });
      const handle = document.createElement('button'); handle.type = 'button';
      this.setIcon(handle, 'grip', `${this.t('reorderSigner')}: ${signer.name}`); handle.classList.add('signer-drag');
      handle.addEventListener('pointerdown', event => this.dragSigner(event, signer.id, row, handle));
      handle.addEventListener('keydown', event => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const from = this.signers.findIndex(s => s.id === signer.id);
        const to = from + (event.key === 'ArrowUp' ? -1 : 1);
        if (to < 0 || to >= this.signers.length) return;
        const ids = this.signers.map(s => s.id); ids.splice(to, 0, ids.splice(from, 1)[0]);
        this.reorderSigners(ids, signer.id);
      });
      row.append(order, info, edit, remove, handle); this.el.signerList.append(row);
    }
  }

  /** Persist the displayed signing sequence without changing IDs, colors or ownership. */
  reorderSigners(ids, focusId) {
    if (ids.length !== this.signers.length || new Set(ids).size !== ids.length ||
      ids.some(id => !this.signers.some(s => s.id === id))) return;
    const changed = ids.some((id, i) => id !== this.signers[i].id);
    const byId = new Map(this.signers.map(s => [s.id, s]));
    this.signers = ids.map(id => byId.get(id));
    this.renderSigners();
    [...this.el.signerList.children].find(row => row.dataset.signerId === focusId)?.querySelector('.signer-drag')?.focus({preventScroll: true});
    if (changed) { this.commit(); this.status('signingOrderChanged'); }
  }

  /** Handle-only pointer dragging works with mouse, pen and touch; cancellation restores order. */
  dragSigner(event, signerId, row, handle) {
    if (!event.isPrimary || event.button !== 0 || this.signerDrag || this.signers.length < 2) return;
    event.preventDefault(); handle.focus({preventScroll: true});
    const list = this.el.signerList;
    const pointerId = event.pointerId;
    this.signerDrag = true; row.classList.add('is-dragging');
    handle.setPointerCapture(pointerId);
    const move = e => {
      if (e.pointerId !== pointerId) return;
      // Keep the captured handle alive while moving only the list's DOM rows.
      const others = [...list.children].filter(item => item !== row);
      const next = others.find(item => e.clientY < item.getBoundingClientRect().top + item.getBoundingClientRect().height / 2);
      if (row.nextElementSibling !== (next || null)) {
        list.insertBefore(row, next || null);
        handle.setPointerCapture(pointerId);
      }
    };
    const finish = e => {
      if (e.pointerId !== pointerId) return;
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', finish);
      handle.removeEventListener('pointercancel', finish);
      handle.removeEventListener('lostpointercapture', finish);
      this.signerDrag = false; row.classList.remove('is-dragging');
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      const ids = e.type === 'pointerup' ? [...list.children].map(item => item.dataset.signerId) : this.signers.map(s => s.id);
      this.reorderSigners(ids, signerId);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
  }

  /** Render compact markers. Actual bounds remain in box and pdfRect. */
  drawFields() {
    this.el.layer.replaceChildren();
    for (const field of this.fields.filter(f => f.pageIndex === this.pageIndex)) {
      if (field.id === this.selectedId) this.drawFieldBoundary(field);
      const button = document.createElement('button'); button.type = 'button'; button.dataset.fieldId = field.id;
      const signer = this.signers.find(s => s.id === field.signerId);
      const summary = `${this.t(field.type)} · ${field.label} · ${signer?.name || this.t('unassigned')} · ${this.t('page')} ${field.pageIndex + 1} · ${this.t('x')} ${(field.box.x * 100).toFixed(1)}, ${this.t('y')} ${(field.box.y * 100).toFixed(1)} · ${this.t('width')} ${(field.box.width * 100).toFixed(1)}, ${this.t('height')} ${(field.box.height * 100).toFixed(1)}`;
      button.textContent = TYPE_MARKS[field.type] || '•'; button.title = `${summary} · ${this.t('selectField')}`; button.setAttribute('aria-label', summary);
      button.className = `field-dot${field.id === this.selectedId ? ' selected' : ''}${!signer ? ' missing' : ''}`;
      Object.assign(button.style, {left: `${field.box.x * 100}%`, top: `${field.box.y * 100}%`, background: signer ? signerColor(signer) : '#6b7280'});
      button.addEventListener('click', event => {
        // Pointer gestures are handled on the layer; keyboard activation has detail 0.
        if (event.detail) return;
        const wasSelected = this.selectedId === field.id;
        this.selectedId = field.id; this.editor(); this.drawFields();
        if (wasSelected) this.openPicker();
        else this.el.layer.querySelector(`[data-field-id="${CSS.escape(field.id)}"].field-dot`)?.focus({preventScroll: true});
      });
      this.el.layer.append(button);
    }
  }

  /** Show only the selected rectangle; leave the top-left dot free for moving it. */
  drawFieldBoundary(field) {
    const boundary = document.createElement('div'); boundary.className = 'field-boundary';
    const signer = this.signers.find(s => s.id === field.signerId);
    Object.assign(boundary.style, {left: `${field.box.x * 100}%`, top: `${field.box.y * 100}%`,
      width: `${field.box.width * 100}%`, height: `${field.box.height * 100}%`, color: signerColor(signer)});
    for (const [corner, label] of [['ne', 'resizeTopRight'], ['se', 'resizeBottomRight'], ['sw', 'resizeBottomLeft']]) {
      const handle = document.createElement('button'); handle.type = 'button';
      handle.className = `field-resize ${corner}`; handle.dataset.fieldId = field.id; handle.dataset.resize = corner;
      const name = `${this.t('resizeField')}: ${field.label} · ${this.t(label)} · ${this.t('resizeKeys')}`;
      handle.title = name; handle.setAttribute('aria-label', name);
      handle.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        const step = event.shiftKey ? .02 : .005;
        field.box = resizeBox(field.box, corner, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0,
          event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
        this.updateRect(field); this.editor(); this.commit();
        this.el.layer.querySelector(`[data-resize="${corner}"]`)?.focus({preventScroll: true});
      });
      boundary.append(handle);
    }
    this.el.layer.append(boundary);
  }

  /** Populate the selected-field controls inside the PDF popup. */
  editor() {
    const field = this.selected();
    if (!field) return;
    this.el.label.value = field.label; this.el.required.checked = field.required;
    this.el.options.value = field.options.join('\n'); this.el.choices.hidden = (this.el.picker.open ? this.el.pickerType.value : field.type) !== 'dropdown';
    for (const key of ['x', 'y', 'width', 'height']) this.el[key].value = (field.box[key] * 100).toFixed(2);
  }

  /** Plain document titles are shared with the signing service. */
  validAgreementName() { return typeof this.document?.title === 'string' && /^[^<>\x00-\x1f\x7f]{1,200}$/u.test(this.document.title); }

  /** @returns {boolean} */
  valid() {
    return Boolean(this.validSources && this.localUpload && this.sourceKey === this.localUpload.key && this.pdf && this.document && this.validAgreementName() && this.fields.length && this.fields.every(f =>
      f.label.trim() && this.signers.some(s => s.id === f.signerId) && (f.type !== 'dropdown' || f.options.length > 0)));
  }

  /** @returns {object} Stable, language-independent contract for the future signing service. */
  getData() {
    return { schemaVersion: SCHEMA_VERSION, document: this.document, sourceFields: {
      upload: this.settings.uploadField || null, signers: null
    }, signerSource: 'widget', signingOrder: 'sequential', signers: this.signers.map(s => ({...s, color: signerColor(s)})),
      // Long decimal digit sequences can be mistaken for card numbers during submission storage.
      // Keep internal geometry at full precision; six normalized decimals are ample for placement.
      fields: this.fields.map(field => ({...field, box: Object.fromEntries(
        ['x', 'y', 'width', 'height'].map(key => [key, Number(field.box[key].toFixed(6))])
      )})) };
  }

  /** Publish after every completed edit; PDF bytes and credentials never enter the answer. */
  publish() { this.renderMapping(); this.sdk.sendData?.({ value: JSON.stringify(this.getData()) }); }
  /** Update the view and answer together. */
  commit() { this.editRevision = (this.editRevision || 0) + 1; if (this.saveFeedback === 'saved') { clearTimeout(this.saveFeedbackTimer); this.saveFeedback = ''; } if (this.mode === 'saved' || (this.valid() && this.mode === 'invalid')) this.status('ready'); this.drawFields(); this.publish(); this.resize(); }

  /** Recheck the selected document before returning a validated mapping. */
  async submit() {
    // Wait for pending PDF loads before final validation.
    while (this.busy && !this.destroyed) await new Promise(resolve => setTimeout(resolve, 30));
    await this.refresh(true);
    const valid = this.valid();
    if (!valid) this.status(this.document && !this.validAgreementName() ? 'agreementNameInvalid' : 'invalid');
    this.sdk.sendSubmit({ valid, value: JSON.stringify(this.getData()) });
  }

  /** Clear mappings on host reset/removal. Existing PDF is destroyed and must be read again. */
  clear() {
    if (this.expanded) {
      if (document.fullscreenElement === this.el.viewerShell) void document.exitFullscreen();
      this.setExpanded(false);
    }
    this.editRevision = (this.editRevision || 0) + 1; clearTimeout(this.saveFeedbackTimer); this.saveFeedback = '';
    this.refreshPending = false; this.localUpload = null; this.el.agreement.value = ''; this.el.clearPdf.disabled = true;
    this.fieldGesture = false; this.loadVersion++; this.renderVersion++; this.renderTask?.cancel();
    if (this.pdf) void this.pdf.destroy();
    this.pdf = null; this.page = null; this.viewport = null; this.document = null; this.sourceKey = '';
    this.annotations = []; this.el.picker.close(); this.el.signerDialog.close(); this.fields = []; this.saved = null; this.selectedId = ''; this.validSources = false;
    this.el.canvas.replaceChildren(); this.el.layer.replaceChildren(); this.el.filename.textContent = '';
    this.el.agreementName.value = ''; this.el.agreementName.placeholder = '';
    this.el.paper.style.width = ''; this.el.paper.style.height = '';
    this.el.page.textContent = ''; this.el.previous.disabled = true; this.el.next.disabled = true;
    this.editor(); this.publish();
  }

  /** Release PDF workers and observers when the iframe unloads. */
  destroy() {
    this.destroyed = true; clearTimeout(this.saveFeedbackTimer); this.resizeObserver?.disconnect();
    document.removeEventListener('fullscreenchange', this.fullscreenHandler);
    document.removeEventListener('keydown', this.escapeHandler); this.clear();
  }
}
// ── Widget entry point ───────────────────────────────────────────────────────
/** Connect the mapper to Jotform's publicly distributed widget SDK. No SDK implementation is copied here. */
function startWidget() {
  const sdk = window.JFCustomWidget;
  if (!sdk) {
    document.getElementById('status').textContent = 'The widget connection did not load. Open this page through its Jotform form.';
    return;
  }
  let mapper;
  sdk.subscribe('ready', data => {
    if (mapper) return;
    mapper = new PDFSignatureMapper(sdk, data || {});
    void mapper.init().catch(error => {
      console.error('PDF mapper initialization failed', error);
      const status = document.getElementById('status');
      status.textContent = 'The PDF mapper could not start. Check that all widget files are from the same release, then reload the form.';
      status.classList.add('error');
    });
  });
  window.addEventListener('pagehide', () => mapper?.destroy(), { once: true });
}
startWidget();
