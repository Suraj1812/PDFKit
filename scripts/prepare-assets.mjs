import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, basename } from "node:path";
import { build } from "esbuild";
import { makeSample } from "./sample.mjs";

const output = "public/engines";
await mkdir(output, { recursive: true });
await mkdir(`${output}/ocr/lang`, { recursive: true });
await mkdir("public/licenses", { recursive: true });

await Promise.all([
  cp("node_modules/@embedpdf/pdfium/dist/pdfium.wasm", `${output}/pdfium.wasm`),
  cp(
    "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
    `${output}/pdf.worker.min.mjs`,
  ),
  ...["cmaps", "standard_fonts", "wasm", "iccs"].map((name) =>
    cp(`node_modules/pdfjs-dist/${name}`, `${output}/${name}`, {
      recursive: true,
    }),
  ),
  cp(
    "node_modules/tesseract.js/dist/worker.min.js",
    `${output}/ocr/worker.min.js`,
  ),
  ...["eng", "hin"].map((lang) =>
    cp(
      `node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`,
      `${output}/ocr/lang/${lang}.traineddata.gz`,
    ),
  ),
  ...(await readdir("node_modules/tesseract.js-core"))
    .filter((file) => /lstm\.wasm\.js$/.test(file))
    .map((file) =>
      cp(`node_modules/tesseract.js-core/${file}`, `${output}/ocr/${file}`),
    ),
  build({
    entryPoints: ["lib/pdf/engine.worker.ts"],
    outfile: `${output}/editor.js`,
    bundle: true,
    minify: true,
    platform: "browser",
    format: "esm",
    target: ["es2022"],
    legalComments: "external",
  }),
  makeSample(),
]);

const { packages } = JSON.parse(await readFile("package-lock.json", "utf8"));
const licenses = ["Tesseract language data — TESSDATA-LICENSE.txt"];
await cp("docs/TESSDATA-LICENSE.txt", "public/licenses/TESSDATA-LICENSE.txt");
for (const [path, meta] of Object.entries(packages)) {
  if (!path || (meta.dev && !path.includes("@tesseract.js-data"))) continue;
  try {
    const files = (await readdir(path)).filter((name) =>
      /^(LICEN[CS]E|COPYING|NOTICE|OFL)([.-]|$)/i.test(name),
    );
    if (!files.length) continue;
    const name = path.split("node_modules/").at(-1).replaceAll("/", "-");
    for (const file of files) {
      const target = `${name}-${meta.version}-${basename(file)}.txt`;
      await cp(join(path, file), join("public/licenses", target));
      licenses.push(`${name} ${meta.version} — ${target}`);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
await writeFile("public/licenses/index.txt", licenses.sort().join("\n") + "\n");

const version = createHash("sha256");
for (const name of ["app", "components", "lib", "public/brand"]) {
  for (const file of (
    await readdir(name, { recursive: true, withFileTypes: true })
  )
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()) {
    version.update(await readFile(file));
  }
}
for (const name of ["package-lock.json", "scripts/offline-worker.js"])
  version.update(await readFile(name));
version.update(
  process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || "",
);
const offline = await readFile("scripts/offline-worker.js", "utf8");
await writeFile(
  "public/offline.js",
  offline.replace("__PDFKIT_BUILD__", version.digest("hex").slice(0, 16)),
);
