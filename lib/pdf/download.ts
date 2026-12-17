import type { Box, Matrix } from "./model";
import { transformBox } from "./coordinates";
import {
  canvasBlob,
  renderPage,
  verifyPdf,
  type PDFDocumentProxy,
} from "./renderer";

export function download(
  data: Blob | Uint8Array<ArrayBuffer>,
  name: string,
  type = "application/pdf",
) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_");
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function sanitizedExport(
  source: PDFDocumentProxy,
  redactions: Record<number, Box[]>,
  signal: AbortSignal,
  progress: (current: number) => void,
) {
  const { PDFDocument } = await import("pdf-lib");
  const result = await PDFDocument.create({ updateMetadata: false });
  for (let i = 0; i < source.numPages; i++) {
    signal.throwIfAborted();
    const original = await source.getPage(i + 1);
    const { canvas, viewport } = await renderPage(original, 2, signal);
    try {
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("The page bitmap could not be created.");
      ctx.fillStyle = "#000";
      for (const box of redactions[i] ?? []) {
        const area = transformBox(viewport.transform as Matrix, box);
        ctx.fillRect(
          Math.floor(area.x) - 1,
          Math.floor(area.y) - 1,
          Math.ceil(area.width) + 3,
          Math.ceil(area.height) + 3,
        );
      }
      const image = await result.embedPng(
        await (await canvasBlob(canvas)).arrayBuffer(),
      );
      const size = original.getViewport({ scale: 1 });
      result.addPage([size.width, size.height]).drawImage(image, {
        x: 0,
        y: 0,
        width: size.width,
        height: size.height,
      });
      progress(i + 1);
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
  signal.throwIfAborted();
  const bytes = Uint8Array.from(await result.save());
  await verifyPdf(bytes, source.numPages);
  return bytes;
}
