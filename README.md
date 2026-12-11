# PDF Signature Mapper

A static browser widget for selecting a PDF, marking input areas and assigning them to people entered directly inside the widget. All interaction runs in the widget iframe. Jotform's public SDK supplies lifecycle, answer saving, translation hooks and frame resizing. No parent-side bridge, source-question listener, API key or build step is required.

## GitHub Pages deployment

For this update replace **index.html**, **main.js**, and **README.md** in your repository root. The HTML uses a versioned script URL. The older `sdk-sources.js` and `form-bridge.js` files are no longer imported and can be removed from deployment. Remove any previously installed parent-side bridge script.

The complete package contains `index.html`, `main.js`, `pdf.mjs`, `pdf.worker.mjs`, `PDFJS-LICENSE.txt`, `.nojekyll`, and this README. Enable Pages on your branch/root and use its HTTPS `index.html` as the widget URL. PDF.js libraries are public Mozilla PDF.js 5.6.205; optional fonts, CMaps and WASM load from the matching jsDelivr release. The public widget SDK loads from Jotform's CDN. The PDF libraries and license are unchanged.

## Using the mapper

1. Use the **Add PDF** (+) icon in the PDF workspace toolbar. Once selected, that control changes to a circular-arrow **Replace PDF** icon. Selecting a PDF opens the editor. Assignees are visually separate above the bordered PDF workspace. That workspace contains the PDF-only Add/Replace toolbar and a trash-icon **Remove PDF** action. There is no Close/Open action. The expand/collapse icon remains at the viewer top-right. **Save mapping** is below the editor, with a second Save icon beside page navigation and zoom. There is no main title or instructional copy inside the widget; put any instructions in the surrounding form.
2. Click an input location, or drag across the exact area that should accept an input. The rectangle is shown only while drawing. A click uses a default area that can be resized through the numeric controls in the popup.
3. In the field picker choose the input type and assignee. Use **Add assignee** to enter a name and email without leaving the picker, then choose **Apply field**.
4. Continue across the document. Small colored dots mark only the areas you selected; the widget does not automatically generate fields from existing PDF annotations.
5. Click **Save mapping** at the bottom, or its Save icon beside the PDF navigation controls, to validate and publish the map. Both controls call the same action and leave the PDF open.

Dot color identifies the assignee; letters identify input types: **S** signature, **I** initials, **T** text/long text, **D** date, **N** full name, **@** email, **#** number, **✓** checkbox, **▾** dropdown. Names and types are also available in accessible dot labels, hover details and the field popup, so assignments do not rely only on color. Markers stay 24 pixels wide regardless of field size or zoom. Colors are deterministically derived from stable assignee IDs and included in saved signer metadata. With many assignees, colors may look similar; use the names in the picker to distinguish them.

A dot anchors the top-left of the actual field rectangle. Hovering shows its type, label, assignee, page, position and dimensions. Click a dot or activate it with Enter to reopen the field picker. Drag it to move its underlying field. The PDF popup shows input type, assignee, label and Required by default. Position and size controls are inside a collapsed **Advanced** section; it resets to collapsed each time a field popup is opened. Dropdown choices appear only for dropdown fields. There are no separate Selected field or Placed fields sections below the PDF. Clicking or keyboard-activating a dot opens all of its controls. The popup scrolls when needed on small screens. Focus the PDF placement layer and press Enter or Space to add a centered field using the on-PDF picker. There is no separate tools row or external type/assignee dropdown. A field closed without an assignee remains a gray draft and prevents a valid final save. Temporary selection rectangles disappear after the gesture; deleting a field removes its dot and saved data together.

Assignees can also be added before selecting the PDF. Their names, emails and color keys appear above the editor. Editing a contact preserves its stable ID, color and field assignments. Duplicate email addresses are rejected case-insensitively. Removing an assignee unassigns its fields; reassign or delete those fields before saving. Limits: 100 assignees and 500 fields. All authored interface strings are registered for translation; contact details and canonical field codes are not translated.

## Viewer layout, removal and feedback

Common actions use compact SVG icon buttons with translated hover titles and accessible names: add/replace PDF, edit, remove, add assignee, page navigation, Save within the PDF, dialog close/cancel and expand/collapse. Buttons remain native keyboard-accessible controls. Text remains on Save/Apply and Remove assignment because a symbol alone would make these actions ambiguous. Dynamic edit/remove tooltips include the assignee name. Contacts use smaller 30px controls, while the main icons use 34px controls.

The PDF sits in a scrollable viewer. Previous/next page buttons, the page counter, zoom control and Save icon overlay the bottom of that viewer and remain available while scrolling the page. **Fit page** fits the complete PDF page inside the view; percentage zoom levels fit the width before applying zoom.

The top-right **Expand PDF** icon requests browser fullscreen for the viewer. The same icon becomes **Exit expanded view** to collapse it. If the embedding form disallows browser fullscreen, the widget uses a bounded larger inline viewer; Escape exits that inline expansion. Browser fullscreen can also be exited with the browser's normal Escape behavior. Field/assignee dialogs remain usable while fullscreen. Coordinate data is independent of viewer size and zoom.

The field popup has **Remove assignment** (keep the field area, clear its assignee) and **Delete selected field** (remove the area/dot entirely). Contact names and emails can be edited or removed from the assignee list. Unassigned fields must be reassigned or deleted before final saving.

All authored status messages, including saved confirmations and errors, appear at the bottom. Errors also call the SDK's `showErrorMessage` when available, otherwise the verified public `showWidgetError` method; resolved errors call the corresponding hide method. The public `showWidgetError` also signals invalid submission state, so corrected maps are published again. Native contact-form validation is handled by the widget so missing/invalid contact details use this same message path. Actual error display placement outside the iframe is controlled by the host form.

The **Mapping data** disclosure is hidden by default, and no preview JSON is rendered into it. Enable it explicitly through widget settings with `showMappingData: true` (boolean) or `showMappingData: "true"` (SDK string). When enabled, it appears at the bottom, starts collapsed, and shows live, pretty-printed JSON matching the published answer when opened. False, omitted and other truthy values do not enable it. Hiding the preview does not change the JSON saved/submitted through the SDK. All preview data is rendered as text.

## Agreement selection versus upload

The selected PDF is read locally for preview/mapping; this widget does not upload it. Users must separately upload the **same PDF** through the form's File Upload question. The mapper does not populate that upload or verify the two selections match. A backend must retrieve the uploaded file and compare its SHA-256 with the map before using the placements.

One PDF at a time, up to 25 MiB. Invalid, empty, oversized or password-protected PDFs are rejected. **Remove PDF** clears the selection and map but keeps the local assignee list. Cancelling the native file picker preserves the current document. A host form reset clears both assignments and assignees.

Browser file selections cannot be restored from saved JSON. On reload/edit, select the original PDF again; matching SHA-256 restores its saved fields and local assignees. Reselecting identical bytes preserves the map. Selecting different bytes clears previous placements, even if the filename is identical. Applying one layout template to different PDFs is a separate future feature.

## Settings and saved answer

No source-question settings are required. The optional `showMappingData` setting enables the on-screen JSON preview only when explicitly `true` or `"true"`. `signersField`, `nameColumn`, and `emailColumn` from earlier versions are no longer used. An optional legacy `uploadField` value is retained as a reference in `sourceFields.upload`; the widget does not read that question. Its presence does not prove an upload exists.

The widget publishes and submits a JSON string with:

- `schemaVersion: 1`.
- `document`: selected file name, selection identifier, SHA-256, page count and `url: null`. File bytes are never saved in the answer.
- `sourceFields`: optional separate upload question ID and `signers: null`.
- `signerSource: "widget"`.
- `signers`: stable IDs, names, emails and derived color strings.
- `fields`: stable field ID, canonical type (including `signature`, `initials`, `text`), label, signer ID, required status, zero-based page index, normalized top-left `box`, PDF-space `pdfRect`, and dropdown choices.

`box` contains x/y/width/height as fractions of the displayed page. `pdfRect` is `[left, bottom, right, top]` in the unrotated PDF's user space, accounting for viewport rotation and CropBox offsets. The small dot is a visual marker only: it does not replace the actual width/height. Assignee names/emails and colors are descriptive; stable IDs are the assignment keys.

This JSON is a **custom placement contract, not a Jotform Sign API request body**. A separate backend must verify the original uploaded PDF and map, convert field types and coordinates to the supported Sign representation, create/assign recipients, and send invitations. Public/deployed API access for preserving the original PDF remains to be verified. No Sign document is created or sent by the widget.

## Verification

Advanced disclosure checks passed in local Chrome: coordinates are hidden by default, expand for editing, persist in saved data, and are hidden again when the popup reopens. Basic controls remain visible.

The popup-only editor update was checked in local Chrome: no Selected field/Placed fields sections remain below the PDF, all metadata inputs belong to the popup, and label, required flag, x/y, width/height and dropdown options persist through editing, Apply, Save and restoration. Fullscreen popup interaction, assignment/removal, PDF navigation and the existing settings checks also passed.

The 2026-12-11 local Chrome pass also verified removal of the separate tools row and Close PDF action, type/assignee picking only on the PDF, the distinct bordered PDF workspace, plus-to-circular-arrow icon transitions and reset, matching trash icons, identical payloads from both Save controls, PDF remaining visible after Save, and saving from fullscreen. Page navigation/zoom/Save fit a single row at a 375px viewport.

The latest local Chrome checks also covered assignees above the compact PDF toolbar, Save at the bottom, translated icon titles/accessibility labels, expansion from the viewer top-right, mapping JSON hidden by default, boolean/string opt-in and false-like setting values, submission data unaffected by preview visibility, SDK error show/hide, required contact errors, distinct unassign/delete actions, two-page overlay navigation, fullscreen dialog interaction and exit, and denied-fullscreen inline fallback with Escape. Desktop and 375px screenshots were inspected.

Local Chrome checks passed for manual area selection, transient selection rectangle, assignee creation from the picker, signature/initials/text selection, compact markers and colors, real bounds and PDF coordinates, stable IDs/colors after contact edits, duplicate email rejection, keyboard editing, dot dragging, zoom-invariant coordinates, invalidation after assignee removal, Save, saved-assignee/map restoration, saved-field restoration, a 375px layout, and host reset. Tests used a generated PDF and a stub of the public widget lifecycle; the stub rejects any attempt to read surrounding form questions. Syntax and unsafe DOM sink scans also passed. Deployed Jotform behavior, builder translation editing, and the downstream Sign integration remain unverified.
