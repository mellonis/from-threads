import type { Unit } from './types';

/**
 * Rendering: pure size helpers first; the canvas drawing functions arrive in Task 10.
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
