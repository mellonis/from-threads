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

  // A 256×256 four-band gradient: source luminance 0 / 48 / 144 / 192 in equal
  // 64-column bands. p1 = 0, p99 = 192, so the stretched darkness is exactly
  // 1 / 0.75 / 0.25 / 0 and blur leaves the interior columns of each band alone.
  const bandX = [32, 96, 160, 224];
  const bandDark = [1, 0.75, 0.25, 0];
  function toneGradient(): Uint8ClampedArray {
    return rgba(256, 256, (x) => (x < 64 ? 0 : x < 128 ? 48 : x < 192 ? 144 : 192));
  }
  const gradAt = (data: Float32Array, x: number) => data[128 * 256 + x];

  it('tone fixture: the gradient stretches to 1 / 0.75 / 0.25 / 0', () => {
    const m = darknessFromRgba(toneGradient(), 256, 256, 256);
    for (let b = 0; b < 4; b++) expect(gradAt(m.data, bandX[b])).toBeCloseTo(bandDark[b], 6);
  });

  it('default tone (0 / 1 / 1) leaves the map unchanged', () => {
    const img = rgba(64, 64, (x) => (x < 32 ? 0 : 255));
    const plain = darknessFromRgba(img, 64, 64, 256);
    const empty = darknessFromRgba(img, 64, 64, 256, {});
    const explicit = darknessFromRgba(img, 64, 64, 256, { brightness: 0, contrast: 1, gamma: 1 });
    expect(empty.data).toEqual(plain.data);
    expect(explicit.data).toEqual(plain.data);
  });

  it('brightness is full range (R22): +1 → all 1 inside the disc, −1 → all 0', () => {
    const up = darknessFromRgba(toneGradient(), 256, 256, 256, { brightness: 1 });
    const down = darknessFromRgba(toneGradient(), 256, 256, 256, { brightness: -1 });
    for (let b = 0; b < 4; b++) {
      expect(gradAt(up.data, bandX[b])).toBe(1); // every band, 1 + brightness clamped to 1
      expect(gradAt(down.data, bandX[b])).toBe(0); // every band, 0 + brightness clamped to 0
    }
    // The whole disc is dark at +1 and light at −1 (nothing left half-way).
    for (let i = 0; i < up.data.length; i++) {
      if (!up.mask[i]) continue;
      expect(up.data[i]).toBe(1);
      expect(down.data[i]).toBe(0);
    }
  });

  it('contrast widens around 0.5: 0.25 → 0 and 0.75 → 1 at 2; 0.125 / 0.875 at 1.5', () => {
    const c2 = darknessFromRgba(toneGradient(), 256, 256, 256, { contrast: 2 });
    expect(gradAt(c2.data, 160)).toBeCloseTo(0, 6); // 0.25 → 0
    expect(gradAt(c2.data, 96)).toBeCloseTo(1, 6); //  0.75 → 1
    expect(gradAt(c2.data, 32)).toBeCloseTo(1, 6); //  1 → 1
    expect(gradAt(c2.data, 224)).toBeCloseTo(0, 6); // 0 → 0
    const c15 = darknessFromRgba(toneGradient(), 256, 256, 256, { contrast: 1.5 });
    expect(gradAt(c15.data, 160)).toBeCloseTo(0.125, 6);
    expect(gradAt(c15.data, 96)).toBeCloseTo(0.875, 6);
  });

  it('gamma 0.5 lifts a 0.25 darkness to 0.5; gamma 2 deepens 0.75 to 0.5625', () => {
    const g05 = darknessFromRgba(toneGradient(), 256, 256, 256, { gamma: 0.5 });
    expect(gradAt(g05.data, 160)).toBeCloseTo(0.5, 6); // 0.25 ** 0.5
    expect(gradAt(g05.data, 96)).toBeCloseTo(Math.sqrt(0.75), 6);
    expect(gradAt(g05.data, 224)).toBeCloseTo(0, 6); // 0 ** 0.5 = 0
    const g2 = darknessFromRgba(toneGradient(), 256, 256, 256, { gamma: 2 });
    expect(gradAt(g2.data, 96)).toBeCloseTo(0.5625, 6); // 0.75 ** 2
    expect(gradAt(g2.data, 160)).toBeCloseTo(0.0625, 6); // 0.25 ** 2
  });

  it('the flat-image guard runs before tone: a flat image stays all zero', () => {
    for (const tone of [{ brightness: 1 }, { brightness: -1 }, { contrast: 2 }, { gamma: 0.5 }]) {
      const m = darknessFromRgba(rgba(8, 8, () => 128), 8, 8, 256, tone);
      let sum = 0;
      for (let i = 0; i < m.data.length; i++) sum += m.data[i];
      expect(sum).toBe(0);
    }
  });

  it('stretch survives a few outlier pixels', () => {
    // 10% black and 10% white on a mid-grey field still yields a full-range map
    const m = darknessFromRgba(rgba(40, 40, (x, y) => (x < 4 ? 0 : x >= 36 ? 255 : 128)), 40, 40);
    expect(m.data[128 * 256 + 5]).toBeGreaterThan(0.8);    // map x 5 ← source x ~0.8 (black band)
    expect(m.data[128 * 256 + 250]).toBeLessThan(0.2);      // map x 250 ← source x ~39 (white band)
  });

  // ── Detail (R23): unsharp mask after the 3×3 blur ─────────────────────────
  //
  // A 64×64 source (left half black, right half white) is binned 4× per axis
  // into the 256 map, so bins 0..127 are darkness 1 and bins 128..255 are 0.
  // The 3×3 blur leaves the two bins either side of the edge at 2/3 (x = 127)
  // and 1/3 (x = 128), and the 5×5 blur of that map reads 0.6 and 0.4 there.
  const edge = () => rgba(64, 64, (x) => (x < 32 ? 0 : 255));
  const edgeAt = (data: Float32Array, x: number) => data[128 * 256 + x];

  it('detail 0 (and no detail) leaves the map bit-identical', () => {
    const img = toneGradient();
    const plain = darknessFromRgba(img, 256, 256, 256);
    const zero = darknessFromRgba(img, 256, 256, 256, { detail: 0 });
    const explicit = darknessFromRgba(img, 256, 256, 256, { brightness: 0, contrast: 1, gamma: 1, detail: 0 });
    expect(zero.data).toEqual(plain.data);
    expect(explicit.data).toEqual(plain.data);
    const e = edge();
    expect(darknessFromRgba(e, 64, 64, 256, { detail: 0 }).data).toEqual(darknessFromRgba(e, 64, 64, 256).data);
  });

  it('detail 1 sharpens a step edge: the dark side darkens, the light side lightens', () => {
    const plain = darknessFromRgba(edge(), 64, 64, 256);
    const sharp = darknessFromRgba(edge(), 64, 64, 256, { detail: 1 });
    // After the 3×3 blur the bins next to the edge sit at 2/3 and 1/3.
    expect(edgeAt(plain.data, 127)).toBeCloseTo(2 / 3, 5);
    expect(edgeAt(plain.data, 128)).toBeCloseTo(1 / 3, 5);
    // k = detail · 2 = 2 → 2/3 + 2 · (2/3 − 0.6) = 0.8, 1/3 + 2 · (1/3 − 0.4) = 0.2.
    expect(edgeAt(sharp.data, 127)).toBeCloseTo(0.8, 5);
    expect(edgeAt(sharp.data, 128)).toBeCloseTo(0.2, 5);
    expect(edgeAt(sharp.data, 127)).toBeGreaterThan(edgeAt(plain.data, 127));
    expect(edgeAt(sharp.data, 128)).toBeLessThan(edgeAt(plain.data, 128));
    // The bands away from the edge are untouched (wide blur = value → delta 0).
    expect(edgeAt(sharp.data, 64)).toBe(1);
    expect(edgeAt(sharp.data, 192)).toBe(0);
    // k scales with detail: at 0.5 (k = 1) the same bins move half as far.
    const half = darknessFromRgba(edge(), 64, 64, 256, { detail: 0.5 });
    expect(edgeAt(half.data, 127)).toBeCloseTo(2 / 3 + (2 / 3 - 0.6), 5);
    expect(edgeAt(half.data, 128)).toBeCloseTo(1 / 3 + (1 / 3 - 0.4), 5);
  });

  it('detail 1 on a flat map stays flat: wide blur = value → delta 0', () => {
    // brightness ±1 makes the whole disc one value: 1 (dark) or 0 (light).
    for (const brightness of [1, -1]) {
      const flat = darknessFromRgba(toneGradient(), 256, 256, 256, { brightness });
      const m = darknessFromRgba(toneGradient(), 256, 256, 256, { brightness, detail: 1 });
      expect(m.data).toEqual(flat.data);
      const want = brightness > 0 ? 1 : 0;
      for (let i = 0; i < m.data.length; i++) if (m.mask[i]) expect(m.data[i]).toBe(want);
    }
  });
});
