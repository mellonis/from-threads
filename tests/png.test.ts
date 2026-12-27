import { describe, it, expect } from 'vitest';
import { crc32, withDpi } from '../src/png';

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const c = crc32(out, 4, 8 + data.length);
  dv.setUint32(8 + data.length, c >>> 0);
  return out;
}
const SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
function minimalPng(): Uint8Array {
  return concat([SIG, chunk('IHDR', new Uint8Array(13)), chunk('IDAT', new Uint8Array([1, 2, 3])), chunk('IEND', new Uint8Array(0))]);
}
function chunksOf(png: Uint8Array): Array<{ type: string; data: Uint8Array; start: number; crcOk: boolean }> {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out = []; let o = 8;
  while (o < png.length) {
    const len = dv.getUint32(o); const type = String.fromCharCode(...png.slice(o + 4, o + 8));
    const data = png.slice(o + 8, o + 8 + len);
    const stored = dv.getUint32(o + 8 + len);
    out.push({ type, data, start: o, crcOk: (crc32(png, o + 4, o + 8 + len) >>> 0) === stored });
    o += 12 + len;
  }
  return out;
}

describe('png', () => {
  it('crc32 matches the known IEND value', () => {
    expect(crc32(new TextEncoder().encode('IEND')) >>> 0).toBe(0xae426082);
  });

  it('inserts a 300 dpi pHYs chunk right after IHDR, with a valid CRC', () => {
    const out = withDpi(minimalPng(), 300);
    const cs = chunksOf(out);
    expect(cs.map((c) => c.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    expect(cs.every((c) => c.crcOk)).toBe(true);
    const d = cs[1].data;
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    expect(dv.getUint32(0)).toBe(11811);
    expect(dv.getUint32(4)).toBe(11811);
    expect(d[8]).toBe(1);
  });

  it('replaces an existing pHYs instead of duplicating it', () => {
    const once = withDpi(minimalPng(), 72);
    const twice = withDpi(once, 300);
    const cs = chunksOf(twice);
    expect(cs.filter((c) => c.type === 'pHYs').length).toBe(1);
    const d = cs[1].data;
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    expect(dv.getUint32(0)).toBe(11811);
    expect(twice.length).toBe(once.length);
  });
});
