// The key store of routes.ts in the browser's IndexedDB. Browser only. In an Android WebView
// IndexedDB is kept in the app's private storage (removed with the app, or by "Clear storage").

import type { Entry, KeyStore } from "./routes.ts";

const DB = "psc-standalone";
const TABLE = "files";

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((ok, fail) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
}

export async function openStore(): Promise<KeyStore> {
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(TABLE);
  const db = await done(open);
  const table = (mode: IDBTransactionMode) => db.transaction(TABLE, mode).objectStore(TABLE);
  return {
    async get(key: string): Promise<Entry | null> {
      const v = (await done(table("readonly").get(key))) as Entry | undefined;
      return v ? { bytes: new Uint8Array(v.bytes), savedAt: v.savedAt } : null;
    },
    async has(key: string): Promise<boolean> {
      return (await done(table("readonly").count(key))) > 0;
    },
    async set(key: string, bytes: Uint8Array, savedAt?: number): Promise<void> {
      // What puts an import back (safeimport.ts) must be on the disk itself before a save is replaced.
      const tx = db.transaction(TABLE, "readwrite", { durability: key.startsWith("import/") ? "strict" : "default" });
      tx.objectStore(TABLE).put({ bytes: bytes.slice(), savedAt: savedAt ?? Date.now() }, key);
      await new Promise<void>((ok, fail) => {
        tx.oncomplete = () => ok();
        tx.onabort = () => fail(tx.error ?? new Error("could not save"));
        tx.onerror = (ev) => {
          ev.preventDefault();
          fail(tx.error ?? new Error("could not save"));
        };
      });
    },
    async delete(key: string): Promise<void> {
      const tx = db.transaction(TABLE, "readwrite");
      tx.objectStore(TABLE).delete(key);
      await new Promise<void>((ok, fail) => {
        tx.oncomplete = () => ok();
        tx.onabort = () => fail(tx.error ?? new Error("could not remove file"));
      });
    },
    async keys(prefix: string): Promise<string[]> {
      const all = (await done(table("readonly").getAllKeys())) as IDBValidKey[];
      return all
        .map(String)
        .filter((k) => k.startsWith(prefix))
        .sort();
    },
  };
}
