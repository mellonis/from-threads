/**
 * Pin geometry and per-chord pixel coverage for the string-art board.
 *
 * Pins sit on the unit circle, pin 0 at 12 o'clock, numbered clockwise.
 * A chord is an unordered pair of distinct pins; its sample points are the
 * pixels it passes through on a `size × size` map, each weighted by how many
 * of the chord's samples land on it (~1 per crossed pixel — per-pixel ink, so
 * a long chord deposits as much on every pixel it crosses as a short one).
 */

export interface ChordCoverage {
  pins: number;
  size: number;
  offsets: Uint32Array;   // length pairCount(pins) + 1
  pixels: Uint16Array;    // pixel index y*size + x
  weights: Float32Array;  // per entry; the chord's sample count at that pixel (≥ 1)
}

/** Position of a pin on the unit circle: pin 0 at (0, -1) (12 o'clock), clockwise. */
export function pinPosition(pin: number, pins: number): { x: number; y: number } {
  const theta = (2 * Math.PI * pin) / pins;
  return { x: Math.sin(theta), y: -Math.cos(theta) };
}

/** How many pin steps separate two pins, the shortest way round. */
export function chordSteps(a: number, b: number, pins: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, pins - d);
}

/** Chord length on a board of the given diameter: D * sin(PI * d / N). */
export function chordLength(a: number, b: number, pins: number, diameter: number): number {
  return diameter * Math.sin((Math.PI * chordSteps(a, b, pins)) / pins);
}

/** Number of unordered pin pairs. */
export function pairCount(pins: number): number {
  return (pins * (pins - 1)) / 2;
}

/** Index of the unordered pair {a, b}; for a < b: a*(2N-a-1)/2 + (b-a-1). */
export function pairIndex(a: number, b: number, pins: number): number {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return (lo * (2 * pins - lo - 1)) / 2 + (hi - lo - 1);
}

/** Tolerance, in pixels, for a sampled pixel centre lying outside the disc. */
const DISC_SLACK_PX = 1;

/** Map a unit-circle coordinate to map space, clamped to 0..size-1. */
function toMap(v: number, size: number): number {
  const p = ((v + 1) / 2) * size;
  return p < 0 ? 0 : p > size - 1 ? size - 1 : p;
}

/**
 * Per-chord pixel coverage for a `size × size` map and `pins` pins.
 *
 * Each chord between the two pin positions mapped into the map
 * (`px = (x + 1) / 2 * size`, clamped to `0..size-1`) is sampled at
 * `steps = max(ceil(dist), 1)` interior points, each counting 1 on the pixel it
 * lands in. Samples whose pixel centre falls outside the disc by more than
 * 1 px are skipped. A chord's pixels are written in ascending pixel order with
 * `weights[e]` = the chord's sample count at that pixel (≥ 1; a pixel hit
 * twice on one chord weighs 2, which is the area it got). Deterministic: no
 * randomness, no time.
 */
export function buildCoverage(size: number, pins: number): ChordCoverage {
  const count = pairCount(pins);
  const offsets = new Uint32Array(count + 1);

  // Pin positions in map space, computed once.
  const pinX = new Float64Array(pins);
  const pinY = new Float64Array(pins);
  for (let i = 0; i < pins; i++) {
    const p = pinPosition(i, pins);
    pinX[i] = toMap(p.x, size);
    pinY[i] = toMap(p.y, size);
  }

  // Per-chord scratch: weight accumulated per pixel, cleared only where written.
  const scratch = new Float32Array(size * size);
  // One chord samples at most ceil(diagonal) pixels.
  const touched = new Uint32Array(Math.max(8, Math.ceil(size * Math.SQRT2) + 2));
  const discLimit = (size / 2 + DISC_SLACK_PX) ** 2;

  // Output, grown by doubling and trimmed to length at the end.
  let capacity = Math.max(1024, count * Math.max(1, Math.round(size / 2)));
  let pixels = new Uint16Array(capacity);
  let weights = new Float32Array(capacity);
  let w = 0;

  let k = 0;
  for (let a = 0; a < pins; a++) {
    for (let b = a + 1; b < pins; b++, k++) {
      // Enumeration order is pairIndex order: (a, b) walks k = 0, 1, 2, ...
      offsets[k] = w;

      const x0 = pinX[a], y0 = pinY[a];
      const dx = pinX[b] - x0, dy = pinY[b] - y0;
      const steps = Math.max(Math.ceil(Math.sqrt(dx * dx + dy * dy)), 1);

      let touchedCount = 0;
      for (let s = 1; s <= steps; s++) {
        const t = s / (steps + 1);
        const ix = Math.floor(x0 + dx * t);
        const iy = Math.floor(y0 + dy * t);
        // Skip pixels whose centre lies more than 1 px outside the disc.
        const cx = ix + 0.5 - size / 2;
        const cy = iy + 0.5 - size / 2;
        if (cx * cx + cy * cy > discLimit) continue;
        const idx = iy * size + ix;
        if (scratch[idx] === 0) touched[touchedCount++] = idx;
        scratch[idx] += 1;
      }

      const used = touched.subarray(0, touchedCount);
      used.sort();

      if (w + touchedCount > capacity) {
        while (w + touchedCount > capacity) capacity *= 2;
        const grownPixels = new Uint16Array(capacity);
        grownPixels.set(pixels.subarray(0, w));
        pixels = grownPixels;
        const grownWeights = new Float32Array(capacity);
        grownWeights.set(weights.subarray(0, w));
        weights = grownWeights;
      }

      for (let i = 0; i < touchedCount; i++) {
        const idx = used[i];
        pixels[w] = idx;
        weights[w] = scratch[idx];
        scratch[idx] = 0;
        w++;
      }
    }
  }
  offsets[count] = w;

  // A reservation that doubled past the used length would otherwise be kept
  // alive by the view; copy down to size when it overshoots by more than a quarter.
  const oversized = capacity >= w + (w >> 2) + 1024;
  return {
    pins,
    size,
    offsets,
    pixels: oversized ? pixels.slice(0, w) : pixels.subarray(0, w),
    weights: oversized ? weights.slice(0, w) : weights.subarray(0, w),
  };
}
