# PDFKit

PDFKit is a free, client-side PDF editor. Open a local PDF or try the included sample. Edit supported text and image objects, add notes and electronic signatures, reorganize pages, fill AcroForms, and recognize scanned text in English or Hindi.

PDFKit has no backend, upload endpoint, account, or analytics. Worker code, WASM, fonts, and OCR language files ship with the static build.

## Run locally

Use Node.js 24, or Node.js 22.13 or newer in the 22.x release line.

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). During development, the asset script generates the PDF sample and copies the pinned processing assets from `node_modules`.

To run the exact static output with the production security policy:

```bash
npm run build
npm run preview
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). The output is in `out/`.

## Deploy to Vercel

Import [Suraj1812/PDFKit](https://github.com/Suraj1812/PDFKit) in Vercel and set the production branch to `main`. The committed [vercel.json](vercel.json) uses the static framework preset, installs with `npm ci`, builds with `npm run build`, and serves `out/` with the content security policy.

PDFKit automatically uses Vercel's production hostname for canonical URLs, the XML sitemap and social card URLs. Set `SITE_URL` to a preferred custom HTTPS origin if you want to override that default. No environment variables or API keys are required. Deploy again after changing the preferred hostname so the static metadata updates.

## Checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium firefox
npm run test:e2e
```

[Architecture](docs/ARCHITECTURE.md) · [Feature support](docs/FEATURES.md) · [Verification](docs/VERIFICATION.md) · [Research](RESEARCH.md) · [Licenses](THIRD_PARTY_NOTICES.md)
