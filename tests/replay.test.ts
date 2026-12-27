import { describe, it, expect } from 'vitest';
import { replayIndex } from '../src/render';

describe('replayIndex', () => {
  it('walks the windings over 20 s at 1x', () => {
    expect(replayIndex(0, 200, 1)).toBe(0);
    expect(replayIndex(10, 200, 1)).toBe(100);
    expect(replayIndex(19.99, 200, 1)).toBe(199);
    expect(replayIndex(20, 200, 1)).toBe(200);
    expect(replayIndex(999, 200, 1)).toBe(200);
  });

  it('scales with speed and handles instant', () => {
    expect(replayIndex(5, 200, 4)).toBe(200);
    expect(replayIndex(1, 200, 16)).toBe(160);
    expect(replayIndex(0.01, 200, Infinity)).toBe(200);
  });

  it('is 0 when nothing was wound', () => {
    expect(replayIndex(10, 0, 1)).toBe(0);
  });
});
