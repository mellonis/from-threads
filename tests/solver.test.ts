import { describe, it, expect } from 'vitest';
import { windingsBudget, sequenceStats, residualSse, greedy, greedyGen } from '../src/solver';
import { buildCoverage } from '../src/geometry';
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
