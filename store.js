// IndexedDB key-value store (name is unique so other apps on the same github.io origin don't collide)
let dbp;
const db = () => dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open('filegHor-db', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const run = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('kv', mode), q = fn(t.objectStore('kv'));
    t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => rej(t.error);
  });
};
export const get = async (k, d) => (await run('readonly', s => s.get(k))) ?? d;
export const set = (k, v) => run('readwrite', s => s.put(v, k));
