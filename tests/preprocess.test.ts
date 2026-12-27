import { describe, it, expect } from 'vitest';
import { MAP_SIZE, circleMask, darknessFromRgba } from '../src/preprocess';
import { rawRgba as rgba } from './helpers';

describe('preprocess', () => {
  it('MAP_SIZE is 256 and the mask covers about a disc', () => {
    expect(MAP_SIZE).toBe(256);
    const mask = circleMask(256);
    expect(mask.length).toBe(256 * 256);
    let on = 0; for (let i = 0; i < mask.length; i++) on += mask[i];
    expect(on / (256 * 256)).toBeCloseTo(Math.PI / 4, 2);
    expect(mask[0]).toBe(0);
    expect(mask[128 * 256 + 128]).toBe(1);
  });

  it('dark left half → darkness ~1, white right half → ~0', () => {
    const m = darknessFromRgba(rgba(64, 64, (x) => (x < 32 ? 0 : 255)), 64, 64, 256);
    expect(m.size).toBe(256);
    expect(m.data[128 * 256 + 40]).toBeGreaterThan(0.8);
    expect(m.data[128 * 256 + 216]).toBeLessThan(0.2);
    expect(m.mask[128 * 256 + 40]).toBe(1);
  });

  it('a flat image gives an all-zero map, no NaN', () => {
    for (const v of [0, 255, 128]) {
      const m = darknessFromRgba(rgba(8, 8, () => v), 8, 8);
      let bad = 0, sum = 0;
      for (let i = 0; i < m.data.length; i++) { if (Number.isNaN(m.data[i])) bad++; sum += m.data[i]; }
      expect(bad).toBe(0);
      expect(sum).toBe(0);
    }
  });

  it('pixels outside the board circle are zero and masked out', () => {
    const m = darknessFromRgba(rgba(32, 32, (x, y) => ((x + y) % 2 ? 0 : 255)), 32, 32);
    expect(m.data[0]).toBe(0);
    expect(m.mask[0]).toBe(0);
    expect(m.mask[255 * 256 + 255]).toBe(0);
    expect(m.mask[128 * 256 + 128]).toBe(1);
  });

  it('crops the centre square of a non-square image', () => {
    // 2000 x 1200: left 400 columns black, the rest white → the centre square (x 400..1600) is all white → flat → zero map
    const w = 2000, h = 1200;
    const big = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = x < 400 ? 0 : 255; const i = (y * w + x) * 4;
      big[i] = big[i + 1] = big[i + 2] = v; big[i + 3] = 255;
    }
    const m = darknessFromRgba(big, w, h);
    let sum = 0; for (let i = 0; i < m.data.length; i++) sum += m.data[i];
    expect(sum).toBe(0);
    expect(m.size).toBe(256);
  });

  it('handles a tiny 8x8 source', () => {
    const m = darknessFromRgba(rgba(8, 8, (x) => (x < 4 ? 0 : 255)), 8, 8);
    expect(m.size).toBe(256);
    expect(m.data[128 * 256 + 60]).toBeGreaterThan(0.5);
    expect(m.data[128 * 256 + 200]).toBeLessThan(0.5);
  });

  it('stretch survives a few outlier pixels', () => {
    // 10% black and 10% white on a mid-grey field still yields a full-range map
    const m = darknessFromRgba(rgba(40, 40, (x, y) => (x < 4 ? 0 : x >= 36 ? 255 : 128)), 40, 40);
    expect(m.data[128 * 256 + 5]).toBeGreaterThan(0.8);    // map x 5 ← source x ~0.8 (black band)
    expect(m.data[128 * 256 + 250]).toBeLessThan(0.2);      // map x 250 ← source x ~39 (white band)
  });
});
