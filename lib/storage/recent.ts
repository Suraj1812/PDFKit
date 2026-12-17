import {
  createStore,
  delMany,
  get,
  getMany,
  keys,
  promisifyRequest,
} from "idb-keyval";
import type { EditorDocument } from "@/stores/editor";

const database = createStore("pdfkit", "recent");
const summaryKey = (id: string) => `summary:${id}`;
type History = Pick<
  EditorDocument,
  "original" | "originalIds" | "pageIds" | "history" | "cursor" | "savedCursor"
>;
export type Recent = { id: string; name: string; saved: number; size: number };
export type SavedPdf = Omit<Recent, "size"> & {
  bytes: Uint8Array<ArrayBuffer>;
  recovery?: History;
  version?: string;
};
type Summary = Recent & { version?: string };

export function readRecent(id: string) {
  return get<SavedPdf>(id, database);
}

export async function listRecent(): Promise<Recent[]> {
  const all = await keys<string>(database);
  const ids = all.filter(
    (id) => typeof id === "string" && !id.startsWith("summary:"),
  );
  const summaries = await getMany<Summary>(ids.map(summaryKey), database);
  const records = await Promise.all(
    ids.map(async (id, index) => {
      if (summaries[index]) return summaries[index];
      const old = await readRecent(id);
      if (old)
        return {
          id: old.id,
          name: old.name,
          saved: old.saved,
          size: old.bytes.byteLength,
        };
    }),
  );
  return records
    .filter((record) => record !== undefined)
    .sort((a, b) => b.saved - a.saved);
}

export async function saveRecent(document: EditorDocument, explicit = false) {
  const {
    id,
    name,
    bytes,
    original,
    originalIds,
    pageIds,
    history,
    cursor,
    savedCursor,
  } = document;
  const saved = Date.now();
  const version = crypto.randomUUID();
  const record: SavedPdf = {
    id,
    name,
    bytes,
    saved,
    version,
    recovery: { original, originalIds, pageIds, history, cursor, savedCursor },
  };
  const summary: Summary = { id, name, saved, version, size: bytes.byteLength };
  const written = await database("readwrite", async (store) => {
    if (!explicit) {
      const [previous, key]: [Summary | undefined, IDBValidKey | undefined] =
        await Promise.all([
          promisifyRequest(store.get(summaryKey(id))),
          promisifyRequest(store.getKey(id)),
        ]);
      if (!key || previous?.version !== document.storageVersion) return false;
    }
    store.put(record, id);
    store.put(summary, summaryKey(id));
    await promisifyRequest(store.transaction);
    return true;
  });
  if (!written)
    throw new Error(
      "The saved copy changed in another tab. Your latest changes are still open.",
    );
  return version;
}

export async function removeRecent(id: string) {
  await delMany([id, summaryKey(id)], database);
}
