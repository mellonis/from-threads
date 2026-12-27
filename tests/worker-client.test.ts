import { describe, it, expect } from 'vitest';
import { createSolverClient, type WorkerPort } from '../src/worker-client';
import type { FromWorker, ToWorker } from '../src/types';

function fakePort() {
  const sent: ToWorker[] = [];
  let cb: ((e: MessageEvent) => void) | null = null;
  const port: WorkerPort = {
    postMessage: (m) => { sent.push(m); },
    addEventListener: (_t, f) => { cb = f; },
  };
  return { port, sent, reply: (m: FromWorker) => cb!({ data: m } as MessageEvent) };
}
const dark = { size: 256, data: new Float32Array(256 * 256), mask: new Uint8Array(256 * 256) };

describe('solver client', () => {
  it('posts a solve with an id and resolves on the matching result', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    const got: number[][] = [];
    const id = c.solve(dark, { pins: 200, density: 50 }, { onResult: (s) => got.push(s) });
    expect(id).toBe(1);
    expect(f.sent[0]).toMatchObject({ id: 1, kind: 'solve', params: { pins: 200, density: 50 } });
    expect(c.pending).toBe(true);
    f.reply({ id: 1, kind: 'result', sequence: [0, 5] });
    expect(got).toEqual([[0, 5]]);
    expect(c.pending).toBe(false);
  });

  it('drops answers for a stale id', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    const got: number[][] = [];
    c.solve(dark, { pins: 200, density: 50 }, { onResult: (s) => got.push(s) });
    const id2 = c.solve(dark, { pins: 200, density: 50 }, { onResult: (s) => got.push(s) });
    expect(id2).toBe(2);
    f.reply({ id: 1, kind: 'result', sequence: [9, 9] });
    expect(got).toEqual([]);
    expect(c.pending).toBe(true);
    f.reply({ id: 2, kind: 'result', sequence: [1, 2] });
    expect(got).toEqual([[1, 2]]);
  });

  it('an error clears pending and reports the message', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    const errs: string[] = [];
    c.solve(dark, { pins: 200, density: 50 }, { onError: (m) => errs.push(m) });
    f.reply({ id: 1, kind: 'error', message: 'boom' });
    expect(errs).toEqual(['boom']);
    expect(c.pending).toBe(false);
  });

  it('cancel posts a cancel for the current id and clears pending', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    c.solve(dark, { pins: 200, density: 50 }, {});
    c.cancel();
    expect(f.sent[f.sent.length - 1]).toEqual({ id: 1, kind: 'cancel' });
    expect(c.pending).toBe(false);
  });

  it('posts a refine request', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    const id = c.refine([0, 3, 4], dark, 200, 7, {});
    expect(f.sent[0]).toMatchObject({ id, kind: 'refine', sequence: [0, 3, 4], pins: 200, seed: 7 });
  });
});
