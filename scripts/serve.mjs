import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const root = resolve("out");
const port = Number(process.env.PORT || 4173);
const { headers } = JSON.parse(
  await readFile(new URL("../vercel.json", import.meta.url), "utf8"),
);
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".ttf": "font/ttf",
};
createServer(async (req, res) => {
  for (const header of headers[0].headers)
    res.setHeader(header.key, header.value);
  try {
    const pathname = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname,
    );
    let file = resolve(root, "." + pathname);
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
    const body = await stat(file);
    if (!body.isFile()) throw new Error("Missing file");
    res.setHeader(
      "Content-Type",
      contentTypes[extname(file)] || "application/octet-stream",
    );
    res.setHeader("Content-Length", body.size);
    if (req.method === "HEAD") res.end();
    else createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404).end("File not found");
  }
}).listen(port, "127.0.0.1", () =>
  console.log(`PDFKit preview at http://127.0.0.1:${port}`),
);
