import { describe, it, expect } from 'vitest';
import { exportPixelSize, threadWidthPx } from '../src/render';

describe('render math', () => {
  it('exportPixelSize is 300 dpi of the physical board, capped and floored', () => {
    expect(exportPixelSize(30, 'metric')).toBe(3543);
    expect(exportPixelSize(12, 'imperial')).toBe(3600);
    expect(exportPixelSize(100, 'metric')).toBe(6000);
    expect(exportPixelSize(1, 'metric')).toBe(256);
  });

  it('threadWidthPx scales a 0.5 mm thread, never below 1 px', () => {
    expect(threadWidthPx(3543, 30, 'metric')).toBeCloseTo(5.9, 1);
    expect(threadWidthPx(3600, 12, 'imperial')).toBeCloseTo(5.9, 1);
    expect(threadWidthPx(424, 30, 'metric')).toBe(1);
  });
});
