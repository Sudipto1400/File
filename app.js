import { $, $$, esc, bn, size, date, ext, base, join, parentOf, CATS, isText, toast, layers, sheet, ask, prompt_, progress } from './util.js';
import * as F from './fs.js';
import * as store from './store.js';
import * as M from './media.js';
import { makeZip, readZip } from './zip.js';

const S = F.S;
const set = { theme: 'auto', grid: false, hidden: false, sort: 'name', asc: true, big: 100 };
const V = { tab: 'home', root: null, dir: '', seg: null, q: '', an: 'cat', anRoot: null, anDir: '' };
const sel = new Set();
let clip = null, shown = [], limit = 150, scanning = false, installEvt = null, dupes = null;

const view = $('#view'), top_ = $('#top');
const visible = i => set.hidden || !('/' + i.path).includes('/.');
const all = () => F.list().filter(visible);
const files = () => all().filter(i => i.kind === 'file');
const itemOf = k => S.items.get(k);
const selected = () => [...sel].map(itemOf).filter(Boolean);
const writable = rid => F.rootOf(rid)?.kind !== 'ro';

const SEGS = {
  ...Object.fromEntries(Object.entries(CATS).map(([k, v]) => [k, { ...v, f: i => i.cat === k }])),
  recent: { n: 'সাম্প্রতিক', e: '🕘', c: '#2f8fd0', f: i => Date.now() - i.mtime < 14 * 864e5, sort: 'date' },
  big: { n: 'বড় ফাইল', e: '🐘', c: '#a0522d', f: i => i.size >= set.big * 1048576, sort: 'size' },
  download: { n: 'ডাউনলোড', e: '⬇️', c: '#2e8b57', f: i => /(^|\/)downloads?\//i.test('/' + F.rootOf(i.root).name + '/' + i.path) },
  shot: { n: 'স্ক্রিনশট', e: '📱', c: '#5b6abf', f: i => i.cat === 'image' && /screenshot/i.test(i.path) },
  camera: { n: 'ক্যামেরা', e: '📷', c: '#c06090', f: i => (i.cat === 'image' || i.cat === 'video') && /(^|\/)(camera|dcim)\//i.test('/' + F.rootOf(i.root).name + '/' + i.path) },
  wa: { n: 'WhatsApp', e: '💬', c: '#25a05a', f: i => /whatsapp/i.test(F.rootOf(i.root).name + '/' + i.path) },
  fav: { n: 'ফেভারিট', e: '⭐', c: '#d4a017', f: i => S.favs.has(F.key(i.root, i.path)), dirs: true }
};

// ---------- rendering ----------
function header(title, { back = false, tools = '', search = false } = {}) {
  top_.innerHTML = `<div class="bar">${back ? '<button class="ib" data-do="back">←</button>' : ''}<h1>${esc(title)}</h1>${tools}</div>${search ? `<input class="search" id="q" type="search" placeholder="🔎 নাম দিয়ে খুঁজুন…" value="${esc(V.q)}">` : ''}`;
  const q = $('#q', top_);
  if (q) q.oninput = () => { V.q = q.value; limit = 150; body(); };
}
const empty = (e, t, extra = '') => `<div class="empty"><span class="e">${e}</span>${t}${extra}</div>`;

function render() {
  $('#tabs').innerHTML = [['home', '🏠', 'হোম'], ['files', '📁', 'ফাইল'], ['analyze', '📊', 'বিশ্লেষণ'], ['trash', '🗑️', 'রিসাইকেল'], ['settings', '⚙️', 'সেটিংস']]
    .map(([k, e, n]) => `<button data-tab="${k}" class="${V.tab === k ? 'on' : ''}"><span>${e}</span>${n}</button>`).join('');
  const tools = `<button class="ib" data-do="sort">⇅</button><button class="ib" data-do="grid">${set.grid ? '☰' : '▦'}</button>`;
  if (V.seg) header(SEGS[V.seg].n, { back: true, tools, search: true });
  else if (V.tab === 'home') header('ফাইল ঘর', { tools: `${scanning ? '<small class="mut" id="sc">স্ক্যান…</small>' : '<button class="ib" data-do="rescan">⟳</button>'}`, search: true });
  else if (V.tab === 'files') header(V.root ? (V.dir.split('/').pop() || F.rootOf(V.root).name) : 'ফাইল', { back: !!V.root, tools: tools + (V.root && writable(V.root) ? '<button class="ib" data-do="add">➕</button>' : ''), search: !!V.root });
  else header({ analyze: 'স্পেস অ্যানালাইজার', trash: 'রিসাইকেল বিন', settings: 'সেটিংস' }[V.tab]);
  body();
}

function body() {
  if (V.seg) return listing(files().filter(SEGS[V.seg].f).concat(SEGS[V.seg].dirs ? all().filter(i => i.kind === 'dir' && SEGS[V.seg].f(i)) : []), SEGS[V.seg].sort);
  if (V.tab === 'home') return V.q ? listing(all().filter(matches)) : home();
  if (V.tab === 'files') return V.root ? folder() : rootsView();
  ({ analyze, trash: trashView, settings: settingsView })[V.tab]();
  selbar();
}
const matches = i => i.name.toLowerCase().includes(V.q.toLowerCase());

function rootCards() {
  return S.roots.map(r => {
    const its = files().filter(i => i.root === r.id);
    return `<div class="row" data-root="${r.id}"><div class="th">${r.kind === 'device' ? '📱' : r.kind === 'opfs' ? '🧰' : '👁️'}</div>
      <div class="nm"><b>${esc(r.name)}</b><small>${r.ready ? `${bn(its.length)}টি ফাইল · ${size(its.reduce((a, i) => a + i.size, 0))}` : '🔒 আবার অনুমতি দিতে ট্যাপ করুন'}</small></div>
      ${r.kind === 'device' ? `<button class="ib" data-unlink="${r.id}">✕</button>` : '<span class="ib">›</span>'}</div>`;
  }).join('');
}
const addButtons = () => F.canPick
  ? '<div class="btns"><button class="btn" data-do="addroot">＋ ফোনের ফোল্ডার যোগ করুন</button></div>'
  : '<div class="btns"><button class="btn" data-do="rofiles">ফাইল বাছাই</button><button class="btn sec" data-do="rodir">ফোল্ডার বাছাই</button></div><p class="mut" style="margin-top:8px">এই ব্রাউজার ফোল্ডারে লেখার অনুমতি দেয় না। পূর্ণ সুবিধার জন্য Android বা কম্পিউটারে নতুন Chrome ব্যবহার করুন।</p>';

function rootsView() {
  view.innerHTML = `<h2>স্টোরেজ</h2><div class="list">${rootCards()}</div>${addButtons()}`;
  selbar();
}

function home() {
  const fs = files(), total = fs.reduce((a, i) => a + i.size, 0);
  const by = {}; for (const i of fs) (by[i.cat] ||= { n: 0, s: 0 }), by[i.cat].n++, by[i.cat].s += i.size;
  const locked = S.roots.filter(r => !r.ready);
  const hasDevice = S.roots.some(r => r.kind !== 'opfs');
  view.innerHTML = `
   ${locked.length ? `<button class="btn" data-do="unlock" style="width:100%;margin-bottom:10px">🔓 ${bn(locked.length)}টি ফোল্ডারে আবার অনুমতি দিন</button>` : ''}
   ${!hasDevice ? `<div class="card"><b>শুরু করুন</b><p class="mut">DCIM, Pictures, Movies, Music, Documents ফোল্ডারগুলো একটা একটা করে যোগ করুন। Android ফোনের মূল স্টোরেজ ও Download ফোল্ডার সরাসরি বাছাই করতে দেয় না; Download-এর ভেতরে একটি সাব-ফোল্ডার বাছাই করা যায়।</p>${addButtons()}</div>` : ''}
   <div class="card hero"><small>যোগ করা ফোল্ডারে মোট</small><big>${size(total)}</big><small>${bn(fs.length)}টি ফাইল</small>
     <div class="meter">${Object.entries(by).map(([k, v]) => `<i style="width:${v.s / (total || 1) * 100}%;background:${CATS[k].c}"></i>`).join('')}</div></div>
   <h2>সেগমেন্ট</h2><div class="grid4">${Object.entries(SEGS).map(([k, s]) => {
    const x = fs.filter(s.f);
    return `<button class="seg" data-seg="${k}" style="--c:${s.c}"><span class="e">${s.e}</span><b>${s.n}</b><small>${bn(x.length)} · ${size(x.reduce((a, i) => a + i.size, 0))}</small></button>`;
  }).join('')}</div>
   <h2>স্টোরেজ</h2><div class="list">${rootCards()}</div>${hasDevice ? addButtons() : ''}`;
  selbar();
}

function sorted(list, force) {
  const by = force || set.sort, dir = force ? -1 : set.asc ? 1 : -1;
  const f = { name: (a, b) => a.name.localeCompare(b.name, 'bn', { numeric: true }), size: (a, b) => a.size - b.size, date: (a, b) => a.mtime - b.mtime, type: (a, b) => ext(a.name).localeCompare(ext(b.name)) || a.name.localeCompare(b.name) }[by];
  return list.sort((a, b) => (a.kind === 'dir' ? 0 : 1) - (b.kind === 'dir' ? 0 : 1) || f(a, b) * dir);
}

const row = i => {
  const k = F.key(i.root, i.path), e = i.kind === 'dir' ? '📁' : CATS[i.cat].e;
  const th = `<div class="th" ${i.cat === 'image' || i.cat === 'video' ? `data-thumb="${esc(k)}"` : ''}>${e}</div>`;
  const meta = i.kind === 'dir' ? `${bn(F.children(i.root, i.path).filter(visible).length)}টি আইটেম` : `${size(i.size)} · ${date(i.mtime)}`;
  const c = sel.has(k) ? ' sel' : '';
  return set.grid
    ? `<div class="tile${c}" data-k="${esc(k)}">${th}<b>${esc(i.name)}</b><small>${i.kind === 'dir' ? meta : size(i.size)}</small></div>`
    : `<div class="row${c}" data-k="${esc(k)}">${th}<div class="nm"><b>${esc(i.name)}</b><small>${meta}${V.q || V.seg ? ' · ' + esc(join(F.rootOf(i.root).name, i.dir)) : ''}</small></div><button class="ib" data-more="${esc(k)}">⋮</button></div>`;
};

function listing(list, force, prefix = '') {
  if (V.q) list = list.filter(matches);
  shown = sorted(list, force);
  view.innerHTML = prefix + (shown.length
    ? `<div class="${set.grid ? 'tiles' : 'list'}">${shown.slice(0, limit).map(row).join('')}</div>${shown.length > limit ? '<div class="btns" id="more"><button class="btn sec" data-do="more">আরও দেখান</button></div>' : ''}`
    : empty('📭', 'এখানে কিছু নেই'));
  lazy(); selbar();
}

function folder() {
  const r = F.rootOf(V.root);
  if (!r) { V.root = null; return render(); }
  const parts = V.dir ? V.dir.split('/') : [];
  const crumbs = `<div class="crumbs"><button data-go="">${esc(r.name)}</button>${parts.map((p, i) => `›<button data-go="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</button>`).join('')}</div>`;
  const list = V.q ? all().filter(i => i.root === V.root && (!V.dir || i.path.startsWith(V.dir + '/'))) : all().filter(i => i.root === V.root && i.dir === V.dir);
  listing(list, null, crumbs);
}

// ---------- thumbnails ----------
const thumbs = new Map(); let tq = [], busy = 0;
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); tq.push(e.target); pump(); } }), { rootMargin: '300px' });
function lazy() { io.disconnect(); tq = []; $$('[data-thumb]', view).forEach(el => io.observe(el)); }
async function pump() {
  while (busy < 3 && tq.length) {
    const el = tq.shift(); if (!el.isConnected) continue;
    busy++;
    thumb(itemOf(el.dataset.thumb)).then(u => { if (u && el.isConnected) el.innerHTML = `<img src="${u}" alt="">`; }).catch(() => {}).finally(() => { busy--; pump(); });
  }
}
async function thumb(it) {
  if (!it) return;
  const id = F.key(it.root, it.path) + it.mtime + ':' + it.size;
  if (thumbs.has(id)) return thumbs.get(id);
  const f = await F.getFile(it);
  const c = document.createElement('canvas');
  if (it.cat === 'image') {
    if (ext(it.name) === 'svg' || f.size > 40e6) return;
    const b = await createImageBitmap(f, { resizeWidth: 220, resizeQuality: 'medium' });
    c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); b.close();
  } else {
    const u = URL.createObjectURL(f), v = document.createElement('video');
    try {
      v.muted = true; v.preload = 'metadata'; v.src = u;
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; setTimeout(rej, 5000); v.load(); });
      await new Promise(res => { v.onseeked = res; setTimeout(res, 2000); v.currentTime = Math.min(1, (v.duration || 2) / 2); });
      c.width = 220; c.height = 220 * v.videoHeight / v.videoWidth || 220; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); }
  }
  const blob = await new Promise(r => c.toBlob(r, 'image/webp', .7));
  const url = URL.createObjectURL(blob);
  thumbs.set(id, url);
  if (thumbs.size > 500) { const [k, u] = thumbs.entries().next().value; thumbs.delete(k); URL.revokeObjectURL(u); }
  return url;
}

// ---------- scanning ----------
async function rescan(ids) {
  scanning = true; dupes = null; let n = 0;
  render();
  for (const r of S.roots) if (!ids || ids.has(r.id)) await F.scan(r, () => { const s = $('#sc'); if (s && ++n % 50 === 0) s.textContent = 'স্ক্যান ' + bn(n); });
  scanning = false;
  for (const k of sel) if (!S.items.has(k)) sel.delete(k);
  render();
}

// ---------- operations ----------
async function batch(title, items, fn) {
  const p = progress(title); let ok = 0, err = '';
  for (let i = 0; i < items.length && !p.cancelled; i++) {
    p.set(i, items.length, items[i].name);
    try { await fn(items[i]); ok++; } catch (e) { console.warn(e); err = e.name === 'QuotaExceededError' ? 'জায়গা নেই' : e.message; }
  }
  p.done();
  return { ok, err };
}
const report = (r, word) => toast(`${bn(r.ok)}টি ${word}${r.err ? ' · সমস্যা: ' + r.err : ''}`);
const rootsOf = items => new Set(items.map(i => i.root));
function clearSel() { sel.clear(); }

function deleteSheet(items) {
  if (!items.length) return;
  if (items.some(i => !writable(i.root))) return toast('শুধু-দেখা মোডে ডিলিট করা যায় না');
  const s = items.reduce((a, i) => a + F.sizeOf(i), 0);
  const l = sheet(`<h3>${items.length === 1 ? esc(items[0].name) : bn(items.length) + 'টি আইটেম'} ডিলিট করবেন?</h3><p class="mut">${size(s)}। রিসাইকেল বিনে রাখলে ফেরত আনা যায়, তবে বিন খালি না করা পর্যন্ত জায়গা খালি হয় না।</p>
    <div class="btns"><button class="btn sec" id="t">🗑️ রিসাইকেল বিনে</button><button class="btn bad" id="p">স্থায়ীভাবে ডিলিট</button><button class="btn sec" data-x>বাতিল</button></div>`);
  const go = async (fn, word) => { l.close(); const r = await batch('ডিলিট হচ্ছে', items, fn); clearSel(); dupes = null; render(); report(r, word); };
  $('#t', l.el).onclick = () => go(F.toTrash, 'বিনে গেছে');
  $('#p', l.el).onclick = () => go(F.remove, 'ডিলিট হয়েছে');
}

async function renameItem(it) {
  const n = await prompt_('নতুন নাম', it.name); if (!n) return;
  try { await F.rename(it, n); clearSel(); await rescan(new Set([it.root])); } catch (e) { toast(e.message); }
}

function setClip(items, move) {
  clip = { items, move }; clearSel(); V.seg = null; V.q = ''; V.tab = 'files'; render();
  toast('যে ফোল্ডারে রাখবেন সেখানে গিয়ে "পেস্ট" চাপুন');
}
async function paste() {
  const { items, move } = clip, root = V.root, dir = V.dir;
  const r = await batch(move ? 'সরানো হচ্ছে' : 'কপি হচ্ছে', items, i => F.transfer(i, root, dir, move));
  clip = null; await rescan(new Set([root, ...items.map(i => i.root)])); report(r, move ? 'সরানো হয়েছে' : 'কপি হয়েছে');
}

async function zipItems(items) {
  const name = await prompt_('জিপ ফাইলের নাম', (items.length === 1 ? base(items[0].name) : 'archive') + '.zip'); if (!name) return;
  const list = [];
  for (const it of items) {
    const inner = it.kind === 'file' ? [it] : F.under(it.root, it.path).filter(i => i.kind === 'file');
    for (const f of inner) list.push({ name: f.path.slice(it.dir ? it.dir.length + 1 : 0), get: () => F.getFile(f) });
  }
  if (!list.length) return toast('জিপ করার মতো ফাইল নেই');
  const seen = new Map(); // same name from different folders
  for (const f of list) { const n = seen.get(f.name) || 0; seen.set(f.name, n + 1); if (n) f.name = `${n}_${f.name}`; }
  const p = progress('জিপ হচ্ছে');
  try {
    const blob = await makeZip(list, (i, n, t) => { p.set(i, n, t); return !p.cancelled; });
    if (blob) {
      const it = items[0].root === 'ro' ? null : items[0];
      if (!it) M.download(blob, name);
      else {
        const d = await F.dirHandle(it.root, it.dir);
        await F.writeFile(d, await F.uniqueName(d, F.checkName(name)), blob);
        clearSel(); await rescan(new Set([it.root]));
      }
      toast('জিপ তৈরি হয়েছে');
    }
  } catch (e) { toast(e.message); }
  p.done();
}
async function unzip(it) {
  if (!writable(it.root)) return toast('শুধু-দেখা মোডে খোলা যায় না');
  let p;
  try {
    const entries = await readZip(await F.getFile(it));
    const total = entries.reduce((a, e) => a + e.size, 0);
    if (!await ask('আনজিপ করবেন?', `${bn(entries.length)}টি আইটেম, খোলার পর ${size(total)}`, 'আনজিপ')) return;
    const parent = await F.dirHandle(it.root, it.dir);
    const folderName = await F.uniqueName(parent, base(it.name), true);
    const out = await parent.getDirectoryHandle(folderName, { create: true });
    p = progress('আনজিপ হচ্ছে'); let skipped = 0;
    for (let i = 0; i < entries.length && !p.cancelled; i++) {
      const e = entries[i]; p.set(i, entries.length, e.name);
      const parts = e.name.split('/').filter(x => x && x !== '.');
      const isDir = e.name.endsWith('/');
      try {
        if (!parts.length || parts.includes('..') || e.name.includes('\\') || (!isDir && !e.supported)) throw new Error('skip');
        const fname = isDir ? null : parts.pop();
        let d = out; for (const s of parts) d = await d.getDirectoryHandle(s, { create: true });
        if (fname) await F.writeFile(d, await F.uniqueName(d, fname), await e.stream());
      } catch (x) { console.warn(e.name, x); skipped++; }
    }
    toast(skipped ? `${bn(skipped)}টি ফাইল খোলা যায়নি` : 'আনজিপ হয়েছে');
  } catch (e) { toast(e.message); }
  p?.done(); await rescan(new Set([it.root]));
}

function details(it) {
  const s = F.sizeOf(it);
  const l = sheet(`<h3>${esc(it.name)}</h3>${[['ধরন', it.kind === 'dir' ? 'ফোল্ডার' : CATS[it.cat].n + (ext(it.name) ? ' (.' + ext(it.name) + ')' : '')], ['সাইজ', size(s) + ' (' + bn(s) + ' বাইট)'], ['পরিবর্তন', it.mtime ? new Date(it.mtime).toLocaleString('bn-BD') : '—'], ['অবস্থান', join(F.rootOf(it.root).name, it.dir) || '/']].map(([a, b]) => `<div class="kv"><span>${a}</span><span>${esc(b)}</span></div>`).join('')}<p class="mut" id="dim"></p><div class="btns"><button class="btn sec" data-x>বন্ধ</button></div>`);
  if (it.cat === 'image') F.getFile(it).then(createImageBitmap).then(b => { $('#dim', l.el).textContent = `মাপ: ${bn(b.width)} × ${bn(b.height)} px`; b.close(); }).catch(() => {});
}

function menu(it) {
  const w = writable(it.root), fav = S.favs.has(F.key(it.root, it.path));
  const opts = [
    ['open', '📂', 'খুলুন'],
    it.dir !== undefined && (V.seg || V.q || V.tab === 'analyze') && ['locate', '📍', 'ফোল্ডারে যান'],
    ['fav', '⭐', fav ? 'ফেভারিট থেকে সরান' : 'ফেভারিটে রাখুন'],
    M.canCompress(it) && ['compress', '🗜️', 'ছবি কমপ্রেস'],
    it.kind === 'file' && ['share', '↗️', 'শেয়ার'],
    it.kind === 'file' && ['save', '⬇️', 'ডাউনলোড / এক্সপোর্ট'],
    w && ['rename', '✏️', 'নাম বদলান'],
    w && ['copy', '📋', 'কপি'], w && ['move', '✂️', 'সরান (মুভ)'],
    w && ['zip', '📚', 'জিপ করুন'],
    w && ext(it.name) === 'zip' && ['unzip', '📤', 'আনজিপ'],
    ['info', 'ℹ️', 'বিস্তারিত'],
    w && ['del', '🗑️', 'ডিলিট']
  ].filter(Boolean);
  const l = sheet(`<h3>${esc(it.name)}</h3>${opts.map(([a, e, t]) => `<button class="opt" data-a="${a}"><span>${e}</span>${t}</button>`).join('')}`);
  l.el.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    l.close();
    if (a === 'open') open(it);
    else if (a === 'locate') { V.tab = 'files'; V.seg = null; V.q = ''; V.root = it.root; V.dir = it.dir; clearSel(); render(); }
    else if (a === 'fav') { await F.toggleFav(it); render(); }
    else if (a === 'compress') M.compressSheet([it], rescan);
    else if (a === 'share') M.share([it]);
    else if (a === 'save') M.download(await F.getFile(it), it.name);
    else if (a === 'rename') renameItem(it);
    else if (a === 'copy') setClip([it], false);
    else if (a === 'move') setClip([it], true);
    else if (a === 'zip') zipItems([it]);
    else if (a === 'unzip') unzip(it);
    else if (a === 'info') details(it);
    else if (a === 'del') deleteSheet([it]);
  });
}

async function open(it) {
  if (it.kind === 'dir') { V.tab = 'files'; V.seg = null; V.q = ''; V.root = it.root; V.dir = it.path; limit = 150; clearSel(); render(); scrollTo(0, 0); return; }
  const same = c => { const q = shown.filter(i => i.kind === 'file' && i.cat === c); return q.includes(it) ? q : [it]; };
  try {
    if (it.cat === 'image' || it.cat === 'video') M.viewMedia(same(it.cat), it);
    else if (it.cat === 'audio') M.playAudio(same('audio'), it);
    else if (it.cat === 'pdf') await M.viewPdf(it);
    else if (isText(it.name)) await M.viewText(it, rescan);
    else if (ext(it.name) === 'zip' && writable(it.root)) await unzip(it);
    else menu(it);
  } catch (e) { console.warn(e); toast('ফাইলটি খোলা গেল না। রিফ্রেশ করে দেখুন'); }
}

// ---------- selection ----------
function selbar() {
  const b = $('#selbar'), btn = (a, e, t) => `<button data-do="${a}"><span>${e}</span>${t}</button>`;
  if (sel.size) {
    const its = selected(), w = its.every(i => writable(i.root));
    b.hidden = false;
    b.innerHTML = btn('unsel', '✕', bn(sel.size) + 'টি') + btn('selall', '☑️', 'সব') + (w ? btn('sdel', '🗑️', 'ডিলিট') + btn('scopy', '📋', 'কপি') + btn('smove', '✂️', 'সরান') + btn('szip', '📚', 'জিপ') : '') + (its.some(M.canCompress) ? btn('scomp', '🗜️', 'কমপ্রেস') : '') + btn('sshare', '↗️', 'শেয়ার');
  } else if (clip && V.tab === 'files' && V.root && !V.seg && writable(V.root)) {
    b.hidden = false;
    b.innerHTML = btn('paste', '📥', `পেস্ট (${bn(clip.items.length)})`) + btn('add', '📁', 'নতুন') + btn('noclip', '✕', 'বাতিল');
  } else b.hidden = true;
}
function toggle(k) { sel.has(k) ? sel.delete(k) : sel.add(k); const el = $$('[data-k]', view).find(e => e.dataset.k === k); el?.classList.toggle('sel', sel.has(k)); selbar(); }

// ---------- analyzer ----------
const bars = (rows, max) => rows.map(r => `<button class="hbar" ${r.attr || ''}><div><span>${esc(r.n)}</span><span>${size(r.s)}</span></div><i style="width:${r.s / (max || 1) * 100}%;${r.c ? 'background:' + r.c : ''}"></i></button>`).join('');

function analyze() {
  const tabs = [['cat', 'ধরন'], ['folder', 'ফোল্ডার'], ['top', 'সবচেয়ে বড়'], ['dup', 'ডুপ্লিকেট'], ['old', 'পুরনো'], ['empty', 'খালি']];
  const chips = `<div class="chips">${tabs.map(([k, n]) => `<button class="chip ${V.an === k ? 'on' : ''}" data-an="${k}">${n}</button>`).join('')}</div>`;
  const fs = files(), total = fs.reduce((a, i) => a + i.size, 0);
  if (V.an === 'top') return listing(fs.sort((a, b) => b.size - a.size).slice(0, 100), 'size', chips);
  if (V.an === 'old') return listing(fs.filter(i => i.mtime && Date.now() - i.mtime > 180 * 864e5), 'size', chips + '<p class="mut">৬ মাসের বেশি পুরনো ফাইল</p>');
  if (V.an === 'empty') return listing(all().filter(i => i.kind === 'file' ? i.size === 0 : !F.under(i.root, i.path).length && !F.children(i.root, i.path).length), null, chips + '<p class="mut">খালি ফাইল ও ফোল্ডার</p>');
  if (V.an === 'dup') {
    if (!dupes) { view.innerHTML = chips + `<div class="card"><p class="mut">একই বিষয়বস্তুর ফাইল খুঁজতে সাইজ মিলিয়ে, তারপর SHA-256 হ্যাশ করে দেখা হয়। ৩০০ MB-র বড় ফাইল বাদ যায়।</p><div class="btns"><button class="btn" data-do="finddup">ডুপ্লিকেট খুঁজুন</button></div></div>`; return; }
    const groups = dupes.map(g => g.filter(i => S.items.get(F.key(i.root, i.path)) === i)).filter(g => g.length > 1);
    shown = groups.flat();
    view.innerHTML = chips + (groups.length ? `<div class="card">বাড়তি কপিতে আটকে আছে <b>${size(groups.reduce((a, g) => a + g[0].size * (g.length - 1), 0))}</b><div class="btns"><button class="btn sec" data-do="seldup">প্রতি গ্রুপে একটি রেখে বাকিগুলো বাছাই</button></div></div>` + groups.slice(0, 100).map(g => `<h2>${bn(g.length)}টি × ${size(g[0].size)}</h2><div class="${set.grid ? 'tiles' : 'list'}">${g.map(row).join('')}</div>`).join('') : empty('✨', 'কোনো ডুপ্লিকেট নেই'));
    lazy(); return;
  }
  if (V.an === 'folder') {
    const ready = S.roots.filter(r => r.ready);
    if (!V.anRoot) {
      const rs = ready.map(r => ({ n: r.name, s: fs.filter(i => i.root === r.id).reduce((a, i) => a + i.size, 0), attr: `data-anroot="${r.id}"` }));
      view.innerHTML = chips + `<div class="card">${bars(rs, total)}</div>`; return;
    }
    const sums = new Map();
    for (const i of fs) if (i.root === V.anRoot && (!V.anDir || i.path.startsWith(V.anDir + '/'))) {
      const rest = i.path.slice(V.anDir ? V.anDir.length + 1 : 0), cut = rest.indexOf('/'), n = cut < 0 ? rest : rest.slice(0, cut);
      const e = sums.get(n) || { s: 0, dir: cut >= 0 }; e.s += i.size; sums.set(n, e);
    }
    const rows = [...sums].sort((a, b) => b[1].s - a[1].s).slice(0, 100).map(([n, v]) => ({ n: (v.dir ? '📁 ' : '📄 ') + n, s: v.s, attr: v.dir ? `data-andir="${esc(join(V.anDir, n))}"` : `data-more="${esc(F.key(V.anRoot, join(V.anDir, n)))}"` }));
    view.innerHTML = chips + `<div class="card"><button class="chip" data-do="anup">← উপরে</button> <b>${esc(join(F.rootOf(V.anRoot)?.name || '', V.anDir))}</b>${rows.length ? bars(rows, rows[0].s) : empty('📭', 'ফাইল নেই')}</div>`; return;
  }
  const by = Object.keys(CATS).map(k => ({ k, ...CATS[k], s: fs.filter(i => i.cat === k).reduce((a, i) => a + i.size, 0) })).filter(c => c.s).sort((a, b) => b.s - a.s);
  let off = 0;
  const arcs = by.map(c => { const p = c.s / total * 100, o = off; off += p; return `<circle r="15.915" cx="21" cy="21" fill="none" stroke="${c.c}" stroke-width="7" stroke-dasharray="${p} ${100 - p}" stroke-dashoffset="${25 - o}"/>`; }).join('');
  view.innerHTML = chips + (by.length ? `<div class="card donut"><svg viewBox="0 0 42 42">${arcs}</svg><div class="legend">${by.map(c => `<div><i style="background:${c.c}"></i>${c.n}<b>${bn(Math.round(c.s / total * 100))}%</b></div>`).join('')}</div></div><div class="card">${bars(by.map(c => ({ n: c.e + ' ' + c.n, s: c.s, c: c.c, attr: `data-seg="${c.k}"` })), by[0].s)}</div>` : empty('📊', 'আগে একটি ফোল্ডার যোগ করুন'))
    + '<div class="card" id="est"></div>';
  navigator.storage?.estimate?.().then(e => { const el = $('#est'); if (el) el.innerHTML = `<small class="mut">অ্যাপের জন্য ব্রাউজার স্টোরেজ: ${size(e.usage || 0)} ব্যবহৃত / ${size(e.quota || 0)} পর্যন্ত। ফোনের মোট খালি জায়গা ব্রাউজার জানতে দেয় না।</small>`; });
}

async function findDupes() {
  const by = new Map();
  for (const i of files()) if (i.size > 0 && i.size <= 300e6) (by.get(i.size) || by.set(i.size, []).get(i.size)).push(i);
  const cand = [...by.values()].filter(g => g.length > 1).flat();
  const p = progress('ডুপ্লিকেট খোঁজা হচ্ছে'), h = new Map();
  for (let n = 0; n < cand.length && !p.cancelled; n++) {
    const i = cand[n]; p.set(n, cand.length, i.name);
    try {
      const f = await F.getFile(i);
      const k = i.size + [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].join();
      // the same file can be reachable through two added folders: never report that as a duplicate
      if (await sameAsAny(i, h.get(k))) continue;
      (h.get(k) || h.set(k, []).get(k)).push(i);
    } catch (e) { console.warn(e); }
  }
  p.done();
  dupes = [...h.values()].filter(g => g.length > 1).map(g => g.sort((a, b) => a.mtime - b.mtime)).sort((a, b) => b[0].size - a[0].size);
  render();
}
async function sameAsAny(i, group) {
  if (!group || i.file) return false;
  const mine = await (await F.dirHandle(i.root, i.dir)).getFileHandle(i.name);
  for (const g of group) {
    if (g.root === i.root) continue;
    const other = await (await F.dirHandle(g.root, g.dir)).getFileHandle(g.name);
    if (await mine.isSameEntry(other)) return true;
  }
  return false;
}

// ---------- trash & settings ----------
function trashView() {
  const t = [...S.trash].sort((a, b) => b.at - a.at);
  view.innerHTML = t.length ? `<div class="card">${bn(t.length)}টি আইটেম · ${size(t.reduce((a, i) => a + i.size, 0))}<div class="btns"><button class="btn bad" data-do="emptybin">বিন খালি করুন</button></div></div>
    <div class="list">${t.map(i => `<div class="row"><div class="th">${i.kind === 'dir' ? '📁' : '📄'}</div><div class="nm"><b>${esc(i.name)}</b><small>${size(i.size)} · ${date(i.at)}</small></div><button class="ib" data-restore="${esc(i.tname)}">↩️</button><button class="ib" data-purge="${esc(i.tname)}">✕</button></div>`).join('')}</div>` : empty('🗑️', 'রিসাইকেল বিন খালি');
}
const ready = rid => { if (F.rootOf(rid)?.ready) return true; toast('আগে ওই ফোল্ডারটি যোগ/অনুমতি দিন'); return false; };

function settingsView() {
  view.innerHTML = `${installEvt ? '<button class="btn" data-do="install" style="width:100%;margin-bottom:10px">📲 হোম স্ক্রিনে ইনস্টল করুন</button>' : ''}
  <div class="card">
   <label>থিম<br><select id="theme" class="chip"><option value="auto">সিস্টেম অনুযায়ী</option><option value="light">লাইট</option><option value="dark">ডার্ক</option></select></label>
   <p style="margin-top:12px"><label><input type="checkbox" id="hidden"> লুকানো (.) ফাইল দেখাও</label></p>
   <p style="margin-top:12px">"বড় ফাইল" ধরা হবে<br><select id="big" class="chip">${[10, 50, 100, 500].map(n => `<option value="${n}">${bn(n)} MB বা বেশি</option>`).join('')}</select></p></div>
  <div class="card"><b>অ্যাপ স্টোরেজে ফাইল আনুন</b><p class="mut">অ্যাপের নিজস্ব ব্যক্তিগত জায়গা। ব্রাউজারের ডেটা মুছলে বা অ্যাপের স্টোরেজ ক্লিয়ার করলে এগুলোও মুছে যাবে।</p><div class="btns"><button class="btn sec" data-do="import">ফাইল ইমপোর্ট</button></div></div>
  <div class="card"><b>ইনস্টল</b><p class="mut">Chrome মেনু (⋮) → "Add to Home screen" বা "Install app"।</p></div>`;
  $('#theme').value = set.theme; $('#hidden').checked = set.hidden; $('#big').value = set.big;
  view.onchange = e => {
    if (!['theme', 'hidden', 'big'].includes(e.target.id)) return;
    set[e.target.id] = e.target.type === 'checkbox' ? e.target.checked : e.target.id === 'big' ? +e.target.value : e.target.value;
    save(); theme();
  };
}
const save = () => store.set('settings', set);
function theme() {
  const dark = set.theme === 'dark' || (set.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function sortSheet() {
  const l = sheet(`<h3>সাজান</h3>${[['name', 'নাম'], ['size', 'সাইজ'], ['date', 'তারিখ'], ['type', 'ধরন']].map(([k, n]) => `<button class="opt" data-s="${k}">${set.sort === k ? (set.asc ? '↑' : '↓') : '　'} ${n}</button>`).join('')}`);
  l.el.addEventListener('click', e => { const k = e.target.closest('[data-s]')?.dataset.s; if (!k) return; set.asc = set.sort === k ? !set.asc : k === 'name' || k === 'type'; set.sort = k; save(); l.close(); render(); });
}

function addSheet() {
  const l = sheet('<h3>নতুন</h3><button class="opt" data-a="dir">📁 ফোল্ডার</button><button class="opt" data-a="txt">📝 টেক্সট ফাইল</button><button class="opt" data-a="imp">📥 অন্য জায়গা থেকে ফাইল আনুন</button>');
  l.el.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    l.close();
    if (a === 'imp') return importInto(V.root, V.dir);
    const root = V.root, dir = V.dir;
    const n = await prompt_(a === 'dir' ? 'ফোল্ডারের নাম' : 'ফাইলের নাম', a === 'dir' ? 'নতুন ফোল্ডার' : 'note.txt'); if (!n) return;
    try {
      const d = await F.dirHandle(root, dir); F.checkName(n);
      if (await F.exists(d, n)) throw new Error('এই নামে আগেই কিছু আছে');
      if (a === 'dir') await d.getDirectoryHandle(n, { create: true }); else await F.writeFile(d, n, '');
      await rescan(new Set([root]));
    } catch (x) { toast(x.message); }
  });
}
function importInto(root, dir) {
  const inp = $('#pickFiles');
  inp.onchange = async () => {
    const list = [...inp.files]; inp.value = '';
    const r = await batch('আনা হচ্ছে', list, async f => { const d = await F.dirHandle(root, dir); await F.writeFile(d, await F.uniqueName(d, f.name), f); });
    await rescan(new Set([root])); report(r, 'আনা হয়েছে');
  };
  inp.click();
}

// ---------- events ----------
const actions = {
  back: () => goBack(),
  more: () => { limit += 150; body(); },
  sort: sortSheet,
  grid: () => { set.grid = !set.grid; save(); render(); },
  add: addSheet,
  rescan: () => rescan(),
  addroot: async () => {
    try { const r = await F.addDevice(); await rescan(new Set([r.id])); }
    catch (e) { if (e.name !== 'AbortError') toast('ফোল্ডার যোগ করা গেল না। অন্য ফোল্ডার বাছাই করুন'); }
  },
  unlock: async () => { for (const r of S.roots) if (!r.ready) await F.connect(r, true); await rescan(); },
  rofiles: () => ro('#pickFiles'), rodir: () => ro('#pickDir'),
  unsel: () => { clearSel(); render(); },
  selall: () => { shown.forEach(i => sel.add(F.key(i.root, i.path))); render(); },
  sdel: () => deleteSheet(selected()),
  scopy: () => setClip(selected(), false), smove: () => setClip(selected(), true),
  szip: () => zipItems(selected()),
  scomp: () => M.compressSheet(selected(), ids => { clearSel(); rescan(ids); }),
  sshare: () => M.share(selected().filter(i => i.kind === 'file')),
  paste, noclip: () => { clip = null; render(); },
  finddup: findDupes,
  seldup: () => { clearSel(); for (const g of dupes) g.slice(1).forEach(i => S.items.has(F.key(i.root, i.path)) && sel.add(F.key(i.root, i.path))); render(); },
  anup: () => { if (V.anDir) V.anDir = parentOf(V.anDir); else V.anRoot = null; render(); },
  emptybin: async () => {
    if (!await ask('বিন খালি করবেন?', 'এগুলো আর ফেরত আনা যাবে না।', 'খালি করুন', true)) return;
    const r = await batch('মুছছে', S.trash.filter(t => F.rootOf(t.root)?.ready), F.purge); render(); report(r, 'মুছেছে');
  },
  import: () => importInto('app', ''),
  install: async () => { await installEvt.prompt(); installEvt = null; render(); }
};
function ro(id) {
  const inp = $(id);
  inp.onchange = () => { F.addReadonly([...inp.files]); inp.value = ''; render(); };
  inp.click();
}

document.addEventListener('click', async e => {
  if (e.target.closest('#layers, #mini')) return;
  const q = s => e.target.closest(s);
  let t;
  if (q('[data-tab]')) { V.tab = q('[data-tab]').dataset.tab; V.seg = null; V.q = ''; limit = 150; clearSel(); if (V.tab === 'files' && F.rootOf(V.root) === undefined) V.root = null; render(); scrollTo(0, 0); }
  else if ((t = q('[data-do]'))) actions[t.dataset.do]?.();
  else if ((t = q('[data-unlink]'))) { const id = t.dataset.unlink; if (await ask('ফোল্ডার সরাবেন?', 'শুধু অ্যাপের তালিকা থেকে সরবে, ফোনের কোনো ফাইল মুছবে না।', 'সরান')) { await F.removeRoot(id); if (V.root === id) V.root = null; if (V.anRoot === id) V.anRoot = null; render(); } }
  else if ((t = q('[data-restore]'))) { const it = S.trash.find(i => i.tname === t.dataset.restore); if (it && ready(it.root)) { try { await F.restore(it); await rescan(new Set([it.root])); toast('ফেরত এসেছে'); } catch (x) { toast(x.message); } } }
  else if ((t = q('[data-purge]'))) { const it = S.trash.find(i => i.tname === t.dataset.purge); if (it && ready(it.root) && await ask('স্থায়ীভাবে মুছবেন?', it.name, 'মুছুন', true)) { try { await F.purge(it); } catch (x) { toast(x.message); } render(); } }
  else if ((t = q('[data-more]'))) { const it = itemOf(t.dataset.more); it && menu(it); }
  else if ((t = q('[data-k]'))) { if (longPressed) { longPressed = false; return; } const k = t.dataset.k, it = itemOf(k); if (sel.size) toggle(k); else it && open(it); }
  else if ((t = q('[data-seg]'))) { V.seg = t.dataset.seg; V.q = ''; limit = 150; clearSel(); render(); scrollTo(0, 0); }
  else if ((t = q('[data-root]'))) {
    const r = F.rootOf(t.dataset.root);
    if (!r.ready) { if (await F.connect(r, true)) await rescan(new Set([r.id])); else toast('অনুমতি পাওয়া যায়নি। ✕ চেপে সরিয়ে আবার যোগ করুন'); return; }
    V.tab = 'files'; V.seg = null; V.root = r.id; V.dir = ''; V.q = ''; render();
  }
  else if ((t = q('[data-go]'))) { V.dir = t.dataset.go; render(); }
  else if ((t = q('[data-an]'))) { V.an = t.dataset.an; limit = 150; clearSel(); render(); }
  else if ((t = q('[data-anroot]'))) { V.anRoot = t.dataset.anroot; V.anDir = ''; render(); }
  else if ((t = q('[data-andir]'))) { V.anDir = t.dataset.andir; render(); }
});

// long press = select
let lp, longPressed = false, px, py;
view.addEventListener('pointerdown', e => {
  longPressed = false;
  const t = e.target.closest('[data-k]'); if (!t || e.target.closest('[data-more]')) return;
  px = e.clientX; py = e.clientY;
  lp = setTimeout(() => { longPressed = true; toggle(t.dataset.k); navigator.vibrate?.(30); }, 450);
});
for (const ev of ['pointerup', 'pointercancel']) view.addEventListener(ev, () => clearTimeout(lp));
view.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - px, e.clientY - py) > 10) clearTimeout(lp); });
view.addEventListener('contextmenu', e => { if (e.target.closest('[data-k]')) e.preventDefault(); });

// ---------- Android back button ----------
function canGoBack() { return layers.length || sel.size || V.seg || V.q || (V.tab === 'files' && V.root) || V.tab !== 'home'; }
function goBack() {
  const l = layers.at(-1);
  if (l) { if (l.back) l.back(); else if (!l.locked) l.close(); return; }
  if (sel.size) clearSel();
  else if (V.q) V.q = '';
  else if (V.seg) V.seg = null;
  else if (V.tab === 'files' && V.root) { if (V.dir) V.dir = parentOf(V.dir); else V.root = null; }
  else V.tab = 'home';
  render();
}
let armed = false;
const arm = () => { if (!armed) { history.pushState({ fm: 1 }, ''); armed = true; } };
addEventListener('pointerdown', arm, true);
addEventListener('popstate', () => { armed = false; if (canGoBack()) { goBack(); arm(); } });

addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (V.tab === 'settings') render(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);

(async () => {
  try { Object.assign(set, await store.get('settings', {})); } catch {}
  theme();
  try { await F.init(); } catch (e) { console.warn(e); toast('স্টোরেজ চালু করা গেল না (প্রাইভেট মোড?)'); }
  render();
  await rescan();
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.warn);
})();
