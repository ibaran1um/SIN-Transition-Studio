import { zlibSync } from '../../vendor/fflate-0.8.3.mjs';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const u32 = (...vals) => {
  const b = new Uint8Array(vals.length * 4);
  const dv = new DataView(b.buffer);
  vals.forEach((v, i) => dv.setUint32(i * 4, v));
  return b;
};

const SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function ihdr(w, h) {
  const d = new Uint8Array(13);
  const dv = new DataView(d.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  d[8] = 8;
  d[9] = 6;
  return chunk('IHDR', d);
}

export function compressRGBA(rgba, w, h) {
  const stride = w * 4;
  const raw = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const src = y * stride;
    const dst = y * (stride + 1);
    raw[dst] = 1;
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? rgba[src + x - 4] : 0;
      raw[dst + 1 + x] = (rgba[src + x] - left) & 0xff;
    }
  }
  return zlibSync(raw, { level: 6 });
}

function concat(parts) {
  const len = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function encodePNG(rgba, w, h) {
  return concat([SIGNATURE, ihdr(w, h), chunk('IDAT', compressRGBA(rgba, w, h)), chunk('IEND', new Uint8Array(0))]);
}

export class ApngWriter {
  constructor(w, h, fps) {
    this.w = w; this.h = h; this.fps = fps;
    this.frames = [];
  }
  addFrame(rgba) {
    this.frames.push(compressRGBA(rgba, this.w, this.h));
  }
  finish() {
    const { w, h, fps } = this;
    const parts = [SIGNATURE, ihdr(w, h), chunk('acTL', u32(this.frames.length, 0))];
    let seq = 0;
    this.frames.forEach((data, i) => {
      const fctl = new Uint8Array(26);
      const dv = new DataView(fctl.buffer);
      dv.setUint32(0, seq++);
      dv.setUint32(4, w);
      dv.setUint32(8, h);
      dv.setUint32(12, 0);
      dv.setUint32(16, 0);
      dv.setUint16(20, 1);
      dv.setUint16(22, fps);
      fctl[24] = 1;
      fctl[25] = 0;
      parts.push(chunk('fcTL', fctl));
      if (i === 0) parts.push(chunk('IDAT', data));
      else parts.push(chunk('fdAT', concat([u32(seq++), data])));
    });
    parts.push(chunk('IEND', new Uint8Array(0)));
    return concat(parts);
  }
}
