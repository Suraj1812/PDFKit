# PDF engine research

PDFKit uses the native PDFium page-object architecture demonstrated by [Folio](https://github.com/ziloris-project/Folio). This repository has its own UI, worker, transactions and validation. No reference application source is vendored.

| Reference | Source review and decision |
| --- | --- |
| [Folio](https://github.com/ziloris-project/Folio/tree/888e44c) | MIT. Next static export, EmbedPDF WASM, page/object wrappers and baseline grouping. Its custom-font and export browser fixtures demonstrate valuable failure modes: subset mapping and empty-string traps. The pinned reference installation on this Mac reached its unit suite, which failed to load a missing native Rolldown optional binding. Production integration is verified against our own fixtures. |
| [editmypdf](https://github.com/vr-patel/editmypdf/tree/8bc3b6d) | MIT. PDF.js plus coordinate-sensitive content-stream removal and font mapping reconstruction. Its parser and cmap repair illustrate why matching strings alone is unsafe. PDFKit instead changes explicit top-level native objects. |
| [PDFCraft](https://github.com/PDFCraftTool/pdfcraft/tree/599f9f9) and [BentoPDF](https://github.com/alam00000/bentopdf/tree/892157b) | AGPL-3.0, with further commercial terms for parts of BentoPDF. Reviewed standalone tool routing and codec/engine composition. No code, CDN configuration or binary from either is included. |
| [PDF_Editor](https://github.com/Mian-Basam/PDF_Editor/tree/2e18330) | MIT. Next App Router, PDF.js worker preparation, pdf-lib, Zustand. Useful static asset pattern. Native page editing is delegated to PDFium here. |
| [PDF.js](https://github.com/mozilla/pdf.js/tree/0117ba4) and [pdf-lib](https://github.com/Hopding/pdf-lib/tree/93dd36e) | Apache-2.0 and MIT respectively. PDF.js provides viewport transforms, a text layer, text extraction, renderer and outlines. pdf-lib handles user-added marks, page tree operations, metadata, and AcroForms. Its documented encryption limitation informs the read-only mode. |
| [EmbedPDF viewer](https://github.com/embedpdf/embed-pdf-viewer/tree/2e16e7d) and [runtime](https://github.com/embedpdf/runtime/tree/4e1acb1) | The installed MIT wrapper supplies PDFium WASM. Runtime source and public PDFium headers establish the object, text, bitmap, and save APIs. No EmbedPDF viewer UI or hosted product is required. |
| [Tesseract.js](https://github.com/naptha/tesseract.js/tree/a1ca80d) | Apache-2.0. A worker recognizes rendered page images, with language data and WASM served from the same origin. Tesseract.js does not parse input PDFs. |
| [Konva](https://github.com/konvajs/konva/tree/b836e3c) | MIT. Reviewed scene graph and transforms. SVG/HTML overlays integrate with existing DOM selection and PDF.js viewport transforms without an additional scene graph. |

Public issue trackers were checked for the references. Known engine boundaries are tested with fixtures where applicable and summarized in [the support matrix](docs/FEATURES.md). Dependency versions and checksums are in the lockfile, and license texts are collected into each static distribution.
