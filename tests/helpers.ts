import { darknessFromRgba } from '../src/preprocess';
import type { DarknessMap } from '../src/types';

export function rawRgba(w: number, h: number, f: (x: number, y: number) => number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = f(x, y); const i = (y * w + x) * 4;
    out[i] = out[i + 1] = out[i + 2] = v; out[i + 3] = 255;
  }
  return out;
}
export function halfDark(size = 256): DarknessMap {
  return darknessFromRgba(rawRgba(size, size, (x) => (x < size / 2 ? 0 : 255)), size, size, size);
}
export function emptyDark(size = 256): DarknessMap {
  return { size, data: new Float32Array(size * size), mask: new Uint8Array(size * size) };
}
export function validPath(seq: number[], pins: number): string | null {
  for (let k = 0; k < seq.length; k++) {
    if (!Number.isInteger(seq[k]) || seq[k] < 0 || seq[k] >= pins) return `pin out of range at ${k}`;
    if (k > 0 && seq[k] === seq[k - 1]) return `same pin twice at ${k}`;
    if (k > 1 && seq[k] === seq[k - 2]) return `U-turn at ${k}`;
  }
  return null;
}
