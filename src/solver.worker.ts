/**
 * Solver worker entry: hands the worker scope to {@link createWorkerCore}.
 *
 * The DOM lib is the only lib in this project, so the worker globals are taken
 * from `globalThis` by cast rather than by a `webworker` lib reference.
 */

import { createWorkerCore } from './worker-core';
import type { ToWorker } from './types';

const scope = globalThis as unknown as {
  postMessage(msg: unknown): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};
const core = createWorkerCore((m) => scope.postMessage(m));
scope.onmessage = (e) => core.handle(e.data);
