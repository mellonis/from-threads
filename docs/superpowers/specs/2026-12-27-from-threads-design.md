# From Threads — photo string art: design

Date: 2026-12-27 · Status: draft for approval

## Intent

A client-side web app, no server, that takes a picture — live from the webcam or a
photo file from disk — and turns it into a string-art pattern: a ring of pins on a
circular board, one thread wound from pin to pin, and the photo emerging from where
the thread is dense and where it is sparse.

The person configures four things and gets three outputs:

| Settings | Outputs |
|---|---|
| Diameter (physical size of the board) | Artwork (rendered picture) |
| Pins (count on the circle) | Pin sequence (ordered pin numbers, to reproduce by hand) |
| Thread colour | Thread length (with a tying/waste allowance) |
| Thread density | |

Plus a unit switch (metric / imperial) and a solver switch (Greedy / Refine).

## Vocabulary (use these words everywhere — UI, code, docs, output sheet)

- **board** — the circular disc the pins sit on; has a *diameter* (physical) and a *board colour*
- **pin** — a point on the circumference of the board; pins are numbered 1…N clockwise, pin 1 at the top
- **thread** — the wound line; has a *thread colour*, *thread density*, *thread length*
- **pin sequence** — the ordered list of pin numbers the thread visits (the reproduction instructions)
- **chord** — the straight thread between two pins

Never: nail, string, thread count in the sense of number of threads (say *thread length* and *pin sequence*;
the number of straight runs is *threads* only in internal code, not in the UI).

## Goals

- Works entirely in the browser: camera (`getUserMedia`) or photo file (`<input type=file>`, drag-and-drop).
- Live settings: changing diameter, pins, colour, density updates the artwork and outputs.
- A recognisable picture at the default settings, produced in well under a second by the Greedy solver.
- A pin sequence a person can actually follow to recreate the piece by hand.
- A thread length in real units (metres/feet) computed from the physical diameter.
- Deterministic: same source image and settings give the same pin sequence.
- Never freezes the UI: solving runs in a Web Worker; a slow solve shows progress, not a stuck page.
- The finished artwork can be watched being made: a "Show process" replay winds the thread pin by pin.
- Metric (cm → m) and imperial (inches → feet) switch that applies to diameter and thread length.

## Non-goals

- Hosting/deployment, accounts, galleries, saving projects.
- Multiple threads / colours per piece (one thread colour).
- Server-side processing, image generation, AI upscaling.
- Export to SVG, PDF or shop instructions beyond a printable pattern sheet.

## Anti-goals

- An output that doesn't resemble the input photo (a starburst).
- A default that is slow or non-deterministic.

## Constraints

- Static site, TypeScript + Vite, no runtime dependencies — same convention as `life-game/`.
- **Fresh dependencies, latest published versions** (the person's call): install TypeScript, Vite and
  Vitest at `@latest` when scaffolding (`npm i -D typescript@latest vite@latest vitest@latest`), then
  commit the lockfile. Against the registry at design time: TypeScript 7.1.2, Vite 8.4.6, Vitest 5.1.2.
  Dev dependencies only; zero runtime dependencies.
- Camera needs a secure context: `localhost` (Vite dev) or HTTPS.
- The solver is a pure module (no DOM, no canvas) so it is testable under Node with synthetic inputs — and
  so it also runs unchanged inside a Web Worker.
- **The solver always runs off the main thread**, in a module Web Worker (`src/solver.worker.ts`). The
  browser never freezes: the page stays scrollable and the settings panel stays usable while a solve is
  running; a slow solve shows a busy state on the artwork, it does not block input. (This is the person's
  requirement: generation may take as long as it takes, but the UI must not freeze.) Rendering the finished
  artwork and the replay run on the main thread with `requestAnimationFrame` and never block.
- Unit tests run with Vitest (`npm test`), Node v24 installed.

## Approaches considered

**A — Greedy match (chosen).** Shrink the photo into a small darkness map inside the board circle.
Precompute, for every pair of pins, the pixels its chord covers with a per-pixel weight. Walk: from
the current pin score every other pin by how much its chord would reduce the error against the
photo, pick the best, subtract that chord's contribution, repeat until the density budget is spent.
Fast (fraction of a second at 200–300 pins), deterministic, gives a recognisable portrait. Wants
auto-contrast first; greedy choice can overuse one pin — blunted with a per-pin penalty.

**B — Global optimiser (simulated annealing).** Search over whole sets of threads for the lowest total
error. Better in theory, slow in the browser, awkward to express as a density budget — kept as the
optional **Refine** step that improves a Greedy result (below).

**C — Direct mapping.** Pin i joins pin j by a rule on their radial brightness — instant but gives a
starburst that barely resembles the photo. Dropped.

The person picked **A as default with a B-style Refine option**, behind a **Solver** switch.

## Design

### Flow

```
source (camera frame | photo file)
   → preprocess (square crop, grayscale, auto-contrast, invert → darkness, light blur, downsample)
   → target darkness map T (L×L, 0..1)
   → geometry (N pins on the circle, chord coverage weights)
   → solver (Greedy | Refine) → pin sequence          ← all of this inside a Web Worker
   → outputs: artwork canvas · pin sequence list · thread length · pins actually used
   → optional replay: "Show process" winds the thread pin by pin on the canvas
```

### Worker protocol

- Main thread posts `{ id, kind: 'solve' | 'refine' | 'cancel', darkness, params }`; the worker replies
  `{ id, kind: 'progress', done, total }` (a solve reports progress too — both solvers are chunked) and
  `{ id, kind: 'result', sequence, stats }` or `{ id, kind: 'error', message }`.
- A newer request supersedes an older one: answers with a stale `id` are dropped, so a slider dragged during
  a solve always ends on the newest settings. Refine is cancelable by a `cancel` message (Stop button).
- Progress is posted at most every ~50 ms so the message stream itself never becomes the bottleneck.
- The worker is persistent (one instance, rebuilt only if it crashes) so chord coverage cached for a given
  (image size, N) is reused across settings changes.
- The solver module is shared by the worker and the tests; the worker file is only message plumbing.


### Source

- **Camera**: live `<video>` preview and **live generation** — see below. Pressing **Use frame** stops
  generation from the stream and freezes the current frame and its solution — the camera keeps running and
  its preview stays live on screen, only the *input to generation* is frozen; **Go live** resumes. Camera
  permission denied or no camera → clear message, file route still works.
- **Photo file**: chosen via file input or dropped on the page; decoded with EXIF orientation honoured
  (`createImageBitmap`). Upscaled/oversized images are reduced, never enlarged beyond source detail.

### Live camera mode — the one rule

**While the camera is on, generation runs continuously from the stream.** Nobody presses anything to start:
the artwork and the outputs follow what the camera sees. The button is the other way round — **Use frame
means "stop the stream and keep this one".**

- Start camera → **live**: frames from the stream are taken continuously (latest frame wins; a new solve
  starts only when the previous one finished, so no queue builds up — if solving is slower than the stream,
  the artwork simply updates at the solver's pace). The `<video>` preview stays smooth; solving is in the
  worker and never blocks it.
- The artwork, pin sequence, thread length, windings and pins-used all track the latest completed solve,
  marked as live.
- **Use frame** (while live): stops generation from the stream, freezes the frame currently shown and its
  solved sequence; the state becomes **frozen** (`Captured · live paused`). Outputs become stable; `Save PNG`,
  `Print pattern sheet` and `Show process` act on the frozen pin sequence. **The camera keeps running and the
  preview window keeps showing the camera output** — the stream is simply no longer an input for generation
  until `Go live`. The captured frame is the source of the artwork from then on.
- **Go live**: resumes stream generation from the camera preview, discarding the frozen capture.
- Changing any setting while live re-solves the newest frame with the new value (same supersede rule: an
  older in-flight solve is dropped, its answer ignored).
- The **Photo** tab is never live: choosing a photo solves it once, and re-solves on setting changes.
- `Save PNG` while live exports the artwork of the sequence currently shown (the latest completed solve).

### Preprocess (preprocessing is the builder's call except where it changes the visual result)

- Centre square crop (cover), resample to `L×L`, `L = 256` (covers up to the maximum pin count; builder may scale `L` with pin count if quality or speed demands).
- Grayscale luminance; auto-contrast by stretching the 1st–99th percentile to full range.
- **Darkness** `T[p] = 1 − normalized luminance`, so dark areas of the photo want more thread.
- A small blur (e.g. 1-pixel box or Gaussian) to suppress pixel noise.
- Pixels outside the board circle are masked out of the error (the board is a disc, the photo is cropped
  to a square covering it; corners outside the circle don't count).
- Known limitation, stated to the person in the UI: a thread lighter than the board is drawn as chosen, so
  a light thread on a dark board shows a negative of the photo. The solver always chases the darkness map.

### Geometry and physical units

- Board diameter `D` in the chosen unit, default **30 cm** (metric) / **12 in** (imperial). The two defaults
  are independent and switching units converts and rounds the displayed value.
- `N` pins, default **200**, range 12–400, placed evenly on the circumference, **pin 1 at 12 o'clock**,
  numbered clockwise 1…N.
- Chord between pins `i` and `j`: `length = D · sin(π · d / N)` where `d = min(|i−j|, N−|i−j|)` (smallest
  step count around the circle). This is the physical thread used.
- Artwork canvas is a scaled view of the physical board; screen size is independent of diameter.

### Solver — shared model

- The error is the residual between the target darkness `T` and the darkness laid down so far.
- Each chord, if wound, adds a fixed amount of thread "ink" spread along the pixels it covers,
  normalised by its covered weight, so a short chord darkens its pixels more than a long chord
  (a chord's total contribution is constant; the thread is the same thread).
- The mapping from residual error to "best next chord" is `score(i, j) = Σ_p error[p] · weight[p]` over the pixels
  the chord covers, minus a penalty for re-using a pin.
- Forbidden moves: same pin, the pin just came from (no immediate U-turn), the same chord twice in a row.
- **Thread density** (0–100%, default 50%) sets the budget of chords: `M = round(N · K · density/100)`, with
  `K = 2` (so 100% is 2·N chords, and the default 50% at N=200 is ~200 windings, ~40 m of thread — the
  person's chosen default piece size; 100% is ~400 windings). The walk stops early when the best score is
  no longer positive or the residual is essentially zero. `M` is the cap; the actual count can be lower.
- Ties break toward the lowest pin number.
- The solver returns the ordered pin sequence (starting pin included, then one entry per chord) and the
  per-chord pin list; counts and lengths are derived from it.

### Greedy (default)

1. Precompute chord coverage once per (image size, N): for each unordered pin pair the list of covered pixels
   and their weights. Average chord covers about `2·L/3` pixels; at N=400 that is ~80k pairs × ~170 pixels —
   fine in memory as flat typed arrays; rebuild only when N changes.
2. Start at the pin where the first best chord begins (the globally best chord from any pin, lowest-index tie).
3. Repeat until budget spent: from the current pin, evaluate all allowed chords against the current error,
   apply the best (update error along its pixels), append the next pin.
4. A per-pin usage penalty (proportional to how many chords already meet at that pin) avoids one pin becoming
   a hub; the penalty's weight is a builder call, exposed only if it proves needed.

Performance target: default N=200, density 50% (≈800 chords) redraws in well under a second on a laptop;
the UI debounces settings (~120 ms) and shows a busy state if a solve takes longer.

### Refine (optional)

- Takes the sequence currently displayed (on the first press: the Greedy result; on a later press: the refined
  result) and runs a bounded local search with simulated annealing: accept a worse move with a small
  probability, temperature cooling to zero.
- **The refined result is always one unbroken, windable path** — every consecutive pair of pins is one chord,
  no cutting the thread, no re-sequencing pass. Moves are therefore walk-preserving (e.g. reversing a
  contiguous stretch of pins — 2-opt — or relocating a single pin inside the walk); the exact move set is
  the builder's call. Forbiddens unchanged (adjacent pins differ, no immediate U-turn).
- The path length (number of chords) stays the same as the input sequence; the objective is the same
  residual error as Greedy.
- Fixed iteration budget (not wall-clock) and a seeded PRNG → deterministic; same inputs give the same answer.
- Runs on demand ("Refine" press) with a progress bar and a **Stop** button; cancellation leaves the input
  sequence intact. Refine replaces the artwork/sequence/length outputs with the improved ones; changing any
  setting afterwards returns to Greedy.
- Artwork, pin sequence and thread length are otherwise identical outputs.

### Outputs

1. **Artwork** — canvas: board fill (board colour, default `#f8f8f6`), thread strokes in thread colour
   (default `#000000`), line width proportional to physical thread thickness on the scaled board
   (a sensible default, e.g. 0.5 mm for a 30 cm board, builder's call), round joins; optional overlay toggle
   showing pins numbered around the rim (on by default, off for clean art). The clean artwork can be
   downloaded as PNG.
   **PNG export is print-grade**: rendered off-screen at 300 DPI of the physical board — pixel size =
   `diameter × 300 / 2.54` (30 cm → 3543 × 3543 px; 12 in → 3600 × 3600 px), capped at 6000 px per side.
   The export is a separate render from the on-screen canvas (same drawing code, larger scale, thread width
   scaled to the physical thread), with a solid board background (or transparent, at the person's toggle).
   So the PNG can simply be printed at the board's size (the 300 DPI metadata is written into the file)
   instead of winding the piece by hand. Builder's call: whether the export is drawn synchronously in the
   worker (OffscreenCanvas) for very large sizes so the page never stalls.

1a. **Show process (replay)** — once the artwork is generated, a **Show process** control replays its
   generation on the artwork canvas: the board and pins appear, then the thread is wound chord by chord in
   pin-sequence order, with the current pin highlighted and a winding counter. Controls: Play / Pause,
   a scrubber over the sequence, speed (1×/4×/16×/instant). Default speed plays the whole sequence in about
   20 s. The replay is purely visual — it draws from the finished pin sequence, works the same for Greedy
   and Refine, and the clean artwork is always available instantly (the replay never delays the outputs).
   While replaying, the pin-number overlay is hidden unless toggled.

2. **Pin sequence** — the ordered pin numbers as a numbered list (`1 · pin 47`, `2 · pin 112`, …), grouped
   into lines of e.g. 10, with the start pin and total. Shown as "pins used: K distinct of N" alongside
   (distinct pins actually touched). Copy-to-clipboard and download `.txt`; a printable pattern sheet
   (the numbered board plus the sequence) is offered from the same panel.
3. **Thread length** — the allowance rule, stated exactly: `wound = Σ chord lengths`; `tails = 2 × 25 cm`
   (2 × 10 in imperial); `reserve = 5% × wound`; `total = roundUp(wound + tails + reserve)` to the next
   0.1 m (metric) or 0.1 ft (imperial). Shown as the bare wound length and the total with the breakdown
   (e.g. wound 41.2 m → tails 0.5 m → reserve 2.1 m → total 43.8 m). Metric: diameter in cm, length in m
   (2 decimals); imperial: diameter in inches, length in ft (2 decimals). The allowance amounts are fixed
   defaults.

### Settings panel (single place)

| Control | Type | Default |
|---|---|---|
| Diameter | number + unit label | 30 cm (metric) / 12 in (imperial) |
| Pins | slider + number, 12–400 | 200 |
| Thread colour | colour picker (+ board colour picker beside it) | `#000000` on `#f8f8f6` |
| Thread density | slider 0–100% | 50% |
| Solver | Greedy / Refine (Refine button + progress + Stop) | Greedy |
| Units | Metric / Imperial | Metric |
| Overlay | show pin numbers toggle | on |
| Mirror camera (Camera tab only — not shown in Photo mode) | toggle (preview and captured frame both mirrored) | on for a front camera, off for the rear |

Layout sketch:

```
┌─ From Threads ────────────────────────────────────────────────────────┐
│ Source: [ Camera ] [ Photo ]          ┌───────── board ─────────┐      │
│   ▸ live preview / photo thumbnail    │   pins + thread artwork │      │
│                                        └─────────────────────────┘      │
│ Settings            Outputs                                            │
│ Diameter [30] cm    Thread length  ≈ 40.2 m   (38.2 wound + 0.5 tails │
│                     + 5% reserve)                                       │
│ Pins     [200]      Pins used      87 of 200                           │
│ Thread   ■ #000000  Board ■ #f8f8f6 Pin sequence                       │
│ Density  [=== 50%]  1 → pin 47 → pin 112 → pin 19 → …  [Copy] [TXT]    │
│ Solver   Greedy ◉   [Refine]   [Show process ▶] [Print] [PNG 300 dpi]   │
│ Units    Metric ◉ Imperial ○                                           │
└────────────────────────────────────────────────────────────────────────┘
```

### Layout and states (designed in advance, one design — mockups in Open Design project «From Threads — layout mockups», file `mockups/from-threads-screens.html`)

Desktop: two columns — Source (tabs Camera / Photo) then Settings on the left; Artwork (stage + toolbar) then
Outputs on the right. Phone: one column, Artwork first, then Outputs, then Settings. Panels are cards with a
small uppercase title (Source · Settings · Artwork · Outputs).

- **Empty** — dashed board placeholder, outputs show dashes, `Use frame` and `Save PNG` disabled, `Choose photo…` live.
- **Camera, live** — live preview **and live artwork** (artwork and outputs already follow the stream; a small
  `live` marker on the stage). `Use frame` is the stop button — it freezes the frame and its sequence.
  Camera refused → message inside Source, photo route still live.
- **Camera, frozen** — the preview still shows the live camera (with a `Captured · live paused` marker), the
  artwork and outputs are frozen on the captured frame; `Go live` resumes generation from the stream.
- **Photo chosen** — thumbnail + `Wind this photo` / `Change…`; never live — one solve, re-solved on settings change.
- **Solving** — thin progress bar over the dimmed artwork (`Winding… 112 / 200 chords`); panel stays usable.
- **Ready** — artwork with pin numbers every 10th pin (1, 11, 21 …) when the overlay is on; toolbar
  `▶ Show process` … `Save PNG · 300 dpi`; Outputs: Thread length (with breakdown) · Windings · Pins used
  (K of N) · Pin sequence line (`1 → 47 → 112 → …`) with Copy · Download .txt · Print pattern sheet.
- **Show process** — `❚❚ Pause`, scrubber, `winding 81 / 200 · pin 47 → 112`, speed 1× / 4× / 16× / instant, `Done`;
  current pin ringed and current chord in the accent colour.

The mockup page is a visual reference only (its artwork is a small heart demo drawn in-page); the app's
own drawing code is `src/render.ts`.

### Palette (mellonis.ru — `site/src/app/globals.css`, `site/src/app/layout.tsx`)

The app's chrome takes the mellonis.ru palette verbatim and follows the OS scheme through `color-scheme: light dark`
+ `light-dark()`:

| Role | Light | Dark |
|---|---|---|
| page background (`--background`) | `#f8f8f6` | `#333333` |
| text (`--foreground`) | `#000000` | `#e0e0e0` |
| muted text (`--muted-foreground`) | `#5f5f5f` | `#b9b9b9` |
| accent (the site's contact pills) | `#1d4ed8` | `#60a5fa` |

Panels are `#ffffff` / `#3a3a3a` with a hairline border derived from the palette; the stage behind the artwork is
`#f1f1ee` / `#383838`. Font: **Literata** (the site's `next/font` face), with Georgia serif as fallback; monospace
only for the pin sequence and numbers.

The board colour and thread colour are the artwork's own physical colours (default `#f8f8f6` board, `#000000`
thread — the palette's light background and foreground) and are **not** switched by the OS scheme: a cream board
stays cream in dark mode, only the page around it darkens.

### Code shape

- `src/solver.ts` — pure: preprocess-independent geometry (pin positions, chord lengths, chord coverage),
  Greedy, Refine, sequence → length. Input: darkness map + params. Output: sequence + stats.
- `src/image.ts` — DOM side of source capture and preprocessing to a darkness map; accepts an
  already-decoded canvas/bitmap.
- `src/units.ts` — conversions and formatting (cm↔in, m↔ft, rounding rules).
- `src/solver.worker.ts` — the worker: message plumbing around `solver.ts`, progress and cancel.
- `src/render.ts` — artwork drawing on canvas; pattern sheet drawing; the replay animator (drawn
  incrementally with `requestAnimationFrame`, from the finished sequence).
- `src/main.ts` — panel wiring, debounce, worker client (request ids, stale-result dropping), state.
- `tests/` — solver tests: chord length formula, greedy determinism, budget respected, no forbidden moves,
  a synthetic image (e.g. a half-dark disc) produces a sequence whose rendered darkness correlates well with
  the target; length totals against the allowance rule; unit conversions; the worker protocol (stale ids
  dropped, cancel honoured, progress posted).

### Platform and units details (settled, the person can override)

- Desktop-first (laptop performance target); the layout collapses to one column on narrow screens with
  touch-sized controls, because a phone photo is a likely source. Camera asks for `facingMode: environment`,
  falling back to any camera.
- **Mirror camera** is an option in the Source panel on the Camera tab only (it is not shown in Photo mode —
  a photo file is taken as it is): when on, the preview and the captured frame are mirrored left-right, like a
  front-facing webcam looks; the artwork always matches the captured frame, so a mirrored capture yields the
  mirrored artwork. Default on for a front camera, off for the rear.
- **UI language: English only** for now; user-facing strings live in one place so another language can be
  added later.
- Unit switching converts the diameter and rounds it for display; the stored value stays in the unit it was
  entered in, so switching back and forth does not drift.
- The downloadable PNG is the clean artwork (no number overlay), print-grade at 300 DPI of the physical
  diameter (see Outputs).
- Two PNG exports: **Artwork** (print it as the finished piece) and, from the pattern sheet, the numbered
  board + sequence (print it to wind the piece by hand).
- Thread colour lighter than the board colour is allowed (gives a negative look) — the darkness map always
  drives the solver.

## Open items for the builder (not questions for the person)

- Exact coverage rasterisation (Bresenham with anti-aliased weight vs. sampled supersampled line).
- Ink-per-chord constant and blur radius; tune against a sample portrait.
- Per-pin penalty form/weight.
- `L` scaling with pin count, iteration budget for Refine.
- Whether preprocessing runs in the worker too (e.g. `OffscreenCanvas`/`createImageBitmap` inside it) or on
  the main thread before posting the darkness map; either way the main thread must stay responsive.
- Replay frame granularity and default duration (~20 s), speed steps.
- (Tests: Vitest, per the constraints.)
