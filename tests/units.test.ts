import { describe, it, expect } from 'vitest';
import {
  DEFAULT_DIAMETER, diameterUnit, lengthUnit, convertDiameter, shownDiameter,
  clampDiameter, threadLength, formatLength, pinsRange,
} from '../src/units';

describe('units', () => {
  it('has independent defaults and labels', () => {
    expect(DEFAULT_DIAMETER).toEqual({ metric: 30, imperial: 12 });
    expect(diameterUnit('metric')).toBe('cm');
    expect(diameterUnit('imperial')).toBe('in');
    expect(lengthUnit('metric')).toBe('m');
    expect(lengthUnit('imperial')).toBe('ft');
  });

  it('converts and rounds the shown diameter without drift', () => {
    expect(convertDiameter(30, 'metric', 'imperial')).toBeCloseTo(11.811, 2);
    expect(convertDiameter(12, 'imperial', 'metric')).toBeCloseTo(30.48, 2);
    expect(shownDiameter(30, 'metric', 'metric')).toBe(30);
    expect(shownDiameter(30, 'metric', 'imperial')).toBe(11.8);
    expect(shownDiameter(12, 'imperial', 'metric')).toBe(30.5);
    expect(shownDiameter(30, 'metric', 'imperial')).toBe(shownDiameter(30, 'metric', 'imperial'));
  });

  it('clamps a bad diameter back to the unit default', () => {
    expect(clampDiameter(NaN, 'metric')).toBe(30);
    expect(clampDiameter(-5, 'metric')).toBe(30);
    expect(clampDiameter(0, 'metric')).toBe(30);
    expect(clampDiameter(0, 'imperial')).toBe(12);
    expect(clampDiameter(0.2, 'imperial')).toBe(12);
    expect(clampDiameter(45, 'metric')).toBe(45);
    expect(clampDiameter(0.5, 'imperial')).toBe(0.5);
  });

  it('clamps a diameter above the maximum down to the maximum', () => {
    expect(clampDiameter(150, 'metric')).toBe(100);
    expect(clampDiameter(100, 'metric')).toBe(100);
    expect(clampDiameter(41, 'imperial')).toBe(40);
    expect(clampDiameter(40, 'imperial')).toBe(40);
  });

  it('derives the pin range from the board diameter in mm (R24)', () => {
    expect(pinsRange(50)).toEqual({ min: 12, max: 78 });     // 5 cm
    expect(pinsRange(100)).toEqual({ min: 13, max: 157 });   // 10 cm
    expect(pinsRange(200)).toEqual({ min: 26, max: 314 });   // 20 cm
    expect(pinsRange(300)).toEqual({ min: 38, max: 400 });   // 30 cm
    expect(pinsRange(500)).toEqual({ min: 63, max: 400 });   // 50 cm
    expect(pinsRange(1000)).toEqual({ min: 126, max: 400 }); // 100 cm
    expect(pinsRange(304.8)).toEqual({ min: 39, max: 400 }); // 12 in
  });

  it('keeps the pin range within 12..400 for a huge board (min <= max <= 400)', () => {
    expect(pinsRange(1e9)).toEqual({ min: 400, max: 400 });
    expect(pinsRange(Number.MAX_VALUE)).toEqual({ min: 400, max: 400 });
  });

  it('handles a rounded displayed diameter and unusable inputs in the pin range', () => {
    expect(pinsRange(299.72)).toEqual({ min: 38, max: 400 }); // 30 cm shown as 11.8 in
    expect(pinsRange(10)).toEqual({ min: 12, max: 15 });      // 1 cm: the floor wins
    expect(pinsRange(0)).toEqual({ min: 12, max: 400 });
    expect(pinsRange(-5)).toEqual({ min: 12, max: 400 });
    expect(pinsRange(NaN)).toEqual({ min: 12, max: 400 });
    expect(pinsRange(Infinity)).toEqual({ min: 12, max: 400 });
  });

  it('applies the thread-length allowance rule in metric', () => {
    const a = threadLength(3820, 'metric'); // 3820 cm wound = 38.2 m
    expect(a.wound).toBeCloseTo(38.2);
    expect(a.tails).toBeCloseTo(0.5);
    expect(a.reserve).toBeCloseTo(1.91);
    expect(a.total).toBe(40.7);
  });

  it('rounds the total up to the next 0.1 (and not past an exact boundary)', () => {
    expect(threadLength(1000, 'metric').total).toBe(11);   // 10 + 0.5 + 0.5 exactly
    expect(threadLength(0, 'metric').total).toBe(0.5);     // 0 wound + 0.5 tails → already on a 0.1 boundary
  });

  it('applies the allowance rule in imperial', () => {
    const a = threadLength(400, 'imperial'); // 400 in = 33.333 ft
    expect(a.wound).toBeCloseTo(33.3333, 3);
    expect(a.tails).toBeCloseTo(1.6667, 3);
    expect(a.total).toBe(36.7);
  });

  it('formats lengths with 2 decimals and the unit', () => {
    expect(formatLength(40.7, 'metric')).toBe('40.70 m');
    expect(formatLength(36.7, 'imperial')).toBe('36.70 ft');
  });
});
