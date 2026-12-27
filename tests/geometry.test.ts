import { describe, it, expect } from 'vitest';
import { pinPosition, chordSteps, chordLength, pairCount, pairIndex, buildCoverage } from '../src/geometry';

// inside the disc the coverage maps to (1 px tolerance for pixel rounding)
function inside(p: number, size: number): boolean {
  const x = (p % size) + 0.5 - size / 2, y = Math.floor(p / size) + 0.5 - size / 2;
  return x * x + y * y <= (size / 2 + 1) * (size / 2 + 1);
}

describe('geometry', () => {
  it('places pin 1 at the top and numbers clockwise', () => {
    const p0 = pinPosition(0, 4);
    expect(p0.x).toBeCloseTo(0); expect(p0.y).toBeCloseTo(-1);
    const p1 = pinPosition(1, 4);
    expect(p1.x).toBeCloseTo(1); expect(p1.y).toBeCloseTo(0);
    const p3 = pinPosition(3, 4);
    expect(p3.x).toBeCloseTo(-1); expect(p3.y).toBeCloseTo(0);
  });

  it('measures chord steps the shortest way round', () => {
    expect(chordSteps(0, 1, 200)).toBe(1);
    expect(chordSteps(199, 0, 200)).toBe(1);
    expect(chordSteps(0, 100, 200)).toBe(100);
    expect(chordSteps(0, 3, 12)).toBe(3);
    expect(chordSteps(2, 10, 12)).toBe(4);
  });

  it('chord length is D * sin(PI * d / N)', () => {
    expect(chordLength(0, 100, 200, 30)).toBeCloseTo(30);
    expect(chordLength(0, 1, 200, 30)).toBeCloseTo(30 * Math.sin(Math.PI / 200));
    expect(chordLength(0, 3, 12, 12)).toBeCloseTo(12 * Math.sin(Math.PI / 4));
  });

  it('pairIndex covers every unordered pair exactly once, for N = 12, 200, 400', () => {
    for (const n of [12, 200, 400]) {
      expect(pairCount(n)).toBe((n * (n - 1)) / 2);
      const seen = new Uint8Array(pairCount(n));
      let dup = 0;
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          const k = pairIndex(a, b, n);
          if (k < 0 || k >= seen.length) dup += 1000; else { if (seen[k]) dup++; seen[k] = 1; }
        }
      }
      let missing = 0;
      for (let k = 0; k < seen.length; k++) if (!seen[k]) missing++;
      expect(dup).toBe(0);
      expect(missing).toBe(0);
    }
  });

  // A pin in map space, as buildCoverage maps it: ((v + 1) / 2) * size, clamped to 0..size-1.
  function pinInMap(pin: number, pins: number, size: number): { x: number; y: number } {
    const p = pinPosition(pin, pins);
    const toMap = (v: number) => {
      const q = ((v + 1) / 2) * size;
      return q < 0 ? 0 : q > size - 1 ? size - 1 : q;
    };
    return { x: toMap(p.x), y: toMap(p.y) };
  }

  // Samples a chord takes: steps = max(ceil(dist), 1) — the upper bound of its weight sum.
  function sampleCount(a: number, b: number, pins: number, size: number): number {
    const p0 = pinInMap(a, pins, size);
    const p1 = pinInMap(b, pins, size);
    return Math.max(Math.ceil(Math.hypot(p1.x - p0.x, p1.y - p0.y)), 1);
  }

  it('coverage: offsets sized right, each weight is a pixel sample count ≥ 1, pixels stay inside the board', () => {
    const cov = buildCoverage(256, 200);
    const n = pairCount(200);
    expect(cov.offsets.length).toBe(n + 1);
    expect(cov.offsets[n]).toBe(cov.pixels.length);
    // A spread of chords: adjacent pins, short, mid, long, diameter, wrap-around.
    const pairs: Array<[number, number]> = [[0, 1], [0, 2], [0, 5], [0, 50], [5, 60], [30, 170], [198, 199], [0, 199], [0, 100]];
    for (const [a, b] of pairs) {
      const k = pairIndex(a, b, 200);
      const start = cov.offsets[k];
      const end = cov.offsets[k + 1];
      const distinct = end - start;
      expect(distinct).toBeGreaterThan(0);
      let sum = 0;
      for (let e = start; e < end; e++) {
        const w = cov.weights[e];
        expect(w).toBeGreaterThanOrEqual(1); // every entry is a pixel the chord hits
        expect(Math.abs(w - Math.round(w))).toBeLessThan(1e-6); // a sample count, not a share
        sum += w;
        expect(inside(cov.pixels[e], 256)).toBe(true);
      }
      // The weights are the chord's sample count: at least one per pixel, and never
      // more than the samples the chord takes (some may fall outside the disc).
      const samples = sampleCount(a, b, 200, 256);
      expect(sum).toBeGreaterThanOrEqual(distinct);
      expect(sum).toBeLessThanOrEqual(samples + 1e-6);
    }
  });

  it('a diameter chord covers about size pixels, one sample each', () => {
    const cov = buildCoverage(256, 200);
    const k = pairIndex(0, 100, 200);
    const start = cov.offsets[k];
    const end = cov.offsets[k + 1];
    const distinct = end - start;
    expect(distinct).toBeGreaterThan(240);
    expect(distinct).toBeLessThan(300);
    let sum = 0;
    for (let e = start; e < end; e++) {
      sum += cov.weights[e];
      expect(cov.weights[e]).toBeCloseTo(1, 6); // the vertical diameter: every pixel hit once
    }
    // Sum of weights = the chord's samples landing in the disc: 1.0–1.05× the distinct count.
    expect(sum).toBeGreaterThanOrEqual(distinct);
    expect(sum).toBeLessThanOrEqual(1.05 * distinct);
  });

  it('builds coverage at the extremes (N = 12 and N = 400)', () => {
    const small = buildCoverage(256, 12);
    expect(small.offsets.length).toBe(pairCount(12) + 1);
    const big = buildCoverage(256, 400);
    expect(big.offsets.length).toBe(pairCount(400) + 1);
    expect(big.offsets[pairCount(400)]).toBe(big.pixels.length);
  });
});
