import { $, esc, size, bn, ext, base, isText, typed, toast, layer, sheet, ask, progress } from './util.js';
import * as F from './fs.js';

// ============ image compression ============
export const canCompress = it => it.kind === 'file' && /^(jpe?g|png|webp|bmp)$/.test(ext(it.name));
async function isAnimated(file) {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 65536).arrayBuffer());
  return head.includes('acTL') || (head.slice(8, 12) === 'WEBP' && head.includes('ANIM'));
}
async function encode(file, { quality, maxSide, format }) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = maxSide ? Math.min(1, maxSide / Math.max(bmp.width, bmp.height)) : 1;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d');
  if (format === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const blob = await new Promise(r => c.toBlob(r, format, quality));
  c.width = c.height = 0;
  if (!blob) throw new Error('এই ছবিটি প্রসেস করা গেল না');
  return blob;
}
const EXT = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' };

// returns bytes saved, or null if skipped
export async function compressOne(it, opt) {
  const file = await F.getFile(it);
  if (await isAnimated(file)) return null;
  const blob = await encode(file, opt);
  if (blob.size >= file.size) return null;
  const e = EXT[blob.type];
  const same = ext(it.name) === e || (e === 'jpg' && ext(it.name) === 'jpeg');
  const newName = same ? it.name : base(it.name) + '.' + e;
  if (it.file) { download(blob, base(it.name) + '_compressed.' + e); return file.size - blob.size; }
  const d = await F.dirHandle(it.root, it.dir);
  if (opt.replace && same) {
    await F.writeFile(d, it.name, blob); // createWritable swaps in atomically on close
  } else {
    const n = await F.uniqueName(d, opt.replace ? newName : base(it.name) + '_compressed.' + e);
    const h = await F.writeFile(d, n, blob);
    if ((await h.getFile()).size !== blob.size) { await d.removeEntry(n).catch(() => {}); throw new Error('লেখা অসম্পূর্ণ, আসল ছবি অক্ষত আছে'); }
    if (opt.replace) await F.remove(it); // only after the new file is verified
  }
  return opt.replace ? file.size - blob.size : -blob.size;
}

export function compressSheet(items, done) {
  const imgs = items.filter(canCompress);
  if (!imgs.length) return toast('JPG, PNG বা WebP ছবি বাছাই করুন');
  const total = imgs.reduce((a, i) => a + i.size, 0);
  const ro = imgs.some(i => i.file);
  let url;
  const l = sheet(`<h3>🗜️ ${bn(imgs.length)}টি ছবি কমপ্রেস (${size(total)})</h3>
   <label>কোয়ালিটি: <b id="qv">৭৫%</b></label><input type="range" id="q" min="20" max="95" step="5" value="75">
   <label>সর্বোচ্চ দৈর্ঘ্য/প্রস্থ<select id="m"><option value="0">আসল সাইজ</option><option value="2560">২৫৬০ px</option><option value="1920" selected>১৯২০ px</option><option value="1280">১২৮০ px</option><option value="800">৮০০ px</option></select></label>
   <label>ফরম্যাট<select id="f"><option value="auto">স্বয়ংক্রিয় (PNG → WebP)</option><option value="image/jpeg">JPG</option><option value="image/webp">WebP</option></select></label>
   ${ro ? '<p class="mut">শুধু-দেখা মোডে নতুন ছবি ডাউনলোড হবে।</p>' : `
   <label class="chk"><input type="radio" name="r" value="0" checked> আসল রেখে নতুন কপি বানাও</label>
   <label class="chk"><input type="radio" name="r" value="1"> আসল ফাইল রিপ্লেস করো (পুরনোটা মুছে যাবে)</label>`}
   <div class="card" style="margin-top:12px;text-align:center"><img id="pv" alt="" style="max-width:100%;max-height:180px"><p class="mut" id="est">হিসাব হচ্ছে…</p></div>
   <p class="mut">ছোট না হলে সেই ছবি বাদ যাবে। কমপ্রেস করলে ছবির তোলার তারিখ ও লোকেশন (EXIF) মুছে যায়।</p>
   <div class="btns"><button class="btn sec" data-x>বাতিল</button><button class="btn" id="go">কমপ্রেস করো</button></div>`, () => url && URL.revokeObjectURL(url));
  const opts = it => {
    const f = $('#f', l.el).value;
    return { quality: $('#q', l.el).value / 100, maxSide: +$('#m', l.el).value, format: f !== 'auto' ? f : /^jpe?g$/.test(ext(it.name)) ? 'image/jpeg' : 'image/webp', replace: $('input[name=r]:checked', l.el)?.value === '1' };
  };
  let seq = 0;
  const preview = async () => {
    const n = ++seq;
    $('#qv', l.el).textContent = bn($('#q', l.el).value) + '%';
    try {
      const f = await F.getFile(imgs[0]), b = await encode(f, opts(imgs[0]));
      if (n !== seq) return;
      url && URL.revokeObjectURL(url); url = URL.createObjectURL(b);
      $('#pv', l.el).src = url;
      $('#est', l.el).textContent = `প্রথম ছবি: ${size(f.size)} → ${size(b.size)}` + (b.size >= f.size ? ' (ছোট হচ্ছে না)' : ` (${bn(Math.round((1 - b.size / f.size) * 100))}% কম)`);
    } catch (e) { $('#est', l.el).textContent = e.message; }
  };
  l.el.addEventListener('change', preview); preview();
  $('#go', l.el).onclick = async () => {
    const chosen = imgs.map(i => [i, opts(i)]);
    l.close();
    if (chosen[0][1].replace && !await ask('আসল ছবি রিপ্লেস হবে', 'পুরনো ছবি আর ফেরত আনা যাবে না। চালিয়ে যাবেন?', 'রিপ্লেস করো', true)) return;
    const p = progress('কমপ্রেস হচ্ছে'); let saved = 0, ok = 0, skip = 0, fail = 0;
    for (let i = 0; i < chosen.length && !p.cancelled; i++) {
      const [it, o] = chosen[i]; p.set(i, chosen.length, it.name);
      try { const s = await compressOne(it, o); if (s === null) skip++; else { ok++; if (s > 0) saved += s; } }
      catch (e) { console.warn(e); fail++; }
    }
    p.done();
    toast(`${bn(ok)}টি হয়েছে${saved ? ', ' + size(saved) + ' বাঁচল' : ''}${skip ? ', ' + bn(skip) + 'টি বাদ' : ''}${fail ? ', ' + bn(fail) + 'টি ব্যর্থ' : ''}`);
    done(new Set(imgs.map(i => i.root)));
  };
}

// ============ share / download ============
export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export async function share(items) {
  try {
    const files = await Promise.all(items.map(async i => { const f = await F.getFile(i); return new File([f], i.name, { type: typed(f, i.name).type }); }));
    if (navigator.canShare?.({ files })) await navigator.share({ files });
    else toast('এই ধরনের ফাইল ব্রাউজার থেকে শেয়ার করা যায় না, "ডাউনলোড" ব্যবহার করুন');
  } catch (e) { if (e.name !== 'AbortError') toast('শেয়ার করা গেল না'); }
}

// ============ audio player ============
const audio = new Audio();
const A = { q: [], i: 0, url: null, shuffle: false, repeat: false };
const mini = () => $('#mini');
async function loadAudio(i) {
  A.i = (i + A.q.length) % A.q.length;
  const it = A.q[A.i];
  try {
    const f = await F.getFile(it);
    A.url && URL.revokeObjectURL(A.url); A.url = URL.createObjectURL(typed(f, it.name));
    audio.src = A.url; renderMini(); await audio.play();
  } catch { toast('এই অডিওটি চালানো গেল না'); }
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: base(it.name), artist: 'ফাইল ঘর' });
}
function next(step = 1) { if (A.q.length) loadAudio(A.shuffle && A.q.length > 1 ? (A.i + 1 + Math.floor(Math.random() * (A.q.length - 1))) % A.q.length : A.i + step); }
export function stopAudio() { audio.pause(); audio.removeAttribute('src'); A.q = []; mini().hidden = true; }
function renderMini() {
  const m = mini(); m.hidden = false;
  m.innerHTML = `<div class="nm"><div class="nm">🎵 ${esc(A.q[A.i].name)}</div><input type="range" id="seek" min="0" max="1000" value="0" aria-label="seek"></div>
   <button class="ib" data-a="shuffle" style="opacity:${A.shuffle ? 1 : .35}">🔀</button><button class="ib" data-a="prev">⏮</button>
   <button class="ib" data-a="play" id="pp">${audio.paused ? '▶️' : '⏸'}</button><button class="ib" data-a="next">⏭</button>
   <button class="ib" data-a="repeat" style="opacity:${A.repeat ? 1 : .35}">🔂</button><button class="ib" data-a="stop">✕</button>`;
  $('#seek', m).oninput = e => { if (audio.duration) audio.currentTime = e.target.value / 1000 * audio.duration; };
  m.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'play') audio.paused ? audio.play() : audio.pause();
    else if (a === 'next') next(1);
    else if (a === 'prev') next(-1);
    else if (a === 'stop') stopAudio();
    else { A[a] = !A[a]; renderMini(); }
  };
}
audio.ontimeupdate = () => { const s = $('#seek'); if (s && audio.duration) s.value = audio.currentTime / audio.duration * 1000; };
audio.onplay = audio.onpause = () => { const b = $('#pp'); if (b) b.textContent = audio.paused ? '▶️' : '⏸'; };
audio.onended = () => A.repeat ? audio.play() : (A.shuffle || A.i < A.q.length - 1) && next(1);
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', () => audio.play()); ms.setActionHandler('pause', () => audio.pause());
  ms.setActionHandler('previoustrack', () => next(-1)); ms.setActionHandler('nexttrack', () => next(1));
}
export function playAudio(queue, it) { A.q = queue; loadAudio(Math.max(0, queue.indexOf(it))); }

// ============ viewers ============
function fullscreenLayer(inner, onClose) {
  const el = document.createElement('div'); el.className = 'full';
  el.innerHTML = `<div class="bar"><button class="ib" data-x>←</button><h1></h1><button class="ib" data-sh>↗</button></div>${inner}`;
  const l = layer(el, onClose);
  $('[data-x]', el).onclick = () => l.close();
  return l;
}

export function viewMedia(queue, it) { // images and videos with next/prev
  let i = Math.max(0, queue.indexOf(it)), url, rot = 0, zoom = 1;
  const l = fullscreenLayer(`<div class="stage"></div><div class="ctl"></div>`, () => { url && URL.revokeObjectURL(url); url = null; seq++; });
  const stage = $('.stage', l.el), ctl = $('.ctl', l.el);
  let seq = 0;
  const b = (a, t) => `<button class="ib" data-a="${a}">${t}</button>`;
  async function show(n) {
    i = (n + queue.length) % queue.length; rot = 0; zoom = 1;
    const cur = queue[i], mine = ++seq;
    $('h1', l.el).textContent = cur.name;
    const f = await F.getFile(cur).catch(() => null);
    if (mine !== seq) return;
    url && URL.revokeObjectURL(url);
    if (!f) { stage.textContent = 'ফাইল পাওয়া যায়নি'; return; }
    url = URL.createObjectURL(typed(f, cur.name));
    if (cur.cat === 'video') {
      stopAudio();
      stage.innerHTML = `<video src="${url}" controls autoplay playsinline></video>`;
      const v = $('video', stage);
      v.onerror = () => toast('এই ভিডিও ফরম্যাট ব্রাউজারে চলে না');
      v.onended = () => i < queue.length - 1 && queue[i + 1].cat === 'video' && show(i + 1);
      ctl.innerHTML = b('prev', '⏮') + b('back', '⏪১০') + b('fwd', '১০⏩') + b('next', '⏭') + b('speed', '১×') + b('pip', '🗗') + b('fs', '⛶');
    } else {
      stage.innerHTML = `<img src="${url}" alt="">`;
      $('img', stage).onerror = () => toast('এই ছবির ফরম্যাট ব্রাউজারে দেখা যায় না');
      ctl.innerHTML = b('prev', '‹') + b('out', '➖') + b('in', '➕') + b('rot', '⟳') + b('slide', '▶️') + b('next', '›');
    }
  }
  let timer;
  ctl.onclick = e => {
    const t = e.target.closest('[data-a]'); if (!t) return;
    const a = t.dataset.a, v = $('video', stage), img = $('img', stage);
    if (a === 'prev') show(i - 1);
    else if (a === 'next') show(i + 1);
    else if (a === 'back') v.currentTime -= 10;
    else if (a === 'fwd') v.currentTime += 10;
    else if (a === 'speed') { const s = [1, 1.25, 1.5, 2, .5]; v.playbackRate = s[(s.indexOf(v.playbackRate) + 1) % s.length]; t.textContent = bn(v.playbackRate) + '×'; }
    else if (a === 'pip') v.requestPictureInPicture?.().catch(() => toast('PiP চালু করা গেল না'));
    else if (a === 'fs') v.requestFullscreen?.();
    else if (a === 'slide') {
      if (timer) { clearInterval(timer); timer = null; t.textContent = '▶️'; }
      else { t.textContent = '⏸'; timer = setInterval(() => { if (!l.el.isConnected) return clearInterval(timer); show(i + 1).then(() => { const s = $('[data-a=slide]', ctl); if (s && timer) s.textContent = '⏸'; }); }, 3000); }
    } else {
      if (a === 'rot') rot += 90; else zoom = Math.min(5, Math.max(.5, zoom + (a === 'in' ? .5 : -.5)));
      img.style.transform = `scale(${zoom}) rotate(${rot}deg)`;
    }
  };
  let x = null;
  stage.addEventListener('touchstart', e => x = e.touches.length === 1 && zoom === 1 && $('img', stage) ? e.touches[0].clientX : null, { passive: true });
  stage.addEventListener('touchend', e => { if (x !== null) { const d = e.changedTouches[0].clientX - x; if (Math.abs(d) > 60) show(i + (d < 0 ? 1 : -1)); x = null; } });
  $('[data-sh]', l.el).onclick = () => share([queue[i]]);
  show(i);
}

export async function viewPdf(it) {
  stopAudio();
  let doc, obs, zoom = 1;
  const l = fullscreenLayer(`<div class="pdfpages"><p style="padding:30px">খুলছে…</p></div><div class="ctl"><button class="ib" data-a="-">➖</button><span id="pn" style="align-self:center"></span><button class="ib" data-a="+">➕</button></div>`, () => { obs?.disconnect(); doc?.destroy(); });
  $('h1', l.el).textContent = it.name;
  $('[data-sh]', l.el).onclick = () => share([it]);
  const box = $('.pdfpages', l.el);
  try {
    const pdfjs = await import('./pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', import.meta.url).href;
    const data = await (await F.getFile(it)).arrayBuffer();
    const task = pdfjs.getDocument({ data, isEvalSupported: false, standardFontDataUrl: new URL('./', import.meta.url).href });
    task.onPassword = (cb) => { const p = window.prompt('PDF এর পাসওয়ার্ড দিন'); if (p === null) l.close(); else cb(p); };
    doc = await task.promise;
    if (!l.el.isConnected) return doc.destroy();
    const first = (await doc.getPage(1)).getViewport({ scale: 1 });
    $('#pn', l.el).textContent = bn(doc.numPages) + ' পৃষ্ঠা';
    const build = () => {
      obs?.disconnect();
      const w = Math.min(box.clientWidth - 12, 800) * zoom;
      box.innerHTML = '';
      obs = new IntersectionObserver(es => es.forEach(async e => {
        const d = e.target;
        if (!e.isIntersecting) { d.innerHTML = ''; d.dataset.on = ''; return; } // free memory off screen
        if (d.dataset.on) return; d.dataset.on = '1';
        const page = await doc.getPage(+d.dataset.n);
        const vp0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: w / vp0.width * Math.min(2, devicePixelRatio) });
        d.style.height = w * vp0.height / vp0.width + 'px';
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.catch(() => {});
        if (d.dataset.on) d.replaceChildren(c);
      }), { root: box, rootMargin: '600px' });
      for (let n = 1; n <= doc.numPages; n++) {
        const d = document.createElement('div'); d.className = 'pdfpage'; d.dataset.n = n;
        d.style.width = w + 'px'; d.style.height = w * first.height / first.width + 'px';
        box.append(d); obs.observe(d);
      }
    };
    build();
    l.el.querySelector('.ctl').onclick = e => { const a = e.target.dataset.a; if (a) { zoom = Math.min(3, Math.max(.5, zoom + (a === '+' ? .25 : -.25))); build(); } };
  } catch (e) { console.warn(e); if (l.el.isConnected) box.innerHTML = '<p style="padding:30px">PDF খোলা গেল না</p>'; }
}

export async function viewText(it, done) {
  const f = await F.getFile(it);
  if (f.size > 2e6) return toast('২ MB এর বড় টেক্সট ফাইল অ্যাপে খোলা যায় না');
  const buf = await f.arrayBuffer();
  let text, editable = !it.file;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder().decode(buf); editable = false; }
  let dirty = false;
  const el = document.createElement('div'); el.className = 'full';
  el.innerHTML = `<div class="bar"><button class="ib" data-x>←</button><h1></h1>${editable ? '<button class="ib" data-save>💾</button>' : ''}</div><textarea class="ed" spellcheck="false" ${editable ? '' : 'readonly'}></textarea>`;
  const l = layer(el);
  $('h1', el).textContent = it.name; $('textarea', el).value = text;
  $('textarea', el).oninput = () => dirty = true;
  l.back = async () => { if (!dirty || await ask('সেভ হয়নি', 'পরিবর্তন বাদ দিয়ে বের হবেন?', 'বাদ দাও', true)) l.close(); };
  $('[data-x]', el).onclick = l.back;
  const s = $('[data-save]', el);
  if (s) s.onclick = async () => {
    try { const d = await F.dirHandle(it.root, it.dir); await F.writeFile(d, it.name, $('textarea', el).value); dirty = false; toast('সেভ হয়েছে'); done(new Set([it.root])); }
    catch { toast('সেভ করা গেল না'); }
  };
}
