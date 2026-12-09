/**
 * Our own browser-only form adapter. No vendored or imported Jotform repository code.
 * Reads only explicitly configured source questions. Cross-origin messaging requires
 * an exact trusted origin, the exact iframe window, and a matching request identifier.
 */
/** Source access shared by the same-origin adapter and the optional parent-side bridge. */

/** Find exactly one form question by qid, input ID, unique input name, or exact visible label.
 * @param {Document} doc @param {string} selector @returns {Element}
 */
export function findQuestion(doc, selector) {
  const key = String(selector || '').trim();
  if (!key) throw new Error('Configure the upload and signer source fields.');
  const qid = key.replace(/^(?:input_|id_)/, '');
  const direct = /^\d+$/.test(qid) ? doc.getElementById(`id_${qid}`) : doc.getElementById(key);
  if (direct) return direct.closest('.form-line') || direct;
  const named = [...doc.querySelectorAll('input[name], textarea[name], select[name]')].filter(el => el.name === key);
  if (named.length === 1) return named[0].closest('.form-line') || named[0];
  const matches = [...doc.querySelectorAll('.form-line')].filter(el => {
    const label = el.querySelector('.form-label');
    if (!label) return false;
    const copy = label.cloneNode(true);
    copy.querySelectorAll('.form-required').forEach(node => node.remove());
    return copy.textContent.trim().replace(/\s+/g, ' ') === key;
  });
  if (matches.length !== 1) throw new Error('Source field missing or label is ambiguous. Use its question ID.');
  return matches[0];
}

/** Read only the explicitly configured questions; never return the entire form.
 * @param {Document} doc @param {{uploadField:string,signersField:string}} settings
 * @returns {{upload:object|null,signers:unknown}}
 */
export function readSources(doc, settings, selectedFiles = []) {
  const upload = findQuestion(doc, settings.uploadField);
  const signerQuestion = findQuestion(doc, settings.signersField);
  const signerInput = signerQuestion.matches('input,textarea') ? signerQuestion
    : signerQuestion.querySelector('input[type="hidden"][id^="input_"],textarea') || signerQuestion.querySelector('input[type="hidden"]');
  const files = [...upload.querySelectorAll('input[type="file"]')].flatMap(input => [...(input.files || [])]);
  // Jotform removes/recreates its file input after selection. Retain only files
  // whose upload row still exists, so deleting an upload also removes access.
  if (!files.length && selectedFiles.length) {
    const names = [...upload.querySelectorAll('[actual-filename]')].map(row => row.getAttribute('actual-filename'));
    files.push(...selectedFiles.filter(file => names.includes(file.filename || file.name)));
  }
  if (files.length > 1) throw new Error('Upload one agreement PDF at a time.');
  let source = null;
  if (files.length === 1) {
    const file = files[0];
    source = { name: file.name, size: file.size, key: `${file.name}:${file.size}:${file.lastModified}`, file };
  } else {
    // Existing uploads may be represented by JSON/plain URLs in hidden fields or download links.
    const candidates = [...upload.querySelectorAll('input[type="hidden"],a[href]')].flatMap(el => {
      const raw = el.matches('a') ? el.getAttribute('href') : el.value;
      if (!raw) return [];
      try {
        const value = JSON.parse(raw);
        const values = Array.isArray(value) ? value : [value];
        return values.map(v => typeof v === 'string' ? v : v?.url || '').filter(Boolean);
      } catch { return [raw]; }
    });
    const urls = [...new Set(candidates.flatMap(raw => {
      try {
        // An uploaded filename or filename#fileServer token is not a download URL.
        if (!/^(?:https?:\/\/|\/)/i.test(raw)) return [];
        const url = new URL(raw, doc.baseURI);
        return url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === doc.location.origin) ? [url.href] : [];
      } catch { return []; }
    }))];
    const pdfs = urls.filter(url => /\.pdf(?:[?#]|$)/i.test(url));
    if (pdfs.length > 1) throw new Error('Upload one agreement PDF at a time.');
    if (pdfs.length === 1) {
      const url = pdfs[0];
      source = { name: decodeURIComponent(new URL(url).pathname.split('/').pop()), key: url, url };
    }
  }
  if (!source && upload.querySelector('[actual-filename]')) throw sourceError('uploadUnavailable');
  if (!signerInput) throw sourceError('signerFieldMissing');
  return { upload: source, signers: signerInput.value || '' };
}

/** Stable diagnostic codes, never arbitrary host error text. */
const SOURCE_ERRORS = new Set(['bridgeMissing', 'sourceFieldsMissing', 'uploadUnavailable', 'signerFieldMissing', 'parentOriginMissing']);
function sourceError(code) { return Object.assign(new Error(code), { code }); }

/** Capture before the uploader's bubble handler replaces the selected input. */
function captureUpload(doc, settings) {
  let files = [];
  const capture = event => {
    const input = event.target;
    if (!input?.matches?.('input[type="file"]')) return;
    try { if (findQuestion(doc, settings.uploadField).contains(input)) files = [...input.files || []]; }
    catch { /* Missing fields are reported by readSources. */ }
  };
  const reset = () => { files = []; };
  doc.addEventListener('change', capture, true);
  doc.addEventListener('reset', reset, true);
  return { files: () => files, destroy() { files = []; doc.removeEventListener('change', capture, true); doc.removeEventListener('reset', reset, true); } };
}

/** Validate a configured browser origin. @param {string} value @returns {string} */
function httpOrigin(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.origin : '';
  } catch { return ''; }
}

/** Recognize only this adapter's request IDs; unrelated widget messages are ignored.
 * @param {unknown} value @returns {boolean}
 */
function validRequestId(value) { return typeof value === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(value); }

/** Read the two configured source questions from the widget.
 * Same-origin forms need no host-side installation. Cross-origin forms require
 * installPDFSignatureMapperBridge in the document that owns the form questions.
 * @param {object} sdk Public JFCustomWidget client.
 * @param {{uploadField:string,signersField:string,parentOrigin?:string}} settings
 * @returns {{read:(knownUploadKey?:string)=>Promise<object>,destroy:()=>void}}
 */
export function createSourceClient(sdk, settings) {
  let inferredOrigin = '';
  try { inferredOrigin = sdk.getParentOrigin?.() || document.referrer; } catch { /* Explicit settings can supply it. */ }
  const origin = httpOrigin(settings.parentOrigin || inferredOrigin || settings.ref);
  let localCapture;
  try { if (window.parent !== window && window.parent.document) localCapture = captureUpload(window.parent.document, settings); } catch { /* Cross-origin requires the installed bridge. */ }
  const pending = new Map();
  let closed = false;

  /** @param {MessageEvent} event */
  function receive(event) {
    if (closed || !origin || event.origin !== origin || event.source !== window.parent) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'pdf-mapper:sources' || !validRequestId(data.requestId)) return;
    const request = pending.get(data.requestId);
    if (!request) return;
    pending.delete(data.requestId);
    clearTimeout(request.timer);
    if (typeof data.error === 'string') request.reject(sourceError(SOURCE_ERRORS.has(data.error) ? data.error : 'sourceFieldsMissing'));
    else request.resolve({ upload: data.upload || null, signers: data.signers || '' });
  }
  window.addEventListener('message', receive);

  return {
    async read(knownUploadKey = '') {
      if (closed) throw new Error('Form connection is closed.');
      try {
        if (window.parent !== window && window.parent.document) return readSources(window.parent.document, settings, localCapture?.files());
      } catch (error) {
        if (error.name !== 'SecurityError') throw sourceError(SOURCE_ERRORS.has(error.code) ? error.code : 'sourceFieldsMissing');
      }
      if (!origin || window.parent === window) throw sourceError('parentOriginMissing');
      return new Promise((resolve, reject) => {
        const requestId = crypto.randomUUID();
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(sourceError('bridgeMissing'));
        }, 4000);
        pending.set(requestId, { resolve, reject, timer });
        window.parent.postMessage({ type: 'pdf-mapper:read', requestId, knownUploadKey }, origin);
      });
    },
    destroy() {
      closed = true; localCapture?.destroy();
      window.removeEventListener('message', receive);
      for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new Error('Form connection closed.')); }
      pending.clear();
    }
  };
}

/** Install this helper in the parent document containing the actual form fields.
 * Selectors are configured by the form owner, never supplied by the child widget.
 * Returns a cleanup callback. An outer website cannot use it to read a different-origin form iframe.
 * @param {{iframe:HTMLIFrameElement,uploadField:string,signersField:string}} config
 * @returns {()=>void}
 */
export function installPDFSignatureMapperBridge(config) {
  if (!config.iframe || config.iframe.tagName !== 'IFRAME') throw new Error('Select the mapper iframe.');
  const origin = httpOrigin(new URL(config.iframe.src, document.baseURI).href);
  if (!origin) throw new Error('Use an HTTP(S) widget URL.');
  // Copy only approved settings. The child cannot override them or request arbitrary fields.
  const sources = { uploadField: String(config.uploadField || ''), signersField: String(config.signersField || '') };

  const capture = captureUpload(document, sources);

  /** @param {MessageEvent} event */
  function receive(event) {
    if (event.origin !== origin || event.source !== config.iframe.contentWindow) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'pdf-mapper:read' || !validRequestId(data.requestId)
      || typeof data.knownUploadKey !== 'string' || data.knownUploadKey.length > 8192) return;
    let result;
    try {
      result = readSources(document, sources, capture.files());
      // Avoid cloning an unchanged File on every refresh; the widget requests it again on retry.
      if (result.upload?.key === data.knownUploadKey) delete result.upload.file;
    } catch (error) { result = { error: SOURCE_ERRORS.has(error.code) ? error.code : 'sourceFieldsMissing' }; }
    config.iframe.contentWindow?.postMessage({ type: 'pdf-mapper:sources', requestId: data.requestId, ...result }, origin);
  }
  window.addEventListener('message', receive);
  return () => { capture.destroy(); window.removeEventListener('message', receive); };
}

