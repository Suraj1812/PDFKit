import { PDFDocument } from "pdf-lib";
import {
  comparableText,
  createNativeEngine,
  NativeDocument,
  replacementError,
  type TextReplacement,
} from "./native";
import {
  applyDocumentCommand,
  describeDocument,
  exportDocument,
  loadDocument,
} from "./document";
import { replaceType3Text } from "./type3-text";
import type { Request, Response } from "./worker-protocol";

let engine: ReturnType<typeof createNativeEngine> | undefined;
function nativeEngine() {
  engine ??= (async () => {
    const response = await fetch(new URL("pdfium.wasm", self.location.href));
    if (!response.ok)
      throw new Error("The local PDFium asset could not be loaded.");
    return createNativeEngine(await response.arrayBuffer());
  })().catch((error: unknown) => {
    engine = undefined;
    throw error;
  });
  return engine;
}

async function process(request: Request) {
  switch (request.op) {
    case "info": {
      const doc = await loadDocument(request.bytes);
      const native = NativeDocument.open(await nativeEngine(), request.bytes);
      try {
        return describeDocument(doc, native.signed);
      } finally {
        native.close();
      }
    }
    case "objects": {
      const doc = NativeDocument.open(await nativeEngine(), request.bytes);
      try {
        return doc.objects(request.page);
      } finally {
        doc.close();
      }
    }
    case "blank": {
      const doc = await PDFDocument.create({ updateMetadata: false });
      doc.addPage([request.width, request.height]);
      return Uint8Array.from(await doc.save());
    }
    case "apply": {
      let bytes = request.bytes;
      for (const command of request.commands) {
        if (command.type === "native") {
          const api = await nativeEngine();
          const original = bytes;
          try {
            const doc = NativeDocument.open(api, bytes);
            const expected = new Map<number, TextReplacement[]>();
            try {
              for (const { page, changes } of command.pages) {
                const replacements = doc.edit(page, changes);
                if (replacements.length) expected.set(page, replacements);
              }
              bytes = doc.save();
            } finally {
              doc.close();
            }
            if (!expected.size) continue;
            const reopened = NativeDocument.open(api, bytes);
            try {
              for (const [page, replacements] of expected) {
                const objects = new Map(
                  reopened
                    .objects(
                      page,
                      replacements.some(({ text }) => !text.trim()),
                    )
                    .map((object) => [object.index, object]),
                );
                for (const { index, text, originalFont } of replacements) {
                  const actual = objects.get(index)?.text;
                  if (
                    !actual ||
                    comparableText(actual) !== comparableText(text)
                  )
                    throw replacementError(originalFont);
                }
              }
            } finally {
              reopened.close();
            }
          } catch (error) {
            if (error instanceof WebAssembly.RuntimeError) throw error;
            const result = await replaceType3Text(api, original, command).catch(
              () => undefined,
            );
            if (!result) throw error;
            bytes = result;
          }
        } else {
          bytes = await applyDocumentCommand(bytes, command);
        }
      }
      return bytes;
    }
    case "export":
      return exportDocument(request.bytes, request.options);
  }
}

self.addEventListener("message", async ({ data }: MessageEvent<Request>) => {
  try {
    const result = await process(data);
    const payload: Response = { id: data.id, result };
    if (result instanceof Uint8Array)
      self.postMessage(payload, { transfer: [result.buffer] });
    else self.postMessage(payload);
  } catch (error) {
    self.postMessage({
      id: data.id,
      error: error instanceof Error ? error.message : String(error),
    } satisfies Response);
    if (error instanceof WebAssembly.RuntimeError) {
      engine = undefined;
    }
  }
});
