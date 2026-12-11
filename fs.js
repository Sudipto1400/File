import { catOf, join, parentOf, base, ext } from './util.js';
import * as store from './store.js';

export const TRASH = '.fm_trash';
export const S = { roots: [], items: new Map(), trash: [], favs: new Set() };
export const canPick = 'showDirectoryPicker' in window;
export const key = (rid, path) => rid + ':' + path;
export const rootOf = id => S.roots.find(r => r.id === id);

export async function init() {
  S.favs = new Set(await store.get('favs', []));
  S.trash = await store.get('trash', []);
  const saved = await store.get('roots', []);
  S.roots = saved.map(r => ({ ...r, ready: false }));
  if (navigator.storage?.getDirectory && !S.roots.some(r => r.kind === 'opfs')) S.roots.push({ id: 'app', name: 'অ্যাপ স্টোরেজ', kind: 'opfs' });
  for (const r of S.roots) await connect(r, false);
}
export const saveRoots = () => store.set('roots', S.roots.filter(r => r.kind === 'device').map(({ id, name, kind, handle }) => ({ id, name, kind, handle })));

export async function connect(r, userGesture) {
  try {
    if (r.kind === 'opfs') {
      const o = await navigator.storage.getDirectory();
      r.handle = await o.getDirectoryHandle('files', { create: true });
      r.ready = true;
    } else if (r.kind === 'device') {
      let p = await r.handle.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted' && userGesture) p = await r.handle.requestPermission({ mode: 'readwrite' });
      r.ready = p === 'granted';
    } else r.ready = true;
  } catch (e) { console.warn(e); r.ready = false; }
  return r.ready;
}

export async function addDevice() {
  const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  for (const r of S.roots) if (r.kind === 'device' && await r.handle.isSameEntry(handle).catch(() => false)) {
    r.handle = handle; await connect(r, true); await saveRoots(); return r;
  }
  const r = { id: 'd' + Date.now().toString(36), name: handle.name || 'ফোল্ডার', kind: 'device', handle };
  S.roots.push(r); await connect(r, true); await saveRoots();
  return r;
}
export async function removeRoot(id) {
  S.roots = S.roots.filter(r => r.id !== id);
  for (const [k, it] of S.items) if (it.root === id) S.items.delete(k);
  await saveRoots();
}

// Read-only mode for browsers without folder access
export function addReadonly(files) {
  let r = S.roots.find(x => x.kind === 'ro');
  if (!r) { r = { id: 'ro', name: 'বাছাই করা (শুধু দেখা)', kind: 'ro', ready: true }; S.roots.push(r); }
  for (const f of files) {
    const path = f.webkitRelativePath || f.name, parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const p = parts.slice(0, i).join('/');
      S.items.set(key('ro', p), { root: 'ro', path: p, dir: parentOf(p), name: parts[i - 1], kind: 'dir', size: 0, mtime: 0, cat: 'dir' });
    }
    S.items.set(key('ro', path), { root: 'ro', path, dir: parentOf(path), name: f.name, kind: 'file', size: f.size, mtime: f.lastModified, cat: catOf(f.name), file: f });
  }
}

export async function dirHandle(rid, path, create = false) {
  let h = rootOf(rid).handle;
  for (const p of path.split('/').filter(Boolean)) h = await h.getDirectoryHandle(p, { create });
  return h;
}
export async function getFile(it) {
  if (it.file) return it.file;
  const d = await dirHandle(it.root, it.dir);
  return (await d.getFileHandle(it.name)).getFile();
}

async function walk(r, h, dir, onFile) {
  const jobs = [], subs = [];
  for await (const [name, child] of h.entries()) {
    if (name === TRASH || name.endsWith('.crswap')) continue;
    const path = join(dir, name);
    const it = { root: r.id, path, dir, name, kind: child.kind === 'directory' ? 'dir' : 'file', size: 0, mtime: 0, cat: 'dir' };
    if (it.kind === 'dir') { S.items.set(key(r.id, path), it); subs.push([child, path]); }
    else {
      it.cat = catOf(name);
      jobs.push(child.getFile().then(f => { it.size = f.size; it.mtime = f.lastModified; S.items.set(key(r.id, path), it); onFile(); }).catch(() => {}));
      if (jobs.length >= 24) await Promise.all(jobs.splice(0));
    }
  }
  await Promise.all(jobs);
  for (const [c, p] of subs) { try { await walk(r, c, p, onFile); } catch (e) { console.warn(p, e); } }
}

let queue = Promise.resolve();
export function scan(r, onFile = () => {}) {
  return queue = queue.then(async () => {
    if (!r.ready || r.kind === 'ro') return;
    for (const [k, it] of S.items) if (it.root === r.id) S.items.delete(k);
    try { await walk(r, r.handle, '', onFile); } catch (e) { console.warn(e); r.ready = false; }
  });
}

export const list = () => [...S.items.values()];
export const children = (rid, dir) => list().filter(i => i.root === rid && i.dir === dir);
export const under = (rid, path) => list().filter(i => i.root === rid && i.path.startsWith(path + '/'));
export const sizeOf = it => it.kind === 'file' ? it.size : under(it.root, it.path).reduce((a, i) => a + i.size, 0);

// ---------- operations ----------
export async function exists(d, name) {
  try { await d.getFileHandle(name); return true; }
  catch (e) { if (e.name === 'TypeMismatchError') return true; if (e.name !== 'NotFoundError') throw e; }
  try { await d.getDirectoryHandle(name); return true; }
  catch (e) { if (e.name === 'TypeMismatchError') return true; if (e.name !== 'NotFoundError') throw e; }
  return false;
}
export async function uniqueName(d, name, isDir = false) {
  let n = name, i = 1;
  while (await exists(d, n)) n = isDir || !ext(name) ? `${name} (${i++})` : `${base(name)} (${i++})${name.slice(base(name).length)}`;
  return n;
}
export function checkName(n) {
  if (!n || n === '.' || n === '..' || /[\/\\:*?"<>|\x00-\x1f]/.test(n) || n.toLowerCase() === TRASH) throw new Error('এই নামটি ব্যবহার করা যাবে না');
  return n;
}
export async function writeFile(d, name, data) {
  const h = await d.getFileHandle(name, { create: true });
  const w = await h.createWritable();
  try {
    if (data instanceof ReadableStream) await data.pipeTo(w);
    else { await w.write(data); await w.close(); }
  } catch (e) { await w.abort().catch(() => {}); throw e; }
  return h;
}
// copy file or folder; verifies every file's size before reporting success
export async function copyEntry(fromDir, name, kind, toDir, newName) {
  if (kind === 'file') {
    const f = await (await fromDir.getFileHandle(name)).getFile();
    try {
      const h = await writeFile(toDir, newName, f);
      if ((await h.getFile()).size !== f.size) throw new Error('কপি অসম্পূর্ণ');
    } catch (e) { await toDir.removeEntry(newName).catch(() => {}); throw e; }
  } else {
    const src = await fromDir.getDirectoryHandle(name);
    const dst = await toDir.getDirectoryHandle(newName, { create: true });
    try { for await (const [n, c] of src.entries()) await copyEntry(src, n, c.kind, dst, n); }
    catch (e) { await toDir.removeEntry(newName, { recursive: true }).catch(() => {}); throw e; }
  }
}
export async function transfer(it, toRid, toPath, move) {
  if (it.kind === 'dir' && it.root === toRid && (toPath === it.path || toPath.startsWith(it.path + '/'))) throw new Error('ফোল্ডার নিজের ভেতরে রাখা যায় না');
  if (move && it.root === toRid && it.dir === toPath) return it.name;
  const from = await dirHandle(it.root, it.dir), to = await dirHandle(toRid, toPath);
  const name = await uniqueName(to, it.name, it.kind === 'dir');
  await copyEntry(from, it.name, it.kind, to, name);
  if (move) { await from.removeEntry(it.name, { recursive: true }); drop(it); }
  return name;
}
export async function rename(it, newName) {
  checkName(newName);
  if (newName === it.name) return;
  const d = await dirHandle(it.root, it.dir);
  const caseOnly = newName.toLowerCase() === it.name.toLowerCase();
  if (!caseOnly && await exists(d, newName)) throw new Error('এই নামে আগেই কিছু আছে');
  let from = it.name;
  if (caseOnly) { // Android storage ignores letter case, so go through a temporary name
    const tmp = await uniqueName(d, it.name + '.renaming', it.kind === 'dir');
    await copyEntry(d, from, it.kind, d, tmp); await d.removeEntry(from, { recursive: true }); from = tmp;
  }
  await copyEntry(d, from, it.kind, d, newName);
  await d.removeEntry(from, { recursive: true });
  const oldK = key(it.root, it.path);
  if (S.favs.delete(oldK)) { S.favs.add(key(it.root, join(it.dir, newName))); await saveFavs(); }
}
function drop(it) {
  S.items.delete(key(it.root, it.path));
  if (it.kind === 'dir') for (const c of under(it.root, it.path)) S.items.delete(key(c.root, c.path));
}
export async function remove(it) {
  const d = await dirHandle(it.root, it.dir);
  await d.removeEntry(it.name, { recursive: true });
  drop(it);
  if (S.favs.delete(key(it.root, it.path))) await saveFavs();
}
export async function toTrash(it) {
  const t = await rootOf(it.root).handle.getDirectoryHandle(TRASH, { create: true });
  const from = await dirHandle(it.root, it.dir);
  const tname = await uniqueName(t, Date.now().toString(36) + '_' + it.name, it.kind === 'dir');
  const size = sizeOf(it);
  await copyEntry(from, it.name, it.kind, t, tname);
  S.trash.push({ root: it.root, tname, name: it.name, dir: it.dir, kind: it.kind, size, at: Date.now() });
  await store.set('trash', S.trash);
  await from.removeEntry(it.name, { recursive: true });
  drop(it);
}
export async function restore(t) {
  const bin = await rootOf(t.root).handle.getDirectoryHandle(TRASH);
  const to = await dirHandle(t.root, t.dir, true);
  const name = await uniqueName(to, t.name, t.kind === 'dir');
  await copyEntry(bin, t.tname, t.kind, to, name);
  await bin.removeEntry(t.tname, { recursive: true });
  await forget(t);
}
export async function purge(t) {
  const bin = await rootOf(t.root).handle.getDirectoryHandle(TRASH);
  await bin.removeEntry(t.tname, { recursive: true }).catch(e => { if (e.name !== 'NotFoundError') throw e; });
  await forget(t);
}
async function forget(t) { S.trash.splice(S.trash.indexOf(t), 1); await store.set('trash', S.trash); }

export const saveFavs = () => store.set('favs', [...S.favs]);
export async function toggleFav(it) { const k = key(it.root, it.path); S.favs.has(k) ? S.favs.delete(k) : S.favs.add(k); await saveFavs(); }
