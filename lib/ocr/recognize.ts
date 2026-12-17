import type { Matrix, OcrWord } from "../pdf/model";
import {
  canvasBlob,
  renderPage,
  renderedRectToPdf,
  type PDFDocumentProxy,
} from "../pdf/renderer";
import { engineRoot } from "../pdf/assets";

export async function recognizePages(
  document: PDFDocumentProxy,
  pages: number[],
  language: "eng" | "hin" | "eng+hin",
  signal: AbortSignal,
  progress: (value: number) => void,
) {
  const { createWorker } = await import("tesseract.js");
  const path = new URL(engineRoot + "ocr/", window.location.origin).href;
  signal.throwIfAborted();
  let current = 0;
  const worker = await createWorker(language.split("+"), undefined, {
    workerPath: path + "worker.min.js",
    corePath: path,
    langPath: path + "lang",
    workerBlobURL: false,
    cacheMethod: "none",
    logger: ({ status, progress: pct }) => {
      if (status === "recognizing text")
        progress((current + pct) / pages.length);
    },
  });
  const abort = () => {
    void worker.terminate();
  };
  let rejectAbort: (error: unknown) => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    rejectAbort = reject;
  });
  const cancel = () => {
    abort();
    rejectAbort(signal.reason);
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const results: { page: number; words: OcrWord[] }[] = [];
    for (const index of pages) {
      signal.throwIfAborted();
      const { canvas, viewport } = await renderPage(
        await document.getPage(index + 1),
        2,
        signal,
      );
      try {
        const image = await canvasBlob(canvas);
        const { data } = await Promise.race([
          worker.recognize(image, {}, { blocks: true, text: true }),
          aborted,
        ]);
        const words = (data.blocks ?? []).flatMap((block) =>
          block.paragraphs.flatMap((paragraph) =>
            paragraph.lines.flatMap((line) =>
              line.words.map((word) => ({
                text: word.text,
                confidence: word.confidence,
                box: renderedRectToPdf(viewport.transform as Matrix, {
                  x: word.bbox.x0,
                  y: word.bbox.y0,
                  width: word.bbox.x1 - word.bbox.x0,
                  height: word.bbox.y1 - word.bbox.y0,
                }),
              })),
            ),
          ),
        );
        results.push({ page: index, words });
        progress(++current / pages.length);
      } finally {
        canvas.width = canvas.height = 0;
      }
    }
    return results;
  } finally {
    signal.removeEventListener("abort", cancel);
    await worker.terminate();
  }
}

export async function ocrFont(language: string) {
  if (!language.includes("hin")) return;
  const result = await fetch("/fonts/NotoSansDevanagari-Regular.ttf");
  if (!result.ok) throw new Error("The local OCR font could not be loaded.");
  return new Uint8Array(await result.arrayBuffer());
}
