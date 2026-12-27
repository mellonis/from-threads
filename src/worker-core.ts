/**
 * Worker core: the solver's job loop, decoupled from the worker scope itself.
 *
 * A job is a generator (greedy or refine) driven in small chunks, one chunk
 * per scheduled tick, so the worker can answer newer requests and cancels
 * between chunks instead of blocking until a solve finishes. The core posts
 * `progress`, `result` and `error` messages and holds all its state in the
 * closure returned by {@link createWorkerCore}, which makes it drivable
 * without a real `Worker`.
 */

import type { DarknessMap, FromWorker, ToWorker } from './types';
import type { ChordCoverage } from './geometry';
import { buildCoverage } from './geometry';
import { circleMask } from './preprocess';
import type { Progress } from './solver';
import { greedyGen, refineGen } from './solver';

/** Generator steps taken per scheduled tick. */
const CHUNK = 20;

/** Least time between two progress posts, in milliseconds. */
const PROGRESS_EVERY_MS = 50;

/** How many chord coverages to keep. Each one is large, and only one board is used at a time. */
const COVERAGE_CACHE_LIMIT = 4;

type SolverGen = Generator<Progress, number[], void>;

interface Current {
  id: number;
  gen: SolverGen;
  cancelled: boolean;
}

/**
 * Create the worker's message handler.
 *
 * `post` receives the messages going back to the main thread, `schedule`
 * queues a tick (`setTimeout(fn, 0)` by default) and `now` is the clock the
 * progress throttle reads (`Date.now` by default).
 *
 * Only one request runs at a time: a new `solve` or `refine` cancels whatever
 * was current and schedules its own ticks; a `cancel` for the current id stops
 * it without posting a result.
 */
export function createWorkerCore(
  post: (msg: FromWorker) => void,
  schedule: (fn: () => void) => void = (fn) => {
    setTimeout(fn, 0);
  },
  now: () => number = () => Date.now(),
): { handle(msg: ToWorker): void } {
  let current: Current | null = null;
  /** Time of the last progress post; -Infinity so the first one always goes out. */
  let lastPost = -Infinity;
  const coverages = new Map<string, ChordCoverage>();

  function postError(id: number, err: unknown): void {
    post({ id, kind: 'error', message: err instanceof Error ? err.message : String(err) });
  }

  /** Chord coverage for a board, cached by `size:pins` (oldest evicted first). */
  function coverageFor(size: number, pins: number): ChordCoverage {
    const key = `${size}:${pins}`;
    let cov = coverages.get(key);
    if (!cov) {
      cov = buildCoverage(size, pins);
      if (coverages.size >= COVERAGE_CACHE_LIMIT) {
        const oldest = coverages.keys().next().value;
        if (oldest !== undefined) coverages.delete(oldest);
      }
      coverages.set(key, cov);
    }
    return cov;
  }

  /** One chunk of the current job, then schedule the next chunk. */
  function tick(req: Current): void {
    // Superseded by a newer request: its own tick chain carries on.
    if (req !== current) return;
    try {
      for (let step = 0; step < CHUNK; step++) {
        if (req.cancelled) {
          current = null;
          return;
        }
        const r = req.gen.next();
        if (r.done) {
          current = null;
          post({ id: req.id, kind: 'result', sequence: r.value });
          return;
        }
        const t = now();
        if (t - lastPost >= PROGRESS_EVERY_MS) {
          lastPost = t;
          post({ id: req.id, kind: 'progress', done: r.value.done, total: r.value.total });
        }
      }
      schedule(() => tick(req));
    } catch (err) {
      if (req === current) {
        current = null;
        postError(req.id, err);
      }
    }
  }

  /** Stop and forget whatever is current: its queued ticks post nothing. */
  function cancelCurrent(): void {
    if (current) current.cancelled = true;
    current = null;
  }

  function start(id: number, gen: SolverGen): void {
    const req: Current = { id, gen, cancelled: false };
    current = req;
    lastPost = -Infinity;
    schedule(() => tick(req));
  }

  function handle(msg: ToWorker): void {
    if (msg.kind === 'cancel') {
      if (current && current.id === msg.id) current.cancelled = true;
      return;
    }

    // A new request cancels whatever ran before it.
    cancelCurrent();
    lastPost = -Infinity;

    // Everything a message can get wrong — a missing or malformed darkness, a
    // wrong length, a pins count the board cannot take — lands in the catch and
    // comes back as an error message. Nothing may escape `handle`.
    try {
      const darkness = msg.darkness;
      if (!darkness || typeof darkness.size !== 'number' || !darkness.data) {
        postError(msg.id, 'malformed darkness: expected { size, data }');
        return;
      }
      if (darkness.data.length !== darkness.size * darkness.size) {
        postError(
          msg.id,
          `darkness data length ${darkness.data.length} does not match a ${darkness.size}x${darkness.size} map`,
        );
        return;
      }

      // The protocol carries no mask: the board is the disc.
      const map: DarknessMap = { size: darkness.size, data: darkness.data, mask: circleMask(darkness.size) };
      const gen =
        msg.kind === 'solve'
          ? greedyGen(map, msg.params.pins, msg.params.density, coverageFor(darkness.size, msg.params.pins))
          : refineGen(msg.sequence, map, msg.pins, msg.seed);
      start(msg.id, gen);
    } catch (err) {
      cancelCurrent();
      postError(msg.id, err);
    }
  }

  return { handle };
}
