export type Unit = 'metric' | 'imperial';

export interface DarknessMap {
  size: number;
  data: Float32Array;
  mask: Uint8Array;
}

export interface SolveParams {
  pins: number;
  density: number;
}

export type ToWorker =
  | { id: number; kind: 'solve'; darkness: { size: number; data: Float32Array }; params: SolveParams }
  | { id: number; kind: 'refine'; sequence: number[]; darkness: { size: number; data: Float32Array }; pins: number; seed: number }
  | { id: number; kind: 'cancel' };

export type FromWorker =
  | { id: number; kind: 'progress'; done: number; total: number }
  | { id: number; kind: 'result'; sequence: number[] }
  | { id: number; kind: 'error'; message: string };
