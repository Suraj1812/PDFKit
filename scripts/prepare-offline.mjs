import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const dirs = [
  "_next/static",
  "engines/standard_fonts",
  "engines/wasm",
  "engines/iccs",
];
const files = await Promise.all(
  dirs.map(async (dir) =>
    (await readdir(`out/${dir}`, { recursive: true, withFileTypes: true }))
      .filter((file) => file.isFile() && !file.name.endsWith(".map"))
      .map((file) => `/${file.parentPath.slice(4)}/${file.name}`),
  ),
);
const urls = [
  "/",
  "/engines/editor.js",
  "/engines/pdfium.wasm",
  "/engines/pdf.worker.min.mjs",
  ...files.flat(),
].sort();
const manifest = JSON.stringify(urls);
const revision = createHash("sha256")
  .update(manifest)
  .digest("hex")
  .slice(0, 12);
const path = "out/offline.js";
const script = await readFile(path, "utf8");
await writeFile(
  path,
  script
    .replace('"__PDFKIT_PRECACHE_URLS__"', manifest.slice(1, -1))
    .replace("__PDFKIT_CACHE_REVISION__", revision),
);
