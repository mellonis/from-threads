import { describe, it, expect } from 'vitest';
import { createWorkerCore } from '../src/worker-core';
import { halfDark } from './helpers';
import type { FromWorker, ToWorker } from '../src/types';

function harness() {
  const queue: Array<() => void> = [];
  const posted: FromWorker[] = [];
  let t = 0;
  const core = createWorkerCore((m) => posted.push(m), (fn) => queue.push(fn), () => t);
  const tick = (n = 1) => { for (let k = 0; k < n && queue.length; k++) { t += 60; queue.shift()!(); } };
  const drain = () => { while (queue.length) { t += 60; queue.shift()!(); } };
  return { core, posted, tick, drain };
}
const solve = (id: number, dark = halfDark(), pins = 200, density = 50): ToWorker =>
  ({ id, kind: 'solve', darkness: { size: dark.size, data: dark.data }, params: { pins, density } });

describe('worker core', () => {
  it('answers a solve with a result and reports progress on the way', () => {
    const h = harness();
    h.core.handle(solve(1));
    h.drain();
    const results = h.posted.filter((m) => m.kind === 'result');
    expect(results.length).toBe(1);
    expect(results[0].id).toBe(1);
    expect((results[0] as any).sequence.length).toBeGreaterThan(1);
    expect(h.posted.some((m) => m.kind === 'progress')).toBe(true);
  });

  it('a newer request supersedes an older one — the old id never answers', () => {
    const h = harness();
    h.core.handle(solve(1));
    h.tick(2);
    h.core.handle(solve(2));
    h.drain();
    expect(h.posted.some((m) => m.id === 1 && m.kind !== 'progress')).toBe(false);
    expect(h.posted.some((m) => m.id === 2 && m.kind === 'result')).toBe(true);
  });

  it('a cancel stops the run and posts no result for it', () => {
    const h = harness();
    h.core.handle(solve(5));
    h.tick(2);
    h.core.handle({ id: 5, kind: 'cancel' });
    h.drain();
    expect(h.posted.some((m) => m.id === 5 && m.kind === 'result')).toBe(false);
  });

  it('malformed darkness comes back as an error, not a crash', () => {
    const h = harness();
    h.core.handle({ id: 9, kind: 'solve', darkness: { size: 256, data: new Float32Array(10) }, params: { pins: 200, density: 50 } });
    h.drain();
    const err = h.posted.find((m) => m.id === 9 && m.kind === 'error') as any;
    expect(err).toBeTruthy();
    expect(typeof err.message).toBe('string');
  });

  it('darkness with no data comes back as an error, not a crash', () => {
    const h = harness();
    expect(() => h.core.handle({ id: 9, kind: 'solve', darkness: { size: 4 } as any, params: { pins: 200, density: 50 } })).not.toThrow();
    h.drain();
    const err = h.posted.find((m) => m.id === 9 && m.kind === 'error') as any;
    expect(err).toBeTruthy();
    expect(typeof err.message).toBe('string');
  });

  it('a message with no darkness at all comes back as an error, not a crash', () => {
    const h = harness();
    expect(() => h.core.handle({ id: 10, kind: 'solve', params: { pins: 200, density: 50 } } as any)).not.toThrow();
    h.drain();
    const err = h.posted.find((m) => m.id === 10 && m.kind === 'error') as any;
    expect(err).toBeTruthy();
    expect(typeof err.message).toBe('string');
  });

  it('runs a refine request through', () => {
    const h = harness();
    const dark = halfDark();
    h.core.handle(solve(1, dark));
    h.drain();
    const seq = (h.posted.find((m) => m.id === 1 && m.kind === 'result') as any).sequence;
    h.core.handle({ id: 2, kind: 'refine', sequence: seq, darkness: { size: dark.size, data: dark.data }, pins: 200, seed: 1 });
    h.drain();
    const res = h.posted.find((m) => m.id === 2 && m.kind === 'result') as any;
    expect(res).toBeTruthy();
    expect(res.sequence.length).toBe(seq.length);
  });
});
