/**
 * PNG DPI metadata: CRC-32 and a `pHYs` chunk inserter/replacer.
 * Plain byte arithmetic, no dependencies, no DOM.
 */

/** The 8-byte PNG signature: 137 80 78 71 13 10 26 10. */
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const;

/** Bytes of the `pHYs` chunk type. */
const PHYS_TYPE = [0x70, 0x48, 0x59, 0x73] as const;

/** A `pHYs` chunk is 4 (length) + 4 (type) + 9 (data) + 4 (crc) = 21 bytes. */
const PHYS_CHUNK_LENGTH = 21;

/** CRC-32 lookup table for the reflected polynomial 0xedb88320 (zlib / PNG). */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * Standard PNG / zlib CRC-32 over `bytes[start..end)`.
 * Defaults: the whole array. Returns an unsigned 32-bit value.
 */
export function crc32(bytes: Uint8Array, start = 0, end: number = bytes.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A complete `pHYs` chunk for `dpi`: ppx = ppy = round(dpi / 0.0254), unit 1 (metre). */
function physChunk(dpi: number): Uint8Array {
  const ppm = Math.round(dpi / 0.0254);
  const out = new Uint8Array(PHYS_CHUNK_LENGTH);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 9); // data length
  out.set(PHYS_TYPE, 4);
  dv.setUint32(8, ppm); // pixels per unit, x
  dv.setUint32(12, ppm); // pixels per unit, y
  out[16] = 1; // unit specifier: 1 = metre
  dv.setUint32(17, crc32(out, 4, 17)); // crc over type + data
  return out;
}

/** True when `png` starts with the PNG signature. */
function hasPngSignature(png: Uint8Array): boolean {
  if (png.length < 8) return false;
  for (let i = 0; i < 8; i++) if (png[i] !== PNG_SIGNATURE[i]) return false;
  return true;
}

/**
 * Return a copy of `png` carrying a `pHYs` chunk for `dpi`:
 * if a `pHYs` chunk already exists it is replaced in place (the chunk keeps its 21-byte size),
 * otherwise the new chunk is inserted right after `IHDR`.
 * Input that does not start with the PNG signature is returned unchanged (copied).
 */
export function withDpi(png: Uint8Array, dpi: number): Uint8Array {
  if (!hasPngSignature(png)) return png.slice();
  const phys = physChunk(dpi);
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);

  let insertAt = 8; // fallback: right after the signature
  let o = 8;
  while (o + 12 <= png.length) {
    const len = dv.getUint32(o);
    const type = String.fromCharCode(png[o + 4], png[o + 5], png[o + 6], png[o + 7]);
    const end = o + 12 + len;
    if (end > png.length) break; // truncated chunk: stop scanning
    if (type === 'pHYs') {
      // replace this chunk in place; a well-formed pHYs is 21 bytes, so the total size is kept
      const out = new Uint8Array(png.length - (end - o) + PHYS_CHUNK_LENGTH);
      out.set(png.subarray(0, o), 0);
      out.set(phys, o);
      out.set(png.subarray(end), o + PHYS_CHUNK_LENGTH);
      return out;
    }
    if (type === 'IHDR') insertAt = end;
    o = end;
  }

  // no pHYs yet: insert right after IHDR
  const out = new Uint8Array(png.length + PHYS_CHUNK_LENGTH);
  out.set(png.subarray(0, insertAt), 0);
  out.set(phys, insertAt);
  out.set(png.subarray(insertAt), insertAt + PHYS_CHUNK_LENGTH);
  return out;
}
