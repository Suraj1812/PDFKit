import { create } from "zustand";
import { engine } from "@/lib/pdf/engine";
import type { Command, DocumentInfo } from "@/lib/pdf/model";
import { openPdf, verifyPdf } from "@/lib/pdf/renderer";

type Bytes = Uint8Array<ArrayBuffer>;
type Revision = { operation: Command; pageIds: string[] };

export type EditorDocument = {
  id: string;
  name: string;
  original: Bytes;
  bytes: Bytes;
  originalIds: string[];
  pageIds: string[];
  history: Revision[];
  cursor: number;
  password?: string;
  sample: boolean;
  remember: boolean;
  savedCursor: number;
  info?: DocumentInfo;
};

type Store = {
  documents: EditorDocument[];
  activeId?: string;
  activate: (id: string) => void;
  open: (values: { name: string; bytes: Bytes; password?: string; sample?: boolean; id?: string; remember?: boolean }) => Promise<EditorDocument>;
  close: (id: string) => void;
  commit: (id: string, operation: Command) => Promise<void>;
  travel: (id: string, delta: -1 | 1) => Promise<void>;
  setRemember: (id: string, remember: boolean) => void;
  setSaved: (id: string, cursor: number) => void;
};

function pagesAfter(ids: string[], count: number, command: Command) {
  switch (command.type) {
    case "reorder": return command.order.map((index) => ids[index]);
    case "delete": return ids.filter((_, i) => !command.pages.includes(i));
    case "duplicate": {
      const result = [...ids];
      result.splice(command.page + 1, 0, crypto.randomUUID());
      return result;
    }
    default: return [...ids, ...Array.from({ length: Math.max(0, count - ids.length) }, () => crypto.randomUUID())];
  }
}

async function documentInfo(bytes: Bytes): Promise<DocumentInfo | undefined> {
  try { return await engine.run("info", { bytes }); }
  catch { return undefined; }
}

const locked = new Set<string>();
function begin(id: string) {
  if (locked.has(id)) throw new Error("A document operation is already running.");
  locked.add(id);
}

export const useEditor = create<Store>((set, get) => {
  const edit = (id: string, fn: (document: EditorDocument) => EditorDocument) =>
    set(({ documents }) => ({ documents: documents.map((document) => document.id === id ? fn(document) : document) }));

  return {
    documents: [],
    activate: (id) => set({ activeId: id }),
    open: async ({ name, bytes, password, sample = false, id = crypto.randomUUID(), remember = false }) => {
      const existing = get().documents.find((document) => document.id === id);
      if (existing) {
        set({ activeId: id });
        return existing;
      }
      const pdf = await openPdf(bytes, password);
      const count = pdf.numPages;
      await pdf.loadingTask.destroy();
      if (!count) throw new Error("The PDF has no pages.");
      const pageIds = Array.from({ length: count }, () => crypto.randomUUID());
      const doc: EditorDocument = {
        id, name, bytes, original: bytes, originalIds: pageIds, pageIds, history: [], cursor: 0,
        sample, remember, password, savedCursor: 0,
      };
      set(({ documents, activeId }) => ({ documents: [...documents, doc], activeId: sample && activeId ? activeId : id }));
      if (!password) void documentInfo(bytes).then((info) => edit(id, (current) => current.bytes === bytes ? { ...current, info } : current));
      return doc;
    },
    close: (id) => set(({ documents, activeId }) => {
      if (locked.has(id)) return {};
      const index = documents.findIndex((doc) => doc.id === id);
      const next = documents.filter((doc) => doc.id !== id);
      return { documents: next, activeId: activeId === id ? next[Math.max(0, index - 1)]?.id : activeId };
    }),
    commit: async (id, operation) => {
      const doc = get().documents.find((item) => item.id === id);
      if (!doc) throw new Error("This document was closed.");
      if (doc.password) throw new Error("Password-protected documents are open in read-only mode.");
      begin(id);
      try {
        const bytes = await engine.run("apply", { bytes: doc.bytes, commands: [operation] });
        const rendered = await openPdf(bytes);
        const count = rendered.numPages;
        try { await rendered.getPage(1); }
        finally { await rendered.loadingTask.destroy(); }
        const pageIds = pagesAfter(doc.pageIds, count, operation);
        if (pageIds.length !== count) throw new Error("The updated page order could not be verified.");
        const info = await documentInfo(bytes);
        const history = [...doc.history.slice(0, doc.cursor), { operation, pageIds }];
        const savedCursor = doc.savedCursor > doc.cursor ? -1 : doc.savedCursor;
        edit(id, (current) => ({ ...current, bytes, pageIds, history, cursor: history.length, info, savedCursor }));
      } finally { locked.delete(id); }
    },
    travel: async (id, delta) => {
      const doc = get().documents.find((item) => item.id === id);
      if (!doc) return;
      const cursor = doc.cursor + delta;
      if (cursor < 0 || cursor > doc.history.length) return;
      begin(id);
      try {
        const pageIds = cursor ? doc.history[cursor - 1].pageIds : doc.originalIds;
        const bytes = cursor ? await engine.run("apply", {
          bytes: doc.original, commands: doc.history.slice(0, cursor).map(({ operation }) => operation),
        }) : doc.original;
        await verifyPdf(bytes, pageIds.length);
        const info = await documentInfo(bytes);
        edit(id, (current) => ({ ...current, bytes, pageIds, cursor, info }));
      } finally { locked.delete(id); }
    },
    setRemember: (id, remember) => edit(id, (document) => ({ ...document, remember })),
    setSaved: (id, cursor) => edit(id, (document) => ({ ...document, savedCursor: cursor })),
  };
});
