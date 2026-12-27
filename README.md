# From Threads — photo string art

From Threads turns a picture into a string-art pattern: a circular **board** with a ring of **pins**, one **thread** wound from pin to pin, and the picture emerging where the thread is dense and where it is sparse. It runs entirely in the browser — no server, no runtime dependencies: start the camera or choose a photo, and the app gives back the artwork (on screen and as a 300 dpi PNG), the pin sequence (copyable, as a `.txt`, and on a printable pattern sheet) and the thread length with its allowance. The same picture and settings always give the same pin sequence.

## Words

- **board** — the circular disc the pins sit on; has a *diameter* and a *board colour*
- **pin** — a point on the circumference of the board; pins are numbered 1…N clockwise, pin 1 at the top
- **thread** — the wound line; has a *thread colour*, *thread density* and *thread length*
- **pin sequence** — the ordered list of pin numbers the thread visits (the reproduction instructions)
- **chord** — the straight thread between two pins

## Run

Node 22+.

```bash
npm i
npm run dev        # http://localhost:5173
npm test           # Vitest: 105 tests
npm run typecheck
npm run build      # production bundle in dist/
npm run preview    # serve the built dist/
```

The camera needs a secure context — `localhost` or HTTPS — because the browser only exposes `getUserMedia` there. A photo file works on any origin.

## Settings

- **Diameter** — the physical size of the board: 1–100 cm (metric) or 0.5–40 in (imperial); default 30 cm / 12 in
- **Pins** — pins on the circle, 12–400; default 200
- **Thread colour** — the thread's own colour (default `#000000`); a thread lighter than the board shows a negative of the picture
- **Board colour** — the board's fill (default `#f8f8f6`)
- **Thread density** — 0–100 %, which sets how many windings the board is allowed; default 50 %
- **Solver** — Greedy (default) or Refine; Refine runs an annealing pass over the current sequence with a progress bar and a Stop button
- **Units** — Metric (cm, m) or Imperial (in, ft)
- **Pin numbers** — overlay numbers every tenth pin around the rim; on by default
- **Mirror camera** — Camera tab only; mirrors the preview and the captured frame; on by default for a front camera, off for a rear camera
- **Source ghost** — the picture the sequence was solved from, drawn faintly under the thread; on by default, never exported
- **Winding ↺** — show the winding-direction marks in the pin sequence and the pattern sheet; on by default
- **Tone** (Source panel, both tabs) — Brightness (−100…+100), Contrast (50–200 %), Gamma (50–200 %), Detail (0–100 %: an unsharp mask after the blur, 0 = off)

## Source

- **Camera** — `Start camera` opens the stream; generation then runs continuously from the stream, the artwork and outputs following the latest solved frame. `Use frame` freezes the input and its solution (`Captured · live paused`) while the camera and its preview keep running; `Go live` resumes generation. The crop circle on the preview picks the square area the artwork is generated from (drag to move, corner to resize).
- **Photo** — `Choose photo…` (or drop a file anywhere on the page). A photo is never live: it is solved once and re-solved when a setting changes. The crop circle sits over the photo preview.
- **Drag & drop** — drop an image file anywhere on the page.

## Outputs

- **Artwork** — the stage canvas, with the Source ghost under the thread and the pin numbers in the overlay. `Save PNG · 300 dpi` writes the clean artwork at 300 dpi of the physical board (30 cm → 3543 px, 12 in → 3600 px, capped at 6000 px); the 300 dpi is written into the file as a `pHYs` chunk, so the PNG prints at the board's size. `Sheet PNG · 300 dpi` is the same render with the pin numbers — the numbered board.
- **Pin sequence** — numbered rows of at most 10 bare pin numbers, `↺` after a pin for a counter-clockwise turn at it (plain = clockwise). Copy to the clipboard, download as `.txt`, print the pattern sheet, or save the sheet PNG.
- **Thread length** — wound length (Σ chord lengths) + tails (2 × 25 cm; 2 × 10 in imperial) + reserve (5 % of wound), rounded up to the next 0.1 m (0.1 ft), shown with the breakdown.
- **Windings** — chords laid, against the density budget.
- **Pins used** — distinct pins the path touches, of N.
- **Show process** — replays the winding on the artwork canvas chord by chord in pin-sequence order, with the current pin highlighted: play/pause, a scrubber over the sequence, speed 1× / 4× / 16× / instant. Purely visual, from the finished sequence.

## How the solver works

- **Darkness map** — the crop square is resampled to a 256 × 256 map: centre square crop, grayscale luminance, a 1–99 % stretch, tone, a 3 × 3 blur, and a disc mask so pixels outside the board do not count. Darkness is 1 where the picture is darkest.
- **Chord coverage** — for every pair of pins, the pixels its chord crosses and their weights, precomputed once per (map size, pin count).
- **Greedy** — from the current pin, score every allowed chord by the residual error along it (Σ error·w) minus a small per-pin usage penalty, lay the best one, take its ink out of the residual, repeat until the budget `round(N · 2 · density / 100)` is spent or the best score is no longer positive. Ties go to the lowest pin.
- **Refine** — seeded 2-opt simulated annealing over the current pin path: reversing a stretch of the path keeps it one unbroken walk. Fixed iteration budget (20 000), mulberry32 PRNG, linear cooling; deterministic for a given seed.
- Everything runs in a module Web Worker. A newer request supersedes an older one (stale answers are dropped), progress is posted in chunks, and Refine can be cancelled.

## Project layout

| Path | What it is |
|---|---|
| `src/types.ts` | shared types: unit, darkness map, solve params, worker messages |
| `src/units.ts` | diameter conversion and clamping, the thread-length allowance, length formatting |
| `src/geometry.ts` | pin positions, chord steps and lengths, pair index, chord coverage |
| `src/preprocess.ts` | RGBA → darkness map: crop, grayscale, stretch, tone, blur, disc mask |
| `src/solver.ts` | winding budget, Greedy, Refine, sequence stats |
| `src/worker-core.ts` | chunked job loop: supersede, cancel, progress throttling, coverage cache |
| `src/solver.worker.ts` | the worker entry: hands the worker scope to worker-core |
| `src/worker-client.ts` | main-thread client: request ids, stale answers dropped, one pending job |
| `src/sequence.ts` | 1-based pin numbers, pins used, arrow line, winding turns, the `.txt` text |
| `src/sheet.ts` | the printable pattern sheet: numbered board SVG and sequence grid |
| `src/png.ts` | CRC-32 and a `pHYs` (DPI) chunk inserter |
| `src/render.ts` | export pixel size, thread width, replay clock, artwork and replay drawing |
| `src/camera.ts` | camera start and the default mirror choice for a facing mode |
| `src/image.ts` | video frame capture and photo decode to RGBA, with the optional square crop |
| `src/icons.ts` | inline Tabler icons for the buttons |
| `src/strings.ts` | every user-facing string |
| `src/main.ts` | state, panel wiring, debounce, live loop, replay animation, exports |
| `src/styles.css` | page styles and the light/dark palette |
| `tests/` | Vitest unit tests for the pure modules (105 tests) |
| `public/` | icons (SVG, PNG, ICO) and the self-hosted Literata font files |
| `scripts/make-icons.py` | regenerates the icons from one geometry (needs Pillow) |

## Docs

- Design spec: `docs/superpowers/specs/2026-12-27-from-threads-design.md`
- Implementation plan: `docs/superpowers/plans/2026-12-27-from-threads.md`
