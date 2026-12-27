/**
 * Preprocess: RGBA pixels → a `size × size` darkness map.
 *
 * Darkness is 1 for the darkest part of the picture and 0 for the lightest,
 * stretched across the picture's own 1–99 % luminance range so a low-contrast
 * photo still spans the full scale. Only the board's disc is kept.
 */

import type { DarknessMap } from './types';

export const MAP_SIZE = 256;

/**
 * Tone adjustments applied to the normalised darkness after the 1–99 % stretch
 * and before the blur, plus the Detail unsharp mask after it. Defaults
 * (0 / 1 / 1 / 0) leave the map unchanged.
 * - `brightness` −1..1 (R22): shifts darkness by `brightness` — the ends are
 *   full range: +1 makes the whole disc dark (all 1), −1 all light (all 0).
 * - `contrast` 0.5..2: scales darkness away from 0.5 (2 doubles the distance).
 * - `gamma` 0.3..3: `d ** gamma` (< 1 lifts the midtones = more ink).
 * - `detail` 0..1 (R23): unsharp mask after the 3×3 blur —
 *   `data[i] += detail * 2 * (data[i] − wide[i])`, where `wide` is a 5×5 box
 *   blur of the smoothed map (masked bins only), clamped to 0..1. 0 = off,
 *   1 = ×2 local contrast; flat areas are untouched (wide = value → delta 0).
 */
export interface Tone {
  brightness?: number;
  contrast?: number;
  gamma?: number;
  detail?: number;
}

/** Luminance weights (Rec. 709) applied to R, G, B in 0..255. */
const LUM_R = 0.2126;
const LUM_G = 0.7152;
const LUM_B = 0.0722;

/** Percentile bounds of the stretch. */
const LOW_PERCENTILE = 0.01;
const HIGH_PERCENTILE = 0.99;

/** Below this luminance range the image is flat: no stretch is possible. */
const FLAT_SPAN = 2;

/**
 * 1 inside the disc centred at ((size - 1) / 2, (size - 1) / 2) with radius
 * size / 2, measuring pixel centres; 0 outside.
 */
export function circleMask(size: number): Uint8Array {
  const mask = new Uint8Array(size * size);
  const c = (size - 1) / 2;
  const r2 = (size / 2) ** 2;
  for (let y = 0; y < size; y++) {
    const dy = y - c;
    for (let x = 0; x < size; x++) {
      const dx = x - c;
      if (dx * dx + dy * dy <= r2) mask[y * size + x] = 1;
    }
  }
  return mask;
}

/** Smallest value whose cumulative histogram count reaches `fraction` of `total`. */
function percentile(hist: Uint32Array, total: number, fraction: number): number {
  const target = fraction * total;
  let cum = 0;
  for (let v = 0; v < hist.length; v++) {
    cum += hist[v];
    if (cum >= target) return v;
  }
  return hist.length - 1;
}

/**
 * Fill cells that received no source pixel (up-scaling a source smaller than the
 * map) from the nearest filled cell before them in the same row, then the same
 * down the columns. `filled` is 1 for a real sample, 2 for a filled-in one.
 */
function fillGaps(values: Float32Array, filled: Uint8Array, size: number): void {
  for (let y = 0; y < size; y++) {
    const row = y * size;
    let have = false;
    let last = 0;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      if (filled[i]) {
        last = values[i];
        have = true;
      } else if (have) {
        values[i] = last;
        filled[i] = 2;
      }
    }
  }
  for (let x = 0; x < size; x++) {
    let have = false;
    let last = 0;
    for (let y = 0; y < size; y++) {
      const i = y * size + x;
      if (filled[i]) {
        last = values[i];
        have = true;
      } else if (have) {
        values[i] = last;
        filled[i] = 2;
      }
    }
  }
}

/**
 * Darkness map of an RGBA image, `size × size`, in the range 0..1.
 *
 * The centre square of side `min(width, height)` is binned into `size × size`
 * accumulators, each holding the mean luminance of the source pixels that fall
 * in it. Bins are stretched by their 1–99 % luminance percentiles, inverted to
 * darkness (1 − stretched), adjusted by `tone` in darkness space,
 * then 3×3 box-blurred over the masked bins only, then — when `tone.detail`
 * is above 0 (R23) — sharpened by an unsharp mask against a 5×5 box blur of
 * that smoothed map (same mask rules), clamped to 0..1.
 * A flat image (p99 − p1 < 2) yields an all-zero map (before any tone).
 * Pixels outside {@link circleMask} get data 0 and mask 0; pixels inside get mask 1.
 */
export function darknessFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  size = MAP_SIZE,
  tone?: Tone,
): DarknessMap {
  const mask = circleMask(size);
  const data = new Float32Array(size * size);
  if (width <= 0 || height <= 0) return { size, data, mask };

  // Centre square crop, binned into size × size accumulators.
  const s = Math.min(width, height);
  const x0 = Math.floor((width - s) / 2);
  const y0 = Math.floor((height - s) / 2);
  const scale = size / s;

  const lumSum = new Float64Array(size * size);
  const count = new Uint32Array(size * size);
  const lastBin = size - 1;

  for (let y = 0; y < s; y++) {
    const gy = Math.min(lastBin, Math.floor(y * scale));
    const binRow = gy * size;
    const srcRow = (y + y0) * width;
    for (let x = 0; x < s; x++) {
      const p = (srcRow + x + x0) * 4;
      const lum = LUM_R * rgba[p] + LUM_G * rgba[p + 1] + LUM_B * rgba[p + 2];
      const gx = Math.min(lastBin, Math.floor(x * scale));
      const b = binRow + gx;
      lumSum[b] += lum;
      count[b]++;
    }
  }

  // Per-bin mean luminance; 1–99 % histogram over the bins that got pixels.
  const lum = new Float32Array(size * size);
  const filled = new Uint8Array(size * size);
  const hist = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < lum.length; i++) {
    if (count[i] === 0) continue;
    const mean = lumSum[i] / count[i];
    lum[i] = mean;
    filled[i] = 1;
    hist[Math.min(255, Math.max(0, Math.round(mean)))]++;
    total++;
  }
  if (total === 0) return { size, data, mask };

  const p1 = percentile(hist, total, LOW_PERCENTILE);
  const p99 = percentile(hist, total, HIGH_PERCENTILE);
  const span = p99 - p1;
  if (span < FLAT_SPAN) return { size, data, mask };

  fillGaps(lum, filled, size);

  // Stretch then invert: darkness = 1 - clamp((lum - p1) / (p99 - p1), 0, 1),
  // then the tone: contrast around 0.5 and the full-range brightness shift, then gamma.
  const brightness = tone?.brightness ?? 0;
  const contrast = tone?.contrast ?? 1;
  const gamma = tone?.gamma ?? 1;
  const toned = brightness !== 0 || contrast !== 1 || gamma !== 1;
  const dark = new Float32Array(size * size);
  for (let i = 0; i < dark.length; i++) {
    const t = (lum[i] - p1) / span;
    let d = 1 - (t < 0 ? 0 : t > 1 ? 1 : t);
    if (toned) {
      // R22: the brightness ends are full range — +1 all dark, −1 all light.
      d = 0.5 + (d - 0.5) * contrast + brightness;
      d = d < 0 ? 0 : d > 1 ? 1 : d;
      d = d ** gamma;
    }
    dark[i] = d;
  }

  // 3×3 box blur, only over bins inside the mask; neighbours outside it skipped.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (!mask[i]) continue;
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= size) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= size) continue;
          const j = yy * size + xx;
          if (!mask[j]) continue;
          sum += dark[j];
          n++;
        }
      }
      data[i] = sum / n;
    }
  }

  // R23: Detail — unsharp mask of the smoothed map. Two passes so the whole
  // 5×5 neighbourhood is read from the unsharpened `data`: first the wide
  // (5×5 box) blur into a scratch array, over the same mask rules as the 3×3
  // above (masked bins only, out-of-mask / out-of-bounds neighbours skipped,
  // divided by the count actually summed), then the sharpening.
  const detail = tone?.detail ?? 0;
  if (detail > 0) {
    const wide = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        if (!mask[i]) continue;
        let sum = 0;
        let n = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= size) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= size) continue;
            const j = yy * size + xx;
            if (!mask[j]) continue;
            sum += data[j];
            n++;
          }
        }
        wide[i] = sum / n;
      }
    }
    const k = detail * 2; // detail 1 → ×2 sharpening, 0.5 → ×1
    for (let i = 0; i < data.length; i++) {
      if (!mask[i]) continue;
      const v = data[i] + k * (data[i] - wide[i]);
      data[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }

  return { size, data, mask };
}
