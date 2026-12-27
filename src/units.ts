import type { Unit } from './types';

/** 1 in = 2.54 cm exactly. */
const CM_PER_IN = 2.54;

/** Default diameter per unit: 30 cm metric, 12 in imperial. */
export const DEFAULT_DIAMETER: Record<Unit, number> = { metric: 30, imperial: 12 };

/** Smallest accepted diameter per unit: 1 cm metric, 0.5 in imperial. Below this → the unit default. */
export const MIN_DIAMETER: Record<Unit, number> = { metric: 1, imperial: 0.5 };

/** Largest accepted diameter per unit: 100 cm metric, 40 in imperial. Above this → the maximum. */
export const MAX_DIAMETER: Record<Unit, number> = { metric: 100, imperial: 40 };

/** Thread tails per unit: 2 × 25 cm = 0.5 m metric, 2 × 10 in = 20/12 ft imperial. */
const TAILS: Record<Unit, number> = { metric: 0.5, imperial: 20 / 12 };

/** Wound-length divisor per unit: cm → m, in → ft. */
const PER_LENGTH_UNIT: Record<Unit, number> = { metric: 100, imperial: 12 };

/** Reserve fraction of the wound length. */
const RESERVE_FRACTION = 0.05;

export function diameterUnit(unit: Unit): 'cm' | 'in' {
  return unit === 'metric' ? 'cm' : 'in';
}

export function lengthUnit(unit: Unit): 'm' | 'ft' {
  return unit === 'metric' ? 'm' : 'ft';
}

/** Exact diameter conversion: × 2.54 to metric, ÷ 2.54 to imperial, value when equal. */
export function convertDiameter(value: number, from: Unit, to: Unit): number {
  if (from === to) return value;
  return to === 'metric' ? value * CM_PER_IN : value / CM_PER_IN;
}

/** The diameter to show: unchanged in the same unit, else converted and rounded to 0.1. */
export function shownDiameter(value: number, stored: Unit, show: Unit): number {
  if (stored === show) return value;
  return Math.round(convertDiameter(value, stored, show) * 10) / 10;
}

/**
 * Clamp a diameter to the unit's accepted range: MIN_DIAMETER..MAX_DIAMETER
 * (1..100 cm metric, 0.5..40 in imperial).
 * Non-finite, non-positive or below-minimum values fall back to DEFAULT_DIAMETER[unit];
 * values above the maximum clamp to MAX_DIAMETER[unit].
 */
export function clampDiameter(value: number, unit: Unit): number {
  if (!Number.isFinite(value) || value < MIN_DIAMETER[unit]) return DEFAULT_DIAMETER[unit];
  return Math.min(value, MAX_DIAMETER[unit]);
}

/** The pin count range for a board: at least 12, at most 400. */
export const PINS_MIN = 12;
export const PINS_MAX = 400;

/**
 * R24: the pin count range for a board of `diameterMm` millimetres.
 * Pin spacing around the rim is s = π·D / N: no wider than 25 mm (min count),
 * no tighter than 2 mm (max count). Both bounds clamp to 12..400; a non-finite
 * or non-positive diameter falls back to the full 12..400 range. `min <= max` always.
 */
export function pinsRange(diameterMm: number): { min: number; max: number } {
  if (!Number.isFinite(diameterMm) || diameterMm <= 0) return { min: PINS_MIN, max: PINS_MAX };
  const circumference = Math.PI * diameterMm;
  const min = Math.min(PINS_MAX, Math.max(PINS_MIN, Math.ceil(circumference / 25)));
  const max = Math.max(min, Math.min(PINS_MAX, Math.floor(circumference / 2)));
  return { min, max };
}

export interface LengthAllowance {
  wound: number;
  tails: number;
  reserve: number;
  total: number;
}

/**
 * Thread allowance in m (metric) or ft (imperial).
 * `wound` is in cm (metric) or inches (imperial): woundU = wound / 100 | / 12,
 * tails = 0.5 m | 20/12 ft, reserve = 5% of woundU, total rounded up to the next 0.1
 * (an exact 0.1 boundary is not rounded past).
 */
export function threadLength(wound: number, unit: Unit): LengthAllowance {
  const woundU = wound / PER_LENGTH_UNIT[unit];
  const tails = TAILS[unit];
  const reserve = woundU * RESERVE_FRACTION;
  const total = Math.ceil((woundU + tails + reserve) * 10 - 1e-9) / 10;
  return { wound: woundU, tails, reserve, total };
}

/** A length with 2 decimals and its unit: "40.70 m" / "36.70 ft". */
export function formatLength(value: number, unit: Unit): string {
  return `${value.toFixed(2)} ${lengthUnit(unit)}`;
}
