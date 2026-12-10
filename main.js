/**
 * PDF Signature Mapper — plain browser JavaScript, documented with JSDoc.
 * Maintains PDF placements and signer assignments; does not create or send signing requests.
 * Dependencies: public Mozilla PDF.js and the widget-side sdk-sources.js adapter.
 */
import * as pdfjs from './pdf.mjs';
import { createSourceClient } from './sdk-sources.js?v=20261210-local5';

// ── Mapping data and validation ──────────────────────────────────────────────
/** @typedef {{id:string, name:string, email:string}} Signer */
/** @typedef {{x:number,y:number,width:number,height:number}} Box Top-left, normalized to page size. */
/** @typedef {{id:string,type:string,label:string,signerId:string,required:boolean,pageIndex:number,box:Box,pdfRect:number[],options:string[]}} Placement */

/** Canonical field types. Compound Sign types are converted by the future backend adapter. */
export const FIELD_TYPES = Object.freeze({
  signature: 'Signature', date: 'Date', text: 'Text', textarea: 'Long text',
  checkbox: 'Checkbox', dropdown: 'Dropdown', name: 'Full name', email: 'Email', number: 'Number'
});
/** Stable schema version for downstream services; this is not a Sign API request body. */
export const SCHEMA_VERSION = 1;

/** Read a configurable-list answer without evaluating HTML or executable input.
 * @param {unknown} raw JSON string, row array, or {value: row array/JSON}.
 * @param {{nameColumn:string,emailColumn:string}} columns Exact column names, matched case-insensitively.
 * @returns {Signer[]} Empty rows are ignored; incomplete rows are rejected.
 */
export function parseSigners(raw, columns) {
  let value = raw;
  for (let n = 0; n < 3; n++) {
    if (typeof value === 'string') {
      if (!value.trim()) return [];
      value = JSON.parse(value);
    } else if (value && !Array.isArray(value) && typeof value === 'object' && 'value' in value) value = value.value;
    else break;
  }
  if (!Array.isArray(value) || value.length > 100) throw new Error('Invalid signer list.');
  const seen = new Set();
  return value.flatMap(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid signer list.');
    const read = key => {
      const match = Object.keys(row).find(k => k.trim().toLowerCase() === key.trim().toLowerCase());
      const cell = match === undefined ? '' : row[match];
      return typeof cell === 'string' ? cell.trim() : '';
    };
    const name = read(columns.nameColumn), email = read(columns.emailColumn);
    if (!name && !email) return [];
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Complete each signer name and email.');
    const id = `email:${email.toLowerCase()}`;
    if (seen.has(id)) throw new Error('Use a different email for each signer.');
    seen.add(id);
    return [{ id, name: name.slice(0, 200), email: email.slice(0, 254) }];
  });
}

/** Clamp a normalized box within the page. @param {Box} box @returns {Box} */
export function clampBox(box) {
  const width = Math.min(1, Math.max(.015, box.width));
  const height = Math.min(1, Math.max(.01, box.height));
  return { x: Math.min(1 - width, Math.max(0, box.x)), y: Math.min(1 - height, Math.max(0, box.y)), width, height };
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

// ── Interface strings ───────────────────────────────────────────────────────
/** All widget-authored UI copy. User input/file names are never sent for translation. */
export const STRINGS = Object.freeze({
  title: 'Prepare signing fields', intro: 'Open the PDF mapper, select each field, and assign a signer. Save when finished.',
  refresh: 'Open / close PDF mapper', save: 'Save mapping', assign: 'Assign field to signer', close: 'Close', saved: 'Mapping saved. Open the mapper to make changes.', waiting: 'Select an agreement PDF here and complete the signer list to begin.',
  loading: 'Opening agreement…', ready: 'Agreement ready. Place the fields each signer needs to complete.',
  error: 'Could not read the agreement or signer list. Check the configured question IDs and SDK source values.',
  sourceFieldsMissing: 'Set signersField to the signer question ID, for example 3.',
  sdkSourceUnavailable: 'This host SDK does not provide the required field-value listener.',
  sdkSourceTimeout: 'The form SDK did not return the signer list. Reopen the mapper to retry.',
  sdkSourceUnsupported: 'The SDK has not provided the signer list. Update the signer list after this widget loads, then reopen the mapper.',
  selectPdf: 'Select agreement PDF', clearPdf: 'Remove selected PDF',
  localHelp: "Select the same PDF you upload in the form's separate upload field. This selection is used for mapping only.",
  pdfSize: 'Choose one PDF no larger than 25 MiB.',
  signerInvalid: 'The signer list is not valid JSON rows with Name and Email columns. Check nameColumn and emailColumn, and complete each signer name and email.',
  pdfError: 'Could not open the selected PDF. Choose a valid PDF that is not password protected.',
  changed: 'The PDF changed. Previous placements were cleared.', signersChanged: 'Signer details changed. Check the assignments; fields belonging to removed or changed emails need reassignment.',
  signer: 'Signer', chooseSigner: 'Choose a signer', type: 'Field type', previous: 'Previous page', next: 'Next page',
  page: 'Page', of: 'of', zoom: 'Zoom', pdfPages: 'PDF pages', fieldPlacements: 'PDF field placements', add: 'Add field at center', fields: 'Placed fields', empty: 'No fields placed yet.',
  label: 'Field label', required: 'Required', options: 'Dropdown choices (one per line)', remove: 'Delete selected field',
  x: 'Left (%)', y: 'Top (%)', width: 'Width (%)', height: 'Height (%)', selected: 'Selected field',
  hint: 'Select a placed field to edit it. Drag it to move it, or use the position and size controls.',
  unassigned: 'Unassigned', invalid: 'Add at least one field and assign every field to a current signer. Complete dropdown choices and field labels.',
  savedError: 'Saved placements could not be restored. Reload the agreement and place the fields again.',
  sourceMissing: 'Select the agreement PDF again before submitting.', manyFields: 'The placement limit is 500 fields.',
  signature: 'Signature', date: 'Date', text: 'Text', textarea: 'Long text', checkbox: 'Checkbox', dropdown: 'Dropdown', name: 'Full name', email: 'Email', number: 'Number'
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
    this.settings.nameColumn ||= 'Name'; this.settings.emailColumn ||= 'Email';
    this.source = createSourceClient(sdk, this.settings, () => { if (this.started) void this.refresh(); });
    this.fields = []; this.signers = []; this.pdf = null; this.page = null; this.viewport = null;
    this.pageIndex = 0; this.selectedId = ''; this.sourceKey = ''; this.document = null;
    this.translation = null; this.validSources = false; this.busy = false; this.destroyed = false;
    this.renderVersion = 0; this.loadVersion = 0; this.saved = null; this.localUpload = null; this.mode = 'waiting'; this.signerError = false;
    this.el = Object.fromEntries([...document.querySelectorAll('[id]')].map(el => [el.id, el]));
    try {
      const saved = typeof ready.value === 'string' && ready.value.trim() ? JSON.parse(ready.value) : null;
      if (saved) {
        if (saved.schemaVersion !== SCHEMA_VERSION || !saved.document || !/^[a-f0-9]{64}$/.test(saved.document.sha256)
          || !Number.isInteger(saved.document.pageCount) || saved.document.pageCount < 1) throw new Error('schema');
        saved.fields = validatePlacements(saved.fields, saved.document.pageCount);
        this.saved = saved;
      }
    } catch { this.mode = 'savedError'; }
  }

  /** Start lifecycle listeners, translation support, resizing and source synchronization. */
  async init() {
    this.bind(); this.translate();
    try { this.source.start(); } catch (error) { this.status(Object.hasOwn(STRINGS, error.code) ? error.code : 'error'); }
    this.sdk.subscribe('translatable', () => this.sdk.sendTranslatables?.(Object.values(STRINGS)));
    this.sdk.subscribe('translate', data => { this.translation = data; this.translate(); });
    this.sdk.subscribe('submit', () => { void this.submit(); });
    this.sdk.subscribe('clear', () => { this.source.reset(); this.clear(); this.started = false; this.el.workspace.hidden = true; this.status('waiting'); this.resize(); });
    this.resizeObserver = new ResizeObserver(() => {
      this.resize();
      const width = this.el.viewer.clientWidth;
      if (width !== this.viewerWidth) { this.viewerWidth = width; void this.renderPage(); }
    });
    this.resizeObserver.observe(this.el.root);
    this.timer = setInterval(() => { if (this.started) void this.refresh(); }, 1500);
    this.sdk.sendTranslate?.();
    this.resize();
  }

  /** Resolve current language safely. @param {string} key @returns {string} */
  t(key) {
    const text = STRINGS[key] || key;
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
    this.fillTypes(); this.fillSigners(); this.status(this.mode); this.drawFields(); this.renderList(); this.resize();
  }

  /** @param {string} key */
  status(key) {
    this.mode = key;
    this.el.status.textContent = this.t(key);
    this.el.status.classList.toggle('error', ['error', 'pdfError', 'savedError', 'invalid', 'sourceMissing', 'sourceFieldsMissing', 'sdkSourceUnavailable', 'sdkSourceTimeout', 'sdkSourceUnsupported', 'pdfSize', 'signerInvalid'].includes(key));
  }

  /** Keep the parent iframe tall enough as pages, errors or translations change. */
  resize() {
    const height = Math.ceil(this.el.root.getBoundingClientRect().height) + 8;
    if (height === this.lastHeight) return;
    this.lastHeight = height;
    this.sdk.requestFrameResize?.({ height });
  }

  /** Register controls once; zoom/page changes never change saved coordinates. */
  bind() {
    this.el.agreement.addEventListener('change', () => {
      const file = this.el.agreement.files?.[0];
      // Cancelling a native file dialog does not discard the current mapping.
      if (!file) return;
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
    this.el.refresh.addEventListener('click', async () => {
      if (this.busy) return;
      this.started = true;
      this.el.workspace.hidden = !this.el.workspace.hidden;
      this.resize();
      if (!this.el.workspace.hidden) { await this.refresh(true); await this.renderPage(); }
    });
    this.el.save.addEventListener('click', async () => {
      while (this.busy && !this.destroyed) await new Promise(resolve => setTimeout(resolve, 30));
      if (this.destroyed) return;
      await this.refresh(true);
      if (this.busy) return;
      if (!this.valid()) { this.status('invalid'); return; }
      this.publish(); this.el.workspace.hidden = true; this.status('saved'); this.resize();
    });
    this.el.closePicker.addEventListener('click', () => this.el.picker.close());
    this.el.pickerSigner.addEventListener('change', () => {
      const field = this.selected();
      if (!field || !this.signers.some(s => s.id === this.el.pickerSigner.value)) return;
      field.signerId = this.el.pickerSigner.value;
      this.editor(); this.commit(); this.el.picker.close();
    });
    this.el.previous.addEventListener('click', () => { this.pageIndex--; void this.renderPage(); });
    this.el.next.addEventListener('click', () => { this.pageIndex++; void this.renderPage(); });
    this.el.zoom.addEventListener('change', () => { void this.renderPage(); });
    this.el.add.addEventListener('click', () => { this.addField({ x: .3, y: .3, width: .28, height: .055 }); });
    this.el.type.addEventListener('change', () => {
      const field = this.selected();
      if (field) { field.type = this.el.type.value; this.commit(); this.editor(); }
    });
    this.el.signer.addEventListener('change', () => {
      const field = this.selected();
      if (field) { field.signerId = this.el.signer.value; this.commit(); }
    });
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
    this.el.remove.addEventListener('click', () => {
      this.fields = this.fields.filter(f => f.id !== this.selectedId); this.selectedId = ''; this.editor(); this.commit();
    });
    this.el.layer.addEventListener('pointerdown', event => this.pointerStart(event));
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
      // Render the local PDF even when the signer SDK has not returned a value.
      if (upload.key !== this.sourceKey || (force && !this.pdf)) await this.open(upload);
      if (!this.pdf || upload.key !== this.localUpload?.key) return;
      const snapshot = await this.source.read('', force);
      if (this.destroyed || this.localUpload?.key !== upload.key) return;
      this.validSources = false;
      try {
        const next = parseSigners(snapshot.signers, this.settings);
        if (JSON.stringify(next) !== JSON.stringify(this.signers)) {
          if (this.fields.length) this.status('signersChanged');
          this.signers = next; this.fillSigners(); this.drawFields(); this.renderList();
        }
        this.signerError = false;
      } catch { this.signers = []; this.signerError = true; this.fillSigners(); this.status('signerInvalid'); }
      this.validSources = Boolean(this.pdf && this.sourceKey === this.localUpload?.key && this.signers.length && !this.signerError);
      if (this.signerError) this.status('signerInvalid');
      else if (!this.signers.length && this.pdf) this.status('waiting');
      else if (this.validSources && ['error', 'invalid', 'sourceMissing', 'waiting', 'sdkSourceUnsupported', 'sdkSourceTimeout', 'signerInvalid'].includes(this.mode)) this.status('ready');
      this.publish();
    } catch (error) {
      this.validSources = false;
      if (this.localUpload && !this.destroyed) { this.status(Object.hasOwn(STRINGS, error.code) ? error.code : 'error'); this.publish(); }
    }
    finally {
      this.busy = false;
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
    this.el.previous.disabled = true; this.el.next.disabled = true; this.el.add.disabled = true;
    this.el.page.textContent = ''; this.el.filename.textContent = upload.name;
    this.renderList();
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
    this.el.add.disabled = true;
    try {
      this.pageIndex = Math.max(0, Math.min(this.pdf.numPages - 1, this.pageIndex));
      const page = await this.pdf.getPage(this.pageIndex + 1);
      if (version !== this.renderVersion) return;
      const base = page.getViewport({ scale: 1 });
      const available = Math.max(200, this.el.viewer.clientWidth - 24);
      const scale = available / base.width * Number(this.el.zoom.value || 1);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.ceil(viewport.width * ratio); canvas.height = Math.ceil(viewport.height * ratio);
      canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`;
      const renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
      this.renderTask = renderTask; await renderTask.promise;
      if (version !== this.renderVersion) return;
      this.page = page; this.viewport = viewport;
      this.annotations = (await page.getAnnotations()).filter(a => a.subtype === 'Widget' && a.rect && !a.hidden);
      if (version !== this.renderVersion) return;
      this.el.paper.style.width = `${viewport.width}px`; this.el.paper.style.height = `${viewport.height}px`;
      this.el.canvas.replaceChildren(canvas);
      this.el.page.textContent = `${this.t('page')} ${this.pageIndex + 1} ${this.t('of')} ${this.pdf.numPages}`;
      this.el.previous.disabled = this.pageIndex === 0; this.el.next.disabled = this.pageIndex === this.pdf.numPages - 1;
      this.el.add.disabled = false; this.el.layer.style.pointerEvents = '';
      this.drawFields(); this.resize();
    } catch (error) { if (error.name !== 'RenderingCancelledException' && version === this.renderVersion) this.status('pdfError'); }
  }

  /** @returns {Placement|undefined} */
  selected() { return this.fields.find(f => f.id === this.selectedId); }

  /** @param {Box} box */
  addField(box) {
    if (!this.viewport || !this.pdf) return;
    if (this.fields.length >= 500) { this.status('manyFields'); return; }
    const type = this.el.type.value || 'signature';
    const field = { id: crypto.randomUUID(), type, label: FIELD_TYPES[type], signerId: this.el.signer.value,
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
    if (event.button !== 0 || !this.viewport || !this.pdf) return;
    event.preventDefault();
    const layer = this.el.layer, bounds = layer.getBoundingClientRect();
    const point = e => ({ x: Math.max(0, Math.min(1, (e.clientX - bounds.left) / bounds.width)), y: Math.max(0, Math.min(1, (e.clientY - bounds.top) / bounds.height)) });
    const start = point(event), target = event.target.closest('[data-field-id]');
    const field = target ? this.fields.find(f => f.id === target.dataset.fieldId) : null;
    if (field) { this.selectedId = field.id; this.editor(); this.drawFields(); }
    const original = field ? { ...field.box } : null;
    layer.setPointerCapture(event.pointerId);
    const move = e => {
      if (e.pointerId !== event.pointerId) return;
      const p = point(e);
      if (field) { field.box = clampBox({ ...original, x: original.x + p.x - start.x, y: original.y + p.y - start.y }); this.updateRect(field); this.drawFields(); this.editor(); }
    };
    const finish = e => {
      if (e.pointerId !== event.pointerId) return;
      layer.removeEventListener('pointermove', move); layer.removeEventListener('pointerup', finish); layer.removeEventListener('pointercancel', cancel);
      if (layer.hasPointerCapture(event.pointerId)) layer.releasePointerCapture(event.pointerId);
      if (!field) {
        const p = point(e), w = Math.abs(p.x - start.x), h = Math.abs(p.y - start.y);
        this.addField(w > .015 && h > .01 ? { x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), width: w, height: h }
          : { x: start.x, y: start.y, width: this.el.type.value === 'checkbox' ? .035 : .27, height: .045 });
      } else {
        this.commit();
        const end = point(e);
        if (Math.abs(end.x - start.x) + Math.abs(end.y - start.y) < .01) this.openPicker();
      }
    };
    const cancel = e => {
      if (field) { field.box = original; this.updateRect(field); }
      layer.removeEventListener('pointermove', move); layer.removeEventListener('pointerup', finish); layer.removeEventListener('pointercancel', cancel);
      this.drawFields(); this.editor();
    };
    layer.addEventListener('pointermove', move); layer.addEventListener('pointerup', finish); layer.addEventListener('pointercancel', cancel);
  }

  /** Show a small keyboard-accessible signer picker. Selection publishes immediately. */
  openPicker() {
    this.el.pickerSigner.replaceChildren(new Option(this.t('chooseSigner'), ''));
    for (const signer of this.signers) this.el.pickerSigner.add(new Option(`${signer.name} (${signer.email})`, signer.id));
    this.el.pickerSigner.value = this.selected()?.signerId || '';
    if (!this.el.picker.open) this.el.picker.showModal();
    this.el.pickerSigner.focus();
  }

  /** Rebuild selectable field overlays without interpreting labels as HTML. */
  drawFields() {
    this.el.layer.replaceChildren();
    // PDF form annotations are clickable targets; printed/scanned fields need manual boxes.
    for (const annotation of this.annotations || []) {
      if (!this.viewport) continue;
      const rect = this.viewport.convertToViewportRectangle(annotation.rect);
      const box = clampBox({ x: Math.min(rect[0], rect[2]) / this.viewport.width,
        y: Math.min(rect[1], rect[3]) / this.viewport.height,
        width: Math.abs(rect[2] - rect[0]) / this.viewport.width,
        height: Math.abs(rect[3] - rect[1]) / this.viewport.height });
      if (this.fields.some(f => f.pageIndex === this.pageIndex && Math.abs(f.box.x-box.x) < .005 && Math.abs(f.box.y-box.y) < .005)) continue;
      const button = document.createElement('button'); button.type = 'button'; button.className = 'placement missing';
      button.textContent = annotation.fieldName || this.t('unassigned');
      Object.assign(button.style, { left: `${box.x*100}%`, top: `${box.y*100}%`, width: `${box.width*100}%`, height: `${box.height*100}%` });
      button.addEventListener('pointerdown', event => event.stopPropagation());
      button.addEventListener('click', () => {
        this.selectedId = '';
        this.el.type.value = ({ Sig: 'signature', Tx: 'text', Btn: 'checkbox', Ch: 'dropdown' })[annotation.fieldType] || 'text';
        this.addField(box);
        const field = this.selected();
        if (field) { field.label = annotation.fieldName || field.label;
          field.options = (annotation.options || []).map(o => String(o.displayValue || o.exportValue || '')).filter(Boolean);
          this.editor(); this.commit(); }
      });
      this.el.layer.append(button);
    }
    for (const field of this.fields.filter(f => f.pageIndex === this.pageIndex)) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.fieldId = field.id;
      const signer = this.signers.find(s => s.id === field.signerId);
      button.textContent = `${field.label} · ${signer?.name || this.t('unassigned')}`;
      button.className = `placement${field.id === this.selectedId ? ' selected' : ''}${!signer ? ' missing' : ''}`;
      button.setAttribute('aria-label', button.textContent);
      Object.assign(button.style, { left: `${field.box.x * 100}%`, top: `${field.box.y * 100}%`, width: `${field.box.width * 100}%`, height: `${field.box.height * 100}%` });
      button.addEventListener('click', () => { this.selectedId = field.id; this.editor(); this.drawFields(); this.openPicker(); });
      this.el.layer.append(button);
    }
  }

  /** Populate type options while preserving the current tool/selection. */
  fillTypes() {
    const current = this.el.type.value || 'signature'; this.el.type.replaceChildren();
    for (const key of Object.keys(FIELD_TYPES)) this.el.type.add(new Option(this.t(key), key));
    this.el.type.value = current;
  }

  /** Keep roles linked to canonical signer IDs, never the visible translated text. */
  fillSigners() {
    const current = this.selected()?.signerId ?? this.el.signer.value;
    this.el.signer.replaceChildren(new Option(this.t('chooseSigner'), ''));
    for (const signer of this.signers) this.el.signer.add(new Option(`${signer.name} (${signer.email})`, signer.id));
    this.el.signer.value = this.signers.some(s => s.id === current) ? current : '';
  }

  /** Update the keyboard-accessible field inspector. */
  editor() {
    const field = this.selected(); this.el.inspector.hidden = !field;
    if (!field) return;
    this.el.type.value = field.type; this.fillSigners();
    this.el.label.value = field.label; this.el.required.checked = field.required;
    this.el.options.value = field.options.join('\n'); this.el.choices.hidden = field.type !== 'dropdown';
    for (const key of ['x', 'y', 'width', 'height']) this.el[key].value = (field.box[key] * 100).toFixed(2);
  }

  /** Render a keyboard-accessible list for fields on every page. */
  renderList() {
    this.el.fieldList.replaceChildren();
    if (!this.fields.length) { this.el.fieldList.textContent = this.t('empty'); return; }
    for (const field of this.fields) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'list-field';
      button.textContent = `${this.t('page')} ${field.pageIndex + 1} · ${field.label} · ${this.signers.find(s => s.id === field.signerId)?.name || this.t('unassigned')}`;
      button.addEventListener('click', () => { this.selectedId = field.id; this.pageIndex = field.pageIndex; this.editor(); void this.renderPage(); this.openPicker(); });
      this.el.fieldList.append(button);
    }
  }

  /** @returns {boolean} */
  valid() {
    return Boolean(this.validSources && this.localUpload && this.sourceKey === this.localUpload.key && this.pdf && this.document && this.fields.length && this.fields.every(f =>
      f.label.trim() && this.signers.some(s => s.id === f.signerId) && (f.type !== 'dropdown' || f.options.length > 0)));
  }

  /** @returns {object} Stable, language-independent contract for the future signing service. */
  getData() {
    return { schemaVersion: SCHEMA_VERSION, document: this.document, sourceFields: {
      upload: this.settings.uploadField || null, signers: this.settings.signersField,
      nameColumn: this.settings.nameColumn, emailColumn: this.settings.emailColumn
    }, signers: this.signers, fields: this.fields };
  }

  /** Publish after every completed edit; PDF bytes and credentials never enter the answer. */
  publish() { this.sdk.sendData?.({ value: JSON.stringify(this.getData()) }); }
  /** Update the view and answer together. */
  commit() { if (this.valid() && this.mode === 'invalid') this.status('ready'); this.drawFields(); this.renderList(); this.publish(); this.resize(); }

  /** Recheck current form answers before returning a validated widget answer. */
  async submit() {
    // Wait for an existing source read, then perform a fresh read before final submission.
    while (this.busy && !this.destroyed) await new Promise(resolve => setTimeout(resolve, 30));
    await this.refresh(true);
    const valid = this.valid();
    if (!valid) this.status('invalid');
    this.sdk.sendSubmit({ valid, value: JSON.stringify(this.getData()) });
  }

  /** Clear mappings on host reset/removal. Existing PDF is destroyed and must be read again. */
  clear() {
    this.refreshPending = false; this.localUpload = null; this.el.agreement.value = ''; this.el.clearPdf.disabled = true;
    this.loadVersion++; this.renderVersion++; this.renderTask?.cancel();
    if (this.pdf) void this.pdf.destroy();
    this.pdf = null; this.page = null; this.viewport = null; this.document = null; this.sourceKey = '';
    this.annotations = []; this.el.picker.close(); this.fields = []; this.saved = null; this.selectedId = ''; this.validSources = false;
    this.el.canvas.replaceChildren(); this.el.layer.replaceChildren(); this.el.filename.textContent = '';
    this.el.paper.style.width = ''; this.el.paper.style.height = '';
    this.el.page.textContent = ''; this.el.previous.disabled = true; this.el.next.disabled = true; this.el.add.disabled = true;
    this.editor(); this.renderList(); this.publish();
  }

  /** Release timers, PDF workers and message listeners when the iframe unloads. */
  destroy() {
    this.destroyed = true; clearInterval(this.timer); this.source.destroy(); this.resizeObserver?.disconnect(); this.clear();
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
