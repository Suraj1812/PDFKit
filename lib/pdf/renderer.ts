import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { engineRoot } from "./assets";
import { inverse, transformBox } from "./coordinates";
import type { Box, Matrix } from "./model";
import { validatePdfSignature } from "./security";

export type { PDFDocumentProxy, PDFPageProxy };

export async function loadRenderer() {
  const renderer = await import("pdfjs-dist");
  renderer.GlobalWorkerOptions.workerSrc = engineRoot + "pdf.worker.min.mjs";
  return renderer;
}

export function isPasswordError(error: unknown) {
  return error instanceof Error && error.name === "PasswordException";
}

export async function openPdf(
  bytes: Uint8Array<ArrayBuffer>,
  password?: string,
) {
  validatePdfSignature(bytes);
  const { getDocument } = await loadRenderer();
  const asset = new URL(engineRoot, window.location.origin).href;
  const loading = getDocument({
    data: bytes.slice(),
    password,
    useWorkerFetch: true,
    enableXfa: false,
    stopAtErrors: true,
    cMapUrl: asset + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: asset + "standard_fonts/",
    wasmUrl: asset + "wasm/",
    iccUrl: asset + "iccs/",
    maxImageSize: 64_000_000,
    canvasMaxAreaInBytes: 64_000_000,
  });
  try {
    return await loading.promise;
  } catch (error) {
    await loading.destroy().catch(() => {});
    throw error;
  }
}

export async function verifyPdf(
  bytes: Uint8Array<ArrayBuffer>,
  expectedPageCount?: number,
) {
  const document = await openPdf(bytes);
  try {
    if (
      !document.numPages ||
      (expectedPageCount && document.numPages !== expectedPageCount)
    ) {
      throw new Error("The output PDF has an unexpected page count.");
    }
    await document.getPage(1);
  } finally {
    await document.loadingTask.destroy();
  }
}

export function canvasScale(width: number, height: number, desired: number) {
  return Math.min(
    desired,
    8192 / width,
    8192 / height,
    Math.sqrt(16_000_000 / (width * height)),
  );
}

export async function renderPage(
  page: PDFPageProxy,
  requestedScale = 1.6,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale: canvasScale(base.width, base.height, requestedScale),
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const task = page.render({ canvas, viewport, background: "#fff" });
  const cancel = () => task.cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    await task.promise;
    signal?.throwIfAborted();
    return { canvas, viewport };
  } catch (error) {
    canvas.width = canvas.height = 0;
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

export function canvasBlob(
  canvas: HTMLCanvasElement,
  format = "image/png",
  quality?: number,
) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (result) =>
        result
          ? resolve(result)
          : reject(new Error("The browser could not encode the image.")),
      format,
      quality,
    ),
  );
}

export async function pageText(page: PDFPageProxy) {
  const content = await page.getTextContent();
  return content.items
    .flatMap((item) =>
      "str" in item ? [item.str + (item.hasEOL ? "\n" : " ")] : [],
    )
    .join("")
    .trim();
}

export async function searchDocument(
  pdf: PDFDocumentProxy,
  query: string,
  signal?: AbortSignal,
) {
  const needle = query.toLocaleLowerCase();
  const results: { page: number; count: number; excerpt: string }[] = [];
  if (!needle) return results;
  for (let i = 0; i < pdf.numPages; i++) {
    signal?.throwIfAborted();
    const text = (await pageText(await pdf.getPage(i + 1))).replace(
      /\s+/g,
      " ",
    );
    const folded = text.toLocaleLowerCase();
    const index = folded.indexOf(needle);
    if (index >= 0) {
      let count = 0;
      for (
        let cursor = index;
        cursor >= 0;
        cursor = folded.indexOf(needle, cursor + needle.length)
      )
        count++;
      results.push({
        page: i,
        count,
        excerpt: text.slice(Math.max(0, index - 24), index + 75),
      });
    }
  }
  return results;
}

export function renderedRectToPdf(matrix: Matrix, box: Box) {
  return transformBox(inverse(matrix), box);
}

export async function normalizeImage(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every(
    (value, i) => bytes[i] === value,
  );
  const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const head = new TextDecoder("ascii").decode(bytes.subarray(0, 12));
  const webp = head.startsWith("RIFF") && head.endsWith("WEBP");
  if (!(png || jpg || webp))
    throw new Error("Choose a PNG, JPEG or WebP image.");
  const image = await createImageBitmap(
    new Blob([bytes], {
      type: png ? "image/png" : jpg ? "image/jpeg" : "image/webp",
    }),
  );
  try {
    const ratio = canvasScale(image.width, image.height, 1);
    const width = Math.max(1, Math.floor(image.width * ratio));
    const height = Math.max(1, Math.floor(image.height * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("The browser could not decode the image.");
    context.drawImage(image, 0, 0, width, height);
    const format = jpg ? ("jpg" as const) : ("png" as const);
    const output =
      jpg || webp || ratio < 1
        ? new Uint8Array(
            await (
              await canvasBlob(
                canvas,
                format === "jpg" ? "image/jpeg" : "image/png",
                0.94,
              )
            ).arrayBuffer(),
          )
        : bytes;
    return {
      bytes: output,
      format,
      width,
      height,
      pixels: () =>
        Uint8Array.from(context.getImageData(0, 0, width, height).data),
    };
  } finally {
    image.close();
  }
}

export async function readFont(file: File) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (data.length < 32 || data.length > 16 * 1024 * 1024)
    throw new Error("Choose a valid TrueType font under 16 MB.");
  const header = new DataView(data.buffer);
  if (
    header.getUint32(0) !== 0x00010000 &&
    header.getUint32(0) !== 0x74727565
  ) {
    throw new Error(
      "Choose a TrueType font with glyph outlines. CFF OpenType fonts are unsupported for native editing.",
    );
  }
  return data;
}
