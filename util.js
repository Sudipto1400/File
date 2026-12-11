export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const bn = n => Number(n).toLocaleString('bn-BD');
export function size(b) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (b >= 1024 && i < 4) { b /= 1024; i++; }
  return b.toLocaleString('bn-BD', { maximumFractionDigits: b < 10 && i ? 2 : 1 }) + ' ' + u[i];
}
export const date = t => t ? new Date(t).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
export const ext = n => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
export const base = n => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(0, i) : n; };
export const join = (a, b) => a ? a + '/' + b : b;
export const parentOf = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';

export const CATS = {
  image: { n: 'ছবি', e: '🖼️', c: '#e8883a', x: 'jpg jpeg png gif webp bmp svg heic heif avif ico tif tiff' },
  video: { n: 'ভিডিও', e: '🎬', c: '#d94a6a', x: 'mp4 mkv webm mov avi 3gp flv wmv m4v ts mpg mpeg' },
  audio: { n: 'অডিও', e: '🎵', c: '#8a63d2', x: 'mp3 m4a aac wav ogg opus flac amr wma mid' },
  pdf: { n: 'PDF', e: '📕', c: '#c9372c', x: 'pdf' },
  doc: { n: 'ডকুমেন্ট', e: '📄', c: '#3578c9', x: 'doc docx xls xlsx ppt pptx odt ods odp rtf txt csv md epub' },
  archive: { n: 'আর্কাইভ', e: '🗜️', c: '#b58a1f', x: 'zip rar 7z tar gz bz2 xz' },
  apk: { n: 'APK', e: '📦', c: '#3a9d57', x: 'apk apks xapk aab' },
  code: { n: 'কোড', e: '💻', c: '#2a9d9a', x: 'html htm css js mjs json xml py java c cpp h kt php sh yml yaml sql ipynb ini log' },
  other: { n: 'অন্যান্য', e: '📎', c: '#7b8a86', x: '' }
};
const MAP = {};
for (const [k, v] of Object.entries(CATS)) for (const x of v.x.split(' ')) if (x) MAP[x] = k;
export const catOf = n => MAP[ext(n)] || 'other';
const TEXT = new Set('txt csv md rtf html htm css js mjs json xml py java c cpp h kt php sh yml yaml sql ipynb ini log svg srt'.split(' '));
export const isText = n => TEXT.has(ext(n));
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime', '3gp': 'video/3gpp', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', pdf: 'application/pdf', txt: 'text/plain', zip: 'application/zip', apk: 'application/vnd.android.package-archive' };
export const typed = (file, name) => file.type ? file : new Blob([file], { type: MIME[ext(name)] || 'application/octet-stream' });

export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------- layers (sheets, viewers) ----------
export const layers = [];
export function layer(el, onClose) {
  document.querySelector('#layers').append(el);
  const l = { el, locked: false, close() { const i = layers.indexOf(l); if (i < 0) return; layers.splice(i, 1); el.remove(); onClose && onClose(); } };
  layers.push(l); return l;
}
export function sheet(html, onClose) {
  const el = document.createElement('div'); el.className = 'scrim';
  el.innerHTML = `<div class="sheet">${html}</div>`;
  const l = layer(el, onClose);
  el.addEventListener('click', e => { if (!l.locked && (e.target === el || e.target.closest('[data-x]'))) l.close(); });
  return l;
}
export function ask(title, body, okText = 'ঠিক আছে', bad = false) {
  return new Promise(res => {
    let ok = false;
    const l = sheet(`<h3>${esc(title)}</h3><p class="mut">${esc(body)}</p><div class="btns"><button class="btn sec" data-x>বাতিল</button><button class="btn ${bad ? 'bad' : ''}" id="ok">${esc(okText)}</button></div>`, () => res(ok));
    $('#ok', l.el).onclick = () => { ok = true; l.close(); };
  });
}
export function prompt_(title, value = '') {
  return new Promise(res => {
    let out = null;
    const l = sheet(`<h3>${esc(title)}</h3><form><input type="text" value="${esc(value)}" required><div class="btns"><button type="button" class="btn sec" data-x>বাতিল</button><button class="btn">সেভ</button></div></form>`, () => res(out));
    const i = $('input', l.el); i.focus(); const dot = value.lastIndexOf('.'); i.setSelectionRange(0, dot > 0 ? dot : value.length);
    $('form', l.el).onsubmit = e => { e.preventDefault(); out = i.value.trim(); l.close(); };
  });
}
export function progress(title) {
  const l = sheet(`<h3>${esc(title)}</h3><div class="prog"><i></i></div><p class="mut" id="pt"></p><div class="btns"><button class="btn sec" id="cancel">থামাও</button></div>`);
  l.locked = true;
  const st = {
    cancelled: false,
    set(i, n, text = '') { $('.prog i', l.el).style.width = (n ? i / n * 100 : 0) + '%'; $('#pt', l.el).textContent = `${bn(i)} / ${bn(n)} ${text}`; },
    done() { l.close(); }
  };
  $('#cancel', l.el).onclick = e => { st.cancelled = true; e.target.disabled = true; e.target.textContent = 'থামছে…'; };
  return st;
}
