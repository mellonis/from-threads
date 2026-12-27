import { describe, it, expect } from 'vitest';
import { pinNumber, pinsUsedCount, sequenceLine, pinTurns, turnMark, sequenceText } from '../src/sequence';

describe('sequence output', () => {
  it('shows 1-based pin numbers', () => {
    expect(pinNumber(0)).toBe(1);
    expect(pinNumber(199)).toBe(200);
  });

  it('counts distinct pins used', () => {
    expect(pinsUsedCount([])).toBe(0);
    expect(pinsUsedCount([3, 5, 3, 8, 5])).toBe(3);
  });

  it('makes the arrow line, with — for an empty sequence', () => {
    expect(sequenceLine([])).toBe('—');
    expect(sequenceLine([0, 46, 111])).toBe('1 → 47 → 112');
  });

  it('shortens a long sequence to the first 7 pins plus the length', () => {
    const seq = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(sequenceLine(seq)).toBe('1 → 2 → 3 → 4 → 5 → 6 → 7 → … 10 pins');
  });

  it('derives the winding direction at each pin from the chord geometry', () => {
    // N = 4: pins at top (0), right (1), bottom (2), left (3) — walking 0→1→2 is clockwise at pin 1
    expect(pinTurns([0, 1, 2], 4)).toEqual(['none', 'cw', 'none']);
    expect(pinTurns([0, 3, 2], 4)).toEqual(['none', 'ccw', 'none']);
    // ends are knots; short sequences have no turn
    expect(pinTurns([0, 1], 4)).toEqual(['none', 'none']);
    expect(pinTurns([7], 4)).toEqual(['none']);
    expect(pinTurns([], 4)).toEqual([]);
    // reversing a path flips every turn
    expect(pinTurns([2, 1, 0], 4)).toEqual(['none', 'ccw', 'none']);
    expect(turnMark('cw')).toBe('');
    expect(turnMark('ccw')).toBe('↺');
    expect(turnMark('none')).toBe('');
  });

  it('writes the .txt export as numbered rows of 10 bare pin numbers, with the ↺ mark', () => {
    const seq = Array.from({ length: 12 }, (_, i) => i);
    const text = sequenceText(seq, 200);
    const lines = text.split('\n');
    expect(lines[0]).toBe('From Threads — pin sequence');
    expect(lines[1]).toBe('Pins: 200 · windings: 11 · pins used: 12 of 200');
    expect(lines[2]).toBe('Winding: plain = clockwise at the pin, ↺ = counter-clockwise');
    expect(lines[3]).toBe('');
    expect(lines[4].startsWith('1: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10')).toBe(true);
    expect(lines[5]).toBe('2: 11, 12');
    expect(lines.length).toBe(6);
  });

  it('turns can be switched off — bare numbers, no legend line', () => {
    const seq = Array.from({ length: 12 }, (_, i) => i);
    const lines = sequenceText(seq, 200, { turns: false }).split('\n');
    expect(lines[2]).toBe('');
    expect(lines[3]).toBe('1: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10');
    expect(lines[4]).toBe('2: 11, 12');
    expect(lines.some((l) => l.startsWith('Winding:'))).toBe(false);
  });

  it('marks a counter-clockwise turn with ↺ in the rows', () => {
    const text = sequenceText([0, 3, 2], 4);   // 1, 4, 3 — ccw at pin 4
    expect(text).toContain('1: 1, 4↺, 3');
  });

  it('pads the row number to the width of the last row (21 rows → width 2)', () => {
    const seq = Array.from({ length: 201 }, (_, i) => i);
    const lines = sequenceText(seq, 200).split('\n');
    expect(lines[2]).toBe('Winding: plain = clockwise at the pin, ↺ = counter-clockwise');
    expect(lines[4].startsWith(' 1: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10')).toBe(true);
    expect(lines[5].startsWith(' 2: 11, ')).toBe(true);
    expect(lines[lines.length - 1]).toBe('21: 201');
  });

  it('writes a coherent header for an empty sequence, with no legend and no list', () => {
    const text = sequenceText([], 200);
    expect(text).toBe('From Threads — pin sequence\nPins: 200 · windings: 0 · pins used: 0 of 200');
  });
});
