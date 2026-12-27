import type { Unit } from './types';
import { pinPosition } from './geometry';

/**
 * Rendering: pure size helpers, the replay clock, and the canvas drawing of the artwork.
 * Nothing here touches the DOM at module top level, so this file is safe to import in node.
 */

/** Export resolution: 300 dpi of the physical board. */
const EXPORT_DPI = 300;

/** 1 in = 2.54 cm exactly. */
const CM_PER_IN = 2.54;

/** Export image bounds: floor 256 px, cap 6000 px per side. */
const MIN_EXPORT_PX = 256;
const MAX_EXPORT_PX = 6000;

/** Thread thickness on the physical board: 0.5 mm. */
const THREAD_MM = 0.5;

/**
 * Side of the exported artwork in pixels: the physical board at 300 dpi,
 * floor 256 and cap 6000 per side. Diameter is clamped upstream (units.ts),
 * so this only bounds the pixel size.
 */
export function exportPixelSize(diameter: number, unit: Unit): number {
  const px = unit === 'metric' ? (diameter * EXPORT_DPI) / CM_PER_IN : diameter * EXPORT_DPI;
  return Math.min(MAX_EXPORT_PX, Math.max(MIN_EXPORT_PX, Math.round(px)));
}

/** Board millimetres for a diameter given in cm (metric) or in (imperial). */
function boardMm(diameter: number, unit: Unit): number {
  return unit === 'metric' ? diameter * 10 : diameter * 25.4;
}

/** Stroke width in pixels of a 0.5 mm thread on a board drawn at `px` pixels wide; at least 1 px. */
export function threadWidthPx(px: number, diameter: number, unit: Unit): number {
  return Math.max(1, (px * THREAD_MM) / boardMm(diameter, unit));
}

/** Side of the board disc as a fraction of the canvas: the mockup's 0.39. */
const BOARD_RADIUS_FRACTION = 0.39;

/** Muted rim around the board disc: 2 px of rgba(128,128,128,.35). */
const BOARD_RIM_PX = 2;
const BOARD_RIM_COLOUR = 'rgba(128,128,128,.35)';

/** Pin dots: max(1.5, px * 0.006) in spec.pinDot. */
const PIN_DOT_MIN_PX = 1.5;
const PIN_DOT_FRACTION = 0.006;

/** Pin numbers: every 10th pin (1, 11, 21 …), set out at r + px * 0.06. */
const NUMBER_EVERY = 10;
const NUMBER_RADIUS_FRACTION = 0.06;
const NUMBER_FONT_PX_FRACTION = 0.028;
const NUMBER_FONT_FAMILY = 'Literata, Georgia, serif';

/** Replay highlight: accent chord twice the thread width, ring of px * 0.02 with a 3 px stroke. */
const REPLAY_CHORD_WIDTH_SCALE = 2;
const REPLAY_RING_FRACTION = 0.02;
const REPLAY_RING_STROKE_PX = 3;

/** Replay: one full pass of the windings takes 20 s at 1x. */
const REPLAY_DEFAULT_SECONDS = 20;

/** Everything the artwork drawing needs: the board, the thread and the overlay colours. */
export interface ArtworkSpec {
  pins: number;
  sequence: number[];      // 0-based pin indices
  board: string;           // board colour
  thread: string;          // thread colour
  accent: string;          // replay highlight colour
  diameter: number;        // physical diameter in `unit`
  unit: Unit;
  showNumbers: boolean;    // pin numbers on the rim
  pinDot: string;          // pin dots and number labels (theme-aware: #5f5f5f light / #b9b9b9 dark)
  /** R14 source ghost: the picture the sequence was solved from, drawn clipped to the disc under the threads. */
  ghost?: { image: CanvasImageSource; alpha: number };
}

/** Point on the board for a pin: unit-circle position scaled by `radius` about the centre. */
function atPin(pin: number, pins: number, cx: number, cy: number, radius: number): { x: number; y: number } {
  const p = pinPosition(pin, pins);
  return { x: cx + radius * p.x, y: cy + radius * p.y };
}

/**
 * Replay clock: the winding reached after `elapsedSeconds` at `speed`×, over a
 * `durationSeconds` pass (20 s by default), clamped to 0..windings.
 * Nothing wound → 0; an instant speed (Infinity) → the last winding.
 */
export function replayIndex(elapsedSeconds: number, windings: number, speed: number, durationSeconds?: number): number {
  if (windings <= 0) return 0;
  if (!Number.isFinite(speed)) return windings;
  const duration = durationSeconds ?? REPLAY_DEFAULT_SECONDS;
  return Math.min(windings, Math.floor(elapsedSeconds * speed / duration * windings));
}

/**
 * Draw the artwork: the board disc, the chords `sequence[0..upto]` as one path
 * stroked once, the pin dots on the rim and, when `spec.showNumbers`, every
 * tenth pin numbered (1, 11, 21 …). `upto` defaults to the whole sequence.
 */
export function drawArtwork(
  ctx: CanvasRenderingContext2D,
  px: number,
  spec: ArtworkSpec,
  upto: number = spec.sequence.length - 1,
): void {
  const cx = px / 2;
  const cy = px / 2;
  const r = px * BOARD_RADIUS_FRACTION;

  // Opaque throughout: the caller may leave globalAlpha at something else.
  ctx.globalAlpha = 1;

  // Board disc with a muted rim.
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = spec.board;
  ctx.fill();
  ctx.lineWidth = BOARD_RIM_PX;
  ctx.strokeStyle = BOARD_RIM_COLOUR;
  ctx.stroke();

  // Source ghost (R14): the picture the chords were solved from, clipped to the
  // board disc at its alpha, under the threads (fill → ghost → chords).
  if (spec.ghost) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalAlpha = spec.ghost.alpha;
    ctx.drawImage(spec.ghost.image, cx - r, cy - r, 2 * r, 2 * r);
    ctx.restore(); // also restores globalAlpha (1, set at the top of drawArtwork)
  }

  // Chords sequence[0] → sequence[1] → … → sequence[upto + 1], one path, one stroke.
  const last = Math.min(upto, spec.sequence.length - 2);
  if (last >= 0) {
    ctx.beginPath();
    for (let k = 0; k <= last; k++) {
      const a = atPin(spec.sequence[k], spec.pins, cx, cy, r);
      const b = atPin(spec.sequence[k + 1], spec.pins, cx, cy, r);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = spec.thread;
    ctx.lineWidth = threadWidthPx(px, spec.diameter, spec.unit);
    ctx.stroke();
  }

  // Pin dots on the rim, in one path.
  const dot = Math.max(PIN_DOT_MIN_PX, px * PIN_DOT_FRACTION);
  ctx.fillStyle = spec.pinDot;
  ctx.beginPath();
  for (let pin = 0; pin < spec.pins; pin++) {
    const at = atPin(pin, spec.pins, cx, cy, r);
    ctx.moveTo(at.x + dot, at.y);
    ctx.arc(at.x, at.y, dot, 0, Math.PI * 2);
  }
  ctx.fill();

  // Every tenth pin numbered 1, 11, 21 … outside the rim.
  if (spec.showNumbers) {
    ctx.font = `600 ${Math.round(px * NUMBER_FONT_PX_FRACTION)}px ${NUMBER_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = spec.pinDot;
    for (let pin = 0; pin < spec.pins; pin += NUMBER_EVERY) {
      const at = atPin(pin, spec.pins, cx, cy, r + px * NUMBER_RADIUS_FRACTION);
      ctx.fillText(String(pin + 1), at.x, at.y);
    }
  }
}

/**
 * One replay frame: the artwork wound to `index`, the current chord
 * `sequence[index] → sequence[index+1]` in the accent colour at twice the
 * thread width, and the pin it reaches (`sequence[index + 1]`) ringed.
 * The source ghost is hidden during replay; pin numbers follow `spec.showNumbers` (the overlay toggle).
 */
export function drawReplayFrame(
  ctx: CanvasRenderingContext2D,
  px: number,
  spec: ArtworkSpec,
  index: number,
): void {
  // The pin-number overlay follows the checkbox in replay too ("hidden unless toggled").
  drawArtwork(ctx, px, { ...spec, showNumbers: spec.showNumbers, ghost: undefined }, index);

  const { sequence, pins } = spec;
  // The last winding has no chord beyond it: the finished artwork stands clean.
  if (index < 0 || index + 1 >= sequence.length) return;

  const cx = px / 2;
  const cy = px / 2;
  const r = px * BOARD_RADIUS_FRACTION;
  const from = atPin(sequence[index], pins, cx, cy, r);
  const to = atPin(sequence[index + 1], pins, cx, cy, r);

  // The highlight is opaque too, whatever alpha the caller left set.
  ctx.globalAlpha = 1;
  ctx.strokeStyle = spec.accent;
  ctx.lineWidth = threadWidthPx(px, spec.diameter, spec.unit) * REPLAY_CHORD_WIDTH_SCALE;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(to.x, to.y, px * REPLAY_RING_FRACTION, 0, Math.PI * 2);
  ctx.lineWidth = REPLAY_RING_STROKE_PX;
  ctx.stroke();
}
