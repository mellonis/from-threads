/**
 * Main-thread client for the solver worker.
 *
 * Wraps a `Worker`-like port in one pending request: every `solve` / `refine`
 * gets a fresh id, replaces whatever was active, and only answers tagged with
 * the active id are delivered to its callbacks. Older answers are simply
 * dropped.
 */

import type { DarknessMap, FromWorker, SolveParams, ToWorker } from './types';

/** What the client needs of a `Worker`: post, and listen for messages. */
export interface WorkerPort {
  postMessage(msg: ToWorker): void;
  addEventListener(type: 'message', cb: (e: MessageEvent) => void): void;
}

/** Callbacks for one request. Any of them may be left out. */
export interface ClientEvents {
  onProgress?(done: number, total: number): void;
  onResult?(sequence: number[]): void;
  onError?(message: string): void;
}

export interface SolverClient {
  solve(darkness: DarknessMap, params: SolveParams, events: ClientEvents): number;
  refine(sequence: number[], darkness: DarknessMap, pins: number, seed: number, events: ClientEvents): number;
  cancel(): void;
  readonly pending: boolean;
}

/**
 * Create the solver client on top of `port`.
 *
 * The returned client posts `{ id, kind: 'solve' | 'refine', ... }` with ids
 * starting at 1 and reports progress, the result or an error of the request
 * that is still active. `cancel()` posts a cancel for the active id and
 * forgets it, so its late answers are ignored too.
 */
export function createSolverClient(port: WorkerPort): SolverClient {
  let nextId = 1;
  let active: { id: number; events: ClientEvents } | null = null;

  port.addEventListener('message', (e: MessageEvent) => {
    const m = e.data as FromWorker;
    if (!active || m.id !== active.id) return;
    const events = active.events;
    switch (m.kind) {
      case 'progress':
        events.onProgress?.(m.done, m.total);
        break;
      case 'result':
        // Cleared before the callback, so one that starts a new request keeps it.
        active = null;
        events.onResult?.(m.sequence);
        break;
      case 'error':
        active = null;
        events.onError?.(m.message);
        break;
    }
  });

  /** Give `events` a fresh id, make it the active request, post its message. */
  function begin(events: ClientEvents, build: (id: number) => ToWorker): number {
    const id = nextId++;
    active = { id, events };
    port.postMessage(build(id));
    return id;
  }

  /** The protocol carries no mask, only the darkness grid. */
  const grid = (darkness: DarknessMap) => ({ size: darkness.size, data: darkness.data });

  return {
    solve(darkness, params, events) {
      return begin(events, (id) => ({ id, kind: 'solve', darkness: grid(darkness), params }));
    },
    refine(sequence, darkness, pins, seed, events) {
      return begin(events, (id) => ({ id, kind: 'refine', sequence, darkness: grid(darkness), pins, seed }));
    },
    cancel() {
      if (!active) return;
      port.postMessage({ id: active.id, kind: 'cancel' });
      active = null;
    },
    get pending() {
      return active !== null;
    },
  };
}
