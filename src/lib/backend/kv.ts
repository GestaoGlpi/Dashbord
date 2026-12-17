/**
 * Armazenamento chave/valor local (IndexedDB) — usado enquanto o banco de dados
 * não está integrado. Toda a aplicação acessa dados por `workspace.ts` e `access.ts`;
 * para plugar o banco, basta reimplementar aquelas funções.
 */
const DB_NAME = "pontestur-glpi";
const STORE = "kv";
let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB indisponível"));
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function kvGet<T>(key: string): Promise<T | null> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notify(key);
}

export async function kvDelete(key: string): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notify(key);
}

/** Atualização atômica simples (read-modify-write numa transação). */
export async function kvUpdate<T>(key: string, fn: (current: T | null) => T): Promise<T> {
  const db = await open();
  const result = await new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const req = store.get(key);
    let next: T;
    let failure: unknown = null;
    req.onsuccess = () => {
      try {
        next = fn((req.result as T) ?? null);
        store.put(next, key);
      } catch (e) {
        failure = e;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(next);
    tx.onerror = () => reject(failure ?? tx.error);
    tx.onabort = () => reject(failure ?? tx.error);
  });
  notify(key);
  return result;
}

// Sincronização entre abas do mesmo navegador
const channel =
  typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("pontestur-kv") : null;
const listeners = new Set<(key: string) => void>();
channel?.addEventListener("message", (e) => listeners.forEach((l) => l(String(e.data))));

function notify(key: string) {
  channel?.postMessage(key);
  listeners.forEach((l) => l(key));
}

export function onKvChange(listener: (key: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
