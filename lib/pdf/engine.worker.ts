import { PDFDocument } from "pdf-lib";
import { createNativeEngine, NativeDocument } from "./native";
import { applyDocumentCommand, describeDocument, exportDocument, loadDocument } from "./document";
import type { Request, Response } from "./worker-protocol";

let engine: ReturnType<typeof createNativeEngine> | undefined;
function nativeEngine() {
  engine ??= (async () => {
    const response = await fetch(new URL("pdfium.wasm", self.location.href));
    if (!response.ok) throw new Error("The local PDFium asset could not be loaded.");
    return createNativeEngine(await response.arrayBuffer());
  })().catch((error: unknown) => { engine = undefined; throw error; });
  return engine;
}

async function process(request: Request) {
  switch (request.op) {
    case "info": {
      const doc = await loadDocument(request.bytes);
      const native = NativeDocument.open(await nativeEngine(), request.bytes);
      try { return describeDocument(doc, native.signed); }
      finally { native.close(); }
    }
    case "objects": {
      const doc = NativeDocument.open(await nativeEngine(), request.bytes);
      try { return doc.objects(request.page); }
      finally { doc.close(); }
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
          const doc = NativeDocument.open(api, bytes);
          try {
            for (const { page, changes } of command.pages) doc.edit(page, changes);
            bytes = doc.save();
          } finally { doc.close(); }

          const reopened = NativeDocument.open(api, bytes);
          try {
            for (const { page, changes } of command.pages) {
              const objects = reopened.objects(page);
              for (const change of changes) {
                if (change.kind === "replaceText" && !objects.some((object) => object.text === change.text)) {
                  throw new Error("The replacement text failed its round-trip check. Try a compatible font.");
                }
              }
            }
          } finally { reopened.close(); }
        } else {
          bytes = await applyDocumentCommand(bytes, command);
        }
      }
      return bytes;
    }
    case "export": return exportDocument(request.bytes, request.options);
  }
}

self.addEventListener("message", async ({ data }: MessageEvent<Request>) => {
  try {
    const result = await process(data);
    const payload: Response = { id: data.id, result };
    if (result instanceof Uint8Array) self.postMessage(payload, { transfer: [result.buffer] });
    else self.postMessage(payload);
  } catch (error) {
    self.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) } satisfies Response);
    if (error instanceof WebAssembly.RuntimeError) {
      // A trapped instance is discarded so the next operation starts cleanly.
      engine = undefined;
    }
  }
});
