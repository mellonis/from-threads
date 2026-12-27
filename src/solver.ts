/**
 * Greedy string-art solver: how many windings a board gets, which chords to
 * lay, and what the laid path amounts to.
 *
 * The greedy walk keeps a residual error map (target darkness minus what the
 * chords laid so far have added to each pixel), picks at each step the chord
 * with the largest residual error along it, and stops when that best score is
 * no better than zero or the winding budget is spent.
 */

import type { DarknessMap } from './types';
import { buildCoverage, chordSteps, pairIndex } from './geometry';
import type { ChordCoverage } from './geometry';

/** Windings per pin at 100 % density. */
export const K = 2;

/** Darkness added along a chord in total (sum over its pixels); the tuning knob. */
export const INK = 12;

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
