import { describe, it, expect } from 'vitest';
import { patternSheetHtml } from '../src/sheet';
import { sequenceText } from '../src/sequence';

describe('pattern sheet', () => {
  const seq = [0, 46, 111, 18];
  const html = patternSheetHtml({ sequence: seq, pins: 200, diameter: 30, unit: 'metric' });

  it('is a standalone html document', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('From Threads — pattern sheet');
  });

  it('states the board, pins, windings, pins used and thread length', () => {
    expect(html).toContain('30 cm');
    expect(html).toContain('200 pins');
    expect(html).toContain('3 windings');
    expect(html).toContain('pins used 4 of 200');
    expect(html).toContain(' m');
  });

  it('draws the numbered board and lists the pin sequence', () => {
    expect(html).toContain('<svg');
    expect(html).toContain('>1<');        // label of pin 1
    expect(html).toContain('>11<');
    expect(html).toContain('1: 1, 47, 112, 19');   // R10: the same row format as the .txt
  });

  it('handles an empty sequence', () => {
    const empty = patternSheetHtml({ sequence: [], pins: 200, diameter: 12, unit: 'imperial' });
    expect(empty).toContain('No windings');
    expect(empty).toContain('12 in');
    expect(empty).toContain('0 windings');
  });

  // R9 — winding direction: the legend line and the ↺ counter-clockwise mark.
  it('carries the winding legend when turns are on and the sequence has 3+ pins', () => {
    expect(html).toContain('Winding: plain = clockwise at the pin, ↺ = counter-clockwise');
  });

  it('marks a counter-clockwise pin with ↺', () => {
    // N = 4: pins at top (0), right (1), bottom (2), left (3) — walking 0→3→2 turns ccw at pin 4
    const ccw = patternSheetHtml({ sequence: [0, 3, 2], pins: 4, diameter: 30, unit: 'metric' });
    expect(ccw).toContain('Winding: plain = clockwise at the pin, ↺ = counter-clockwise');
    expect(ccw).toContain('1: 1, 4↺, 3');
  });

  it('drops the legend and the ↺ marks when turns are off', () => {
    const bare = patternSheetHtml({ sequence: [0, 3, 2], pins: 4, diameter: 30, unit: 'metric', turns: false });
    expect(bare).not.toContain('Winding:');
    expect(bare).not.toContain('↺');
    expect(bare).toContain('1: 1, 4, 3');
  });

  it('omits the legend for a sequence shorter than 3 pins', () => {
    const short = patternSheetHtml({ sequence: [0, 46], pins: 200, diameter: 30, unit: 'metric' });
    expect(short).not.toContain('Winding:');
    expect(short).toContain('1: 1, 47');
  });

  it('writes rows identical to the .txt export (R10)', () => {
    const seq12 = Array.from({ length: 12 }, (_, i) => i);
    const h = patternSheetHtml({ sequence: seq12, pins: 200, diameter: 30, unit: 'metric' });
    const block = h.slice(h.indexOf('class="seq"'));
    const rows = [...block.matchAll(/<div>([^<]*)<\/div>/g)].map((m) => m[1]);
    const txtLines = sequenceText(seq12, 200).split('\n');
    expect(rows).toEqual(txtLines.slice(txtLines.indexOf('') + 1));
    expect(rows[0]).toBe('1: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10');
    expect(rows[1]).toBe('2: 11, 12');
  });

  it('lays the sequence out in rows of 10 pins, one div per row', () => {
    const seq12 = Array.from({ length: 12 }, (_, i) => i);
    const h = patternSheetHtml({ sequence: seq12, pins: 200, diameter: 30, unit: 'metric' });
    const block = h.slice(h.indexOf('class="seq"'));
    expect((block.match(/<div/g) ?? []).length).toBe(2);
    expect(block).toContain('1: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10');
    expect(block).toContain('2: 11, 12');
  });

  it('labels every 10th pin around the board (1, 11, 21 …)', () => {
    const labels = [...html.matchAll(/<text[^>]*>(\d+)<\/text>/g)].map((m) => Number(m[1]));
    expect(labels.length).toBe(20);            // 200 pins → 1, 11, … 191
    expect(labels[0]).toBe(1);
    expect(labels[1]).toBe(11);
    expect(labels[labels.length - 1]).toBe(191);
  });

  it('uses one fixed viewBox and no external resources', () => {
    expect(html).toContain('viewBox="-1.25 -1.25 2.5 2.5"');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('http://cdn');
  });
});
