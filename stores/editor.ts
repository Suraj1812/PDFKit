import { create } from "zustand";
import { engine } from "@/lib/pdf/engine";
import type { Command, DocumentInfo } from "@/lib/pdf/model";
import { openPdf, verifyPdf } from "@/lib/pdf/renderer";
import { saveActiveCopy } from "@/lib/storage/preferences";
import { removeRecent, saveRecent, type SavedPdf } from "@/lib/storage/recent";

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
  storageVersion?: string;
  storageError?: string;
  info?: DocumentInfo;
};

type Store = {
  documents: EditorDocument[];
  activeId?: string;
  activate: (id: string) => void;
  open: (values: {
    name: string;
    bytes: Bytes;
    password?: string;
    sample?: boolean;
    id?: string;
    saved?: SavedPdf;
  }) => Promise<EditorDocument>;
  close: (id: string) => void;
  commit: (id: string, operation: Command) => Promise<void>;
  travel: (id: string, delta: -1 | 1) => Promise<void>;
  remember: (id: string) => Promise<void>;
  forget: (id: string) => Promise<void>;
  setSaved: (id: string, cursor: number) => Promise<void>;
};

function pagesAfter(ids: string[], count: number, command: Command) {
  switch (command.type) {
    case "reorder":
      return command.order.map((index) => ids[index]);
    case "delete":
      return ids.filter((_, i) => !command.pages.includes(i));
    case "duplicate": {
      const result = [...ids];
      result.splice(command.page + 1, 0, crypto.randomUUID());
      return result;
    }
    default:
      return [
        ...ids,
        ...Array.from({ length: Math.max(0, count - ids.length) }, () =>
          crypto.randomUUID(),
        ),
      ];
  }
}

async function documentInfo(bytes: Bytes): Promise<DocumentInfo | undefined> {
  try {
    return await engine.run("info", { bytes });
  } catch {
    return undefined;
  }
}

const locked = new Set<string>();
function begin(id: string) {
  if (locked.has(id))
    throw new Error("A document operation is already running.");
  locked.add(id);
}

async function persist(document: EditorDocument) {
  if (!document.remember) return document;
  try {
    const storageVersion = await saveRecent(document);
    return { ...document, storageVersion, storageError: undefined };
  } catch (error) {
    const storageError =
      error instanceof DOMException && error.name === "QuotaExceededError"
        ? "This browser is out of space. Your latest changes are still open."
        : error instanceof Error
          ? error.message
          : "The latest changes could not be saved on this device.";
    return { ...document, storageError };
  }
}

export const useEditor = create<Store>((set, get) => {
  const edit = (id: string, fn: (document: EditorDocument) => EditorDocument) =>
    set(({ documents }) => ({
      documents: documents.map((document) =>
        document.id === id ? fn(document) : document,
      ),
    }));

  return {
    documents: [],
    activate: (id) => {
      saveActiveCopy(
        get().documents.some((doc) => doc.id === id && doc.remember)
          ? id
          : undefined,
      );
      set({ activeId: id });
    },
    open: async ({
      name,
      bytes,
      password,
      sample = false,
      id = crypto.randomUUID(),
      saved,
    }) => {
      const existing = get().documents.find((document) => document.id === id);
      if (existing) {
        get().activate(id);
        return existing;
      }
      const pdf = await openPdf(bytes, password);
      const count = pdf.numPages;
      await pdf.loadingTask.destroy();
      if (!count) throw new Error("The PDF has no pages.");
      const pageIds = Array.from({ length: count }, () => crypto.randomUUID());
      const doc: EditorDocument = {
        id,
        name,
        bytes,
        original: bytes,
        originalIds: pageIds,
        pageIds,
        history: [],
        cursor: 0,
        sample,
        password,
        savedCursor: 0,
        ...saved?.recovery,
        remember: !!saved,
        storageVersion: saved?.version,
      };
      if (doc.pageIds.length !== count)
        throw new Error(
          "This saved workspace has an inconsistent page history.",
        );
      set(({ documents, activeId }) => ({
        documents: [...documents, doc],
        activeId: sample && activeId ? activeId : id,
      }));
      if (get().activeId === id) saveActiveCopy(doc.remember ? id : undefined);
      if (!password)
        void documentInfo(bytes).then((info) =>
          edit(id, (current) =>
            current.bytes === bytes ? { ...current, info } : current,
          ),
        );
      return doc;
    },
    close: (id) =>
      set(({ documents, activeId }) => {
        if (locked.has(id)) return {};
        const index = documents.findIndex((doc) => doc.id === id);
        const next = documents.filter((doc) => doc.id !== id);
        const active = next[Math.max(0, index - 1)];
        if (activeId === id)
          saveActiveCopy(active?.remember ? active.id : undefined);
        return {
          documents: next,
          activeId: activeId === id ? active?.id : activeId,
        };
      }),
    commit: async (id, operation) => {
      const doc = get().documents.find((item) => item.id === id);
      if (!doc) throw new Error("This document was closed.");
      if (doc.password)
        throw new Error(
          "Password-protected documents are open in read-only mode.",
        );
      begin(id);
      try {
        const bytes = await engine.run("apply", {
          bytes: doc.bytes,
          commands: [operation],
        });
        const rendered = await openPdf(bytes);
        const count = rendered.numPages;
        try {
          await rendered.getPage(1);
        } finally {
          await rendered.loadingTask.destroy();
        }
        const pageIds = pagesAfter(doc.pageIds, count, operation);
        if (pageIds.length !== count)
          throw new Error("The updated page order could not be verified.");
        const info = await documentInfo(bytes);
        const history = [
          ...doc.history.slice(0, doc.cursor),
          { operation, pageIds },
        ];
        const savedCursor = doc.savedCursor > doc.cursor ? -1 : doc.savedCursor;
        const next = await persist({
          ...doc,
          bytes,
          pageIds,
          history,
          cursor: history.length,
          info,
          savedCursor,
        });
        edit(id, () => next);
      } finally {
        locked.delete(id);
      }
    },
    travel: async (id, delta) => {
      const doc = get().documents.find((item) => item.id === id);
      if (!doc) return;
      const cursor = doc.cursor + delta;
      if (cursor < 0 || cursor > doc.history.length) return;
      begin(id);
      try {
        const pageIds = cursor
          ? doc.history[cursor - 1].pageIds
          : doc.originalIds;
        const bytes = cursor
          ? await engine.run("apply", {
              bytes: doc.original,
              commands: doc.history
                .slice(0, cursor)
                .map(({ operation }) => operation),
            })
          : doc.original;
        await verifyPdf(bytes, pageIds.length);
        const info = await documentInfo(bytes);
        const next = await persist({ ...doc, bytes, pageIds, cursor, info });
        edit(id, () => next);
      } finally {
        locked.delete(id);
      }
    },
    remember: async (id) => {
      const doc = get().documents.find((item) => item.id === id);
      if (!doc || doc.password) return;
      begin(id);
      try {
        const storageVersion = await saveRecent(doc, true);
        edit(id, (current) => ({
          ...current,
          remember: true,
          storageVersion,
          storageError: undefined,
        }));
        if (get().activeId === id) saveActiveCopy(id);
      } finally {
        locked.delete(id);
      }
    },
    forget: async (id) => {
      begin(id);
      try {
        await removeRecent(id);
        edit(id, (current) => ({
          ...current,
          remember: false,
          storageVersion: undefined,
          storageError: undefined,
        }));
        if (get().activeId === id) saveActiveCopy();
      } finally {
        locked.delete(id);
      }
    },
    setSaved: async (id, cursor) => {
      const doc = get().documents.find((item) => item.id === id);
      if (!doc || cursor !== doc.cursor) return;
      begin(id);
      try {
        const next = await persist({ ...doc, savedCursor: cursor });
        edit(id, () => next);
      } finally {
        locked.delete(id);
      }
    },
  };
});
