/**
 * The printable pattern sheet: one standalone HTML document holding the
 * numbered board (an inline SVG) and the pin sequence as a grid of rows.
 *
 * The sheet carries the same winding marks as the .txt export (R9): the
 * per-pin direction comes from `pinTurns` / `turnMark`, so the two outputs
 * always agree, and `turns: false` switches both the marks and the legend off.
 */

import type { Unit } from './types';
import { pinPosition } from './geometry';
import { pinNumber, pinTurns, turnMark } from './sequence';
import { diameterUnit, formatLength, threadLength } from './units';
import { sequenceStats } from './solver';

export interface SheetOptions {
  sequence: number[];
  pins: number;
  diameter: number;
  unit: Unit;
  /** Show the ↺ counter-clockwise marks and the legend line. Default true (R9). */
  turns?: boolean;
}

const WINDING_LEGEND = 'Winding: plain = clockwise at the pin, ↺ = counter-clockwise';

/** Pins per sequence row on the sheet. */
const PINS_PER_ROW = 10;

/** A number label goes at every 10th pin: 1, 11, 21 … */
const LABEL_EVERY = 10;

/** Ticks start on the rim (r = 1) and reach this far out. */
const TICK_OUTER = 1.1;

/** Pin labels sit at this radius, outside the ticks. */
const LABEL_RADIUS = 1.17;

/** Label size in viewBox units. */
const LABEL_FONT_SIZE = 0.05;

/** Border of the printed board, as a fraction of the rim radius. */
const RIM_STROKE = 0.01;

/** Coordinate in viewBox units, to four decimals (a thousandth of the board radius is plenty on paper); no "-0.0000". */
function coord(v: number): string {
  const s = v.toFixed(4);
  return /^-0\.0+$/.test(s) ? s.slice(1) : s;
}

const STYLE = `@page { size: A4; margin: 15mm; }
* { box-sizing: border-box; }
body {
  margin: 0 auto;
  max-width: 180mm;
  padding: 8mm 0;
  background: #fff;
  color: #000;
  font-family: Georgia, 'Times New Roman', Times, serif;
}
h1 { font-size: 18pt; font-weight: normal; margin: 0 0 3mm; }
.summary { font-size: 10pt; margin: 0 0 6mm; }
.board { display: block; width: 140mm; height: auto; margin: 0 auto 6mm; }
.legend { font-size: 9pt; font-style: italic; margin: 0 0 2mm; }
.seq { font-family: ui-monospace, 'SFMono-Regular', Menlo, Consolas, 'DejaVu Sans Mono', monospace; font-size: 10pt; }
.seq > div { white-space: pre; line-height: 1.6; break-inside: avoid; }
.empty { font-size: 11pt; font-style: italic; }
@media print { body { max-width: none; padding: 0; } }`;

/** The numbered board: rim circle, a tick at every pin, a number at every 10th pin. */
function boardSvg(pins: number): string {
  const parts: string[] = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1.25 -1.25 2.5 2.5" class="board" role="img" aria-label="Numbered board">',
    `<circle cx="0" cy="0" r="1" fill="none" stroke="#000" stroke-width="${RIM_STROKE}"/>`,
  ];
  for (let p = 0; p < pins; p++) {
    const { x, y } = pinPosition(p, pins);
    parts.push(
      `<line x1="${coord(x)}" y1="${coord(y)}" x2="${coord(x * TICK_OUTER)}" y2="${coord(y * TICK_OUTER)}" ` +
        'stroke="#000" stroke-width="0.006"/>',
    );
    const n = pinNumber(p);
    if (n % LABEL_EVERY === 1) {
      parts.push(
        `<text x="${coord(x * LABEL_RADIUS)}" y="${coord(y * LABEL_RADIUS)}" font-size="${LABEL_FONT_SIZE}" ` +
          `text-anchor="middle" dominant-baseline="central">${n}</text>`,
      );
    }
  }
  parts.push('</svg>');
  return parts.join('\n');
}

/**
 * The pin sequence as `.seq` rows, one `<div>` (text line) per row — the same
 * rows the .txt export writes (R7/R9/R10): `N: ` padded to the width of the
 * last row number, then up to 10 bare pin numbers joined by ", ", each with
 * the ↺ mark after it when the pin winds counter-clockwise (unless turns are
 * off). Rendered in a monospace block so the columns line up on paper.
 */
function sequenceHtml(sequence: number[], pins: number, showTurns: boolean): string {
  const turns = showTurns ? pinTurns(sequence, pins) : null;
  const rows = Math.ceil(sequence.length / PINS_PER_ROW);
  const width = String(rows).length;
  const divs: string[] = [];
  for (let row = 0; row < rows; row++) {
    const start = row * PINS_PER_ROW;
    const end = Math.min(start + PINS_PER_ROW, sequence.length);
    const items: string[] = [];
    for (let k = start; k < end; k++) {
      const mark = turns === null ? '' : turnMark(turns[k]);
      items.push(String(pinNumber(sequence[k])) + mark);
    }
    divs.push(`<div>${String(row + 1).padStart(width)}: ${items.join(', ')}</div>`);
  }
  return `<div class="seq">\n${divs.join('\n')}\n</div>`;
}

/**
 * A complete standalone HTML document for printing: the numbered board, the
 * summary line, and the pin sequence. An empty sequence gives the board and
 * the paragraph "No windings — the board is empty." instead of the list.
 */
export function patternSheetHtml(opts: SheetOptions): string {
  const { sequence, pins, diameter, unit } = opts;
  const showTurns = opts.turns !== false;

  const stats = sequenceStats(sequence, pins);
  const allowance = threadLength(diameter * stats.woundFactor, unit);
  const summary =
    `Board ${diameter} ${diameterUnit(unit)} · ${pins} pins · ${stats.windings} windings · ` +
    `pins used ${stats.pinsUsed} of ${pins} · thread ≈ ${formatLength(allowance.total, unit)}`;

  const body: string[] = [
    '<h1>From Threads — pattern sheet</h1>',
    `<p class="summary">${summary}</p>`,
    boardSvg(pins),
  ];
  if (sequence.length === 0) {
    body.push('<p class="empty">No windings — the board is empty.</p>');
  } else {
    if (showTurns && sequence.length >= 3) body.push(`<p class="legend">${WINDING_LEGEND}</p>`);
    body.push(sequenceHtml(sequence, pins, showTurns));
  }

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<title>From Threads — pattern sheet</title>',
    `<style>\n${STYLE}\n</style>`,
    '</head>',
    '<body>',
    ...body,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
