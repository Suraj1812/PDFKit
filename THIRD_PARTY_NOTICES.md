# Third-party notices

The runtime dependency graph and exact versions are in [package-lock.json](package-lock.json). Release builds gather distributed package licenses and notices into `/licenses/index.txt`. PDF.js font and WASM subdirectories retain the upstream files supplied with the package.

| Component | License |
| --- | --- |
| Next.js, React, Zustand, Radix UI, Tailwind, dnd-kit, Motion | MIT |
| EmbedPDF PDFium wrapper and the PDFium WASM distribution | MIT wrapper. The bundled distribution carries PDFium and third-party terms in `LICENSE.pdfium`. |
| PDF.js | Apache-2.0 |
| pdf-lib and @pdf-lib/fontkit | MIT |
| Tesseract.js, OCR core and English/Hindi traineddata | Apache-2.0. Traineddata terms are in [TESSDATA-LICENSE.txt](docs/TESSDATA-LICENSE.txt). |
| Lucide React | ISC, with applicable Feather MIT terms |
| idb-keyval | Apache-2.0 |
| fflate | MIT |
| Inter, Manrope and Noto Sans Devanagari | SIL Open Font License 1.1. Noto terms accompany the [font asset](public/fonts/Noto-LICENSE.txt). |

The PDF sample is generated from [source](scripts/sample.mjs). See [ARTWORK.md](docs/ARTWORK.md) for the original project imagery. No code from AGPL reference applications is shipped.

Next.js can install optional Sharp and libvips packages for build-time image optimization. Their upstream notices include LGPL terms. PDFKit serves pre-sized static images and does not redistribute those native binaries in `out/`.
