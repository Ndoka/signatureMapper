<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>PDF Signature Mapper</title>
  <style>
:root{--text:#2c3345;--muted:#57647e;--border:#c3cad8;--accent:#2e69ff;--active:#f1f5ff;--error:#b42318;--surface:#fff;--page:#ecedf3;font:16px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--text);background:var(--surface)}
*{box-sizing:border-box}body{margin:0}main{padding:12px}h1{font-size:1.2rem;margin:0 0 4px;font-weight:600}h2{font-size:1rem;margin:16px 0 8px}p{margin:4px 0 12px}label{display:flex;flex-direction:column;gap:5px;min-width:0}input,select,textarea,button{font:inherit;color:var(--text)}input:not([type=checkbox]),select,textarea{width:100%;background:var(--surface);border:1px solid var(--border);border-radius:4px;min-height:42px;padding:8px}button{min-height:42px;padding:8px 12px;background:var(--surface);border:1px solid var(--border);border-radius:4px;cursor:pointer}button:hover{background:var(--active)}button:disabled{opacity:.5;cursor:default}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid var(--accent);outline-offset:2px}#add{background:var(--accent);color:#fff;border-color:var(--accent)}.source-bar,.pages,.tools{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:12px 0}.source-bar{justify-content:space-between}#filename{overflow-wrap:anywhere}.tools>label{flex:1 1 200px}.tools>button{align-self:end}.pages{justify-content:center}.pages label{flex-direction:row;align-items:center}.pages select{width:auto}#status{padding:10px;background:var(--active);border-radius:4px;overflow-wrap:anywhere}.error{color:var(--error);background:#fff4f4!important}.viewer{background:var(--page);overflow:auto;padding:12px;min-height:120px;max-height:none}.viewer:has(canvas){min-height:0}#paper{position:relative;margin:auto;background:var(--surface)}#canvas canvas{display:block}#layer{position:absolute;inset:0;touch-action:none;cursor:crosshair}.field-dot{position:absolute;width:24px;height:24px;min-width:24px;min-height:24px;border:2px solid white;border-radius:50%;padding:0;color:white;font-size:11px;font-weight:700;line-height:20px;text-align:center;transform:translate(-12px,-12px);cursor:move;touch-action:none;box-shadow:0 1px 4px #0007}.field-dot.selected{outline:2px solid var(--accent);outline-offset:2px;z-index:2}.field-dot.missing{border-style:dashed}.selection-region{position:absolute;border:1px dashed var(--accent);background:#2e69ff15;pointer-events:none}.color-key{display:inline-block;flex:none;width:14px;height:14px;border-radius:50%}.signer-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}.signer-info{display:flex;align-items:center;gap:8px;flex:1 1 200px;min-width:0;overflow-wrap:anywhere}.signer-info span:last-child{min-width:0}.signer-row button{font-size:.85rem}dialog label{margin-top:10px}#signerError:empty{display:none}.hint{color:var(--muted);font-size:.875rem;margin-top:8px}fieldset{border:1px solid var(--border);border-radius:4px;padding:12px;margin:12px 0}.inspector-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:12px}.check{flex-direction:row;align-items:center}.check input{width:20px;height:20px}.danger{color:var(--error)}#fieldList{display:grid;gap:6px}.list-field{text-align:left;overflow-wrap:anywhere}#choices{grid-column:1/-1}[hidden]{display:none!important}
@media(max-width:480px){main{padding:8px}.tools>label{flex-basis:100%}.pages{gap:6px}.inspector-grid{grid-template-columns:1fr}#choices{grid-column:auto}.viewer{padding:4px}.source-bar button{width:100%}}

  dialog{border:1px solid var(--border);border-radius:8px;padding:20px;width:min(360px,90vw)}dialog::backdrop{background:#0005}dialog button{margin-top:12px}#save{margin-top:16px;background:var(--accent);color:white}
  </style>
  <script src="https://cdn.jotfor.ms/s/umd/latest/for-custom-widgets.js"></script>
  <script type="module" src="main.js?v=20261210-dots6"></script>
</head>
<body>
<main id="root">
  <header><h1 data-text="title">Prepare signing fields</h1><p data-text="intro"></p></header>
  <label for="agreement"><span data-text="selectPdf">Select agreement PDF</span>
    <input id="agreement" type="file" accept="application/pdf,.pdf" aria-describedby="agreementHelp">
  </label>
  <p id="agreementHelp" class="hint" data-text="localHelp">Select the same PDF you upload in the form's separate upload field. This selection is used for mapping only.</p>
  <button id="clearPdf" type="button" data-text="clearPdf" disabled>Remove selected PDF</button>
  <div class="source-bar"><span id="filename"></span><button id="refresh" type="button" data-text="refresh">Open / close PDF mapper</button></div>
  <p id="status" role="status" aria-live="polite" data-text="waiting">Connecting to the form…</p>
  <section aria-labelledby="assigneesTitle"><h2 id="assigneesTitle" data-text="assignees">Assignees</h2>
    <div id="signerList"></div><button id="addSigner" type="button" data-text="addSigner">Add assignee</button>
  </section>
  <section id="workspace" hidden>
  <div class="tools">
    <label><span data-text="signer"></span><select id="signer"></select></label>
    <label><span data-text="type"></span><select id="type"></select></label>
    <button id="add" type="button" data-text="add" disabled></button>
  </div>
  <nav data-aria="pdfPages" aria-label="PDF pages" class="pages">
    <button id="previous" type="button" data-text="previous" disabled></button>
    <span id="page" aria-live="polite"></span>
    <button id="next" type="button" data-text="next" disabled></button>
    <label><span data-text="zoom"></span><select id="zoom"><option value="1">100%</option><option value="1.25">125%</option><option value="1.5">150%</option></select></label>
  </nav>
  <p class="hint" data-text="markerHelp"></p>
  <div id="viewer" class="viewer"><div id="paper"><div id="canvas"></div><div id="layer" data-aria="fieldPlacements" aria-label="PDF field placements"></div></div></div>
  <p class="hint" data-text="hint"></p>
  <fieldset id="inspector" hidden>
    <legend data-text="selected"></legend>
    <div class="inspector-grid">
      <label><span data-text="label"></span><input id="label" maxlength="200"></label>
      <label class="check"><input id="required" type="checkbox"><span data-text="required"></span></label>
      <label><span data-text="x"></span><input id="x" type="number" step="0.1" min="0" max="100"></label>
      <label><span data-text="y"></span><input id="y" type="number" step="0.1" min="0" max="100"></label>
      <label><span data-text="width"></span><input id="width" type="number" step="0.1" min="1.5" max="100"></label>
      <label><span data-text="height"></span><input id="height" type="number" step="0.1" min="1" max="100"></label>
      <label id="choices" hidden><span data-text="options"></span><textarea id="options" rows="3"></textarea></label>
    </div>
    <button id="remove" class="danger" type="button" data-text="remove"></button>
  </fieldset>
  <section><h2 data-text="fields"></h2><div id="fieldList"></div></section>
  <button id="save" type="button" data-text="save"></button>
  </section>
  <dialog id="picker" aria-labelledby="pickerTitle">
    <h2 id="pickerTitle" data-text="assign"></h2>
    <label><span data-text="type"></span><select id="pickerType"></select></label>
    <label><span data-text="signer"></span><select id="pickerSigner" required></select></label>
    <button id="pickerAddSigner" type="button" data-text="addSigner"></button>
    <button id="applyPicker" type="button" data-text="applyPicker"></button>
    <button id="closePicker" type="button" data-text="close"></button>
  </dialog>
  <dialog id="signerDialog" aria-labelledby="signerTitle">
    <form id="signerForm">
      <h2 id="signerTitle" data-text="addSigner"></h2>
      <label><span data-text="signerName"></span><input id="signerName" required maxlength="200" autocomplete="name"></label>
      <label><span data-text="signerEmail"></span><input id="signerEmail" type="email" required maxlength="254" autocomplete="email"></label>
      <p id="signerError" class="error" role="alert"></p>
      <button type="submit" data-text="saveSigner"></button><button id="cancelSigner" type="button" data-text="cancel"></button>
    </form>
  </dialog>
</main>
</body>
</html>
