# Reproducing the checks

Use Node.js 24. Install and run the checks on the static build.

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium firefox
npm run test:e2e
npm audit --omit=dev
```

Vitest fixtures cover coordinate inverses at four rotations, crop offsets, 200% zoom, input validation, native PDFium text replacement with extraction, unsupported glyphs, metadata cleanup, page-tree preservation and AcroForm flattening. Playwright exercises production navigation, static metadata and asset headers, native editing and exported bytes, history, local file handling, PDF reordering, thumbnail containment, and bounded canvases on a generated 100-page file.

The release check targets Chromium and Firefox. Compatibility with Apple Preview and Adobe Acrobat is outside the automated suite. The sample PDF and other fixtures are generated from source.

## Verified on December 15, 2026

- 17 Vitest checks passed.
- 10 Playwright checks passed in Chromium and 10 passed in Firefox. These include the thumbnail alignment regression, OCR, offline editing and a pixel comparison in an unchanged region after native text replacement.
- Lint, strict TypeScript, the static production build and the production npm audit passed. The audit reported zero vulnerabilities.

If Firefox's test browser cannot find a profile on macOS 27, run the Firefox suite with Core Foundation pointed at a temporary test directory. [Playwright issue #42768](https://github.com/microsoft/playwright/issues/42768)

```bash
pdfkit_firefox_dir=$(mktemp -d /tmp/pdfkit-firefox.XXXXXX)
env CFFIXED_USER_HOME="$pdfkit_firefox_dir" npm run test:e2e -- --project=firefox
```
