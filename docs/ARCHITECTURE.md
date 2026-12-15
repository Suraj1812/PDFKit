# Architecture

Next.js exports every route to `out/`. The editing workspace mounts only in the browser. The lightweight landing, privacy and about pages are statically rendered, and the metadata is baked into the response for crawlers and link previews.

The workspace keeps the original file bytes for exact download. PDF.js parses a copy in its own worker, renders near-viewport pages, and exposes selectable text, bookmarks and page geometry. The viewer only handles a curated set of PDF link types. It does not start PDF scripting or invoke automatic document actions.

An isolated worker implements the shared engine protocol. PDFium WASM discovers and edits top-level page objects, regenerates modified streams and saves the document. The worker reopens native edits and checks replacement text. pdf-lib handles page structure, metadata, additions, form values and output assembly. The app reopens PDF exports with PDF.js before downloading. The worker receives transferable copies of the document bytes so the editor still has a known good revision if a transaction fails.

Zustand stores document tabs and command history. Each transaction records the page identities and operation. Undo and redo replay the relevant prefix from the original bytes. A command is applied once per completed gesture. The editor retains the current and original byte buffers, plus inputs needed to replay commands. This saves memory for small operations and makes deep undo slower on large documents.

The PDF.js affine matrix is the boundary between viewport and PDF space. The editor stores selection and annotation geometry in PDF points. Display scale and canvas backing-pixel scale remain separate.

OCR is loaded on demand from the same origin and runs in a Tesseract worker. Users review the OCR results before adding a searchable layer to the original pages. IndexedDB is opt-in and holds the latest saved PDF revision for recovery. Standard exports preserve native content. Image-based export and sanitization are explicit operations with separate dialogs.
