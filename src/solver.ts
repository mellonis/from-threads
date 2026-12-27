/**
 * String-art solver: how many windings a board gets, which chords to lay, and
 * what the laid path amounts to.
 *
 * The greedy walk keeps a residual error map (target darkness minus what the
 * chords laid so far have added to each pixel), picks at each step the chord
 * with the largest residual error along it, and stops when that best score is
 * no better than zero or the winding budget is spent.
 *
 * The refine pass then anneals the resulting pin path with 2-opt moves that
 * reverse a stretch of the path, keeping it a single unbroken walk.
 */

import type { DarknessMap } from './types';
import { buildCoverage, chordSteps, pairIndex } from './geometry';
import type { ChordCoverage } from './geometry';

/** Windings per pin at 100 % density. */
export const K = 2;

/**
 * Darkness added per crossed pixel per chord (each pixel's weight is ~1); the
 * tuning knob. Per-pixel ink, so a long chord darkens every pixel it passes as
 * much as a short one does, and a pixel takes two crossings to saturate.
 */
export const INK = 0.5;

/** Score penalty per chord already touching a pin. */
export const PIN_PENALTY = 0.02;

/**
 * Number of windings the board gets: `round(pins * K * density / 100)`, with
 * `density` (a percentage) clamped to 0..100.
 */
export function windingsBudget(pins: number, density: number): number {
  const d = density < 0 ? 0 : density > 100 ? 100 : density;
  return Math.round((pins * K * d) / 100);
}

export interface SequenceStats {
  /** Chords laid: `max(0, sequence.length - 1)`. */
  windings: number;
  /** Distinct pins the path touches. */
  pinsUsed: number;
  /** Σ sin(PI * d / N); multiply by the board diameter for a physical length. */
  woundFactor: number;
}

/** Windings, distinct pins and the wound factor of a pin path. */
export function sequenceStats(sequence: number[], pins: number): SequenceStats {
  if (sequence.length === 0) return { windings: 0, pinsUsed: 0, woundFactor: 0 };
  const seen = new Set<number>();
  for (let k = 0; k < sequence.length; k++) seen.add(sequence[k]);
  let woundFactor = 0;
  for (let k = 0; k + 1 < sequence.length; k++) {
    const d = chordSteps(sequence[k], sequence[k + 1], pins);
    woundFactor += Math.sin((Math.PI * d) / pins);
  }
  return {
    windings: Math.max(0, sequence.length - 1),
    pinsUsed: seen.size,
    woundFactor,
  };
}

/**
 * Sum of squared residual error after laying `sequence` onto the target:
 * Σ (T − laid)² over the pixels of the map. Chords add `INK * w` to each pixel
 * they cover, exactly as the greedy walk does.
 */
export function residualSse(sequence: number[], darkness: DarknessMap, pins: number): number {
  const e = Float32Array.from(darkness.data);
  if (sequence.length > 1) {
    const coverage = buildCoverage(darkness.size, pins);
    const { offsets, pixels, weights } = coverage;
    for (let k = 0; k + 1 < sequence.length; k++) {
      const pair = pairIndex(sequence[k], sequence[k + 1], pins);
      const end = offsets[pair + 1];
      for (let i = offsets[pair]; i < end; i++) {
        e[pixels[i]] -= INK * weights[i];
      }
    }
  }
  let sse = 0;
  for (let i = 0; i < e.length; i++) sse += e[i] * e[i];
  return sse;
}

export type Progress = { done: number; total: number };

/**
 * Greedy solver as a generator: yields progress after every chord laid and
 * returns the pin path.
 *
 * `coverage` describes the chord-to-pixel map for `pins` on a map of
 * `darkness.size`. The walk starts with the best-scoring unordered pair (no
 * pin penalty yet), then repeatedly appends the best-scoring pin `j` other
 * than the current and the previous pin (penalty `PIN_PENALTY` per pin already
 * touched). Ties go to the lower index, and the walk stops when the best score
 * is not positive or `windingsBudget(pins, density)` chords have been laid.
 */
export function* greedyGen(
  darkness: DarknessMap,
  pins: number,
  density: number,
  coverage: ChordCoverage,
): Generator<Progress, number[], void> {
  const budget = windingsBudget(pins, density);
  if (budget === 0) return [];

  const { offsets, pixels, weights } = coverage;
  const error = Float32Array.from(darkness.data);
  const usage = new Uint16Array(pins);
  const sequence: number[] = [];

  /** Residual error summed along the chord {a, b}. */
  const chordScore = (a: number, b: number): number => {
    const pair = pairIndex(a, b, pins);
    const end = offsets[pair + 1];
    let s = 0;
    for (let i = offsets[pair]; i < end; i++) s += error[pixels[i]] * weights[i];
    return s;
  };

  /** Lay the chord {a, b}: take INK out of the residual along it. */
  const apply = (a: number, b: number): void => {
    const pair = pairIndex(a, b, pins);
    const end = offsets[pair + 1];
    for (let i = offsets[pair]; i < end; i++) {
      error[pixels[i]] -= INK * weights[i];
    }
    usage[a]++;
    usage[b]++;
  };

  // First chord: the best of every unordered pair, no pin penalty.
  let bestScore = -Infinity;
  let bestA = -1;
  let bestB = -1;
  for (let a = 0; a < pins; a++) {
    for (let b = a + 1; b < pins; b++) {
      const s = chordScore(a, b);
      if (s > bestScore) {
        bestScore = s;
        bestA = a;
        bestB = b;
      }
    }
  }
  if (bestA < 0 || bestScore <= 0) return [];

  sequence.push(bestA, bestB);
  apply(bestA, bestB);
  yield { done: 1, total: budget };

  while (sequence.length - 1 < budget) {
    const cur = sequence[sequence.length - 1];
    const prev = sequence[sequence.length - 2];
    let bestJ = -1;
    let best = -Infinity;
    for (let j = 0; j < pins; j++) {
      if (j === cur || j === prev) continue;
      const s = chordScore(cur, j) - PIN_PENALTY * (usage[cur] + usage[j]);
      if (s > best) {
        best = s;
        bestJ = j;
      }
    }
    if (bestJ < 0 || best <= 0) break;

    sequence.push(bestJ);
    apply(cur, bestJ);
    yield { done: sequence.length - 1, total: budget };
  }

  return sequence;
}

/** The greedy path for `darkness`; builds the chord coverage if not supplied. */
export function greedy(
  darkness: DarknessMap,
  pins: number,
  density: number,
  coverage?: ChordCoverage,
): number[] {
  const cov = coverage ?? buildCoverage(darkness.size, pins);
  const gen = greedyGen(darkness, pins, density, cov);
  let r = gen.next();
  while (!r.done) r = gen.next();
  return r.value;
}

/** Default number of annealing iterations for `refineGen` / `refine`. */
export const REFINE_ITERATIONS = 20000;

/** Annealing start temperature, in units of the residual SSE. */
const REFINE_T0 = 0.02;

/** How often `refineGen` reports progress, in iterations. */
const REFINE_PROGRESS_EVERY = 100;

/** mulberry32, seeded: a small deterministic PRNG returning floats in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Refine solver as a generator: anneals a pin path in place with 2-opt moves,
 * yielding progress every 100 iterations and returning the best path seen.
 *
 * The residual error map starts as the target with every chord of `sequence`
 * laid on it. A move picks cut positions `i` in `1..len-3` and `j` in
 * `i+1..len-2` and reverses `seq[i..j]`, which touches only the two boundary
 * chords `(a, b) = (seq[i-1], seq[i])` and `(c, d) = (seq[j], seq[j+1])`:
 * they become `(a, c)` and `(b, d)`. Moves that would repeat a pin at either
 * join are rejected without any delta work. The SSE change is accumulated as
 * the four updates are applied; a move is kept if it lowers the SSE, or with
 * probability `exp(-Δ / T)` under linear cooling from `0.02` toward zero, and
 * a rejected move is undone from the saved old errors, exactly.
 *
 * `sequence` shorter than 4 (no interior cut to make) is returned unchanged.
 * Deterministic for a given `seed` and `iterations`.
 */
export function* refineGen(
  sequence: number[],
  darkness: DarknessMap,
  pins: number,
  seed: number,
  iterations: number = REFINE_ITERATIONS,
): Generator<Progress, number[], void> {
  if (sequence.length < 4) return sequence.slice();

  const { offsets, pixels, weights } = buildCoverage(darkness.size, pins);
  const error = Float32Array.from(darkness.data);
  const n = sequence.length;

  // Lay the input path: that residual is the starting point.
  for (let k = 0; k + 1 < n; k++) {
    const pair = pairIndex(sequence[k], sequence[k + 1], pins);
    const end = offsets[pair + 1];
    for (let e = offsets[pair]; e < end; e++) {
      error[pixels[e]] -= INK * weights[e];
    }
  }
  let sse = 0;
  for (let p = 0; p < error.length; p++) sse += error[p] * error[p];

  let seq = sequence.slice();
  let best = sse;
  let bestSeq = seq.slice();

  const rand = mulberry32(seed);

  // Undo scratch: the old error of every pixel a move writes, in write order.
  let saveCap = 1024;
  let savePixels = new Int32Array(saveCap);
  let saveValues = new Float32Array(saveCap);
  let saveCount = 0;

  let delta = 0;

  /** Record a pixel's current error so a rejected move can be undone exactly. */
  const remember = (p: number): void => {
    if (saveCount === saveCap) {
      saveCap *= 2;
      const grownPixels = new Int32Array(saveCap);
      grownPixels.set(savePixels);
      savePixels = grownPixels;
      const grownValues = new Float32Array(saveCap);
      grownValues.set(saveValues);
      saveValues = grownValues;
    }
    savePixels[saveCount] = p;
    saveValues[saveCount] = error[p];
    saveCount++;
  };

  /** Move the residual along chord {x, y}: sign +1 removes it, -1 lays it. */
  const shift = (x: number, y: number, sign: number): void => {
    const pair = pairIndex(x, y, pins);
    const end = offsets[pair + 1];
    for (let e = offsets[pair]; e < end; e++) {
      const p = pixels[e];
      remember(p);
      const before = error[p];
      const after = before + sign * INK * weights[e];
      delta += after * after - before * before;
      error[p] = after;
    }
  };

  for (let it = 0; it < iterations; it++) {
    // Two cut positions: i in 1..n-3, j in i+1..n-2.
    const i = 1 + Math.floor(rand() * (n - 3));
    const j = i + 1 + Math.floor(rand() * (n - 2 - i));

    const cand = seq.slice();
    for (let lo = i, hi = j; lo < hi; lo++, hi--) {
      const t = cand[lo];
      cand[lo] = cand[hi];
      cand[hi] = t;
    }

    // Reject moves that would repeat a pin at or beside either join. Inside
    // the reversed stretch adjacency is only mirrored, so it stays valid.
    let ok = true;
    const leftHi = Math.min(n - 1, i + 1);
    for (let k = Math.max(0, i - 2); k <= leftHi; k++) {
      if (k >= 1 && cand[k] === cand[k - 1]) { ok = false; break; }
      if (k >= 2 && cand[k] === cand[k - 2]) { ok = false; break; }
    }
    if (ok) {
      const rightHi = Math.min(n - 1, j + 2);
      for (let k = Math.max(0, j - 1); k <= rightHi; k++) {
        if (k >= 1 && cand[k] === cand[k - 1]) { ok = false; break; }
        if (k >= 2 && cand[k] === cand[k - 2]) { ok = false; break; }
      }
    }

    if (ok) {
      delta = 0;
      saveCount = 0;
      const a = seq[i - 1];
      const b = seq[i];
      const c = seq[j];
      const d = seq[j + 1];
      shift(a, b, +1); // unlay (a, b)
      shift(c, d, +1); // unlay (c, d)
      shift(a, c, -1); // lay (a, c)
      shift(b, d, -1); // lay (b, d)

      // Linear cooling: 0.02 at the first iteration, toward 0 at the last.
      const T = REFINE_T0 * (1 - it / iterations);
      const accept = delta < 0 || (T > 0 && rand() < Math.exp(-delta / T));

      if (accept) {
        sse += delta;
        seq = cand;
        if (sse < best) {
          best = sse;
          bestSeq = seq.slice();
        }
      } else {
        // Undo in reverse write order: exact restore of every touched pixel.
        for (let t = saveCount - 1; t >= 0; t--) {
          error[savePixels[t]] = saveValues[t];
        }
      }
    }

    if ((it + 1) % REFINE_PROGRESS_EVERY === 0) {
      yield { done: it + 1, total: iterations };
    }
  }

  return bestSeq;
}

/** The refined path; runs `refineGen` to completion and returns the best path. */
export function refine(
  sequence: number[],
  darkness: DarknessMap,
  pins: number,
  seed: number,
  iterations: number = REFINE_ITERATIONS,
): number[] {
  const gen = refineGen(sequence, darkness, pins, seed, iterations);
  let r = gen.next();
  while (!r.done) r = gen.next();
  return r.value;
}
