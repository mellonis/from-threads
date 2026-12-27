import { describe, it, expect } from 'vitest';
import { greedy, refine, refineGen, residualSse, REFINE_ITERATIONS } from '../src/solver';
import { halfDark, validPath } from './helpers';

describe('refine', () => {
  it('leaves short sequences alone', () => {
    const dark = halfDark();
    expect(refine([], dark, 200, 1)).toEqual([]);
    expect(refine([7], dark, 200, 1)).toEqual([7]);
    expect(refine([7, 9], dark, 200, 1)).toEqual([7, 9]);
  });

  it('is deterministic for a given seed', () => {
    const dark = halfDark();
    const g = greedy(dark, 200, 50);
    expect(refine(g, dark, 200, 42)).toEqual(refine(g, dark, 200, 42));
  });

  it('keeps one unbroken valid path of the same length', () => {
    const dark = halfDark();
    const g = greedy(dark, 200, 50);
    const r = refine(g, dark, 200, 7);
    expect(r.length).toBe(g.length);
    expect(validPath(r, 200)).toBeNull();
  });

  it('never makes the residual error worse than the input', () => {
    const dark = halfDark();
    const g = greedy(dark, 200, 50);
    const r = refine(g, dark, 200, 3);
    expect(residualSse(r, dark, 200)).toBeLessThanOrEqual(residualSse(g, dark, 200) + 1e-6);
  });

  it('refineGen yields progress with total = iterations', () => {
    const dark = halfDark();
    const g = greedy(dark, 200, 50);
    const gen = refineGen(g, dark, 200, 5, 500);
    const seen: Array<{ done: number; total: number }> = [];
    let r = gen.next();
    while (!r.done) { seen.push(r.value); r = gen.next(); }
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1].total).toBe(500);
    expect(r.value.length).toBe(g.length);
  });

  it('default iteration budget is a positive number', () => {
    expect(REFINE_ITERATIONS).toBeGreaterThan(0);
  });
});
