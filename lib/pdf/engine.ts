import { engineRoot } from "./assets";
import type { Job, Jobs, Request, Response } from "./worker-protocol";

export interface PdfEngine {
  run<K extends Job>(
    op: K,
    input: Jobs[K]["input"],
  ): Promise<Jobs[K]["output"]>;
}

class BrowserEngine implements PdfEngine {
  private worker?: Worker;
  private sequence = 0;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();

  private start() {
    if (this.worker) return this.worker;
    const worker = new Worker(engineRoot + "editor.js", {
      type: "module",
      name: "pdfkit-engine",
    });
    worker.onmessage = ({ data }: MessageEvent<Response>) => {
      const request = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.error) request?.reject(new Error(data.error));
      else request?.resolve(data.result);
    };
    const fail = () =>
      this.stop(
        new Error(
          "The PDF worker stopped. The last successful revision is still open.",
        ),
      );
    worker.onerror = fail;
    worker.onmessageerror = fail;
    this.worker = worker;
    return worker;
  }

  private stop(error: Error) {
    this.worker?.terminate();
    this.worker = undefined;
    for (const { reject } of this.pending.values()) reject(error);
    this.pending.clear();
  }

  run<K extends Job>(
    op: K,
    input: Jobs[K]["input"],
  ): Promise<Jobs[K]["output"]> {
    const worker = this.start();
    const id = ++this.sequence;
    const message = { id, op, ...input } as Request;
    const transferred =
      "bytes" in message ? [message.bytes.slice().buffer] : [];
    if ("bytes" in message) message.bytes = new Uint8Array(transferred[0]);
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as Jobs[K]["output"]),
        reject,
      });
      try {
        worker.postMessage(message, transferred);
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }
}

export const engine: PdfEngine = new BrowserEngine();
