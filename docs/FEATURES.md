# Feature support

| Area | Available |
| --- | --- |
| Viewer | Multiple tabs, continuous/single/two-page viewing, full screen, zoom, rotated pages, outlines, text selection and search. Thumbnail drag-and-drop, page navigation, and near-viewport rendering. |
| Native editing | Edit a supported text run, a row, or several selected rows using their original styling. Independently positioned Type 3 glyphs in a row can adjust to replacement widths. Replace supported image occurrences, or transform and remove supported text, image and vector path objects. Replacement fonts include PDF standard fonts and compatible TrueType uploads. |
| New content | Text, images, shapes, freehand ink, highlights, whiteout, comments and visual signatures. Use the Inspector to see, add, edit or remove links for selected text and sections. The Link tool also supports drawn areas. |
| Page organization | Add, insert, duplicate, delete, reorder, reverse, rotate, crop, resize, extract and split. Export a ZIP of individual pages. |
| OCR | English and Hindi recognition, per-page or all pages, progress, cancellation and editable per-word review. The searchable layer preserves the scan as its background. |
| Forms | Fill supported AcroForm fields, create text, checkbox, radio, dropdown and list fields, clear values, set required fields, and flatten form widgets on export. |
| Export | Original bytes, modified PDFs, selected-page PDF, single-page ZIP, PNG, JPEG, text, structure-only recompression, quality-controlled image-based PDF and sanitized PDF. |
| Privacy | Opt-in local PDF recovery with original bytes, the latest revision, and undo and redo history. Recent files shows saved copies and lets you remove them. Separately confirmed sanitized export builds a fresh image-based PDF with blacked-out pixels. |
| Branding and delivery | Shared app mark, Apple touch icon, Open Graph and Twitter preview card, static schema metadata, canonical URL and sitemap on hosted builds, Vercel configuration and GitHub CI. |

## Limits

- Native editing targets eligible top-level objects. Double-click a text row or drag across several rows to edit them together. The selection uses the existing line positions. Embedded subsets can reuse characters available in the original font, including matching Type 3 subsets on the page. A replacement character absent from the PDF needs the full matching font. Nested Form XObjects, glyph outlines, clipping-based text, and paragraph reflow require other workflows.
- PDFKit supports whole-image replacement, moving, scaling and rotation. Fine crop, vector path editing, snapping, object locks, multi-object operations and layering controls are outside the current scope.
- PDFKit supports password prompts for viewing. Encrypted editing, password creation/removal and certificate-based signing are outside this version. Rewrites can invalidate cryptographic signatures. Electronic signatures are visual marks.
- XFA is unsupported. Interactive form pages are blocked from operations that would detach their field trees. Forms on annotations are not automatically carried into separated documents unless explicitly flattened. Form widget movement and resizing are outside this version.
- OCR results depend on document quality. The editor supports an invisible text layer with corrections. It does not reconstruct the appearance of scanned lettering or provide manual deskewing.
- Whiteout leaves underlying content. Sanitized export rebuilds all pages at bounded image DPI, omits original document structures, and hides marked pixels. Users must choose each relevant visible region. OCR, accessibility tags, links and editable objects are removed from sanitized copies.
- Lossless repackaging rewrites PDF structure and may increase size. Image-based compression removes native structure. Extracting original embedded image files, Office conversions, and general annotation flattening are outside this version. Page-image export renders complete pages.
- Complex-script text insertion and substitution depend on font coverage and shaping. Browser memory and input complexity limit extreme documents. Follow the preview/export checks in the verification guide, particularly for documents with complex charts or forms.
