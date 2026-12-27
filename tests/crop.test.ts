import { describe, it, expect } from 'vitest';
import { centreCrop, clampCrop } from '../src/image';
import type { CropRect } from '../src/image';

// The crop helpers are pure numbers: this file runs in the node environment,
// where there is no document at all — importing and calling them must not need one.
describe('crop math (pure, no DOM)', () => {
  it('runs without a document', () => {
    expect(typeof document).toBe('undefined');
    expect(centreCrop(100, 100)).toEqual({ x: 0, y: 0, size: 100 });
  });

  describe('centreCrop', () => {
    it('is the whole frame when the frame is square', () => {
      expect(centreCrop(1024, 1024)).toEqual({ x: 0, y: 0, size: 1024 });
      expect(centreCrop(640, 640)).toEqual({ x: 0, y: 0, size: 640 });
    });

    it('is the largest square, centred, on a landscape frame', () => {
      expect(centreCrop(1920, 1080)).toEqual({ x: 420, y: 0, size: 1080 });
      expect(centreCrop(800, 600)).toEqual({ x: 100, y: 0, size: 600 });
    });

    it('is the largest square, centred, on a portrait frame', () => {
      expect(centreCrop(768, 1024)).toEqual({ x: 0, y: 128, size: 768 });
      expect(centreCrop(600, 800)).toEqual({ x: 0, y: 100, size: 600 });
    });
  });

  describe('clampCrop', () => {
    it('leaves a crop that is already inside the frame alone', () => {
      const crop: CropRect = { x: 120, y: 80, size: 400 };
      expect(clampCrop(crop, 1920, 1080)).toEqual(crop);
    });

    it('keeps the size at least minSize', () => {
      expect(clampCrop({ x: 0, y: 0, size: 4 }, 1920, 1080)).toEqual({ x: 0, y: 0, size: 32 });
      expect(clampCrop({ x: 10, y: 10, size: 0 }, 640, 480, 64).size).toBe(64);
      expect(clampCrop({ x: 0, y: 0, size: -50 }, 640, 480).size).toBe(32);
    });

    it('caps the size at the frame’s short side', () => {
      expect(clampCrop({ x: 0, y: 0, size: 5000 }, 1920, 1080)).toEqual({ x: 0, y: 0, size: 1080 });
      expect(clampCrop({ x: 0, y: 0, size: 5000 }, 768, 1024)).toEqual({ x: 0, y: 0, size: 768 });
    });

    it('pushes an out-of-bounds x/y back in', () => {
      expect(clampCrop({ x: -40, y: -10, size: 300 }, 800, 600)).toEqual({ x: 0, y: 0, size: 300 });
      expect(clampCrop({ x: 900, y: 700, size: 300 }, 800, 600)).toEqual({ x: 500, y: 300, size: 300 });
    });

    it('resizes first, then keeps the square inside the frame', () => {
      // a size clamped down to the frame still has a valid x/y range (0)
      const c = clampCrop({ x: 300, y: 200, size: 5000 }, 1920, 1080);
      expect(c).toEqual({ x: 300, y: 0, size: 1080 }); // the tall square is pushed up to the top
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x + c.size).toBeLessThanOrEqual(1920);
      expect(c.y + c.size).toBeLessThanOrEqual(1080);
    });

    it('never returns a square outside the frame (any input)', () => {
      const frames: Array<[number, number]> = [
        [1920, 1080],
        [768, 1024],
        [640, 640],
        [100, 60],
      ];
      for (const [w, h] of frames) {
        for (const size of [-1, 0, 1, 31, 32, 100, 500, 6000]) {
          for (const x of [-100, 0, 50, 500, 5000]) {
            for (const y of [-100, 0, 50, 500, 5000]) {
              const c = clampCrop({ x, y, size }, w, h);
              expect(c.size).toBeGreaterThanOrEqual(Math.min(32, Math.min(w, h)));
              expect(c.size).toBeLessThanOrEqual(Math.min(w, h));
              expect(c.x).toBeGreaterThanOrEqual(0);
              expect(c.y).toBeGreaterThanOrEqual(0);
              expect(c.x + c.size).toBeLessThanOrEqual(w);
              expect(c.y + c.size).toBeLessThanOrEqual(h);
            }
          }
        }
      }
    });
  });
});
