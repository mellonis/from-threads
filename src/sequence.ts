/**
 * Output text for a pin sequence: pin numbers, pins used, the arrow line,
 * per-pin winding direction, and the .txt export.
 *
 * The winding direction is derived at display time from the chord geometry
 * (ruled R9): the solver is unchanged.
 */

import { pinPosition } from './geometry';

/** 1-based pin number shown to the person, from a 0-based pin index. */
export function pinNumber(index: number): number {
  return index + 1;
}

/** Number of distinct pins visited; 0 for an empty sequence. */
export function pinsUsedCount(sequence: number[]): number {
  return new Set(sequence).size;
}

/** Arrow line of pin numbers; a long sequence is cut to `max` pins plus its length. */
export function sequenceLine(sequence: number[], max = 7): string {
  if (sequence.length === 0) return '—';
  if (sequence.length <= max) return sequence.map(pinNumber).join(' → ');
  const head = sequence.slice(0, max).map(pinNumber).join(' → ');
  return `${head} → … ${sequence.length} pins`;
}

/** How the thread is wrapped around the pin. */
export type Turn = 'cw' | 'ccw' | 'none';

/**
 * Winding direction at each sequence position.
 *
 * At pin k the thread arrives from sequence[k−1] and leaves to sequence[k+1];
 * with d1 = P[k] − P[k−1] and d2 = P[k+1] − P[k] on screen coordinates
 * (x right, y down), cross = d1.x·d2.y − d1.y·d2.x: > 0 is clockwise on screen,
 * < 0 counter-clockwise, 0 none. The first and last positions (the knots) and
 * every position of a sequence shorter than 3 are 'none'.
 */
export function pinTurns(sequence: number[], pins: number): Turn[] {
  const n = sequence.length;
  const turns: Turn[] = new Array(n).fill('none');
  if (n < 3) return turns;
  for (let k = 1; k < n - 1; k++) {
    const prev = pinPosition(sequence[k - 1], pins);
    const cur = pinPosition(sequence[k], pins);
    const next = pinPosition(sequence[k + 1], pins);
    const d1x = cur.x - prev.x;
    const d1y = cur.y - prev.y;
    const d2x = next.x - cur.x;
    const d2y = next.y - cur.y;
    const cross = d1x * d2y - d1y * d2x;
    turns[k] = cross > 0 ? 'cw' : cross < 0 ? 'ccw' : 'none';
  }
  return turns;
}

export interface SequenceTextOptions {
  /** Show the ↺ counter-clockwise marks and the legend line. Default true. */
  turns?: boolean;
}

/** Mark appended to a pin number: unmarked = clockwise, ↺ = counter-clockwise. */
export function turnMark(turn: Turn): string {
  return turn === 'ccw' ? '↺' : '';
}

const WINDING_LEGEND = 'Winding: plain = clockwise at the pin, ↺ = counter-clockwise';
const PINS_PER_ROW = 10;

/**
 * The .txt export: header lines, the winding legend when turns are shown and
 * the sequence has at least 3 pins, a blank line, then numbered rows of at
 * most 10 bare pin numbers (with the ↺ mark unless `turns: false`). An empty
 * sequence gives the two header lines only.
 */
export function sequenceText(sequence: number[], pins: number, opts: SequenceTextOptions = {}): string {
  const showTurns = opts.turns !== false;
  const windings = Math.max(0, sequence.length - 1);
  const lines = [
    'From Threads — pin sequence',
    `Pins: ${pins} · windings: ${windings} · pins used: ${pinsUsedCount(sequence)} of ${pins}`,
  ];
  if (showTurns && sequence.length >= 3) lines.push(WINDING_LEGEND);
  if (sequence.length > 0) {
    lines.push('');
    const turns = showTurns ? pinTurns(sequence, pins) : null;
    const rows = Math.ceil(sequence.length / PINS_PER_ROW);
    const width = String(rows).length;
    for (let row = 0; row < rows; row++) {
      const items: string[] = [];
      const start = row * PINS_PER_ROW;
      const end = Math.min(start + PINS_PER_ROW, sequence.length);
      for (let k = start; k < end; k++) {
        items.push(String(pinNumber(sequence[k])) + (turns ? turnMark(turns[k]) : ''));
      }
      lines.push(`${String(row + 1).padStart(width)}: ${items.join(', ')}`);
    }
  }
  return lines.join('\n');
}
