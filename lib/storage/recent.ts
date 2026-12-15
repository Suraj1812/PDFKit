import { createStore, del, entries, set } from "idb-keyval";

const database = () => createStore("pdfkit", "recent");

export type Recent = { id: string; name: string; bytes: Uint8Array<ArrayBuffer>; saved: number };

export async function listRecent() {
  return (await entries<string, Recent>(database())).map(([, item]) => item).sort((a, b) => b.saved - a.saved);
}

export async function saveRecent(record: Omit<Recent, "saved">) {
  await set(record.id, { ...record, saved: Date.now() }, database());
}

export async function removeRecent(id: string) {
  await del(id, database());
}
