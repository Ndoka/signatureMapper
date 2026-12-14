# PDF Signature Mapper

A static browser widget for selecting a PDF, marking input areas and assigning them to people entered directly inside the widget. All interaction runs in the widget iframe. Jotform's public SDK supplies lifecycle, answer saving, translation hooks and frame resizing. No parent-side bridge, source-question listener, API key or build step is required.

## GitHub Pages deployment

For this update replace **index.html**, **main.js**, and **README.md** in your repository root. The HTML uses a versioned script URL. The older `sdk-sources.js` and `form-bridge.js` files are no longer imported and can be removed from deployment. Remove any previously installed parent-side bridge script.

The complete package contains `index.html`, `main.js`, `pdf.mjs`, `pdf.worker.mjs`, `PDFJS-LICENSE.txt`, `.nojekyll`, and this README. Enable Pages on your branch/root and use its HTTPS `index.html` as the widget URL. PDF.js libraries are public Mozilla PDF.js 5.6.205; optional fonts, CMaps and WASM load from the matching jsDelivr release. The public widget SDK loads from Jotform's CDN. The PDF libraries and license are unchanged.

## Using the mapper

1. Use the **Add PDF** (+) icon in the PDF workspace toolbar. Once selected, that control changes to a circular-arrow **Replace PDF** icon. Selecting a PDF opens the editor. Assignees are visually separate above the bordered PDF workspace. That workspace contains the PDF-only Add/Replace toolbar and a trash-icon **Remove PDF** action. There is no Close/Open action. The expand/collapse icon remains at the viewer top-right. **Save mapping** is available only through the Save icon beside page navigation and zoom. There is no separate bottom Save button. There is no main title or instructional copy inside the widget; put any instructions in the surrounding form.
2. Click an input location, or drag across the exact area that should accept an input. A click uses a default area. A selected field shows its actual rectangular boundary and corner resize handles; unselected fields remain dots.
3. In the field picker choose the input type and assignee. Use **Add assignee** to enter a name and email without leaving the picker, then choose **Apply field**.
4. Continue across the document. Small colored dots mark only the areas you selected; the widget does not automatically generate fields from existing PDF annotations.
5. Click the Save icon beside the PDF navigation controls to validate and publish the map. It shows a spinner while saving, a green check after valid publication, and then returns to the Save icon. Invalid saves do not show the success check. The PDF remains open.

Dot color identifies the assignee; letters identify input types: **S** signature, **I** initials, **T** text/long text, **D** date, **N** full name, **@** email, **#** number, **✓** checkbox, **▾** dropdown. Names and types are also available in accessible dot labels, hover details and the field popup, so assignments do not rely only on color. Markers stay 24 pixels wide regardless of field size or zoom. Assignees receive different entries from a 100-color palette, starting with deliberately contrasting blue, red, green and purple. Each assigned color is saved with its assignee and reused by the PDF markers and assignee legend. Existing valid, unique palette assignments survive contact edits, reload and reordering; old hash-based colors or duplicate assignments are migrated to free palette entries. All 100 entries are unique, though names and input symbols remain the identification method when many colors are present.

A dot anchors the top-left of the actual field rectangle. Hovering shows its type, label, assignee, page, position and dimensions. Click a dot or activate it with Enter/Space to select it and reveal its actual boundary. Select the same dot again to open the field picker. Drag the dot to move the field; drag the top-right, bottom-right or bottom-left handle to resize it. The top-left corner stays available as the move dot. Handles also support arrow keys (Shift increases the step). Resizing updates both normalized bounds and PDF coordinates, respects minimum dimensions and stays on the page. A cancelled pointer gesture restores the previous rectangle. Click an empty spot or press Escape outside a dialog to clear the selection and return to dots only. Dragging an empty area can still create a new field. The PDF popup shows input type, assignee, label and Required by default. Position and size controls are inside a collapsed **Advanced** section; it resets to collapsed each time a field popup is opened. Dropdown choices appear only for dropdown fields. There are no separate Selected field or Placed fields sections below the PDF. The popup scrolls when needed on small screens. Focus the PDF placement layer and press Enter or Space to add a centered field using the on-PDF picker. There is no separate tools row or external type/assignee dropdown. A field closed without an assignee remains a gray draft and prevents a valid final save. Temporary drawing rectangles disappear after the gesture; the selected field boundary stays visible until deselected; deleting a field removes its dot and saved data together.

Assignees can also be added before selecting the PDF. Their names, emails and color keys appear above the editor. Numbered entries establish sequential signing order: drag the right-hand grip up or down to reorder them, or focus the grip and use the Up/Down arrow keys. Reordering publishes the new order immediately; Save mapping confirms the completed map. IDs, colors and field assignments remain unchanged. Editing a contact preserves its stable ID, color and field assignments. Duplicate email addresses are rejected case-insensitively. Removing an assignee unassigns its fields; reassign or delete those fields before saving. Limits: 100 assignees and 500 fields. All authored interface strings are registered for translation; contact details and canonical field codes are not translated.

## Viewer layout, removal and feedback

Common actions use compact SVG icon buttons with translated hover titles and accessible names: add/replace PDF, edit, remove, add assignee, page navigation, Save within the PDF, dialog close/cancel and expand/collapse. Buttons remain native keyboard-accessible controls. The field popup has a spaced action row: Add assignee icon on the left, Apply field and Delete on the right. Close is a dialog-header icon at the top-right. The assignee dialog likewise has a top-right close icon and a right-aligned Save assignee action. Text remains on Apply field and Save assignee because a symbol alone would make these actions ambiguous. Dynamic edit/remove tooltips include the assignee name. Contacts use smaller 30px controls, while the main icons use 34px controls.

Save feedback is local to publishing the widget mapping; it does not confirm backend document generation or signing. The control disables repeated clicks while busy, announces progress accessibly, and respects reduced-motion preferences.

The PDF sits in a scrollable viewer. Previous/next page buttons, the page counter, zoom control and Save icon overlay the bottom of that viewer and remain available while scrolling the page. **Fit page** fits the complete PDF page inside the view; percentage zoom levels fit the width before applying zoom.

The top-right **Expand PDF** icon requests browser fullscreen for the viewer. The same icon becomes **Exit expanded view** to collapse it. If the embedding form disallows browser fullscreen, the widget uses a bounded larger inline viewer; Escape clears a selected field first, then exits that inline expansion. Browser fullscreen can also be exited with the browser's normal Escape behavior. Field/assignee dialogs remain usable while fullscreen. Coordinate data is independent of viewer size and zoom.

The field popup lets users change the assignee or **Delete selected field** (remove the area/dot entirely). The separate Remove assignment action has been removed as redundant. Contact names and emails can be edited or removed from the assignee list. Unassigned fields must be reassigned or deleted before final saving.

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
- `signingOrder: "sequential"`: invite assignees in the order of the `signers` array. The PHP handler honors this over its environment fallback; older maps without this property retain the configured backend mode.
- `signers`: stable IDs, names, emails and allocated palette colors, in signing order.
- `fields`: stable field ID, canonical type (including `signature`, `initials`, `text`), label, signer ID, required status, zero-based page index, normalized top-left `box`, PDF-space `pdfRect`, and dropdown choices.

`box` contains x/y/width/height as fractions of the displayed page. `pdfRect` is `[left, bottom, right, top]` in the unrotated PDF's user space, accounting for viewport rotation and CropBox offsets. The small dot is a visual marker only: it does not replace the actual width/height. Assignee names/emails and colors are descriptive; stable IDs are the assignment keys.

This JSON is a **custom placement contract, not a Jotform Sign API request body**. A separate backend must verify the original uploaded PDF and map, convert field types and coordinates to the supported Sign representation, create/assign recipients, and send invitations. Public/deployed API access for preserving the original PDF remains to be verified. No Sign document is created or sent by the widget.

## Verification

Selected-boundary checks passed in local Chrome for first-click selection, second-click details, nearby dot selection, mouse/touch/keyboard resizing, preserved assignees, cancellation, empty-space deselection, saved PDF coordinates, zoom independence and page/minimum-size limits. These checks used a local fixture and did not exercise a deployed Jotform form.

Signing-order checks passed in local Chrome for mouse dragging, touch dragging, keyboard moves, numbered rows at 375px width, cancelled gestures, restored order, and preserved field ownership, coordinates and colors. Mocked PHP checks confirmed that the saved sequential mode overrides the parallel environment fallback, older maps keep their configured mode, and participant orders match the saved list. No live invitations were sent.

Local Chrome checks passed for unique palette assignment for 100 assignees, migration of old duplicate greens, duplicate-palette repair, preserved colors on reload/reorder and email edits, matching marker/legend colors, removed bottom Save and unassign controls, spinner/check/reset feedback, invalid saves without success feedback, dialog-header close icons and grouped actions. Mobile dialog screenshots were inspected.

Regression checks covered manual selection, dots and coordinates, keyboard editing, Advanced disclosure, dropdown choices, validation, saved-map restoration, PDF navigation, fullscreen saving and dialog use, inline expansion fallback, JSON opt-in, SDK error routing, 375px layout and form reset. Tests use a generated PDF and a stub of the public widget lifecycle; the stub rejects surrounding-question reads. Deployed Jotform behavior, builder translation editing and the downstream Sign integration remain unverified.
