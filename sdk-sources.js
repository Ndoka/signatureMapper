/** Widget-side source adapter. Uses only public JFCustomWidget methods. */
function sourceError(code) { return Object.assign(new Error(code), { code }); }

/** Require QIDs (or input_ / id_ QIDs); labels cannot identify listener targets. */
function questionId(value) {
  const id = String(value || '').trim().replace(/^(?:input_|id_)/, '');
  if (!/^\d+$/.test(id)) throw sourceError('sourceFieldsMissing');
  return id;
}

/** Subscribe once at SDK ready; cache changes without reaching into the parent DOM.
 * Bulk capture is attempted for initial values and explicit retries. Some host SDK
 * versions do not permit capturing control_widget questions.
 */
export function createSourceClient(sdk, settings, onChange = () => {}) {
  let ids, closed = false, started = false, capture = null, epoch = 0;
  const values = new Map(), revisions = new Map();
  const pending = new Set();
  let received = false;
  const accept = (id, value) => {
    if (closed) return;
    received = true;
    const changed = values.get(id) !== value;
    values.set(id, value);
    revisions.set(id, (revisions.get(id) || 0) + 1);
    if (changed) onChange();
  };
  function captureValues() {
    if (capture) return capture;
    if (typeof sdk.getFieldsValueById !== 'function') return Promise.resolve();
    const generation = epoch;
    const before = new Map(revisions);
    capture = new Promise((resolve, reject) => {
      let timer;
      const finish = error => {
        clearTimeout(timer); pending.delete(finish);
        if (error) reject(error); else resolve();
      };
      pending.add(finish);
      timer = setTimeout(() => finish(sourceError('sdkSourceTimeout')), 4000);
      try {
        sdk.getFieldsValueById(ids, response => {
          if (closed || !pending.has(finish)) return;
          if (generation !== epoch) { finish(); return; }
          const rows = Array.isArray(response) ? response : response?.data;
          if (!Array.isArray(rows)) { finish(sourceError('sdkSourceTimeout')); return; }
          for (const row of rows) {
            const id = String(row.selector);
            if (!ids.includes(id) || (revisions.get(id) || 0) !== (before.get(id) || 0)) continue;
            // Host rejects unsupported question types with an empty value and no type.
            // Do not overwrite a listener answer with that rejection.
            if (!row.type && row.value === '') continue;
            accept(id, row.value);
          }
          finish();
        });
      } catch { finish(sourceError('sdkSourceTimeout')); }
    }).finally(() => { capture = null; });
    return capture;
  }
  return {
    start() {
      if (started) return;
      ids = [questionId(settings.signersField)];
      if (typeof sdk.listenFromField !== 'function') throw sourceError('sdkSourceUnavailable');
      started = true;
      for (const id of ids) sdk.listenFromField(`input_${id}`, 'change', value => accept(id, value));
    },
    async read(_knownUploadKey = '', force = false) {
      if (closed) throw sourceError('sdkSourceUnavailable');
      this.start();
      // Capture at first open, or explicitly on retry/submit; updates otherwise come
      // from the field listeners. Never accumulate capture requests on the poll timer.
      if (!this.captured || force) {
        this.captured = true;
        await captureValues();
      }
      if (!received) throw sourceError('sdkSourceUnsupported');
      return { signers: values.get(ids[0]) ?? '' };
    },
    reset() { epoch++; values.clear(); revisions.clear(); received = false; this.captured = false; },
    destroy() {
      closed = true;
      // listenFromField returns no unsubscribe token in the public SDK. Callbacks
      // become inert here and are released by the SDK when this iframe unloads.
      for (const finish of [...pending]) finish(sourceError('sdkSourceUnavailable'));
      values.clear();
    }
  };
}
