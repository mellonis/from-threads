# From Threads — photo string art Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `from-threads` — a static, client-side web app that turns a camera frame or a photo into a pin-and-thread string-art pattern, with a pin sequence, a thread length, a "Show process" replay and a print-grade PNG.

**Architecture:** Vite + TypeScript, zero runtime dependencies. Pure modules (types, units, geometry, preprocessing, solver, sequence text, PNG DPI, worker core, pattern sheet) are shared by Vitest and one module Web Worker that runs Greedy and Refine. The main thread only captures images, wires the panel, draws the canvas and drives the replay.

**Tech Stack:** TypeScript, Vite, Vitest (all `@latest`, dev dependencies only), Web Worker, Canvas 2D, `getUserMedia`.

**Spec:** `from-threads/docs/superpowers/specs/2026-12-27-from-threads-design.md` (read it with this plan).

## Global Constraints

- Everything lives under `from-threads/` (its own git repo — the workspace repo ignores it). `npm i -D typescript@latest vite@latest vitest@latest`; commit `package-lock.json`; zero runtime dependencies.
- Words everywhere (UI, code, docs): **board**, **pin**, **thread**, **pin sequence**, **chord**. Never "nail", never "string". A chord is one straight run of thread; the ordered chords of a piece are its *windings*.
- Pins are 0-based indices internally (`0..N−1`); the UI and every exported text show **1-based pin numbers** (index + 1). Pin 1 is at 12 o'clock, numbering clockwise.
- Budget: `windingsBudget(N, density) = round(N · 2 · density / 100)` (K = 2), density clamped to 0..100. Defaults: pins 200 (range 12–400), density 50% → 200 windings at N=200, diameter 30 cm (metric) / 12 in (imperial), thread `#000000`, board `#f8f8f6`, overlay on, metric.
- Thread length: `wound = Σ chord lengths`; `tails = 2 × 25 cm` (2 × 10 in); `reserve = 5% × wound`; `total = roundUp(wound + tails + reserve)` to the next 0.1 m (metric) / 0.1 ft (imperial); shown with 2 decimals.
- `MAP_SIZE = 256` for the darkness map; chord coverage indexes pixels with `Uint16` (valid because 256² = 65536).
- UI is English only; every user-facing string lives in `src/strings.ts`.
- Palette (mellonis.ru): light `#f8f8f6` bg / `#000000` fg / `#5f5f5f` muted / `#1d4ed8` accent; dark `#333333` / `#e0e0e0` / `#b9b9b9` / `#60a5fa`; panels `#ffffff`/`#3a3a3a`; stage `#f1f1ee`/`#383838`; font Literata — self-hosted from `public/fonts/` (the same woff2 files mellonis.ru and poetry.mellonis.ru serve via next/font; `/fonts/literata.css` already copied from the site build), Georgia fallback; `color-scheme: light dark` + `light-dark()`. Board and thread colours are physical and never follow the OS scheme. **Controls are monochrome (R13)** — no blue accent: primary button `#000`/`#e0e0e0` bg with `#f8f8f6`/`#333` text, secondary buttons panel + `--line` border, sliders `accent-color` ink, checkboxes ink bg, progress fill ink, muted labels `--ink-muted`; the site's link rule (color-mix currentColor toward white/black 25%, hover 5%, active 50%). Only the artwork keeps a colour: the replay highlight `#b45309` light / `#fbbf24` dark (token `--hl`).
- The solver runs off the main thread in a module Web Worker (`new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' })`); the page never freezes.
- Determinism: same input and settings → identical pin sequence; Refine uses a seeded PRNG (mulberry32).
- PNG export: 300 DPI of the physical board — `exportPixelSize(30, 'metric') = 3543`, `(12, 'imperial') = 3600`, capped at 6000, floor 256 — with a `pHYs` chunk of 300 dpi.

## Review Focus

- Flat photo (all white, all black, grey card): preprocessing must produce an all-zero darkness map with no NaN, the solver must end with no windings (`[]`), and the outputs must show 0 windings and the tails-only length instead of hanging in "Solving" → tests in Task 4 and Task 5, outputs in Task 8.
- Density 0% (budget 0): no chords — sequence `[]`, sequence line `—`, stats all zero, no crash in text/length/rendering → tests in Task 5 and Task 8.
- Extreme pin counts N=12 and N=400 at density 100%: pair index arithmetic in bounds, coverage buffers sized right, budget 24 and 800 → tests in Task 3 and Task 5.
- Tiny (8×8) and large (2000×1200) source images: preprocessing bins into the 256² map without out-of-bounds reads and without per-source-pixel arrays → tests in Task 4.
- A stale or failed worker answer: answers for an older request id are ignored, an `error` message clears the pending state, a newer request supersedes a running one → tests in Task 7.

## File structure

| File | Responsibility |
|---|---|
| `src/types.ts` | `Unit`, `DarknessMap`, `SolveParams`, `ToWorker`, `FromWorker` |
| `src/units.ts` | diameter conversion/format, thread-length allowance, `formatLength` |
| `src/geometry.ts` | pin positions, chord steps/length, pair index, chord coverage |
| `src/preprocess.ts` | RGBA → `DarknessMap` (crop, grayscale, auto-contrast, invert, blur, mask), `circleMask` |
| `src/solver.ts` | budget, Greedy (generator + wrapper), Refine (generator + wrapper), `sequenceStats`, `residualSse` |
| `src/worker-core.ts` | chunked request handling, supersede, cancel, progress throttling, coverage cache |
| `src/solver.worker.ts` | 5-line Worker wiring around `worker-core.ts` |
| `src/worker-client.ts` | main-thread client: request ids, stale drop, `pending`, `cancel` |
| `src/sequence.ts` | 1-based pin numbers, pins used, arrow line, `.txt` text |
| `src/png.ts` | `crc32`, `withDpi` (insert/replace a `pHYs` chunk) |
| `src/render.ts` | `exportPixelSize`, `threadWidthPx`, `replayIndex`, `drawArtwork`, `drawReplayFrame` |
| `src/sheet.ts` | `patternSheetHtml` (printable sheet with numbered board SVG + sequence) |
| `src/camera.ts` | `defaultMirror`, `startCamera` |
| `src/image.ts` | `captureFrame` (video → RGBA, optional mirror), `decodeFile` (photo file → RGBA) |
| `src/strings.ts` | all English UI strings |
| `src/main.ts` | state machine, panel wiring, debounce, live loop, replay animation, exports |
| `index.html`, `src/styles.css` | page shell + palette styles |
| `tests/*.test.ts` | Vitest unit tests per pure module |

---

### Task 1: Scaffold the project

**Files:**
- Create: `from-threads/package.json`, `from-threads/.gitignore`, `from-threads/tsconfig.json`, `from-threads/vite.config.ts`, `from-threads/index.html`, `from-threads/src/main.ts`, `from-threads/src/styles.css`, `from-threads/tests/smoke.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `npm test`, `npm run typecheck`, `npm run build`, `npm run dev` working in `from-threads/`; a git repo rooted there.

- [ ] **Step 1: `git init` and install the toolchain**

```bash
cd /Users/mellonis/Developer/mellonis-workspace/from-threads
git init -q
npm i -D typescript@latest vite@latest vitest@latest
```

`.gitignore`: `node_modules`, `dist`, `.DS_Store`.

`package.json`:

```json
{
  "name": "from-threads",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  }
}
```

- [ ] **Step 2: `tsconfig.json` and `vite.config.ts`**

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "verbatimModuleSyntax": true,
    "types": ["vite/client"]
  },
  "include": ["src", "tests"]
}
```

`vite.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  worker: { format: 'es' },
  build: { target: 'es2022' },
});
```

The worker file must not use `/// <reference lib="webworker" />` — it uses `globalThis` with a cast, so DOM lib is the only lib in the program.

- [ ] **Step 3: placeholder page + smoke test**

`index.html` (will be replaced in Task 13): `<html lang="en"><head><meta charset="utf-8"><title>From Threads</title><script type="module" src="/src/main.ts"></script></head><body></body></html>`, `src/main.ts`: `export {};`, `src/styles.css`: empty file.

`tests/smoke.test.ts`:

```ts
import { describe, it, expect } from 'vitest';

describe('toolchain', () => {
  it('runs a test', () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 4: Verify the toolchain**

Run: `npm test && npm run typecheck && npm run build`
Expected: 1 test passed, no type errors, `dist/` built.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "chore: scaffold from-threads (vite + ts + vitest)"
```

---

### Task 2: Types and units

**Files:**
- Create: `src/types.ts`, `src/units.ts`, `tests/units.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces (in `src/types.ts`): `type Unit = 'metric' | 'imperial'`; `interface DarknessMap { size: number; data: Float32Array; mask: Uint8Array }`; `interface SolveParams { pins: number; density: number }`; `type ToWorker`, `type FromWorker`:

```ts
export type ToWorker =
  | { id: number; kind: 'solve'; darkness: { size: number; data: Float32Array }; params: SolveParams }
  | { id: number; kind: 'refine'; sequence: number[]; darkness: { size: number; data: Float32Array }; pins: number; seed: number }
  | { id: number; kind: 'cancel' };

export type FromWorker =
  | { id: number; kind: 'progress'; done: number; total: number }
  | { id: number; kind: 'result'; sequence: number[] }
  | { id: number; kind: 'error'; message: string };
```

- Produces (in `src/units.ts`): `DEFAULT_DIAMETER`, `diameterUnit(u)`, `lengthUnit(u)`, `convertDiameter(v, from, to)`, `shownDiameter(v, stored, show)`, `clampDiameter(v, unit)`, `threadLength(wound, unit)`, `formatLength(value, unit)`:

```ts
export const DEFAULT_DIAMETER: Record<Unit, number> = { metric: 30, imperial: 12 };
export function diameterUnit(unit: Unit): 'cm' | 'in';
export function lengthUnit(unit: Unit): 'm' | 'ft';
export function convertDiameter(value: number, from: Unit, to: Unit): number;   // exact: in → cm × 2.54, cm → in ÷ 2.54, same unit → value
export function shownDiameter(value: number, stored: Unit, show: Unit): number; // same unit → value; else converted, rounded to 1 decimal
export function clampDiameter(value: number, unit: Unit): number;              // finite and ≥ 1 cm / ≥ 0.5 in, else DEFAULT_DIAMETER[unit]
export interface LengthAllowance { wound: number; tails: number; reserve: number; total: number } // in m (metric) or ft (imperial)
export function threadLength(wound: number, unit: Unit): LengthAllowance;       // `wound` is in cm (metric) or inches (imperial)
export function formatLength(value: number, unit: Unit): string;              // "40.70 m" / "36.70 ft"
```

`threadLength`: `woundU = wound / (metric ? 100 : 12)`; `tails = metric ? 0.5 : 20 / 12`; `reserve = woundU * 0.05`; `total = Math.ceil((woundU + tails + reserve) * 10 - 1e-9) / 10`. `convertDiameter` is exact (`× 2.54` to metric, `÷ 2.54` to imperial, `1` when equal).

- [ ] **Step 1: Write the failing test** `tests/units.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_DIAMETER, diameterUnit, lengthUnit, convertDiameter, shownDiameter,
  clampDiameter, threadLength, formatLength,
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

  it('applies the thread-length allowance rule in metric', () => {
    const a = threadLength(3820, 'metric'); // 3820 cm wound = 38.2 m
    expect(a.wound).toBeCloseTo(38.2);
    expect(a.tails).toBeCloseTo(0.5);
    expect(a.reserve).toBeCloseTo(1.91);
    expect(a.total).toBe(40.7);
  });

  it('rounds the total up to the next 0.1 (and not past an exact boundary)', () => {
    expect(threadLength(1000, 'metric').total).toBe(11);   // 10 + 0.5 + 0.5 exactly
    expect(threadLength(0, 'metric').total).toBe(0.6);     // tails + 0 → 0.5 → up to 0.6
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
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/units.test.ts`
Expected: FAIL — cannot resolve `../src/units`.

- [ ] **Step 3: Implement `src/types.ts` and `src/units.ts`** with the signatures above.

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/units.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/units.ts tests/units.test.ts
git commit -m "feat: units — diameter conversion and the thread-length allowance rule"
```

---

### Task 3: Geometry and chord coverage

**Files:**
- Create: `src/geometry.ts`, `tests/geometry.test.ts`

**Interfaces:**
- Consumes: `circleMask` from `../src/preprocess` (in the test only).
- Produces:

```ts
export interface ChordCoverage {
  pins: number;
  size: number;
  offsets: Uint32Array;   // length pairCount(pins) + 1
  pixels: Uint16Array;    // pixel index y*size + x
  weights: Float32Array;  // per entry; one chord's weights sum to 1
}
export function pinPosition(pin: number, pins: number): { x: number; y: number }; // unit circle, pin 0 at (0,-1) (12 o'clock), clockwise
export function chordSteps(a: number, b: number, pins: number): number;           // min(|a-b|, N-|a-b|)
export function chordLength(a: number, b: number, pins: number, diameter: number): number; // diameter * sin(PI * d / N)
export function pairCount(pins: number): number;                                   // pins*(pins-1)/2
export function pairIndex(a: number, b: number, pins: number): number;             // a<b: a*(2N-a-1)/2 + (b-a-1)
export function buildCoverage(size: number, pins: number): ChordCoverage;
```

`buildCoverage` samples each chord between the two pin positions mapped into the map (`px = (x + 1) / 2 * size`, `py = (y + 1) / 2 * size`, clamped to `0..size-1`), at `steps = max(ceil(dist), 1)` intervals, each sample adding `1 / (steps + 1)` to its pixel; a per-chord scratch `Float32Array(size*size)` accumulates duplicates; samples whose pixel centre falls outside the disc by more than 1 px are skipped; the chord's pixels are written in ascending pixel order with their accumulated weights **normalised so each chord sums to 1**. Deterministic.

- [ ] **Step 1: Write the failing test** `tests/geometry.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { pinPosition, chordSteps, chordLength, pairCount, pairIndex, buildCoverage } from '../src/geometry';

// inside the disc the coverage maps to (1 px tolerance for pixel rounding)
function inside(p: number, size: number): boolean {
  const x = (p % size) + 0.5 - size / 2, y = Math.floor(p / size) + 0.5 - size / 2;
  return x * x + y * y <= (size / 2 + 1) * (size / 2 + 1);
}

describe('geometry', () => {
  it('places pin 1 at the top and numbers clockwise', () => {
    const p0 = pinPosition(0, 4);
    expect(p0.x).toBeCloseTo(0); expect(p0.y).toBeCloseTo(-1);
    const p1 = pinPosition(1, 4);
    expect(p1.x).toBeCloseTo(1); expect(p1.y).toBeCloseTo(0);
    const p3 = pinPosition(3, 4);
    expect(p3.x).toBeCloseTo(-1); expect(p3.y).toBeCloseTo(0);
  });

  it('measures chord steps the shortest way round', () => {
    expect(chordSteps(0, 1, 200)).toBe(1);
    expect(chordSteps(199, 0, 200)).toBe(1);
    expect(chordSteps(0, 100, 200)).toBe(100);
    expect(chordSteps(0, 3, 12)).toBe(3);
    expect(chordSteps(2, 10, 12)).toBe(4);
  });

  it('chord length is D * sin(PI * d / N)', () => {
    expect(chordLength(0, 100, 200, 30)).toBeCloseTo(30);
    expect(chordLength(0, 1, 200, 30)).toBeCloseTo(30 * Math.sin(Math.PI / 200));
    expect(chordLength(0, 3, 12, 12)).toBeCloseTo(12 * Math.sin(Math.PI / 4));
  });

  it('pairIndex covers every unordered pair exactly once, for N = 12, 200, 400', () => {
    for (const n of [12, 200, 400]) {
      expect(pairCount(n)).toBe((n * (n - 1)) / 2);
      const seen = new Uint8Array(pairCount(n));
      let dup = 0;
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          const k = pairIndex(a, b, n);
          if (k < 0 || k >= seen.length) dup += 1000; else { if (seen[k]) dup++; seen[k] = 1; }
        }
      }
      let missing = 0;
      for (let k = 0; k < seen.length; k++) if (!seen[k]) missing++;
      expect(dup).toBe(0);
      expect(missing).toBe(0);
    }
  });

  it('coverage: offsets sized right, weights sum to 1, pixels stay inside the board', () => {
    const cov = buildCoverage(256, 200);
    const n = pairCount(200);
    expect(cov.offsets.length).toBe(n + 1);
    expect(cov.offsets[n]).toBe(cov.pixels.length);
    for (const k of [0, 1, 5000, 20000, n - 1]) {
      let sum = 0;
      for (let e = cov.offsets[k]; e < cov.offsets[k + 1]; e++) {
        sum += cov.weights[e];
        expect(inside(cov.pixels[e], 256)).toBe(true);
      }
      expect(sum).toBeCloseTo(1, 3);
    }
  });

  it('a diameter chord covers about size pixels', () => {
    const cov = buildCoverage(256, 200);
    const k = pairIndex(0, 100, 200);
    const distinct = cov.offsets[k + 1] - cov.offsets[k];
    expect(distinct).toBeGreaterThan(240);
    expect(distinct).toBeLessThan(300);
  });

  it('builds coverage at the extremes (N = 12 and N = 400)', () => {
    const small = buildCoverage(256, 12);
    expect(small.offsets.length).toBe(pairCount(12) + 1);
    const big = buildCoverage(256, 400);
    expect(big.offsets.length).toBe(pairCount(400) + 1);
    expect(big.offsets[pairCount(400)]).toBe(big.pixels.length);
  });
});
```

- [ ] **Step 2: Run it and see it fail** — `npx vitest run tests/geometry.test.ts` → FAIL (no `../src/geometry`).

- [ ] **Step 3: Implement `src/geometry.ts`** with the signatures above.

- [ ] **Step 4: Run the test** — `npx vitest run tests/geometry.test.ts` → PASS.

- [ ] **Step 5: Commit** — `git add src/geometry.ts tests/geometry.test.ts && git commit -m "feat: pin geometry and chord coverage"`

---

### Task 4: Preprocess — RGBA to a darkness map

**Files:**
- Create: `src/preprocess.ts`, `tests/preprocess.test.ts`, `tests/helpers.ts`

**Interfaces:**
- Consumes: `DarknessMap` from `./types`.
- Produces:

```ts
export const MAP_SIZE = 256;
export function circleMask(size: number): Uint8Array;   // 1 inside the disc (centre (size-1)/2, radius size/2), else 0
export function darknessFromRgba(rgba: Uint8ClampedArray, width: number, height: number, size = MAP_SIZE): DarknessMap;
```

Algorithm: centre square crop of side `s = min(width, height)`; bin every source pixel `(x, y)` in that square into `gx = floor((x - x0) * size / s)`, `gy = floor((y - y0) * size / s)`, accumulating luminance `0.2126 R + 0.7152 G + 0.0722 B` (0..255) and a count; per-bin mean; 256-bin histogram → `p1` = smallest value with cumulative ≥ 1 %, `p99` = smallest value with cumulative ≥ 99 %; **if `p99 − p1 < 2` the image is flat → all-zero darkness map (never NaN)**; else `stretched = clamp((lum − p1) / (p99 − p1), 0, 1)`, `darkness = 1 − stretched`; 3×3 box blur (only over bins with mask = 1, neighbours outside the mask skipped); finally pixels outside `circleMask(size)` get `data = 0, mask = 0`; pixels inside get `mask = 1` (data stays the blurred darkness). No per-source-pixel arrays are allocated — only the size² accumulators.

- [ ] **Step 1: Write the shared test helpers** `tests/helpers.ts` **and the failing test** `tests/preprocess.test.ts`

`tests/helpers.ts` (used by Tasks 4–7):

```ts
import { darknessFromRgba } from '../src/preprocess';
import type { DarknessMap } from '../src/types';

export function rawRgba(w: number, h: number, f: (x: number, y: number) => number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = f(x, y); const i = (y * w + x) * 4;
    out[i] = out[i + 1] = out[i + 2] = v; out[i + 3] = 255;
  }
  return out;
}
export function halfDark(size = 256): DarknessMap {
  return darknessFromRgba(rawRgba(size, size, (x) => (x < size / 2 ? 0 : 255)), size, size, size);
}
export function emptyDark(size = 256): DarknessMap {
  return { size, data: new Float32Array(size * size), mask: new Uint8Array(size * size) };
}
export function validPath(seq: number[], pins: number): string | null {
  for (let k = 0; k < seq.length; k++) {
    if (!Number.isInteger(seq[k]) || seq[k] < 0 || seq[k] >= pins) return `pin out of range at ${k}`;
    if (k > 0 && seq[k] === seq[k - 1]) return `same pin twice at ${k}`;
    if (k > 1 && seq[k] === seq[k - 2]) return `U-turn at ${k}`;
  }
  return null;
}
```

`tests/preprocess.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it and see it fail** — `npx vitest run tests/preprocess.test.ts` → FAIL.

- [ ] **Step 3: Implement `src/preprocess.ts`** as described.

- [ ] **Step 4: Run the test** — `npx vitest run tests/preprocess.test.ts` → PASS.

- [ ] **Step 5: Commit** — `git add src/preprocess.ts tests/preprocess.test.ts && git commit -m "feat: preprocess RGBA into a darkness map"`

---

### Task 5: Solver — budget, Greedy, stats

**Files:**
- Create: `src/solver.ts`, `tests/solver.test.ts`

**Interfaces:**
- Consumes: `DarknessMap` (`./types`), `ChordCoverage`, `pairIndex`, `pairCount`, `chordSteps`, `buildCoverage` (`./geometry`), `darknessFromRgba` (`./preprocess`, test only).
- Produces:

```ts
export const K = 2;               // windings per pin at 100% density
export const INK = 12;            // darkness added along a chord in total (sum over its pixels); tune on a sample portrait
export const PIN_PENALTY = 0.02;  // per chord already touching a pin

export function windingsBudget(pins: number, density: number): number;
export interface SequenceStats { windings: number; pinsUsed: number; woundFactor: number } // woundFactor = Σ sin(PI * d / N), multiply by the diameter for a physical length
export function sequenceStats(sequence: number[], pins: number): SequenceStats;
export function residualSse(sequence: number[], darkness: DarknessMap, pins: number): number; // Σ (T − laid)² over mapped pixels

export type Progress = { done: number; total: number };
export function* greedyGen(darkness: DarknessMap, pins: number, density: number, coverage: ChordCoverage): Generator<Progress, number[], void>;
export function greedy(darkness: DarknessMap, pins: number, density: number, coverage?: ChordCoverage): number[]; // drains greedyGen
```

Greedy, as the generator body:

- `budget = windingsBudget(pins, density)`; `budget === 0` → return `[]`.
- `error = Float32Array.from(darkness.data)` (a copy of the target; masked-out pixels are already 0), `usage = new Uint16Array(pins)`.
- `score(a, b)` = `Σ error[p] · w` over the chord's entries (`pairIndex(min, max)`), minus `PIN_PENALTY * (usage[a] + usage[b])` **once the walk has started** (first chord: no penalty). Across all `chordCoverage` entries a chord's weights sum to 1, so a score is an average residual error (0..1).
- First chord: scan every unordered pair `a < b` in `pairIndex` order, keep the best score with ties → lowest pair; if best ≤ 0 return `[]`; sequence = `[a, b]`.
- Apply a chord: for each entry, `error[p] -= INK * w`; `usage[a]++`, `usage[b]++`.
- Repeat until `sequence.length - 1 === budget`: from `cur = last`, `prev = second last`, evaluate `j = 0..pins-1` except `cur` and `prev`; best score, ties → lowest `j`; stop when best ≤ 0; append `j`, apply.
- `yield { done: windingsSoFar, total: budget }` after each chord applied; `return sequence`.
- Ties: strict `>` comparison in ascending order.

`sequenceStats`: `windings = max(0, sequence.length - 1)`; `pinsUsed` = number of distinct entries; `woundFactor = Σ chordSteps(seq[k], seq[k+1], pins)` mapped through `sin(PI * d / pins)`. Empty sequence → all zeros.

`residualSse`: `e = Float32Array.from(darkness.data)`, apply every chord of the sequence (`e[p] -= INK * w`, coverage pair), return `Σ e[p]²`.

**Tuning note (builder's call):** `INK` is the one constant to tune so a 200-winding default piece shows real contrast on a portrait — start at 12 and adjust; the tests below do not hard-code it.

- [ ] **Step 1: Write the failing test** `tests/solver.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { windingsBudget, sequenceStats, residualSse, greedy, greedyGen } from '../src/solver';
import { buildCoverage } from '../src/geometry';
import { halfDark, emptyDark as empty, validPath } from './helpers';

describe('solver budget', () => {
  it('windingsBudget follows round(N * 2 * density/100)', () => {
    expect(windingsBudget(200, 50)).toBe(200);
    expect(windingsBudget(200, 100)).toBe(400);
    expect(windingsBudget(200, 0)).toBe(0);
    expect(windingsBudget(12, 100)).toBe(24);
    expect(windingsBudget(400, 100)).toBe(800);
    expect(windingsBudget(200, 120)).toBe(400); // clamped
    expect(windingsBudget(200, -5)).toBe(0);
  });
});

describe('greedy', () => {
  it('returns no chords for an empty (all-zero) target', () => {
    expect(greedy(empty(), 200, 50)).toEqual([]);
  });

  it('returns no chords when the budget is zero (density 0)', () => {
    expect(greedy(halfDark(), 200, 0)).toEqual([]);
    expect(windingsBudget(200, 0)).toBe(0);
  });

  it('is deterministic — same input, same sequence', () => {
    const dark = halfDark();
    const a = greedy(dark, 200, 50);
    const b = greedy(dark, 200, 50);
    expect(a.length).toBeGreaterThan(1);
    expect(a).toEqual(b);
  });

  it('respects the budget and the forbidden moves', () => {
    const dark = halfDark();
    const seq = greedy(dark, 200, 50);
    expect(seq.length - 1).toBeLessThanOrEqual(200);
    expect(validPath(seq, 200)).toBeNull();
  });

  it('lowers the residual error against the target', () => {
    const dark = halfDark();
    const before = residualSse([], dark, 200);
    const after = residualSse(greedy(dark, 200, 50), dark, 200);
    expect(after).toBeLessThan(0.95 * before);
  });

  it('works at the extremes N = 12 and N = 400', () => {
    const dark = halfDark();
    const seq12 = greedy(dark, 12, 100);
    expect(seq12.length - 1).toBeLessThanOrEqual(24);
    expect(validPath(seq12, 12)).toBeNull();
    const seq400 = greedy(dark, 400, 100);
    expect(seq400.length - 1).toBeLessThanOrEqual(800);
    expect(validPath(seq400, 400)).toBeNull();
  });

  it('greedyGen yields progress with total = budget', () => {
    const dark = halfDark();
    const cov = buildCoverage(256, 200);
    const gen = greedyGen(dark, 200, 50, cov);
    const seen: Array<{ done: number; total: number }> = [];
    let r = gen.next();
    while (!r.done) { seen.push(r.value); r = gen.next(); }
    expect(seen.length).toBe(r.value.length - 1);
    expect(seen[0].total).toBe(200);
    expect(seen[0].done).toBe(1);
    expect(seen[seen.length - 1].done).toBe(seen.length);
  });

  it('default case (N=200, 50%) solves fast', () => {
    const dark = halfDark();
    const t0 = performance.now();
    greedy(dark, 200, 50);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('sequenceStats', () => {
  it('reports windings, distinct pins and the wound factor', () => {
    expect(sequenceStats([], 200)).toEqual({ windings: 0, pinsUsed: 0, woundFactor: 0 });
    expect(sequenceStats([5], 200)).toEqual({ windings: 0, pinsUsed: 1, woundFactor: 0 });
    const s = sequenceStats([0, 1, 2], 200);
    expect(s.windings).toBe(2);
    expect(s.pinsUsed).toBe(3);
    expect(s.woundFactor).toBeCloseTo(2 * Math.sin(Math.PI / 200), 6);
    const t = sequenceStats([0, 1, 0, 1], 200);
    expect(t.pinsUsed).toBe(2);
    expect(t.windings).toBe(3);
  });
});
```

- [ ] **Step 2: Run it and see it fail** — `npx vitest run tests/solver.test.ts` → FAIL.

- [ ] **Step 3: Implement `src/solver.ts`** (budget, `sequenceStats`, `residualSse`, `greedyGen`, `greedy`) with the signatures and rules above.

- [ ] **Step 4: Run the test** — `npx vitest run tests/solver.test.ts` → PASS. If the residual-error test fails, raise `INK` (that is the tuning knob).

- [ ] **Step 5: Commit** — `git add src/solver.ts tests/solver.test.ts && git commit -m "feat: greedy solver, budget and sequence stats"`

---

### Task 6: Solver — Refine

**Files:**
- Modify: `src/solver.ts` (add `refineGen`, `refine`, `REFINE_ITERATIONS`)
- Create: `tests/refine.test.ts`

**Interfaces:**
- Consumes: everything Task 5 exported, `buildCoverage`, `pairIndex`.
- Produces:

```ts
export const REFINE_ITERATIONS = 20000;
export function* refineGen(sequence: number[], darkness: DarknessMap, pins: number, seed: number, iterations?: number): Generator<Progress, number[], void>;
export function refine(sequence: number[], darkness: DarknessMap, pins: number, seed: number, iterations?: number): number[];
```

Refine, as the generator body:

- Build `coverage = buildCoverage(darkness.size, pins)` (Refine runs on its own, outside a solve).
- Input `sequence.length < 4` → `return sequence.slice()` (nothing to rearrange).
- `error = Float32Array.from(darkness.data)`; apply every chord of `sequence` to it (`error[p] -= INK * w`); compute `sse` = Σ error². `best = sse`, `bestSeq = sequence.slice()`.
- PRNG mulberry32(seed).
- Each iteration: pick `i` in `1..len-3`, `j` in `i+1..len-2` (positions in the pin array); the 2-opt move reverses `seq[i..j]`, changing only the two boundary chords: `(a,b) = (seq[i-1], seq[i])` and `(c,d) = (seq[j], seq[j+1])` become `(a,c)` and `(b,d)`.
- Build `cand = seq.slice()`, reverse `cand[i..j]`; reject (no delta work) unless `cand` passes the local validity check around the two joins (`cand[k] !== cand[k-1]` and `cand[k] !== cand[k-2]` for `k` in `[i-2..i+1]` and `[j-1..j+2]`, clamped to bounds).
- Delta: remove chord `(a,b)` and `(c,d)` (error `+= INK*w`), add `(a,c)` and `(b,d)` (error `-= INK*w`), accumulating `Δ = Σ (new² − old²)` over each update as it is applied.
- Accept if `Δ < 0`, or with probability `exp(−Δ / T)` where `T = T0 * (1 − it / iterations)` with `T0 = 0.02` (T=0 at the last iteration → only improving moves). If rejected, restore `error` by applying the reverse updates exactly (save the touched pixels' old error first, so the restore is exact).
- On accept: `sse += Δ`, `seq = cand`; if `sse < best` → `best = sse`, `bestSeq = seq.slice()`.
- `yield { done: it + 1, total: iterations }` every 100 iterations; `return bestSeq`.

- [ ] **Step 1: Write the failing test** `tests/refine.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { greedy, refine, refineGen, residualSse, REFINE_ITERATIONS } from '../src/solver';
import { halfDark, validPath } from './helpers';

describe('refine', () => {
  it('leaves short sequences alone', () => {
    const dark = halfDark();
    expect(refine([], dark, 200, 1)).toEqual([]);
    expect(refine([7], dark, 200, 1)).toEqual([7]);
    expect(refine([7, 9], dark, 200, 1)).toEqual([7, 9]);
  });

  it('is deterministic for a given seed', () => {
    const dark = halfDark();
    const g = greedy(dark, 200, 50);
    expect(refine(g, dark, 200, 42)).toEqual(refine(g, dark, 200, 42));
  });

  it('keeps one unbroken valid path of the same length', () => {
    const dark = halfDark();
    const g = greedy(dark, 200, 50);
    const r = refine(g, dark, 200, 7);
    expect(r.length).toBe(g.length);
    expect(validPath(r, 200)).toBeNull();
  });

  it('never makes the residual error worse than the input', () => {
    const dark = halfDark();
    const g = greedy(dark, 200, 50);
    const r = refine(g, dark, 200, 3);
    expect(residualSse(r, dark, 200)).toBeLessThanOrEqual(residualSse(g, dark, 200) + 1e-6);
  });

  it('refineGen yields progress with total = iterations', () => {
    const dark = halfDark();
    const g = greedy(dark, 200, 50);
    const gen = refineGen(g, dark, 200, 5, 500);
    const seen: Array<{ done: number; total: number }> = [];
    let r = gen.next();
    while (!r.done) { seen.push(r.value); r = gen.next(); }
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1].total).toBe(500);
    expect(r.value.length).toBe(g.length);
  });

  it('default iteration budget is a positive number', () => {
    expect(REFINE_ITERATIONS).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run it and see it fail** — `npx vitest run tests/refine.test.ts` → FAIL.

- [ ] **Step 3: Implement `refineGen` / `refine` in `src/solver.ts`** as described.

- [ ] **Step 4: Run the test** — `npx vitest run tests/refine.test.ts` → PASS.

- [ ] **Step 5: Commit** — `git add src/solver.ts tests/refine.test.ts && git commit -m "feat: refine — seeded, walk-preserving annealing"`

---

### Task 7: Worker core, worker file, worker client

**Files:**
- Create: `src/worker-core.ts`, `src/solver.worker.ts`, `src/worker-client.ts`, `tests/worker-core.test.ts`, `tests/worker-client.test.ts`

**Interfaces:**
- Consumes: `ToWorker`, `FromWorker`, `DarknessMap`, `SolveParams` (`./types`); `greedyGen`, `refineGen`, `windingsBudget` (`./solver`); `buildCoverage`, `ChordCoverage` (`./geometry`); `circleMask` (`./preprocess`).
- Produces:

```ts
// worker-core.ts
export function createWorkerCore(
  post: (msg: FromWorker) => void,
  schedule?: (fn: () => void) => void,          // default (fn) => setTimeout(fn, 0)
  now?: () => number,                            // default () => Date.now()
): { handle(msg: ToWorker): void };

// worker-client.ts
export interface WorkerPort {
  postMessage(msg: ToWorker): void;
  addEventListener(type: 'message', cb: (e: MessageEvent) => void): void;
}
export interface ClientEvents { onProgress?(done: number, total: number): void; onResult?(sequence: number[]): void; onError?(message: string): void }
export interface SolverClient {
  solve(darkness: DarknessMap, params: SolveParams, events: ClientEvents): number;
  refine(sequence: number[], darkness: DarknessMap, pins: number, seed: number, events: ClientEvents): number;
  cancel(): void;
  readonly pending: boolean;
}
export function createSolverClient(port: WorkerPort): SolverClient;
```

**Worker core rules** (all state inside the closure):

- One `current: { id, gen, cancelled } | null`. `CHUNK = 20` generator steps per scheduled tick.
- `handle({kind:'solve', id, darkness, params})`: cancel whatever is current; validate `darkness.data.length === darkness.size * darkness.size` (else post `{id, kind:'error', message}`); wrap the map as `const map: DarknessMap = { size: darkness.size, data: darkness.data, mask: circleMask(darkness.size) }`; build (and cache by `${size}:${pins}`) the `ChordCoverage`; create `greedyGen(map, params.pins, params.density, coverage)`; set `current`; schedule a tick.
- `handle({kind:'refine', id, sequence, darkness, pins, seed})`: same with `refineGen(sequence, darkness, pins, seed)`.
- `handle({kind:'cancel', id})`: if `current && current.id === id` → `current.cancelled = true`.
- A tick: loop at most `CHUNK` times: if `current.cancelled` → drop current, post nothing, stop; `r = gen.next()`; if `r.done` → post `{id, kind:'result', sequence: r.value}`, drop current, stop; else if `now() − lastPost ≥ 50` → `lastPost = now()`, post `{id, kind:'progress', done: r.value.done, total: r.value.total}`. After the chunk, schedule the next tick.
- Any exception inside a tick → post `{id, kind:'error', message}`, drop current.
- No two requests run at once: a new request only starts after the old current is cancelled.

**Client rules**: `nextId` starts at 1; `active: { id, events } | null`. `solve`/`refine` set `active` (replacing any previous — its answers are stale), post the message with a fresh id, return the id. On `message`: `m = e.data`; ignore unless `active && m.id === active.id`; `progress` → `events.onProgress`; `result` → `events.onResult`, `active = null`; `error` → `events.onError`, `active = null`. `cancel()`: if active → post `{ id: active.id, kind: 'cancel' }`, `active = null`. `pending` → `active !== null`.

`src/solver.worker.ts`:

```ts
import { createWorkerCore } from './worker-core';
import type { ToWorker } from './types';

const scope = globalThis as unknown as {
  postMessage(msg: unknown): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};
const core = createWorkerCore((m) => scope.postMessage(m));
scope.onmessage = (e) => core.handle(e.data);
```

- [ ] **Step 1: Write the failing tests** `tests/worker-core.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { createWorkerCore } from '../src/worker-core';
import { halfDark } from './helpers';
import type { FromWorker, ToWorker } from '../src/types';

function harness() {
  const queue: Array<() => void> = [];
  const posted: FromWorker[] = [];
  let t = 0;
  const core = createWorkerCore((m) => posted.push(m), (fn) => queue.push(fn), () => t);
  const tick = (n = 1) => { for (let k = 0; k < n && queue.length; k++) { t += 60; queue.shift()!(); } };
  const drain = () => { while (queue.length) { t += 60; queue.shift()!(); } };
  return { core, posted, tick, drain };
}
const solve = (id: number, dark = halfDark(), pins = 200, density = 50): ToWorker =>
  ({ id, kind: 'solve', darkness: { size: dark.size, data: dark.data }, params: { pins, density } });

describe('worker core', () => {
  it('answers a solve with a result and reports progress on the way', () => {
    const h = harness();
    h.core.handle(solve(1));
    h.drain();
    const results = h.posted.filter((m) => m.kind === 'result');
    expect(results.length).toBe(1);
    expect(results[0].id).toBe(1);
    expect((results[0] as any).sequence.length).toBeGreaterThan(1);
    expect(h.posted.some((m) => m.kind === 'progress')).toBe(true);
  });

  it('a newer request supersedes an older one — the old id never answers', () => {
    const h = harness();
    h.core.handle(solve(1));
    h.tick(2);
    h.core.handle(solve(2));
    h.drain();
    expect(h.posted.some((m) => m.id === 1 && m.kind !== 'progress')).toBe(false);
    expect(h.posted.some((m) => m.id === 2 && m.kind === 'result')).toBe(true);
  });

  it('a cancel stops the run and posts no result for it', () => {
    const h = harness();
    h.core.handle(solve(5));
    h.tick(2);
    h.core.handle({ id: 5, kind: 'cancel' });
    h.drain();
    expect(h.posted.some((m) => m.id === 5 && m.kind === 'result')).toBe(false);
  });

  it('malformed darkness comes back as an error, not a crash', () => {
    const h = harness();
    h.core.handle({ id: 9, kind: 'solve', darkness: { size: 256, data: new Float32Array(10) }, params: { pins: 200, density: 50 } });
    h.drain();
    const err = h.posted.find((m) => m.id === 9 && m.kind === 'error') as any;
    expect(err).toBeTruthy();
    expect(typeof err.message).toBe('string');
  });

  it('runs a refine request through', () => {
    const h = harness();
    const dark = halfDark();
    h.core.handle(solve(1, dark));
    h.drain();
    const seq = (h.posted.find((m) => m.id === 1 && m.kind === 'result') as any).sequence;
    h.core.handle({ id: 2, kind: 'refine', sequence: seq, darkness: { size: dark.size, data: dark.data }, pins: 200, seed: 1 });
    h.drain();
    const res = h.posted.find((m) => m.id === 2 && m.kind === 'result') as any;
    expect(res).toBeTruthy();
    expect(res.sequence.length).toBe(seq.length);
  });
});
```

`tests/worker-client.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { createSolverClient, type WorkerPort } from '../src/worker-client';
import type { FromWorker, ToWorker } from '../src/types';

function fakePort() {
  const sent: ToWorker[] = [];
  let cb: ((e: MessageEvent) => void) | null = null;
  const port: WorkerPort = {
    postMessage: (m) => { sent.push(m); },
    addEventListener: (_t, f) => { cb = f; },
  };
  return { port, sent, reply: (m: FromWorker) => cb!({ data: m } as MessageEvent) };
}
const dark = { size: 256, data: new Float32Array(256 * 256), mask: new Uint8Array(256 * 256) };

describe('solver client', () => {
  it('posts a solve with an id and resolves on the matching result', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    const got: number[][] = [];
    const id = c.solve(dark, { pins: 200, density: 50 }, { onResult: (s) => got.push(s) });
    expect(id).toBe(1);
    expect(f.sent[0]).toMatchObject({ id: 1, kind: 'solve', params: { pins: 200, density: 50 } });
    expect(c.pending).toBe(true);
    f.reply({ id: 1, kind: 'result', sequence: [0, 5] });
    expect(got).toEqual([[0, 5]]);
    expect(c.pending).toBe(false);
  });

  it('drops answers for a stale id', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    const got: number[][] = [];
    c.solve(dark, { pins: 200, density: 50 }, { onResult: (s) => got.push(s) });
    const id2 = c.solve(dark, { pins: 200, density: 50 }, { onResult: (s) => got.push(s) });
    expect(id2).toBe(2);
    f.reply({ id: 1, kind: 'result', sequence: [9, 9] });
    expect(got).toEqual([]);
    expect(c.pending).toBe(true);
    f.reply({ id: 2, kind: 'result', sequence: [1, 2] });
    expect(got).toEqual([[1, 2]]);
  });

  it('an error clears pending and reports the message', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    const errs: string[] = [];
    c.solve(dark, { pins: 200, density: 50 }, { onError: (m) => errs.push(m) });
    f.reply({ id: 1, kind: 'error', message: 'boom' });
    expect(errs).toEqual(['boom']);
    expect(c.pending).toBe(false);
  });

  it('cancel posts a cancel for the current id and clears pending', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    c.solve(dark, { pins: 200, density: 50 }, {});
    c.cancel();
    expect(f.sent[f.sent.length - 1]).toEqual({ id: 1, kind: 'cancel' });
    expect(c.pending).toBe(false);
  });

  it('posts a refine request', () => {
    const f = fakePort();
    const c = createSolverClient(f.port);
    const id = c.refine([0, 3, 4], dark, 200, 7, {});
    expect(f.sent[0]).toMatchObject({ id, kind: 'refine', sequence: [0, 3, 4], pins: 200, seed: 7 });
  });
});
```

- [ ] **Step 2: Run them and see them fail** — `npx vitest run tests/worker-core.test.ts tests/worker-client.test.ts` → FAIL.

- [ ] **Step 3: Implement `src/worker-core.ts`, `src/solver.worker.ts`, `src/worker-client.ts`** as described.

- [ ] **Step 4: Run the tests** — `npx vitest run tests/worker-core.test.ts tests/worker-client.test.ts` → PASS. Also `npm run typecheck`.

- [ ] **Step 5: Commit** — `git add src/worker-core.ts src/solver.worker.ts src/worker-client.ts tests/worker-core.test.ts tests/worker-client.test.ts && git commit -m "feat: solver worker core, worker entry and main-thread client"`

---

### Task 8: Output text — pin numbers, pins used, sequence line, winding direction and `.txt`

**Files:**
- Create: `src/sequence.ts`, `tests/sequence.test.ts`

**Interfaces:**
- Consumes: `pinPosition` from `./geometry` (for the winding direction at each pin).
- Produces:

```ts
export function pinNumber(index: number): number;                       // index + 1
export function pinsUsedCount(sequence: number[]): number;              // distinct pins; [] → 0
export function sequenceLine(sequence: number[], max = 7): string;      // "1 → 47 → 112" ; longer: first max + " → … 201 pins" ; [] → "—"
export type Turn = 'cw' | 'ccw' | 'none';                               // how the thread is wrapped around the pin
export function pinTurns(sequence: number[], pins: number): Turn[];     // one per sequence position
export interface SequenceTextOptions { turns?: boolean }               // default true (ruled R9)
export function sequenceText(sequence: number[], pins: number, opts?: SequenceTextOptions): string; // the .txt export
export function turnMark(turn: Turn): string;                           // 'cw' → '', 'ccw' → '↺', 'none' → ''
```

**Winding direction (ruled R9, the person's pick).** At a pin `k` the thread arrives from `sequence[k−1]` and leaves to `sequence[k+1]`; the way it turns around the nail is derived from the geometry: with `d1 = P[k] − P[k−1]`, `d2 = P[k+1] − P[k]` in screen coordinates (x right, y down — the coordinates `pinPosition` returns), `cross = d1.x·d2.y − d1.y·d2.x`; `cross > 0` → `'cw'` (clockwise on screen), `cross < 0` → `'ccw'`, `cross === 0` → `'none'`. The first and last positions of the sequence (the knot-on and the knot-off) and every position of a sequence shorter than 3 → `'none'`. The solver is unchanged: the direction is derived at display time.
Notation: **unmarked = clockwise, `↺` = counter-clockwise** (`turnMark`), e.g. `47` and `47↺`; nothing for `'none'`. The legend line in the text spells it out. The user can switch the marks off (a checkbox in Outputs → `turns: false` gives bare numbers, R9).

`sequenceText` format (exact — ruled R7, the person's pick: numbered rows of 10 pins, `1: 3, 47, 112, …` — bare pin numbers, no `p` prefix; R9 adds the `↺` mark when `opts.turns !== false`):

```
From Threads — pin sequence
Pins: 200 · windings: 11 · pins used: 12 of 200
Winding: plain = clockwise at the pin, ↺ = counter-clockwise

 1: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10↺
 2: 11, 12
```

— header lines, then (only when `opts.turns !== false` and `sequence.length >= 3`) the one `Winding: …` legend line, one blank line, then rows of at most 10 pins. Each row is `String(row).padStart(width) + ': ' + items.join(', ')` where `row` is 1-based, `width = String(rows).length` (the number of rows — so 2 rows → width 1, 21 rows → width 2 and row 1 prints as ` 1: `), and each item is `String(pinNumber(seq[k])) + turnMark(turns[k])`. For an empty sequence: the two header lines only (`windings: 0 · pins used: 0 of 200`, no legend, no list). Rows joined by `\n`.

- [ ] **Step 1: Write the failing test** `tests/sequence.test.ts`

```ts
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
```

- [ ] **Step 2: Run it and see it fail** — `npx vitest run tests/sequence.test.ts` → FAIL.

- [ ] **Step 3: Implement `src/sequence.ts`** per the interfaces and the format above (import `pinPosition` from `./geometry`).

- [ ] **Step 4: Run the test** — `npx vitest run tests/sequence.test.ts` → PASS.

- [ ] **Step 5: Commit** — `git add src/sequence.ts tests/sequence.test.ts && git commit -m "feat: pin-sequence output text with per-pin winding direction"`

---

### Task 9: PNG DPI metadata and export size helpers

**Files:**
- Create: `src/png.ts`, `tests/png.test.ts`
- Create (pure helpers part of `src/render.ts`): `exportPixelSize`, `threadWidthPx`
- Create: `tests/render-math.test.ts`

**Interfaces:**
- Consumes: `Unit` (`./types`).
- Produces:

```ts
// src/png.ts
export function crc32(bytes: Uint8Array, start?: number, end?: number): number;  // standard PNG/zlib CRC-32
export function withDpi(png: Uint8Array, dpi: number): Uint8Array;               // insert or replace a pHYs chunk right after IHDR

// src/render.ts (pure helpers; the drawing functions come in Task 10)
export function exportPixelSize(diameter: number, unit: Unit): number;   // round(diameter * 300 / 2.54) for cm, round(diameter * 300) for in; clamped to 256..6000
export function threadWidthPx(px: number, diameter: number, unit: Unit): number; // 0.5 mm thread on the physical board, min 1 px
```

`withDpi`: PNG layout is 8-byte signature then chunks `length(4 BE) type(4) data(length) crc(4)`; `pHYs` data is `ppx(4 BE) ppy(4 BE) unit(1)` with `ppx = ppx = round(dpi / 0.0254)` and unit 1 (metre); CRC over type+data. If a `pHYs` chunk already exists, replace it in place instead of adding another. Plain byte arithmetic, no dependencies.

`threadWidthPx`: board millimetres = `diameter * 10` (metric) or `diameter * 25.4` (imperial); result `Math.max(1, px * 0.5 / mm)`.

- [ ] **Step 1: Write the failing tests** `tests/png.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { crc32, withDpi } from '../src/png';

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const c = crc32(out, 4, 8 + data.length);
  dv.setUint32(8 + data.length, c >>> 0);
  return out;
}
const SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
function minimalPng(): Uint8Array {
  return concat([SIG, chunk('IHDR', new Uint8Array(13)), chunk('IDAT', new Uint8Array([1, 2, 3])), chunk('IEND', new Uint8Array(0))]);
}
function chunksOf(png: Uint8Array): Array<{ type: string; data: Uint8Array; start: number; crcOk: boolean }> {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out = []; let o = 8;
  while (o < png.length) {
    const len = dv.getUint32(o); const type = String.fromCharCode(...png.slice(o + 4, o + 8));
    const data = png.slice(o + 8, o + 8 + len);
    const stored = dv.getUint32(o + 8 + len);
    out.push({ type, data, start: o, crcOk: (crc32(png, o + 4, o + 8 + len) >>> 0) === stored });
    o += 12 + len;
  }
  return out;
}

describe('png', () => {
  it('crc32 matches the known IEND value', () => {
    expect(crc32(new TextEncoder().encode('IEND')) >>> 0).toBe(0xae426082);
  });

  it('inserts a 300 dpi pHYs chunk right after IHDR, with a valid CRC', () => {
    const out = withDpi(minimalPng(), 300);
    const cs = chunksOf(out);
    expect(cs.map((c) => c.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    expect(cs.every((c) => c.crcOk)).toBe(true);
    const d = cs[1].data;
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    expect(dv.getUint32(0)).toBe(11811);
    expect(dv.getUint32(4)).toBe(11811);
    expect(d[8]).toBe(1);
  });

  it('replaces an existing pHYs instead of duplicating it', () => {
    const once = withDpi(minimalPng(), 72);
    const twice = withDpi(once, 300);
    const cs = chunksOf(twice);
    expect(cs.filter((c) => c.type === 'pHYs').length).toBe(1);
    const d = cs[1].data;
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    expect(dv.getUint32(0)).toBe(11811);
    expect(twice.length).toBe(once.length);
  });
});
```

`tests/render-math.test.ts`:

```ts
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
```

- [ ] **Step 2: Run them and see them fail** — FAIL (no modules).

- [ ] **Step 3: Implement `src/png.ts` and the two pure helpers at the top of `src/render.ts`** (no DOM access at module top level — drawing comes in Task 10).

- [ ] **Step 4: Run the tests** — PASS.

- [ ] **Step 5: Commit** — `git add src/png.ts src/render.ts tests/png.test.ts tests/render-math.test.ts && git commit -m "feat: PNG dpi metadata and export-size helpers"`

---

### Task 10: Artwork drawing and the replay clock

**Files:**
- Modify: `src/render.ts` (add `ArtworkSpec`, `drawArtwork`, `drawReplayFrame`, `replayIndex`)
- Create: `tests/replay.test.ts`

**Interfaces:**
- Consumes: `pinPosition` (`./geometry`), `Unit` (`./types`).
- Produces:

```ts
export interface ArtworkSpec {
  pins: number;
  sequence: number[];      // 0-based pin indices
  board: string;           // board colour
  thread: string;          // thread colour
  accent: string;          // replay highlight colour
  diameter: number;        // physical diameter in `unit`
  unit: Unit;
  showNumbers: boolean;    // pin numbers on the rim
  pinDot: string;          // pin dots and number labels (theme-aware: #5f5f5f light / #b9b9b9 dark)
}
export function replayIndex(elapsedSeconds: number, windings: number, speed: number, durationSeconds?: number): number; // 0..windings
export function drawArtwork(ctx: CanvasRenderingContext2D, px: number, spec: ArtworkSpec, upto?: number): void;
export function drawReplayFrame(ctx: CanvasRenderingContext2D, px: number, spec: ArtworkSpec, index: number): void; // chords 0..index, current pin ringed, current chord in accent
```

`replayIndex`: `windings <= 0 → 0`; `!Number.isFinite(speed) → windings`; else `Math.min(windings, Math.floor(elapsedSeconds * speed / (durationSeconds ?? 20) * windings))`.

`drawArtwork(ctx, px, spec, upto = spec.sequence.length - 1)`:

- board disc: centre `(px/2, px/2)`, radius `r = px * 0.39` (same as the mockup), fill `spec.board`, 2 px rim stroke in a muted tone (`rgba(128,128,128,.35)`).
- chords: for `k` in `0..min(upto, sequence.length-2)`: line from pin `sequence[k]` to `sequence[k+1]` mapped to `(cx + r*x, cy + r*y)` via `pinPosition`; `ctx.lineCap = 'round'`, `strokeStyle = spec.thread`, `lineWidth = threadWidthPx(px, spec.diameter, spec.unit)`, all in one path stroked once (`globalAlpha` 1).
- pins: small dots (radius `max(1.5, px * 0.006)`) on the rim, colour `spec.pinDot`.
- numbers: when `spec.showNumbers`, every 10th pin (1, 11, 21 …) labelled at radius `r + px * 0.06`, font `600 ${Math.round(px * 0.028)}px Literata, Georgia, serif`, centred, colour `spec.pinDot`.

`drawReplayFrame(ctx, px, spec, index)`: `drawArtwork(ctx, px, {...spec, showNumbers: false}, index)` then the current chord `sequence[index] → sequence[index+1]` stroked in `spec.accent` (lineWidth × 2), and the current pin ringed in `spec.accent` (ring radius `px * 0.02`, 3 px stroke).

- [ ] **Step 1: Write the failing test** `tests/replay.test.ts`

```ts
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
```

- [ ] **Step 2: Run it and see it fail** — FAIL.

- [ ] **Step 3: Implement `replayIndex`, `ArtworkSpec`, `drawArtwork`, `drawReplayFrame` in `src/render.ts`** as described. No DOM access at module top level (safe to import in node).

- [ ] **Step 4: Run the test** — `npx vitest run tests/replay.test.ts` → PASS; `npm run typecheck`.

- [ ] **Step 5: Commit** — `git add src/render.ts tests/replay.test.ts && git commit -m "feat: artwork and replay drawing"`

---

### Task 11: Pattern sheet

**Files:**
- Create: `src/sheet.ts`, `tests/sheet.test.ts`

**Interfaces:**
- Consumes: `pinPosition` (`./geometry`), `pinNumber`, `pinTurns`, `turnMark` (`./sequence`), `threadLength`, `formatLength`, `diameterUnit` (`./units`), `sequenceStats` (`./solver`), `Unit` (`./types`).
- Produces:

```ts
export interface SheetOptions { sequence: number[]; pins: number; diameter: number; unit: Unit; turns?: boolean }  // turns default true (R9)
export function patternSheetHtml(opts: SheetOptions): string;   // a complete standalone HTML document for printing
```

The document: `<!doctype html>`, `<meta charset="utf-8">`, inline `<style>` for print (A4/Letter, black on white, serif font), `<h1>From Threads — pattern sheet</h1>`, a summary line `Board 30 cm · 200 pins · 200 windings · pins used 87 of 200 · thread ≈ 40.70 m`, an inline `<svg viewBox="-1.25 -1.25 2.5 2.5">` numbered board — circle, a tick for every pin, `pinPosition(p, pins)` for positions, and a text label at every 10th pin (1, 11, 21 …), font-size 0.05, text-anchor middle — then the pin sequence as a `.seq` block of rows of 10 pins — the same row strings as `sequenceText` (bare pin numbers: `1: 1, 2, … 10`, with the `↺` mark after a counter-clockwise pin using `pinTurns`/`turnMark` when `turns !== false`), one `<div>` per row, preceded by the same legend line `Winding: plain = clockwise at the pin, ↺ = counter-clockwise` when turns are on and the sequence has ≥ 3 pins. Empty sequence → paragraph "No windings — the board is empty.".

- [ ] **Step 1: Write the failing test** `tests/sheet.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import { patternSheetHtml } from '../src/sheet';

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
    expect(html).toContain('1: 1, 47, 112, 19');
  });

  it('handles an empty sequence', () => {
    const empty = patternSheetHtml({ sequence: [], pins: 200, diameter: 12, unit: 'imperial' });
    expect(empty).toContain('No windings');
    expect(empty).toContain('12 in');
    expect(empty).toContain('0 windings');
  });
});
```

- [ ] **Step 2: Run it and see it fail** — FAIL.

- [ ] **Step 3: Implement `src/sheet.ts`**.

- [ ] **Step 4: Run the test** — PASS.

- [ ] **Step 5: Commit** — `git add src/sheet.ts tests/sheet.test.ts && git commit -m "feat: printable pattern sheet"`

---

### Task 12: Camera and image capture

**Files:**
- Create: `src/camera.ts`, `src/image.ts`, `tests/camera.test.ts`

**Interfaces:**
- Consumes: nothing (DOM APIs).
- Produces:

```ts
// src/camera.ts
export function defaultMirror(facing: string | undefined): boolean;          // true for 'user', false otherwise
export interface CameraHandle { video: HTMLVideoElement; facing: string; stop(): void }
export async function startCamera(video: HTMLVideoElement): Promise<CameraHandle>;

// src/image.ts
export interface RgbaImage { rgba: Uint8ClampedArray; width: number; height: number }
export function captureFrame(video: HTMLVideoElement, mirror: boolean, maxSide?: number): RgbaImage;   // maxSide default 1024
export async function decodeFile(file: Blob, maxSide?: number): Promise<RgbaImage>;                    // default 1024
```

`startCamera`: `navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })`; `video.srcObject = stream; video.playsInline = true; video.muted = true; await video.play()`; `facing = track.getSettings().facingMode ?? 'unknown'`; `stop()` stops all tracks. Rejects with the DOMException when refused (the caller shows the message).

`captureFrame`: scale so that `max(width, height) ≤ maxSide` (never upscale: `k = min(1, maxSide / max(vw, vh))`); draw the video into a canvas of `round(vw·k) × round(vh·k)`; when `mirror`, `ctx.translate(w, 0); ctx.scale(-1, 1)` before `drawImage`; return `new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data)`.

`decodeFile`: `createImageBitmap(file, { imageOrientation: 'from-image' })` (EXIF orientation honoured), same downscale to `maxSide` onto a canvas (no mirror), `getImageData`, `bitmap.close()`.

- [ ] **Step 1: Write the failing test** `tests/camera.test.ts`

```ts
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
```

- [ ] **Step 2: Run it and see it fail** — FAIL.

- [ ] **Step 3: Implement `src/camera.ts` and `src/image.ts`** (no DOM access at module top level — only inside the functions).

- [ ] **Step 4: Run the test** — `npx vitest run tests/camera.test.ts` → PASS; `npm run typecheck`.

- [ ] **Step 5: Commit** — `git add src/camera.ts src/image.ts tests/camera.test.ts && git commit -m "feat: camera, frame capture and photo decoding"`

---

### Task 13: The page — shell, settings, photo flow, outputs

**Files:**
- Create: `src/strings.ts`
- Replace: `index.html`, `src/styles.css`, `src/main.ts`

**Interfaces:**
- Consumes: everything from Tasks 2–12.
- Produces: a working page for the Camera-less flow: Photo tab → choose/drop photo → solve in the worker → artwork + outputs; settings live; Refine button; Stop.

**`src/strings.ts`**: `export const T = { ... }` with every English label (title `From Threads`, subtitle `photo string art`, tabs `Camera`/`Photo`, panels `Source`/`Settings`/`Artwork`/`Outputs`, labels `Diameter`, `Pins`, `Thread colour`, `Board colour`, `Thread density`, `Solver`, `Greedy`, `Refine`, `Units`, `Metric`, `Imperial`, `Pin numbers`, `Mirror camera`, buttons `Use frame`, `Go live`, `Choose photo…`, `Wind this photo`, `Change…`, `Show process`, `Stop`, `Copy`, `Download .txt`, `Print pattern sheet`, `Save PNG · 300 dpi`, output labels `Thread length`, `Windings`, `Pins used`, `Pin sequence`, states `Solving…`, `live`, `Captured · live paused`, empty-state texts, error texts). `main.ts` reads only from `T` for text that appears on screen.

**`index.html`**: per the mockup (`from-threads-mockups/mockups/from-threads-screens.html` in Open Design, its `/Users/mellonis/Library/Application Support/Open Design/namespaces/release-stable/data/projects/from-threads-mockups/mockups/from-threads-screens.html` copy) — topbar (brand + Camera/Photo tabs), grid with Source panel (tab-specific body + the mirror toggle shown only on the Camera tab), Settings panel (rows: Diameter + unit, Pins slider+number, Thread colour, Board colour, Thread density slider + %, Solver segmented Greedy|Refine + Refine button, Units segmented, Pin numbers checkbox), Artwork panel (stage with the `<canvas id="artwork">` + live/replay marks, toolbar), Outputs panel (three `.out` cards for Thread length / Windings / Pins used, then Pin sequence line + buttons). Link the self-hosted font CSS `<link rel="stylesheet" href="/fonts/literata.css">` (no Google Fonts request; the files are already in `public/fonts/`). Script: `<script type="module" src="/src/main.ts"></script>`.

**`src/styles.css`**: the mockup's palette and component styles as real classes (`.topbar`, `.grid`, `.side`, `.main`, `.panel`, `.ptitle`, `.f`, `.row`, `.btn`, `.btn.primary`, `.out`, `.outs`, `.stage`, `.live-mark`, etc.): light/dark via `color-scheme: light dark` + `light-dark()`, `--sans: 'Literata', Georgia, 'Times New Roman', serif`, `--mono: ui-monospace, Menlo, monospace`; responsive `@media (max-width: 900px)` → single column, artwork first (`order`), touch-sized controls (min-height 40 px), panels full width.

**`src/main.ts`** — state and behaviour:

```ts
type Phase = 'empty' | 'photo' | 'live' | 'frozen';
const settings = {
  pins: 200, density: 50,
  diameter: 30, diameterUnit: 'metric' as Unit,   // the unit the diameter was entered in
  unit: 'metric' as Unit,                          // the unit shown
  thread: '#000000', board: '#f8f8f6',
  overlay: true, mirror: false,
};
```

- `const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' }); const client = createSolverClient(worker);`
- `makeSpec(sequence)` builds the `ArtworkSpec` from `settings` and reads `pinDot` from CSS (`getComputedStyle(document.documentElement).getPropertyValue('--ink-muted')`).
- `drawNow()`: draws the current sequence (or the bare board when none) on `#artwork` — canvas backing size = its CSS box × `devicePixelRatio`.
- `renderOutputs(sequence, stats, allowance)`: fills the three cards and the sequence line using `sequenceLine`, `sequenceStats`, `threadLength(settings.diameter * stats.woundFactor, settings.unit)` (diameter must be converted to the display unit first via `shownDiameter`), `formatLength`, `pinsUsedCount`. Empty sequence: `—` in the cards, `0 windings`, `0 of N`.
- Settings inputs: on `input` → update `settings` (diameter through `clampDiameter`), update the unit labels, debounce 120 ms → `reschedule()`: if `state.darkness` exists → `client.solve(state.darkness, { pins, density }, {…})`; also `drawNow()` for colour/overlay changes. A settings change resets `state.solver = 'greedy'`.
- Photo tab: `#file-input` (hidden) + `Choose photo…`/`Wind this photo`/`Change…`; file via `decodeFile` → `darknessFromRgba` → `state.darkness`, `state.phase = 'photo'`, source thumbnail via `URL.createObjectURL`, then solve. Drag-and-drop on `document` does the same.
- Solve events: `onProgress(done, total)` → show the busy overlay `Solving… done / total` over the dimmed canvas; `onResult(seq)` → clear busy, `state.sequence = seq`, `drawNow()`, `renderOutputs`, enable outputs buttons; `onError(message)` → clear busy, show the message in the Source panel.
- Refine button: if `state.sequence?.length` → `client.refine(state.sequence, state.darkness, settings.pins, 1)` with `onProgress` → overlay `Refining… done / total`, and a `Stop` button that is visible while refining and calls `client.cancel()` (sequence stays). On result → `state.solver = 'refine'`, replace `state.sequence`, redraw. Any settings change → back to Greedy (`client.solve`).
- Units segmented control: on change → `settings.unit = …`, update the diameter input to `shownDiameter(settings.diameter, settings.diameterUnit, settings.unit)`, update the unit label and re-render outputs (length in the new unit). Editing the diameter stores it in the unit shown at that moment (`settings.diameter = v; settings.diameterUnit = settings.unit`).
- Disabled states per the mockup: `Save PNG`, `Show process`, `Copy`, `Download .txt`, `Print pattern sheet` are disabled until a sequence with ≥ 1 chord exists.
- **Winding direction toggle** (R9): a checkbox in the Outputs panel next to the Pin sequence heading — `Winding direction ↺` (id `turns-toggle`, default **on**). It feeds `SequenceTextOptions.turns` for Copy / Download .txt, `SheetOptions.turns` for the pattern sheet, and the sheet PNG. Off → bare numbers, no legend line. It does not change the artwork or the solver. `settings.turns` is a boolean state field.

**Verification** (no automated UI test in this repo): `npm run typecheck`, `npm test`, `npm run build` must pass; then `npm run dev` and check by hand in the browser: a photo solves, sliders/colour/units update the artwork and the outputs.

- [ ] **Step 1: Write `src/strings.ts`.**
- [ ] **Step 2: Write `index.html` and `src/styles.css`** per the mockup and the palette above.
- [ ] **Step 3: Write `src/main.ts`** with the state, worker client, photo flow, settings, outputs, busy state and Refine/Stop as described.
- [ ] **Step 4: Verify** — `npm run typecheck && npm test && npm run build` → all green. Start `npm run dev` and check the photo flow in the browser.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: page shell, settings, photo flow and outputs"`

---

### Task 14: Camera live mode, replay and exports

**Files:**
- Modify: `src/main.ts`, `index.html` (replay controls inside the Artwork toolbar), `src/styles.css` (replay/live styles)
- Create: nothing new (uses `camera.ts`, `image.ts`, `png.ts`, `sheet.ts`, `render.ts`)

**Interfaces:**
- Consumes: `startCamera`, `defaultMirror` (`./camera`); `captureFrame` (`./image`); `withDpi` (`./png`); `patternSheetHtml` (`./sheet`); `exportPixelSize`, `drawArtwork`, `drawReplayFrame`, `replayIndex` (`./render`); `sequenceText` (`./sequence`).
- Produces: the complete app.

**Camera (live) — the rule**: with the camera on, generation runs continuously from the stream with nothing to press; **Use frame** stops generation from the stream and freezes the current frame and its solution while the camera keeps running and its preview keeps showing the camera output; **Go live** resumes.

Concretely in `main.ts`:

- Switching to the Camera tab (first time) → `startCamera(video)`; on success: `state.phase = 'live'`; **`settings.mirror` defaults to `true` (R16: mirroring is on by default, whatever the facing)** — update the checkbox and the CSS mirror; the `<video>` is rendered in the Source panel (mirrored with CSS `transform: scaleX(-1)` when `settings.mirror`); call `liveStep()`. On rejection → show the "camera unavailable" message in the Source panel (photo route still works), `state.phase` stays `'empty'`.
- `liveStep()`: if `state.phase !== 'live'` or a solve is already running → return. Otherwise `const img = captureFrame(video, settings.mirror)` → `state.darkness = darknessFromRgba(img.rgba, img.width, img.height)` → `client.solve(state.darkness, { pins, density }, { onResult(seq) { busy = false; apply(seq); liveStep(); }, onError() { busy = false; liveStep(); }, onProgress })`.
- Settings change while live: if `busy` → fire a new `client.solve` for a fresh frame anyway (the supersede rule drops the older answer); else `liveStep()`. Debounce 120 ms as elsewhere.
- **Use frame** (visible while `phase === 'live'`): `state.phase = 'frozen'`; the video keeps playing; the marker becomes `Captured · live paused`; the button becomes **Go live**; no more `liveStep()` calls (stop the pending solve with `client.cancel()` only if it is a refine — a normal solve in flight may complete and be applied as the frozen result).
- **Go live** (visible while `phase === 'frozen'`): `state.phase = 'live'`; `liveStep()`.
- Mirror checkbox (Camera tab only): flips `settings.mirror`; changes the video CSS mirror and the next capture; while live → `liveStep()`.
- Switching to the Photo tab stops the camera (`handle.stop()`) and leaves live mode; `phase` becomes `'photo'` (or `'empty'`).

**Replay ("Show process")**: `#btn-process` enters replay mode for the current sequence: draw with `drawReplayFrame(ctx, px, spec, replayIndex(elapsed, windings, speed))` on `requestAnimationFrame`; toolbar swaps to: `❚❚ Pause` / `▶ Play`, a range scrubber `0..windings`, text `winding {k} / {windings} · pin {a} → {b}` (or `winding 0 / 0`), speed segmented `1× 4× 16× instant`, and `Done`. Changing the scrubber sets the elapsed time so the index equals the dragged value. Speed `instant` shows the final artwork. `Done` (or Esc) leaves replay and redraws the clean artwork. During replay the pin-number overlay is hidden (per the spec: hidden unless toggled — read `settings.overlay` for it but default the replay to no numbers).

**Exports**:
- **Save PNG**: `const px = exportPixelSize(shownDiameter(settings.diameter, settings.diameterUnit, settings.unit), settings.unit)`; an offscreen canvas of `px × px`; `drawArtwork(ctx, px, {...spec, showNumbers: false})`; `canvas.toBlob('image/png')` → `arrayBuffer()` → `withDpi(new Uint8Array(buf), 300)` → download as `from-threads-artwork.png`.
- **Copy**: `navigator.clipboard.writeText(sequenceText(seq, settings.pins, { turns: settings.turns }))`, button text `Copied` for 1.5 s.
- **Download .txt**: Blob of `sequenceText(seq, settings.pins, { turns: settings.turns })`, download `from-threads-pin-sequence.txt`.
- **Sheet PNG**: same export as Save PNG but `showNumbers: true` (the numbered board at 300 dpi), saved as `from-threads-pattern-sheet.png` — print it beside the sequence list.
- **Print pattern sheet**: open a new window (`window.open('', '_blank')`), write `patternSheetHtml({ sequence, pins, diameter: shownDiameter(...), unit: settings.unit, turns: settings.turns })`, call `print()` after load; if the popup is blocked, fall back to an invisible iframe with `srcdoc` and `contentWindow.print()`.
- While live, exports act on the sequence currently shown (the latest completed solve).

**Verification**: `npm run typecheck && npm test && npm run build` → green; `npm run dev` → by hand: camera opens, live artwork follows the stream, **Use frame** freezes the output while the preview keeps moving, **Go live** resumes; Show process replays; PNG/`.txt`/pattern sheet work.

- [ ] **Step 1: Add the camera live flow, Use frame / Go live, mirror toggle wiring to `src/main.ts`** (video element + CSS mirror in `index.html`/`styles.css`).
- [ ] **Step 2: Add the replay mode with Play/Pause, scrubber, speed, Done** (toolbar markup + `requestAnimationFrame` loop).
- [ ] **Step 2b (R14 — source ghost): show what the artwork was generated from.** Keep the source frame the current sequence was solved from (the RGBA from `captureFrame`/`decodeFile` put into an offscreen canvas — for live mode: the frame of the latest completed solve; for a photo: the decoded photo; for a frozen capture: that frame). In the Artwork toolbar add a checkbox `Source ghost` (id `ghost-toggle`, **default ON — R18**). When on, the artwork canvas draws that source image clipped to the board disc, under the threads, at 25% opacity (board fill → ghost → chords → pins → numbers): add an optional `ghost?: { image: CanvasImageSource; alpha: number }` field to `ArtworkSpec` and draw it in `drawArtwork` right after the board disc and before the chords (`ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2π); ctx.clip(); ctx.globalAlpha = alpha; ctx.drawImage(image, cx - r, cy - r, 2r, 2r); ctx.restore(); ctx.globalAlpha = 1`). The ghost is a viewing aid only: it is NOT drawn in the PNG export (export stays the clean artwork), and it is hidden during the Show process replay. When the toggle flips or a new solve lands, redraw.

- [ ] **Step 2a (R12 — icons): buttons carry inline Tabler icons** (the set mellonis.ru and poetry.mellonis.ru use, MIT; no dependency): inline `<svg viewBox="0 0 24 24" width="18" height="18">` markup in a small `src/icons.ts` — `IconPlayerPlayFilled` on Show process / Play, `IconPlayerPauseFilled` on Pause, `IconPlayerStopFilled` on Stop, `IconCopy` on Copy, `IconDownload` on Download .txt, `IconPrinter` on Print pattern sheet, `IconCamera` on the Camera tab, `IconPhoto` on Choose photo…/Change…. The path data is in the ledger file `task-14-icons.md`. Icons are `aria-hidden="true"`, sized 16–18 px, `vertical-align:-2px` inside buttons, colour `currentColor`; every button keeps its text label.

- [ ] **Step 3: Add the exports (PNG 300 dpi with pHYs, Copy, .txt, pattern sheet print).**
- [ ] **Step 4: Verify** — typecheck, tests, build; manual browser check as above.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: camera live mode, show process replay and exports"`

---

### Task 15: README and final check

**Files:**
- Create: `from-threads/README.md`

- [ ] **Step 1: Write `README.md`** — what the app is (one paragraph), the words (board · pin · thread · pin sequence · chord), how to run (`npm i`, `npm run dev`, `npm test`, `npm run build`), the camera needs `localhost`/HTTPS, the settings and outputs, pointer to the spec and the plan.
- [ ] **Step 2: Full check** — `npm test && npm run typecheck && npm run build` → all green; `git status` clean after the commit.
- [ ] **Step 3: Commit** — `git add -A && git commit -m "docs: README"`

---

### Task 17: Camera crop circle — choose the area the artwork is generated from (R15)

**Files:**
- Modify: `src/image.ts` (`captureFrame` and `decodeFile` take an optional `crop`), `src/main.ts`, `index.html`, `src/styles.css`, `src/strings.ts`
- Create: `tests/crop.test.ts` (pure crop math only)

**Interfaces:**
- `src/image.ts`:
  ```ts
  export interface CropRect { x: number; y: number; size: number }   // square, in video pixels
  export function clampCrop(crop: CropRect, frameW: number, frameH: number, minSize?: number): CropRect; // keeps the square inside the frame
  export function centreCrop(frameW: number, frameH: number): CropRect;                                 // { x: (W - s)/2, y: (H - s)/2, size: s }, s = min(W, H)
  export function captureFrame(video, mirror, maxSide = 1024, crop?: CropRect): RgbaImage;              // square crop → square output, never stretched
  export function decodeFile(file: Blob, maxSide = 1024, crop?: CropRect): Promise<RgbaImage>;         // same crop rule for a photo (decoded to its natural aspect, ≤ maxSide, then cropped)
  ```
  `captureFrame` draws `drawImage(video, crop.x, crop.y, crop.size, crop.size, 0, 0, out, out)` with `out = round(min(maxSide, crop.size))` (no deformation: source square = destination square; the mirror is applied about the crop's own centre). Without `crop` → `centreCrop(vw, vh)` (behaviour unchanged).
- **Camera live overlay (R15, the person's pick)**: while the camera preview is live, a **crop circle** is drawn over the video: a thin ring (1.5 px, ink) with a soft dim outside it (a `box-shadow: 0 0 0 9999px rgba(0,0,0,.35)` on the ring or a second SVG mask) and a drag handle at its bottom-right. Dragging inside the circle **moves** it; dragging the corner handle **resizes** it (always a square in frame pixels → a circle on screen: the crop is the circle's bounding square, and the existing circular mask means what you see inside the circle is exactly what the artwork uses). `clampCrop` keeps the square inside the frame. Pointer events (pointerdown/move/up, `setPointerCapture`), plus keyboard: arrows move by 2% of the frame, `+`/`-` resize, when the circle has focus. `aria-label` from `T.cropCircle`.
- `settings.crop: CropRect | null` — `null` = centre crop (default). Set to the circle's rect while live; re-clamped when `videoWidth`/`videoHeight` change (the video's `resize` event / loadedmetadata).
- `liveStep()` calls `captureFrame(video, settings.mirror, 1024, settings.crop ?? centreCrop(vw, vh))` → the darkness map, ghost, thumbnail and the solve all come from that area only. Moving the circle while live just updates `settings.crop` → the next `liveStep()` picks it up (no debounce needed; a solve in flight finishes, the following frame uses the new crop).
- **Photo tab (R15 extension — the person: "same mechanics on photo — the area can be selected")**: the photo preview (the Source panel's thumbnail, and the Ready/live stage's Source block) also shows the crop circle, draggable/resizable the same way over the decoded photo (the photo is first decoded at `maxSide = 1024` and drawn into the Source preview canvas at its natural aspect; the crop is a square in that canvas's pixel space). `decodeFile(file, maxSide = 1024, crop?: CropRect)` (default `centreCrop`) → the darkness map and the ghost come from the cropped square only. `settings.photoCrop: CropRect | null` (reset to `null` when a new photo is chosen). Changing the photo crop re-solves (debounced 120 ms, like settings). The photo-crop circle lives in the Source panel over the photo preview (not over the artwork).
- **Frozen** (after Use frame): the ring stays visible but is inert (no pointer handlers) until **Go live**; the frozen solution keeps its own crop.
- The mockup's live frame and the photo-chosen card get the overlay for the look: a ring with a corner handle.

- [ ] **Step 1** — write `tests/crop.test.ts` (clampCrop keeps the square in frame and the size ≥ minSize and ≤ min(W,H); centreCrop is centred and the largest square; `captureFrame` args order unchanged) → FAIL → implement `CropRect`/`clampCrop`/`centreCrop`/`captureFrame(…, crop?)` → PASS.
- [ ] **Step 2** — overlay markup + CSS (ring, dim, handle), pointer/keyboard handlers, `settings.crop` / `settings.photoCrop`, wiring into `liveStep()` and the photo flow (decode + re-solve on crop change), inert while frozen, hidden on the Photo tab for the camera ring and on the Camera tab for the photo ring.
- [ ] **Step 3** — verify `npm run typecheck && npm test && npm run build`; manual check: circle is draggable/resizable on the camera preview and on a photo, the artwork follows the cropped area.
- [ ] **Step 4** — commit `feat: crop circle on the camera preview and the photo — generate from the chosen area (R15)`.

**R17 — remember the source mode across a page refresh** (add to this task): the active tab (Camera / Photo) is stored in `localStorage` under the key `from-threads:mode` (`'camera'` | `'photo'`) whenever `setTab` runs, and read at start-up: stored `'camera'` → the Camera tab opens as if clicked (the camera starts, live); stored `'photo'` or nothing → the Photo tab (today's default). The stored value is updated by ticking the Photo tab too, so a photo user never gets the camera at refresh. Storage may throw (private mode / file://) — wrap `getItem`/`setItem` in try/catch, silently falling back to `'photo'`. This is the only persisted state (not the settings, not the photo).

---

### Task 16: Favicons — the FT monogram made of thread (R19)

**Files:**
- Create: `public/icon.svg`, `public/apple-touch-icon.png` (180), `public/favicon.ico` (16/32/48), `public/icon-32.png`, `public/icon-16.png`, `scripts/make-icons.mjs` (the generator, committed so the icons are reproducible)
- Modify: `index.html` (`<link rel="icon" href="/icon.svg" type="image/svg+xml">`, `<link rel="icon" href="/favicon.ico" sizes="32x32">`, `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`)

**Design (from the mellonis.ru `icon.svg` convention: 32×32 black rounded square, rx 6, white Literata glyph):**
- Square: `<rect width="32" height="32" rx="6" fill="#000"/>` — same frame as the site.
- A ring of pins (small white dots, r ≈ 0.55, on a circle of radius ≈ 11 centred at 16,16; ~24 pins) and **the letters F and T strung as chords** between those pins: each letter stroke is a straight chord between two pins on the ring, the thread is white `#fff` (the board is black) with round caps, width ≈ 1.4 at the 32 viewBox.
  - F: vertical spine chord on the left (top-left ← bottom-left of the letter area), top bar chord (left → right), middle bar chord (left → a bit shorter right).
  - T: top bar chord, centre stem chord from the middle of the top bar down.
  - The chords' endpoints snap to the nearest pin on the ring (so it reads as thread wound between pins, not as a drawn font); pins stay visible as small dots (r 0.5) at both ends.
- Legible at 16 px: the letters occupy the middle ~60% of the square, stroke width ≥ 1.4 at 32, pure white on black.
- Rasterise: `scripts/make-icons.mjs` computes the geometry once (same function for the SVG and for the raster), writes `icon.svg`; the PNGs are produced at 4× and downscaled (Node can't draw without a dep — the script writes a small HTML page and the PNGs are made from the SVG with a headless tool: macOS `qlmanage -t -s 180 -o` renders an SVG to PNG; then `sips`/PIL resizes to 180/48/32/16 and packs `favicon.ico`). Builder's call on the exact raster path; the committed outputs are what matter. On a machine without qlmanage, Python PIL can draw the same geometry directly (PIL is installed here — the simplest reliable path: `scripts/make-icons.py` draws the same chords with PIL at 4× supersampling and packs the ico).

**Check**: `icon.svg` valid XML; PNG sizes 180×180, 32×32, 16×16; `favicon.ico` contains 16/32/48; `index.html` links all three; view the 32 px PNG enlarged (and as a real 16 px) to confirm the F and T are readable.

- [ ] **Step 1** — write the generator (geometry → SVG + PNG + ico), run it; commit `feat: FT thread monogram favicons`.
- [ ] **Step 2** — link the icons in index.html; verify `npm run build` still passes and the dev page serves `/icon.svg`.

---

### Task 18: Solver ink model fix + tone controls (R20)

**Why (diagnosis, the person's screenshot "I cannot recognise my face at all"):** `buildCoverage` normalises each chord's weights to sum to 1, and `INK = 12` means every chord deposits the same TOTAL ink, concentrated on short chords. A rim chord between adjacent pins (~5 px long) gives each pixel ~2.4 (saturating at once), while a diameter chord (~250 px) gives each pixel ~0.05. Score = Σ error·w therefore rewards short rim chords overwhelmingly → a dark band at the rim and an empty interior (measured on a synthetic "bright face on dark room" target: correlation of laid ink with target 0.56 and the map literally shows the rim band; same picture as the screenshot). With **per-pixel weight 1 and ink per crossed pixel 0.5** the same target gives correlation 0.70 at 400 windings (density 100%) and 0.53 at 200 (density 50%), 0.82 at ~760 windings — the face reads.

**Changes:**
1. `src/geometry.ts` `buildCoverage`: do NOT divide by the chord's weight sum — `weights[e] = sampleCount` (≈ 1 per covered pixel). Everything else unchanged. Update `tests/geometry.test.ts`: replace "weights sum to 1" with "each weight ≥ 1 and the weights sum to the chord's sample count"; keep determinism, ascending pixels, disc checks.
2. `src/solver.ts`: `INK = 0.5` (was 12) — per crossed pixel per chord. `PIN_PENALTY` stays 0.02. `residualSse`, `greedy`, `refine` unchanged in logic (they read the same `weights`/`INK`). Update `tests/solver.test.ts` (residual improvement threshold still `after < 0.95 * before`; add a test that a mid-disc chord deposits about 0.5 on each pixel it crosses, and that the laid ink in the interior is not starved: on a synthetic target that is dark only in the centre disc, the sequence's ink in the centre disc must exceed ink in the rim ring). Update `tests/refine.test.ts` if any numbers move.
3. Tone controls (the person: "should we add meters for tune contrast, brightness other input image data parameters"): `darknessFromRgba(rgba, width, height, size = MAP_SIZE, tone?: Tone)` where `Tone = { brightness?: number; contrast?: number; gamma?: number }` — defaults 0 / 1 / 1 — applied AFTER the 1–99 % stretch and BEFORE the blur, on the normalised darkness d ∈ [0,1]:
   - `d = clamp(0.5 + (d − 0.5) * contrast + brightness, 0, 1)` (brightness −1..1, contrast 0.5..2 — R22: full-range brightness, +100 = all dark, −100 = all light)
   - `d = d ** gamma` (gamma 0.3..3; gamma < 1 lifts the midtones = more ink, gamma > 1 deepens them).
   Tests in `tests/preprocess.test.ts`: defaults leave the map unchanged; brightness +1 → all 1s (inside the disc); contrast 2 widens; gamma 0.5 lifts a 0.25 value to 0.5.
4. UI (R21 — the person: the tone meters live in the **Source** panel, not Settings): a "Tone" group at the bottom of the Source panel, under the camera/photo preview and the crop hint, visible in BOTH tabs (camera and photo): three range sliders with accessible labels and numeric readouts: **Brightness** (−100..100, default 0), **Contrast** (50..200 %, default 100), **Gamma** (50..200 %, default 100). `settings.tone = { brightness: 0, contrast: 1, gamma: 1 }`; changing any of them re-runs `darknessFromRgba` on the last captured RGBA (keep the source `RgbaImage` — live: the latest captured frame; photo: the decoded image) and re-solves — debounced 120 ms like the other settings; live mode picks the tone up on the next frame. Strings in `src/strings.ts` (`Brightness`, `Contrast`, `Gamma`). Monochrome style (R13); sliders the existing style + `aria-valuetext`.
5. Nothing else changes: outputs, exports, ghost, replay all keep working.

**Verification:** `npm run typecheck && npm test && npm run build`; in the browser: a photo with the default settings now shows an actual picture (interior detail, not a rim band); Tone sliders visibly change the contrast/ink.

---

### Task 19: Detail (unsharp mask) slider in the Tone group — R23

**Why (the person: "yes, add edge detail"):** recognisability lives in outlines — eyes, mouth, jaw. After the ink fix the tone map carries them; the Detail control sharpens local contrast so those edges get more ink relative to the flat areas. It is the unsharp mask, in the tone channel — the solver is untouched (no edge-weighted scoring, so live camera noise is not chased).

**Changes:**
1. `src/preprocess.ts`: `Tone` gets `detail?: number` (0..1, default 0 = off). After the existing 3×3 box blur produces the smoothed map `data`, when `detail > 0`: compute a wider blur of `data` — a box blur over the 5×5 neighbourhood (same mask rules as the 3×3: only masked bins, out-of-mask neighbours skipped) into a scratch `Float32Array(size*size)`; then `data[i] = clamp(data[i] + k * (data[i] − wide[i]), 0, 1)` with `k = detail * 2` (detail 1 → ×2 sharpening; 0.5 → ×1). Defaults (detail 0) leave the map bit-identical.
2. `tests/preprocess.test.ts` additions: detail 0 → bit-identical to no tone; a step edge (left half dark 0, right half light 1 after stretch) with detail 1 → the dark side of the edge gets darker than with detail 0 and the light side lighter (compare a pixel adjacent to the edge against detail 0); a flat map with detail 1 stays flat (the wide blur equals the value → delta 0).
3. UI (R23, in the Tone group of the Source panel, after Gamma): a range slider **Detail** (0..100, default 0, readout `0%`, `aria-valuetext`), `settings.tone.detail = 0` (0..1), label from `T.detail`, monochrome style, re-derive + re-solve debounced 120 ms like the other tone sliders (the same `scheduleToneSolve` path).
4. Mockup: add a `Detail` row to the Tone group (the mockup's Tone group is in the Source panel).

**Verify:** `npm run typecheck && npm test && npm run build`; in the browser a portrait with Detail at ~60% shows stronger eyes/mouth edges in the ink; default rendering unchanged.

---

### Task 20: Pins range derived from the board size — R24

**Why (the person: "reasonable pin range calculated from board size?"):** the pin count is 12..400 whatever the board — on a 5 cm board 200 pins sit 0.8 mm apart (nails overlap), on a 1 m board 400 pins sit 7.9 mm apart (could be denser). Pin spacing around the board is `s = π · D / N`; a nail needs at least ~2 mm of rim and spacing beyond ~25 mm reads as sparse.

**Rule:** with D in mm (diameter in cm × 10, or inches × 25.4):
- `pinsMin(D) = max(12, ceil(π·D / 25))` — spacing no wider than 25 mm
- `pinsMax(D) = min(400, floor(π·D / 2))` — spacing no tighter than 2 mm
- the default 200 stays; if a diameter change pushes the current pin count out of range it clamps into `[pinsMin, pinsMax]`.
Values: 5 cm → 12..78; 10 cm → 13..157; 20 cm → 26..314; 30 cm → 38..400; 50 cm → 63..400; 100 cm → 126..400; 12 in → 39..400.

**Changes:**
1. `src/units.ts`: `export function pinsRange(diameterMm: number): { min: number; max: number }` (pure, clamp to 12..400). Tests in `tests/units.test.ts` for the table above.
2. `src/main.ts`: replace the constant `PINS_MIN/PINS_MAX` clamp with `pinsRange(displayDiameterMm)` — `displayDiameterMm = shownDiameter(...) * (unit === 'metric' ? 10 : 25.4)`. On any diameter change (or unit switch) and at init: update `#pins-range` min/max, `#pins-num` min/max, clamp `settings.pins` into the range (and the input), update the hints (`T.pinsRange(min,max)` e.g. "38–400 for 30 cm"). The solver itself still accepts any 12..400 (worker untouched).
3. `index.html`: the Pins row shows the range hint (like the Diameter hint); slider min/max attributes updated from JS.
4. Keep everything else: budget = round(N·2·density/100) unchanged; the pins number input clamps into range on change.

**Verify:** typecheck, tests, build; browser: diameter 10 cm → pins max 157 and a 200 clamps to 157; diameter 100 cm → min 126; back to 30 cm → 38..400.
