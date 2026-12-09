# PDF Signature Mapper

A browser-only PDF field-placement widget. Plain JavaScript with JSDoc; no build step, package manager, framework, demo harness, or test files.

## Files

- `index.html` — widget interface and inline styles.
- `main.js` — our field editor, signer parsing, validation, coordinates, saved value, and widget lifecycle.
- `form-bridge.js` — our form-source reader and small origin-checked cross-frame connection.
- `pdf.mjs`, `pdf.worker.mjs` — unmodified public Mozilla PDF.js 5.6.205 browser libraries.
- `PDFJS-LICENSE.txt` — PDF.js Apache 2.0 license.
- `.nojekyll` — direct static hosting on GitHub Pages.

No Jotform repository packages, proprietary vendored code, generated application bundles, source maps, npm files, build scripts, test implementations, or demo adapters are included. The HTML loads Jotform's **publicly distributed widget SDK** from its official CDN solely for the documented `JFCustomWidget`/translation connection. Its implementation is not copied into this project.

The PDF renderer and worker are local. Additional fonts, character maps and WASM decoders are loaded as needed from the matching public PDF.js release at `https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/`. No PDF contents are uploaded to that CDN. Our application code does not contain account credentials or send signing invitations.

## Hosting

Upload the individual files to your repository root. In GitHub **Settings → Pages**, choose **Deploy from a branch**, your branch, and **/(root)**. Register the resulting `https://YOUR-ACCOUNT.github.io/YOUR-REPOSITORY/index.html` as the widget URL. There is no compilation step: edit the HTML/JavaScript directly. Use HTTPS or localhost; opening the HTML as `file://` cannot run this module-based widget reliably.

## Widget settings

| Setting | Value |
| --- | --- |
| `uploadField` | PDF upload question ID, input ID, unique input name, or exact visible field label. Example: `10` or `Agreement`. |
| `signersField` | Configurable List question ID, input ID, unique name, or exact label. Example: `11` or `Signers`. |
| `nameColumn` | Configurable List name column; defaults to `Name`. |
| `emailColumn` | Configurable List email column; defaults to `Email`. |
| `parentOrigin` | Exact form origin, e.g. `https://company.jotform.com`, if it cannot be inferred. |

Use question IDs when possible; visible labels can change or be duplicated. The signer list must contain JSON rows with the configured columns. Example: `[{"Name":"Alex","Email":"alex@example.com"}]`. Empty rows are ignored; partial rows and duplicate emails are rejected. Changing an email requires reassignment of its old fields. Name changes and row reordering preserve assignments.

The existing File Upload field remains outside this widget. One PDF at a time, up to 25 MiB. Password-protected PDFs are not supported.

## Reading the surrounding form

The widget reads only the two configured questions.

- **Same origin:** the mapper can read the selected File and the Configurable List hidden answer directly from its parent form.
- **Different origins:** install our small bridge in the document that actually contains the questions. Merely configuring settings does not bypass browser origin restrictions. Installing this only on an outer website will not grant access to a separately hosted form iframe.

```html
<script type="module">
  import { installPDFSignatureMapperBridge } from 'https://YOUR-ACCOUNT.github.io/YOUR-REPOSITORY/form-bridge.js?v=20261209-sources3';

  const cleanup = installPDFSignatureMapperBridge({
    iframe: document.getElementById('customFieldFrame_5'),
    uploadField: '4',
    signersField: '3'
  });
  window.addEventListener('pagehide', cleanup, { once: true });
</script>
```

Replace the iframe ID with the actual mapper iframe ID. The bridge uses only standard browser APIs. It verifies the exact widget origin and source window; the widget verifies the exact parent origin, source window and request ID. No wildcard messaging is used, and the child cannot choose different source fields. Unchanged PDFs are not repeatedly cloned. Hosted forms must support an approved way to install this parent-side script; the widget cannot add it by itself.

Already-uploaded PDFs may be read from PDF links/hidden values in the upload question. The browser must have permission to retrieve those URLs; protected or cross-origin downloads may require an authorized integration. There is no proxy/backend in this widget.

## Placing and saving fields

Click **Open / close PDF mapper** to load the PDF from the configured upload question and expand the editor. Click a PDF form input/signature area to open a small signer picker. Choosing a signer immediately saves that assignment to the widget answer. Continue through the pages, then click **Save mapping** at the bottom to validate and collapse the editor. Reopen it to make changes. The iframe requests a new height as content expands, collapses, wraps, or changes page/zoom.

Existing AcroForm fields are shown as clickable targets. Printed lines and scanned PDFs have no interactive field metadata: choose a type and click or drag a box over each area manually. A picker opens for each new box. Drag a placed field to move it. The inspector changes its label, type, required flag, position and size. Keyboard users can select targets, use the field list, add a centered field, and use numeric controls. Types: signature, date, text, long text, checkbox, dropdown, full name, email and number. Dropdown choices are saved explicitly. Initials and compound subfield layouts are not included in this version.

The widget submits a JSON string with:

- `schemaVersion: 1`.
- `document`: uploaded name, source reference, SHA-256 and page count.
- `sourceFields`: configured source questions and column names.
- `signers`: stable email-based IDs, names and emails.
- `fields`: ID, type, label, signer ID, required flag, zero-based page index, normalized top-left box, PDF rectangle and choices.

`box` records fractions of the displayed page; `pdfRect` is `[left, bottom, right, top]` in the original PDF user space. PDF.js's viewport transform accounts for zoom, rotation and CropBox offsets. Replacing/removing the PDF clears its fields. Saved fields restore only when the reloaded PDF's SHA-256 matches. All fields must belong to current signers before submission. Limits: 100 signers and 500 placements.

This JSON is a placement map, **not** a Jotform Sign request body. A separate trusted service must retrieve and verify the uploaded PDF, validate the mapping, create actual Sign fields, assign signers and send invitations. No API keys belong in this widget.

All widget-authored UI strings are registered together in `main.js`. Public widget translation hooks update interface text without translating names, emails, filenames, user labels or saved canonical IDs. Live Enterprise integration and language-editor behavior still need validation on the target form.


## Updating an existing GitHub deployment

Replace **index.html**, **main.js**, **form-bridge.js**, and **README.md** in your repository root. The PDF libraries, license and `.nojekyll` are unchanged. No build is required.

For the reported configuration, `uploadField: "4"`, `signersField: "3"`, and mapper `qid: "5"` are valid question selectors. The bridge example above uses these IDs; verify that the actual iframe ID is `customFieldFrame_5`. The literal strings `"undefined"` for portal/agent flags do not affect this widget. `ref` is accepted as a fallback parent origin; use `parentOrigin` with the exact form origin if origin inference fails.

A GitHub Pages iframe cannot read a Jotform document directly. The bridge must run inside the document containing questions 3 and 4, after the mapper iframe exists. If it is absent or installed only on an outer website, opening the mapper will report a source error. Settings alone cannot install it. The signer list defaults to columns `Name` and `Email`; configure `nameColumn` and `emailColumn` if yours differ.

Local verification covered collapsed/expanded resizing, a generated PDF AcroForm target, signer-picker assignment, validation and Save using Chrome with a stub widget SDK. Target Jotform deployment, actual signer-list format, translations, protected upload URLs and parent-form resize handling still require validation on the real form.


Startup fix (2026-12-09): `main.js` now waits for a translation dictionary before calling the public translation helper, which does not accept `null`. `index.html` includes fallback button/status text and a versioned script URL. For this fix replace these two files together. A failed initialization also displays a visible error.


Source-reader fix (2026-12-09): replace `index.html`, `main.js`, and `form-bridge.js` together. Update the parent form's bridge import URL with `?v=20261209-sources3` to avoid its cached copy, reload the form, then select the PDF again. The bridge now captures selected Files before Jotform replaces its file input, and retains them only while the corresponding upload row exists. A completed upload response containing `filename` and `fileServer` is metadata, not a download URL; the mapper does not construct a download URL from it. Existing uploads without accessible bytes or a real PDF URL report `uploadUnavailable`. A missing/nonresponding bridge reports `bridgeMissing`; missing questions, signer-answer access, and invalid signer JSON have separate messages.

Cross-origin Chrome verification used two separate origins and the actual source adapter: selected-file capture after input removal, signer answer transfer, upload deletion, filename-token rejection, unavailable upload diagnostics and bridge timeout all passed. This does not verify a deployed form or its installed bridge.
