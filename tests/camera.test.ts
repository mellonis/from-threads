import { describe, it, expect } from 'vitest';
import { defaultMirror } from '../src/camera';

describe('defaultMirror', () => {
  it('mirrors a front camera and not a rear camera', () => {
    expect(defaultMirror('user')).toBe(true);
    expect(defaultMirror('environment')).toBe(false);
    expect(defaultMirror(undefined)).toBe(false);
    expect(defaultMirror('unknown')).toBe(false);
  });
});
