// Minimal ZIP reader/writer (no external library)
const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(u8) { let c = -1; for (let i = 0; i < u8.length; i++) c = T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
const MAX = 1024 ** 3;

export async function makeZip(files, onStep) { // files: [{name, get:()=>Promise<File>}]
  const parts = [], central = []; let off = 0, total = 0;
  if (files.length > 65000) throw new Error('ফাইল সংখ্যা অনেক বেশি');
  for (let i = 0; i < files.length; i++) {
    if (onStep(i, files.length, files[i].name) === false) return null;
    const f = await files[i].get();
    total += f.size; if (total > MAX) throw new Error('একবারে সর্বোচ্চ ১ GB জিপ করা যায়');
    const data = new Uint8Array(await f.arrayBuffer()), crc = crc32(data);
    let body = data, method = 0;
    if (!/\.(jpe?g|png|webp|gif|mp4|mkv|webm|mp3|m4a|zip|rar|7z|apk)$/i.test(files[i].name)) {
      const c = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
      if (c.length < data.length) { body = c; method = 8; }
    }
    const name = new TextEncoder().encode(files[i].name);
    const d = new Date(f.lastModified || Date.now());
    const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1;
    const day = Math.max(0, d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
    const head = (sig, len, cen) => {
      const v = new DataView(new ArrayBuffer(len)); let p = 0;
      const u2 = x => { v.setUint16(p, x, true); p += 2; }, u4 = x => { v.setUint32(p, x, true); p += 4; };
      u4(sig); if (cen) u2(20); u2(20); u2(0x800); u2(method); u2(time); u2(day); u4(crc); u4(body.length); u4(data.length); u2(name.length); u2(0);
      if (cen) { u2(0); u2(0); u2(0); u4(0); u4(off); }
      return v.buffer;
    };
    central.push(head(0x02014b50, 46, true), name);
    parts.push(head(0x04034b50, 30, false), name, new Blob([body]));
    off += 30 + name.length + body.length;
  }
  const cs = central.reduce((a, x) => a + x.byteLength, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
}

export async function readZip(blob) {
  const tail = new Uint8Array(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
  const tv = new DataView(tail.buffer);
  let p = tail.length - 22;
  while (p >= 0 && tv.getUint32(p, true) !== 0x06054b50) p--;
  if (p < 0) throw new Error('বৈধ ZIP ফাইল নয়');
  const count = tv.getUint16(p + 10, true), len = tv.getUint32(p + 12, true), off = tv.getUint32(p + 16, true);
  if (off === 0xffffffff || count === 0xffff) throw new Error('ZIP64 সমর্থিত নয়');
  const cd = new Uint8Array(await blob.slice(off, off + len).arrayBuffer()), v = new DataView(cd.buffer);
  const out = [];
  for (let i = 0, q = 0; i < count; i++) {
    const flag = v.getUint16(q + 8, true), method = v.getUint16(q + 10, true), csize = v.getUint32(q + 20, true), usize = v.getUint32(q + 24, true);
    const nl = v.getUint16(q + 28, true), xl = v.getUint16(q + 30, true), cl = v.getUint16(q + 32, true), local = v.getUint32(q + 42, true);
    const name = new TextDecoder().decode(cd.subarray(q + 46, q + 46 + nl));
    q += 46 + nl + xl + cl;
    out.push({
      name, size: usize, supported: !(flag & 1) && (method === 0 || method === 8),
      async stream() {
        const h = new DataView(await blob.slice(local, local + 30).arrayBuffer());
        const start = local + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        const s = blob.slice(start, start + csize).stream();
        return method === 8 ? s.pipeThrough(new DecompressionStream('deflate-raw')) : s;
      }
    });
  }
  return out;
}
