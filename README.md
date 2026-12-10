# PDF Signature Mapper

A static, browser-only widget hosted on GitHub Pages. All integration code runs inside the widget iframe using the public JFCustomWidget SDK. No parent-form script or build step is required.

## Files and deployment

Upload `index.html`, `main.js`, `sdk-sources.js`, `pdf.mjs`, `pdf.worker.mjs`, `PDFJS-LICENSE.txt`, and `.nojekyll` to the repository root. Enable GitHub Pages for that branch/root and use its HTTPS `index.html` URL as the widget URL. The PDF.js libraries are public Mozilla PDF.js 5.6.205; optional fonts, CMaps and WASM load from the matching jsDelivr release. The public widget SDK loads from Jotform's CDN.

For this update replace **index.html**, **main.js**, and **README.md**, and **sdk-sources.js**. `form-bridge.js` is no longer imported or required. Remove any previously installed parent-side bridge script. The PDF libraries and license are unchanged. Reload the form after Pages finishes deployment.

## Settings

| Setting | Value |
| --- | --- |
| `uploadField` | Optional ID of the separate form upload question, retained only as metadata in the mapping answer. The widget does not read or validate that question. |
| `signersField` | Signer Configurable List question ID, e.g. `3`. |
| `nameColumn` | JSON row name column; defaults to `Name`. |
| `emailColumn` | JSON row email column; defaults to `Email`. |

Signer answers must be JSON rows such as `[{"Name":"Alex","Email":"alex@example.com"}]`. Empty rows are ignored. Incomplete rows and duplicate emails are rejected. Names/emails remain in canonical saved data and are not translated.

## Selecting the agreement

Choose the agreement using **Select agreement PDF** inside the widget. Selection opens the editor and reads PDF bytes directly from the local File. No PDF URL, upload listener, parent-side script or cross-origin download is required. One PDF at a time, up to 25 MiB; password-protected PDFs are unsupported. **Remove selected PDF** clears the selection and map. Cancelling the native picker preserves the current document.

This is a local selection for preview/mapping, not an upload. The user must separately upload the same document through the form's File Upload question. The widget neither populates that upload nor verifies that the two selections match. The saved SHA-256 lets a downstream service verify that the uploaded document is the document used for mapping. A file must be selected again after reload/edit; browser file selections cannot be restored from saved JSON. Reselecting the same PDF bytes preserves/restores the map; different bytes clear the previous placements even if the filename is unchanged.

## SDK signer connection

Only the signer question is read through the SDK. With `signersField: "3"`, the widget registers `JFCustomWidget.listenFromField('input_3', 'change', callback)` at ready. It also requests an initial signer value with `getFieldsValueById(['3'], callback)` when opened and on explicit retries, Save and submission. The separate upload question is never requested. Change callbacks update cached signer values; periodic synchronization does not register more listeners or bulk captures.

The locally checked host SDK excludes `control_widget` from bulk capture and returns an empty value without a type. The adapter preserves any answer received through the listener instead of replacing it with that rejected capture. If the signer list was filled before the widget loaded and initial capture is unsupported, update the signer list after the widget has loaded. A missing/invalid signer answer prevents saving/submission, but does not prevent local PDF preview. Actual signer events and translation-editor behavior still need validation on the target form.

## Placing and saving fields

Selecting a PDF expands the editor. Use **Open / close PDF mapper** to collapse or reopen it without changing the selected file. Click a PDF form input/signature area to open a small signer picker. Choosing a signer immediately saves that assignment to the widget answer. Continue through the pages, then click **Save mapping** at the bottom to validate and collapse the editor. Reopen it to make changes. The iframe requests a new height as content expands, collapses, wraps, or changes page/zoom.

Existing AcroForm fields are shown as clickable targets. Printed lines and scanned PDFs have no interactive field metadata: choose a type and click or drag a box over each area manually. A picker opens for each new box. Drag a placed field to move it. The inspector changes its label, type, required flag, position and size. Keyboard users can select targets, use the field list, add a centered field, and use numeric controls. Types: signature, date, text, long text, checkbox, dropdown, full name, email and number. Dropdown choices are saved explicitly. Initials and compound subfield layouts are not included in this version.

The widget submits a JSON string with:

- `schemaVersion: 1`.
- `document`: locally selected name, selection identifier, SHA-256 and page count. `url` is null; file bytes are not saved.
- `sourceFields`: configured source questions and column names.
- `signers`: stable email-based IDs, names and emails.
- `fields`: ID, type, label, signer ID, required flag, zero-based page index, normalized top-left box, PDF rectangle and choices.

`box` records fractions of the displayed page; `pdfRect` is `[left, bottom, right, top]` in the original PDF user space. PDF.js's viewport transform accounts for zoom, rotation and CropBox offsets. Replacing the PDF with different bytes or removing it clears its fields. Saved fields restore only when the reloaded PDF's SHA-256 matches. All fields must belong to current signers before submission. Limits: 100 signers and 500 placements.

This JSON is a placement map, **not** a Jotform Sign request body. A separate trusted service must retrieve and verify the uploaded PDF, validate the mapping, create actual Sign fields, assign signers and send invitations. No API keys belong in this widget.

All widget-authored UI strings are registered together in `main.js`. Public widget translation hooks update interface text without translating names, emails, filenames, user labels or saved canonical IDs. Live Enterprise integration and language-editor behavior still need validation on the target form.


## Verification

Local Chrome checks passed for local file selection and preview with unavailable signer capture, signer-change recovery, assignment dialog and Save, same-file preservation, different-file clearing, removal, invalid/oversized PDFs, saved-map restoration by hash, SDK reset, expanding/collapsing frame heights, and a 375px viewport without page overflow. Tests used a generated AcroForm PDF and a stub SDK with the locally verified callback shapes. JavaScript syntax and unsafe DOM sink scans also passed. These checks do not validate the deployed form/CDN, live signer events or builder translation editor.
