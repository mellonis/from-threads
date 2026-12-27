import { describe, it, expect } from 'vitest';
import { windingsBudget, sequenceStats, residualSse, greedy, greedyGen, INK } from '../src/solver';
import { buildCoverage, pairIndex } from '../src/geometry';
import { circleMask } from '../src/preprocess';
import type { DarknessMap } from '../src/types';
import { halfDark, emptyDark as empty, validPath } from './helpers';

describe('solver budget', () => {
  it('windingsBudget follows round(N * 2 * density/100)', () => {
    expect(windingsBudget(200, 50)).toBe(200);
    expect(windingsBudget(200, 100)).toBe(400);
    expect(windingsBudget(200, 0)).toBe(0);
    expect(windingsBudget(12, 100)).toBe(24);
    expect(windingsBudget(400, 100)).toBe(800);
    expect(windingsBudget(200, 120)).toBe(400); // clamped
    expect(windingsBudget(200, -5)).toBe(0);
  });
});

describe('greedy', () => {
  it('returns no chords for an empty (all-zero) target', () => {
    expect(greedy(empty(), 200, 50)).toEqual([]);
  });

  it('returns no chords when the budget is zero (density 0)', () => {
    expect(greedy(halfDark(), 200, 0)).toEqual([]);
    expect(windingsBudget(200, 0)).toBe(0);
  });

  it('is deterministic — same input, same sequence', () => {
    const dark = halfDark();
    const a = greedy(dark, 200, 50);
    const b = greedy(dark, 200, 50);
    expect(a.length).toBeGreaterThan(1);
    expect(a).toEqual(b);
  });

  it('respects the budget and the forbidden moves', () => {
    const dark = halfDark();
    const seq = greedy(dark, 200, 50);
    expect(seq.length - 1).toBeLessThanOrEqual(200);
    expect(validPath(seq, 200)).toBeNull();
  });

  it('lowers the residual error against the target', () => {
    const dark = halfDark();
    const before = residualSse([], dark, 200);
    const after = residualSse(greedy(dark, 200, 50), dark, 200);
    expect(after).toBeLessThan(0.95 * before);
  });

  it('default settings (200 pins, 50%) lower the SSE on a half-dark target', () => {
    const dark = halfDark();
    const before = residualSse([], dark, 200);
    const seq = greedy(dark, 200, 50);
    expect(seq.length - 1).toBeGreaterThan(1);
    expect(seq.length - 1).toBeLessThanOrEqual(200);
    expect(residualSse(seq, dark, 200)).toBeLessThan(0.95 * before);
  });

  it('works at the extremes N = 12 and N = 400', () => {
    const dark = halfDark();
    const seq12 = greedy(dark, 12, 100);
    expect(seq12.length - 1).toBeLessThanOrEqual(24);
    expect(validPath(seq12, 12)).toBeNull();
    const seq400 = greedy(dark, 400, 100);
    expect(seq400.length - 1).toBeLessThanOrEqual(800);
    expect(validPath(seq400, 400)).toBeNull();
  });

  it('greedyGen yields progress with total = budget', () => {
    const dark = halfDark();
    const cov = buildCoverage(256, 200);
    const gen = greedyGen(dark, 200, 50, cov);
    const seen: Array<{ done: number; total: number }> = [];
    let r = gen.next();
    while (!r.done) { seen.push(r.value); r = gen.next(); }
    expect(seen.length).toBe(r.value.length - 1);
    expect(seen[0].total).toBe(200);
    expect(seen[0].done).toBe(1);
    expect(seen[seen.length - 1].done).toBe(seen.length);
  });

  it('default case (N=200, 50%) solves fast', () => {
    const dark = halfDark();
    const t0 = performance.now();
    greedy(dark, 200, 50);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('ink model (per-pixel weights)', () => {
  it('INK is 0.5 per crossed pixel per chord', () => {
    expect(INK).toBe(0.5);
  });

  it('a chord through the centre deposits INK on each pixel it crosses', () => {
    const cov = buildCoverage(256, 200);
    const k = pairIndex(0, 100, 200);
    const start = cov.offsets[k];
    const end = cov.offsets[k + 1];
    const distinct = end - start;
    expect(distinct).toBeGreaterThan(240);

    // The vertical diameter x = 128 crosses the centre pixel once.
    let centreWeight = 0;
    for (let e = start; e < end; e++) if (cov.pixels[e] === 128 * 256 + 128) centreWeight += cov.weights[e];
    expect(centreWeight).toBeCloseTo(1, 6);

    // On an all-zero target the single chord leaves residual -INK·w on each pixel
    // it crosses: SSE = Σ (INK·w)² = INK² × the number of (weight-1) pixels.
    const zero: DarknessMap = { size: 256, data: new Float32Array(256 * 256), mask: new Uint8Array(256 * 256) };
    let expected = 0;
    for (let e = start; e < end; e++) {
      const deposit = INK * cov.weights[e];
      expected += deposit * deposit;
    }
    expect(residualSse([0, 100], zero, 200)).toBeCloseTo(expected, 3);
    expect(residualSse([0, 100], zero, 200)).toBeCloseTo(0.25 * distinct, 1); // 0.5² per pixel
  });

  it('does not starve the interior: laid ink in the centre disc beats the rim ring', () => {
    const size = 256;
    const mask = circleMask(size);
    const data = new Float32Array(size * size);
    const c = (size - 1) / 2;
    // Dark (1) only inside the centre disc of radius 0.5; 0 everywhere else (the rim ring included).
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const r = Math.hypot(x - c, y - c) / (size / 2);
        if (mask[y * size + x] && r <= 0.5) data[y * size + x] = 1;
      }
    }
    const dark: DarknessMap = { size, data, mask };
    const seq = greedy(dark, 200, 50);
    expect(seq.length).toBeGreaterThan(1);

    const cov = buildCoverage(size, 200);
    const laid = new Float32Array(size * size);
    for (let k = 0; k + 1 < seq.length; k++) {
      const p = pairIndex(seq[k], seq[k + 1], 200);
      for (let e = cov.offsets[p]; e < cov.offsets[p + 1]; e++) laid[cov.pixels[e]] += INK * cov.weights[e];
    }
    let centre = 0;
    let rim = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const r = Math.hypot(x - c, y - c) / (size / 2);
        if (r <= 0.5) centre += laid[y * size + x];
        else if (r > 0.75) rim += laid[y * size + x];
      }
    }
    expect(centre).toBeGreaterThan(0);
    expect(centre).toBeGreaterThan(rim);
  });
});

describe('sequenceStats', () => {
  it('reports windings, distinct pins and the wound factor', () => {
    expect(sequenceStats([], 200)).toEqual({ windings: 0, pinsUsed: 0, woundFactor: 0 });
    expect(sequenceStats([5], 200)).toEqual({ windings: 0, pinsUsed: 1, woundFactor: 0 });
    const s = sequenceStats([0, 1, 2], 200);
    expect(s.windings).toBe(2);
    expect(s.pinsUsed).toBe(3);
    expect(s.woundFactor).toBeCloseTo(2 * Math.sin(Math.PI / 200), 6);
    const t = sequenceStats([0, 1, 0, 1], 200);
    expect(t.pinsUsed).toBe(2);
    expect(t.windings).toBe(3);
  });
});
