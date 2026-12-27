/**
 * From Threads — page wiring.
 *
 * Settings state, the solver worker client, the photo flow (file or drop →
 * darkness map → solve), the camera's live mode (continuous generation from
 * the stream, Use frame / Go live), the "Show process" replay and the exports
 * (PNG at 300 dpi, pin sequence text, pattern sheet).
 */

import './styles.css';

import { startCamera } from './camera';
import type { CameraHandle } from './camera';
import { ICONS } from './icons';
import { captureFrame, centreCrop, clampCrop, decodeFile, decodeSize } from './image';
import type { CropRect, RgbaImage } from './image';
import { withDpi } from './png';
import { MAP_SIZE, darknessFromRgba } from './preprocess';
import { drawArtwork, drawReplayFrame, exportPixelSize, replayIndex } from './render';
import type { ArtworkSpec } from './render';
import { pinNumber, sequenceLine, sequenceText } from './sequence';
import { patternSheetHtml } from './sheet';
import { REFINE_ITERATIONS, sequenceStats, windingsBudget } from './solver';
import type { SequenceStats } from './solver';
import { T } from './strings';
import { DEFAULT_DIAMETER, MAX_DIAMETER, MIN_DIAMETER, clampDiameter, diameterUnit, formatLength, pinsRange, shownDiameter, threadLength } from './units';
import type { LengthAllowance } from './units';
import type { DarknessMap, Unit } from './types';
import { createSolverClient } from './worker-client';

/** Settings changes settle for this long before the board is solved again. */
const RESOLVE_DELAY_MS = 120;

/** Progress text is refreshed at most this often (the bar itself every event). */
const PROGRESS_TEXT_MS = 150;

/** One replay pass at 1×, in seconds (render.ts' replayIndex default). */
const REPLAY_SECONDS = 20;

/** "Copied" stays on the Copy button for this long (ms). */
const COPIED_MS = 1500;

/** How long to wait for the camera's first frame before asking again (ms). */
const LIVE_RETRY_MS = 100;

/** Source ghost opacity (R14): the picture the artwork was solved from, under the threads. */
const GHOST_ALPHA = 0.25;

type Phase = 'empty' | 'photo' | 'live' | 'frozen';
type Tab = 'camera' | 'photo';
type SolverKind = 'greedy' | 'refine';
type Job = 'idle' | 'solve' | 'refine';

const settings = {
  pins: 200,
  density: 50,
  diameter: DEFAULT_DIAMETER.metric, // stored in `diameterUnit`
  diameterUnit: 'metric' as Unit, // the unit the diameter was entered in
  unit: 'metric' as Unit, // the unit shown
  thread: '#000000',
  board: '#f8f8f6',
  overlay: true,
  mirror: true, // R16: the camera is mirrored by default (preview and capture)
  turns: true,
  ghost: true, // Source ghost: draw the picture the sequence came from under the threads (R14; on by default, R18)
  crop: null as CropRect | null, // R15: the live camera's crop square; null = the centre square
  photoCrop: null as CropRect | null, // R15: the chosen photo's crop square; null = the centre square
  // R21: tone applied to the darkness map after the 1–99 % stretch (defaults leave it unchanged);
  // R23: detail 0..1 is the unsharp mask after the blur (0 = off).
  tone: { brightness: 0, contrast: 1, gamma: 1, detail: 0 },
};

const state = {
  phase: 'empty' as Phase,
  tab: 'photo' as Tab,
  darkness: null as DarknessMap | null,
  /** The chosen photo's darkness map, kept so leaving the camera can restore it. */
  photoDarkness: null as DarknessMap | null,
  /** The chosen photo's pixels, so the Source ghost matches a restored photo solve (R14). */
  photoSource: null as RgbaImage | null,
  /**
   * R21: the source pixels the current darkness map was derived from — the
   * latest captured frame (live / frozen) or the decoded crop square (photo) —
   * so a tone change can re-derive the map without a new capture.
   */
  lastSource: null as RgbaImage | null,
  /** The chosen photo's file and its decoded size (≤ 1024): the crop ring's frame (R15). */
  photoFile: null as File | null,
  photoSize: null as { width: number; height: number } | null,
  sequence: [] as number[],
  solver: 'greedy' as SolverKind,
  job: 'idle' as Job,
  photoUrl: null as string | null,
};

/** The replay clock ("Show process"): active, playing, speed (Infinity = instant), elapsed seconds. */
const replay = {
  active: false,
  playing: false,
  speed: 1,
  elapsed: 0,
  index: 0,
  lastTs: 0,
  raf: 0,
  /** What the stage currently shows: the drawn index and the canvas backing size. */
  drawnIndex: -1,
  drawnW: 0,
  drawnH: 0,
};

/** The playing state the toggle button was last rendered with (the button is rebuilt only on a flip). */
let replayButtonPlaying: boolean | null = null;

/** The running camera stream, if any; `cameraStarting` while the permission prompt is open. */
let camera: CameraHandle | null = null;
let cameraStarting = false;
/** True while a live solve is in flight. */
let liveBusy = false;
let liveTimer: number | undefined;

/**
 * R14: the picture the current sequence was solved from — the captured frame
 * for live / frozen, the decoded photo for a photo — held in an offscreen
 * canvas of the capture's size (≤ 1024). Built eagerly with every new source:
 * the Source ghost box is on by default (R18), so it is nearly always shown.
 * Drawn as a ghost under the threads; never exported.
 */
let ghostImage: HTMLCanvasElement | null = null;
let ghostCtx: CanvasRenderingContext2D | null = null;
/** The ImageData the frame is copied into; reused while the source size stays the same. */
let ghostData: ImageData | null = null;

// ── DOM ────────────────────────────────────────────────────────────────────

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`From Threads: missing element #${id}`);
  return node as T;
}

const canvas = byId<HTMLCanvasElement>('artwork');
const ctx = canvas.getContext('2d');
const stage = byId<HTMLDivElement>('stage');
const stageEmpty = byId<HTMLDivElement>('stage-empty');
const busy = byId<HTMLDivElement>('busy');
const busyProgress = byId<HTMLProgressElement>('busy-progress');
const busyLabel = byId<HTMLSpanElement>('busy-label');
const busyDone = byId<HTMLSpanElement>('busy-done');
const busyTotal = byId<HTMLSpanElement>('busy-total');
const liveMark = byId<HTMLSpanElement>('live-mark');
const liveMarkText = byId<HTMLSpanElement>('live-mark-text');
const toolbarMain = byId<HTMLDivElement>('toolbar-main');
const toolbarReplay = byId<HTMLDivElement>('toolbar-replay');
const btnReplayToggle = byId<HTMLButtonElement>('btn-replay-toggle');
const btnReplayDone = byId<HTMLButtonElement>('btn-replay-done');
const replayScrub = byId<HTMLInputElement>('replay-scrub');
const replayText = byId<HTMLSpanElement>('replay-text');
const replaySpeedRadios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="replay-speed"]'));

const btnProcess = byId<HTMLButtonElement>('btn-process');
const btnSavePng = byId<HTMLButtonElement>('btn-save-png');
const btnCopy = byId<HTMLButtonElement>('btn-copy');
const btnTxt = byId<HTMLButtonElement>('btn-txt');
const btnSheet = byId<HTMLButtonElement>('btn-sheet');
const btnSheetPng = byId<HTMLButtonElement>('btn-sheet-png');
const btnRefine = byId<HTMLButtonElement>('btn-refine');
const btnStop = byId<HTMLButtonElement>('btn-stop');

const outLength = byId<HTMLDivElement>('out-length');
const outLengthSub = byId<HTMLDivElement>('out-length-sub');
const outWindings = byId<HTMLDivElement>('out-windings');
const outWindingsSub = byId<HTMLDivElement>('out-windings-sub');
const outPins = byId<HTMLDivElement>('out-pins');
const outPinsK = byId<HTMLSpanElement>('out-pins-k');
const outPinsN = byId<HTMLSpanElement>('out-pins-n');
const outPinsSub = byId<HTMLDivElement>('out-pins-sub');
const seqline = byId<HTMLDivElement>('seqline');
const turnsToggle = byId<HTMLInputElement>('turns-toggle');

const diameterInput = byId<HTMLInputElement>('diameter-input');
const diameterUnitEl = byId<HTMLSpanElement>('diameter-unit');
const diameterHint = byId<HTMLSpanElement>('diameter-hint');
const pinsHint = byId<HTMLSpanElement>('pins-hint');
const pinsRangeInput = byId<HTMLInputElement>('pins-range');
const pinsNum = byId<HTMLInputElement>('pins-num');
const threadColourInput = byId<HTMLInputElement>('thread-colour');
const threadHex = byId<HTMLElement>('thread-hex');
const boardColourInput = byId<HTMLInputElement>('board-colour');
const boardHex = byId<HTMLElement>('board-hex');
const densityRange = byId<HTMLInputElement>('density-range');
const densityVal = byId<HTMLElement>('density-val');
const toneTitle = byId<HTMLElement>('tone-title');
const brightnessLabel = byId<HTMLLabelElement>('brightness-label');
const contrastLabel = byId<HTMLLabelElement>('contrast-label');
const gammaLabel = byId<HTMLLabelElement>('gamma-label');
const detailLabel = byId<HTMLLabelElement>('detail-label');
const brightnessRange = byId<HTMLInputElement>('brightness-range');
const brightnessVal = byId<HTMLElement>('brightness-val');
const contrastRange = byId<HTMLInputElement>('contrast-range');
const contrastVal = byId<HTMLElement>('contrast-val');
const gammaRange = byId<HTMLInputElement>('gamma-range');
const gammaVal = byId<HTMLElement>('gamma-val');
const detailSlider = byId<HTMLInputElement>('detail-slider');
const detailVal = byId<HTMLElement>('detail-val');
const overlayToggle = byId<HTMLInputElement>('overlay-toggle');
const overlayState = byId<HTMLSpanElement>('overlay-state');
const mirrorToggle = byId<HTMLInputElement>('mirror-toggle');
const mirrorState = byId<HTMLSpanElement>('mirror-state');
const ghostToggle = byId<HTMLInputElement>('ghost-toggle');
const solverRadios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="solver"]'));
const unitRadios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="units"]'));

const fileInput = byId<HTMLInputElement>('file-input');
const photoPlaceholder = byId<HTMLDivElement>('photo-placeholder');
const photoPreview = byId<HTMLDivElement>('photo-preview');
const photoThumb = byId<HTMLImageElement>('photo-thumb');
const photoNameEl = byId<HTMLSpanElement>('photo-name');
const photoMeta = byId<HTMLSpanElement>('photo-meta');
const btnChoose = byId<HTMLButtonElement>('btn-choose');
const btnWind = byId<HTMLButtonElement>('btn-wind');
const btnChange = byId<HTMLButtonElement>('btn-change');
const btnCameraChoose = byId<HTMLButtonElement>('btn-camera-choose');
const btnFrame = byId<HTMLButtonElement>('btn-frame');
const video = byId<HTMLVideoElement>('camera-video');
const camFace = byId<HTMLDivElement>('cam-face');
const cameraPreview = byId<HTMLDivElement>('camera-preview');
const cameraCrop = byId<HTMLDivElement>('camera-crop');
const cameraCropHandle = byId<HTMLSpanElement>('camera-crop-handle');
const photoCrop = byId<HTMLDivElement>('photo-crop');
const photoCropHandle = byId<HTMLSpanElement>('photo-crop-handle');
const cameraLabel = byId<HTMLSpanElement>('camera-label');
const sourceError = byId<HTMLDivElement>('source-error');
const dropHint = byId<HTMLDivElement>('drop-hint');

const TABS: Tab[] = ['camera', 'photo'];
const tabButtons: Record<Tab, HTMLButtonElement> = { camera: byId('tab-camera'), photo: byId('tab-photo') };
const tabPanels: Record<Tab, HTMLElement> = { camera: byId('camera-body'), photo: byId('photo-body') };

// ── Crop circle (R15) ──────────────────────────────────────────────────────
//
// The square the artwork is generated from, drawn as a circle over the preview:
// the camera stream while live, the chosen photo on the Photo tab. Drag inside
// the circle to move it, the corner handle to resize it. The crop is a square
// in the source's own pixels — the circle's bounding square — so the picture
// inside the circle is exactly what the solver gets, never stretched.

/** How a frame maps onto its preview box: source pixels → CSS pixels. */
interface Fit {
  scale: number;
  offX: number;
  offY: number;
  frameW: number;
  frameH: number;
  /** Mirrored source: the frame's left edge shows on the right of the preview. */
  flip: boolean;
}

/** The fit of a `frameW × frameH` frame in a `boxW × boxH` preview (cover or contain). */
function fitOf(frameW: number, frameH: number, boxW: number, boxH: number, mode: 'cover' | 'contain', flip: boolean): Fit {
  const scale = mode === 'cover' ? Math.max(boxW / frameW, boxH / frameH) : Math.min(boxW / frameW, boxH / frameH);
  return { scale, offX: (boxW - frameW * scale) / 2, offY: (boxH - frameH * scale) / 2, frameW, frameH, flip };
}

/** The crop's rectangle on screen, in CSS pixels inside the preview box. */
function cropBox(crop: CropRect, fit: Fit): { left: number; top: number; size: number } {
  const left = fit.offX + (fit.flip ? fit.frameW - crop.x - crop.size : crop.x) * fit.scale;
  return { left, top: fit.offY + crop.y * fit.scale, size: crop.size * fit.scale };
}

/** The crop a screen rectangle stands for: the inverse of cropBox. */
function boxCrop(left: number, top: number, size: number, fit: Fit): CropRect {
  const x = (left - fit.offX) / fit.scale;
  const y = (top - fit.offY) / fit.scale;
  return { x: fit.flip ? fit.frameW - x - size : x, y, size };
}

/** What a crop ring needs to know about its source. */
interface CropRingSource {
  /** The frame → preview fit, or null while the ring cannot be shown. */
  fit(): Fit | null;
  /** The crop to show (clamped to the frame). */
  crop(): CropRect;
  /** A drag or a key press chose a new crop (already clamped by the ring). */
  set(crop: CropRect): void;
  /** False while the ring is shown but inert (a frozen camera frame). */
  active(): boolean;
}

/**
 * Wire a crop ring: pointer drag inside the circle moves it, the handle resizes
 * it, arrow keys move it and +/- resize it while it has focus. The ring is
 * always a square in the source's pixels, so it stays a circle on screen.
 */
function bindCropRing(
  ring: HTMLDivElement,
  handle: HTMLSpanElement,
  boxEl: HTMLElement,
  src: CropRingSource,
): { render(): void } {
  /** A drag in progress: which gesture, where the pointer started, where the ring was. */
  let drag: {
    mode: 'move' | 'size';
    id: number;
    left: number;
    top: number;
    size: number;
    px: number;
    py: number;
    fit: Fit;
  } | null = null;

  function render(): void {
    const fit = src.fit();
    ring.hidden = fit === null;
    if (!fit) {
      drag = null; // the source went away mid-drag: end the gesture with it
      return;
    }
    const box = cropBox(src.crop(), fit);
    ring.style.left = `${box.left}px`;
    ring.style.top = `${box.top}px`;
    ring.style.width = `${box.size}px`;
    ring.style.height = `${box.size}px`;
    const inert = !src.active();
    ring.classList.toggle('inert', inert);
    ring.tabIndex = inert ? -1 : 0;
  }

  function onDown(e: PointerEvent): void {
    if (!src.active() || e.button !== 0) return;
    const fit = src.fit();
    if (!fit) return;
    e.preventDefault();
    const crop = src.crop();
    const box = cropBox(crop, fit);
    const rect = boxEl.getBoundingClientRect();
    drag = {
      mode: e.target === handle ? 'size' : 'move',
      id: e.pointerId,
      left: box.left,
      top: box.top,
      size: crop.size,
      px: e.clientX - rect.left,
      py: e.clientY - rect.top,
      fit,
    };
    try {
      ring.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone (or synthetic): the drag still works without capture */
    }
    ring.focus({ preventScroll: true });
  }

  function onMove(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.id) return;
    // The source can go away between two moves (a frozen frame, a closed tab, a
    // hidden ring): the gesture ends here rather than dragging a hidden circle.
    if (!src.active() || !src.fit()) {
      endDrag();
      return;
    }
    e.preventDefault();
    const fit = drag.fit;
    const rect = boxEl.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    if (drag.mode === 'move') {
      const next = boxCrop(drag.left + (px - drag.px), drag.top + (py - drag.py), drag.size, fit);
      src.set(clampCrop(next, fit.frameW, fit.frameH));
    } else {
      // The handle drags the corner; the ring's top-left stays where it is on screen.
      const size = Math.max(px - drag.left, py - drag.top, 0) / fit.scale;
      src.set(clampCrop(boxCrop(drag.left, drag.top, size, fit), fit.frameW, fit.frameH));
    }
    render();
  }

  /** End the gesture: drop the drag and, if held, the pointer capture. */
  function endDrag(): void {
    if (!drag) return;
    const id = drag.id;
    drag = null;
    try {
      if (ring.hasPointerCapture(id)) ring.releasePointerCapture(id);
    } catch {
      /* the pointer is already gone */
    }
  }

  function onUp(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.id) return;
    endDrag();
  }

  /** Capture can be lost without a pointerup (the element hidden, the pointer cancelled): end the drag. */
  function onLostCapture(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
  }

  function onKey(e: KeyboardEvent): void {
    if (!src.active()) return;
    const fit = src.fit();
    if (!fit) return;
    const step = 0.02 * Math.min(fit.frameW, fit.frameH); // 2 % of the frame
    const crop = src.crop();
    let next: CropRect;
    switch (e.key) {
      case 'ArrowLeft':
        next = { ...crop, x: crop.x + (fit.flip ? step : -step) };
        break;
      case 'ArrowRight':
        next = { ...crop, x: crop.x + (fit.flip ? -step : step) };
        break;
      case 'ArrowUp':
        next = { ...crop, y: crop.y - step };
        break;
      case 'ArrowDown':
        next = { ...crop, y: crop.y + step };
        break;
      case '+':
      case '=':
        // resize about the circle's centre
        next = { ...crop, x: crop.x - step / 2, y: crop.y - step / 2, size: crop.size + step };
        break;
      case '-':
      case '_':
        next = { ...crop, x: crop.x + step / 2, y: crop.y + step / 2, size: crop.size - step };
        break;
      default:
        return;
    }
    e.preventDefault();
    src.set(clampCrop(next, fit.frameW, fit.frameH));
    render();
  }

  ring.addEventListener('pointerdown', onDown);
  ring.addEventListener('pointermove', onMove);
  ring.addEventListener('pointerup', onUp);
  ring.addEventListener('pointercancel', onUp);
  ring.addEventListener('lostpointercapture', onLostCapture);
  ring.addEventListener('keydown', onKey);
  return { render };
}

/** The camera ring: over the live stream (mirrored with it), inert while frozen. */
const cameraRing = bindCropRing(cameraCrop, cameraCropHandle, cameraPreview, {
  fit() {
    if (state.tab !== 'camera' || camera === null) return null;
    const fw = video.videoWidth;
    const fh = video.videoHeight;
    const bw = cameraPreview.clientWidth;
    const bh = cameraPreview.clientHeight;
    if (!fw || !fh || bw < 2 || bh < 2) return null;
    // the video is object-fit: contain, and shown mirrored when the mirror box is on
    return fitOf(fw, fh, bw, bh, 'contain', settings.mirror);
  },
  crop() {
    const fw = video.videoWidth;
    const fh = video.videoHeight;
    if (!fw || !fh) return { x: 0, y: 0, size: 0 };
    return settings.crop ? clampCrop(settings.crop, fw, fh) : centreCrop(fw, fh);
  },
  set(crop) {
    settings.crop = crop; // the next live frame is captured from here
  },
  active() {
    return state.phase === 'live';
  },
});

/** The photo ring: over the decoded photo on the Photo tab. */
const photoRing = bindCropRing(photoCrop, photoCropHandle, photoPreview, {
  fit() {
    const size = state.photoSize;
    if (state.tab !== 'photo' || state.phase !== 'photo' || !size || photoPreview.hidden) return null;
    const bw = photoPreview.clientWidth;
    const bh = photoPreview.clientHeight;
    if (bw < 2 || bh < 2) return null;
    return fitOf(size.width, size.height, bw, bh, 'contain', false); // the photo is object-fit: contain
  },
  crop() {
    const size = state.photoSize;
    if (!size) return { x: 0, y: 0, size: 0 };
    return settings.photoCrop ? clampCrop(settings.photoCrop, size.width, size.height) : centreCrop(size.width, size.height);
  },
  set(crop) {
    settings.photoCrop = crop;
    schedulePhotoCropSolve(); // the artwork is solved from the new square (debounced)
  },
  active() {
    return state.phase === 'photo';
  },
});

/** Draw both crop rings where their sources are now. */
function renderCrops(): void {
  cameraRing.render();
  photoRing.render();
}

cameraCrop.setAttribute('aria-label', T.cropCircle);
photoCrop.setAttribute('aria-label', T.cropCircle);

// ── Worker ─────────────────────────────────────────────────────────────────

const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
const client = createSolverClient(worker);

// ── Small helpers ──────────────────────────────────────────────────────────

/** True once a sequence has at least one chord. */
function hasChords(): boolean {
  return state.sequence.length >= 2;
}

/** The board diameter in the unit shown (rounded, drift-free). */
function displayDiameter(): number {
  return shownDiameter(settings.diameter, settings.diameterUnit, settings.unit);
}

/** The board diameter in millimetres (R24): cm × 10, inches × 25.4. */
function displayDiameterMm(): number {
  return displayDiameter() * (settings.unit === 'metric' ? 10 : 25.4);
}

/**
 * Keep the pixels a solve was fed from as the source ghost. The canvas, its
 * context and the ImageData are reused: a new frame of the same size (every
 * live frame at 1024 px) is a plain copy into the existing buffer; a new size
 * (a photo, a different camera) resizes the canvas and reallocates the buffer.
 */
function setGhostSource(img: RgbaImage | null): void {
  if (!img) {
    ghostImage = null;
    ghostCtx = null;
    ghostData = null;
    return;
  }
  if (!ghostImage) ghostImage = document.createElement('canvas');
  const canvas = ghostImage;
  if (canvas.width !== img.width || canvas.height !== img.height) {
    canvas.width = img.width;
    canvas.height = img.height;
    ghostData = null; // the old buffer holds the old size
  }
  if (!ghostCtx) ghostCtx = canvas.getContext('2d');
  if (!ghostCtx) {
    ghostImage = null;
    ghostCtx = null;
    ghostData = null;
    return;
  }
  if (!ghostData) ghostData = ghostCtx.createImageData(img.width, img.height);
  ghostData.data.set(img.rgba);
  ghostCtx.putImageData(ghostData, 0, 0);
}

/** The ghost the screen drawing adds when the Source ghost box is on (never the export). */
function ghostOf(): ArtworkSpec['ghost'] {
  return settings.ghost && ghostImage ? { image: ghostImage, alpha: GHOST_ALPHA } : undefined;
}

/**
 * Resolve a CSS custom property to a computed colour. The palette is made of
 * `light-dark()` values, which only resolve when they are used, so a probe
 * element's computed `color` is read instead of the property text.
 */
function cssColour(name: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  probe.style.display = 'none';
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

function showError(message: string): void {
  sourceError.textContent = message;
  sourceError.hidden = false;
}

function clearError(): void {
  sourceError.textContent = '';
  sourceError.hidden = true;
}

/** Replace a button's icon and label (the icon is the inline Tabler SVG from src/icons.ts, R12). */
function setButton(btn: HTMLButtonElement, icon: string, label: string): void {
  btn.textContent = '';
  const slot = document.createElement('span');
  slot.className = 'ic';
  slot.innerHTML = ICONS[icon] ?? '';
  btn.append(slot, document.createTextNode(label));
}

// ── Artwork ────────────────────────────────────────────────────────────────

function makeSpec(sequence: number[]): ArtworkSpec {
  return {
    pins: settings.pins,
    sequence,
    board: settings.board,
    thread: settings.thread,
    accent: cssColour('--hl'),
    diameter: displayDiameter(),
    unit: settings.unit,
    showNumbers: settings.overlay,
    pinDot: cssColour('--ink-muted'),
  };
}

/** The sized stage: the 2D context and the board square inside the backing store. */
interface Stage {
  c: CanvasRenderingContext2D;
  w: number;
  h: number;
  px: number;
}

/** Size the canvas to its CSS box × devicePixelRatio; null while it is hidden or has no box. */
function stageCanvas(): Stage | null {
  if (!ctx || canvas.hidden) return null;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  if (cssW < 2 || cssH < 2) return null;

  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(cssW * dpr));
  const h = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { c: ctx, w, h, px: Math.min(w, h) };
}

/** Clear the stage and run `draw` on the centred board square. */
function paintStage(s: Stage, draw: (c: CanvasRenderingContext2D, px: number) => void): void {
  s.c.setTransform(1, 0, 0, 1, 0, 0);
  s.c.clearRect(0, 0, s.w, s.h);
  s.c.save();
  s.c.translate((s.w - s.px) / 2, (s.h - s.px) / 2);
  draw(s.c, s.px);
  s.c.restore();
}

/** Size the canvas to its CSS box × devicePixelRatio and run `draw` on the board square. */
function withStageCanvas(draw: (c: CanvasRenderingContext2D, px: number) => void): void {
  const s = stageCanvas();
  if (s) paintStage(s, draw);
}

/** Draw the current sequence (the bare board when empty), or the replay frame while replaying. */
function drawNow(): void {
  if (replay.active) {
    // A resize / colour / diameter change while replaying redraws the same winding.
    drawReplay(true);
    return;
  }
  // The screen path carries the source ghost when the checkbox is on; replays and exports never do.
  withStageCanvas((c, px) => drawArtwork(c, px, { ...makeSpec(state.sequence), ghost: ghostOf() }));
}

/**
 * One replay frame at the current replay index (drawReplayFrame hides the
 * ghost; the pin numbers follow the overlay checkbox). Nothing is redrawn
 * while the index and the canvas backing size are unchanged; `force` redraws
 * anyway (resize, colour, Done, speed).
 */
function drawReplay(force = false): void {
  const s = stageCanvas();
  if (!s) return;
  if (!force && replay.drawnIndex === replay.index && replay.drawnW === s.w && replay.drawnH === s.h) return;
  paintStage(s, (c, px) => drawReplayFrame(c, px, makeSpec(state.sequence), replay.index));
  replay.drawnIndex = replay.index;
  replay.drawnW = s.w;
  replay.drawnH = s.h;
}

/** Empty-state placeholder, the canvas and the live marker. */
function updateStage(): void {
  const empty = state.phase === 'empty';
  stageEmpty.hidden = !empty;
  canvas.hidden = empty;

  const live = state.phase === 'live' || state.phase === 'frozen';
  liveMark.hidden = !live;
  liveMarkText.textContent = state.phase === 'frozen' ? T.capturedPaused : T.live;
}

// ── Outputs ────────────────────────────────────────────────────────────────

function updateOutputs(): void {
  const sequence = state.sequence;
  const stats = sequenceStats(sequence, settings.pins);
  const allowance = sequence.length >= 2 ? threadLength(displayDiameter() * stats.woundFactor, settings.unit) : null;
  renderOutputs(sequence, stats, allowance);
  refreshControls();
}

function renderOutputs(sequence: number[], stats: SequenceStats, allowance: LengthAllowance | null): void {
  const unit = settings.unit;
  const has = sequence.length >= 2;

  if (allowance) {
    outLength.textContent = `${T.approx} ${formatLength(allowance.total, unit)}`;
    outLength.classList.remove('dim');
    outLengthSub.textContent = T.threadLengthBreakdown(
      formatLength(allowance.wound, unit),
      formatLength(allowance.tails, unit),
      formatLength(allowance.reserve, unit),
    );
  } else {
    outLength.textContent = T.noValue;
    outLength.classList.add('dim');
    outLengthSub.textContent = T.threadLengthEmpty;
  }

  outWindings.textContent = String(has ? stats.windings : 0);
  outWindings.classList.toggle('dim', !has);
  outWindingsSub.textContent = has
    ? T.windingsBudgetSub(settings.density, windingsBudget(settings.pins, settings.density))
    : T.windingsEmpty;

  outPinsK.textContent = String(has ? stats.pinsUsed : 0);
  outPinsN.textContent = T.ofPins(settings.pins);
  outPins.classList.toggle('dim', !has);
  outPinsSub.textContent = T.pinsUsedSub(settings.pins);

  seqline.textContent = sequenceLine(sequence, 7);
  seqline.classList.toggle('dim', !has);
}

// ── Controls, busy state, errors ───────────────────────────────────────────

function refreshControls(): void {
  const has = hasChords();
  const hasPhoto = state.photoUrl !== null;

  // Replay starts from a still sequence: while live the artwork keeps changing.
  btnProcess.disabled = !has || state.phase === 'live';
  btnSavePng.disabled = !has || pngBusy;
  btnCopy.disabled = !has;
  btnTxt.disabled = !has;
  btnSheet.disabled = !has;
  btnSheetPng.disabled = !has || pngBusy;
  // Refine works on one captured frame, not on a stream that keeps generating.
  btnRefine.disabled = !has || state.darkness === null || state.job !== 'idle' || state.phase === 'live';
  btnStop.hidden = state.job !== 'refine';

  photoPlaceholder.hidden = hasPhoto;
  photoPreview.hidden = !hasPhoto;
  btnChoose.hidden = hasPhoto;
  btnChange.hidden = !hasPhoto;
  btnWind.hidden = !hasPhoto || has;
  btnWind.disabled = state.job === 'solve';
  photoMeta.hidden = !hasPhoto;
  renderCrops(); // the photo ring appears with the photo preview (R15)
}

let lastProgressText = 0;

function showBusy(label: string, total: number): void {
  lastProgressText = 0;
  busyLabel.textContent = label;
  busyDone.textContent = '0';
  busyTotal.textContent = String(Math.max(0, total));
  busyProgress.max = total > 0 ? total : 1;
  busyProgress.value = 0;
  busy.hidden = false;
  stage.classList.add('busy');
}

function hideBusy(): void {
  busy.hidden = true;
  stage.classList.remove('busy');
}

function showProgress(done: number, total: number): void {
  const max = total > 0 ? total : 1;
  busyProgress.max = max;
  busyProgress.value = Math.min(Math.max(done, 0), max);

  const now = performance.now();
  if (now - lastProgressText >= PROGRESS_TEXT_MS || done >= total) {
    lastProgressText = now;
    busyDone.textContent = String(Math.max(0, done));
    busyTotal.textContent = String(Math.max(0, total));
  }
}

function syncSolverRadios(): void {
  for (const radio of solverRadios) radio.checked = radio.value === state.solver;
}

function applyResult(sequence: number[], solver: SolverKind): void {
  // While the stream generates, only a liveStep answer may change the sequence.
  // Live entry cancels pending photo/refine work; anything still arriving is ignored.
  if (state.phase === 'live') return;
  state.job = 'idle';
  state.solver = solver;
  state.sequence = sequence;
  hideBusy();
  syncSolverRadios();
  // A new sequence replaces the one being replayed: leave replay, draw the clean artwork.
  if (replay.active) exitReplay();
  else drawNow();
  updateOutputs();
}

/** A live solve finished: replace the shown sequence and refresh the outputs (live marker stays). */
function applyLiveResult(sequence: number[]): void {
  state.job = 'idle';
  state.solver = 'greedy';
  state.sequence = sequence;
  hideBusy();
  syncSolverRadios();
  if (replay.active) exitReplay();
  else drawNow();
  updateOutputs();
}

function fail(message: string): void {
  state.job = 'idle';
  hideBusy();
  syncSolverRadios();
  showError(T.solveError(message));
  refreshControls();
}

// ── Solving ────────────────────────────────────────────────────────────────

let solveTimer: number | undefined;

function cancelPendingSolve(): void {
  if (solveTimer !== undefined) {
    window.clearTimeout(solveTimer);
    solveTimer = undefined;
  }
}

/**
 * R21: a tone re-derive is still inside its beat (its timer is pending), so
 * `state.darkness` was derived with the previous tone. Apply it now — exactly
 * as scheduleToneSolve would have — before a second control (pins, density,
 * refine) supersedes the tone re-solve. Live takes a fresh frame anyway.
 */
function rederiveToneIfPending(): void {
  if (toneTimer === undefined) return;
  cancelToneSolve();
  if (state.phase !== 'photo' && state.phase !== 'frozen') return;
  const src = state.lastSource;
  if (!src) return;
  state.darkness = darknessFromRgba(src.rgba, src.width, src.height, MAP_SIZE, settings.tone);
  if (state.phase === 'photo') state.photoDarkness = state.darkness;
}

/** Debounced re-solve after a settings change that affects the solver. */
function reschedule(): void {
  cancelPendingSolve();
  rederiveToneIfPending(); // a pending tone re-solve is superseded by this one — with the new tone
  if (state.phase !== 'live' && !state.darkness) return;
  solveTimer = window.setTimeout(() => {
    solveTimer = undefined;
    // A settings change returns to Greedy.
    state.solver = 'greedy';
    syncSolverRadios();
    if (state.phase === 'live') {
      // Live: take a fresh frame at once, superseding a solve in flight.
      liveStep(true);
      return;
    }
    if (!state.darkness) return;
    startSolve();
  }, RESOLVE_DELAY_MS);
}

function startSolve(): void {
  if (state.phase === 'live') {
    liveStep(true);
    return;
  }
  const darkness = state.darkness;
  if (!darkness) return;
  cancelPendingSolve();
  clearError();
  liveBusy = false; // a photo/frozen solve supersedes any live solve in flight
  state.job = 'solve';
  showBusy(T.solving, windingsBudget(settings.pins, settings.density));
  refreshControls();
  client.solve(
    darkness,
    { pins: settings.pins, density: settings.density },
    {
      onProgress: showProgress,
      onResult(sequence) {
        applyResult(sequence, 'greedy');
      },
      onError: fail,
    },
  );
}

function startRefine(): void {
  rederiveToneIfPending(); // refine must use the tone just set, not the one before the beat
  const darkness = state.darkness;
  if (state.phase === 'live' || !darkness || !hasChords()) {
    syncSolverRadios();
    return;
  }
  cancelPendingSolve();
  clearError();
  liveBusy = false; // refine supersedes any live solve in flight
  state.job = 'refine';
  showBusy(T.refining, REFINE_ITERATIONS);
  refreshControls();
  client.refine(state.sequence, darkness, settings.pins, 1, {
    onProgress: showProgress,
    onResult(sequence) {
      applyResult(sequence, 'refine');
    },
    onError: fail,
  });
}

function stopRefine(): void {
  if (state.job !== 'refine') return;
  client.cancel();
  state.job = 'idle';
  hideBusy();
  syncSolverRadios();
  refreshControls();
}

// ── Camera live mode ───────────────────────────────────────────────────────
//
// The one rule: while the camera is on, generation runs continuously from the
// stream with nothing to press. Use frame stops generation from the stream and
// freezes the frame and its sequence — the camera keeps running and its preview
// keeps showing the camera output; Go live resumes.

/** The preview is mirrored left-right when the mirror checkbox is on (capture mirrors too). */
function applyMirror(): void {
  video.classList.toggle('mirror', settings.mirror);
  renderCrops(); // the crop ring follows its picture on screen (R15)
}

/** The camera panel's button and label follow the phase: Start camera / Use frame / Go live. */
function updateCameraUi(): void {
  if (state.phase === 'live') setButton(btnFrame, 'player-stop', T.useFrame);
  else if (state.phase === 'frozen') setButton(btnFrame, 'player-play', T.goLive);
  else if (cameraStarting) setButton(btnFrame, 'camera', T.startingCamera);
  else setButton(btnFrame, 'camera', T.startCamera);
  btnFrame.disabled = cameraStarting;
  btnFrame.classList.toggle('primary', state.phase !== 'frozen');

  video.hidden = camera === null;
  camFace.hidden = camera !== null;
  cameraLabel.textContent = camera ? T.cameraLive : T.cameraOff;
  cameraPreview.classList.toggle('frozen', state.phase === 'frozen');
  renderCrops(); // shown while the camera runs, inert while frozen (R15)
}

/** Ask for the camera and start generating from its stream. */
async function openCamera(): Promise<void> {
  if (camera || cameraStarting) return;
  cameraStarting = true;
  clearError();
  updateCameraUi();
  try {
    const handle = await startCamera(video);
    cameraStarting = false;
    camera = handle;
    // R16: mirroring is the person's setting (on by default) — the device does not override it.
    mirrorToggle.checked = settings.mirror;
    mirrorState.textContent = settings.mirror ? T.on : T.off;
    applyMirror();
    if (state.tab !== 'camera') {
      // The Camera tab was left while the permission prompt was open.
      stopCamera();
      return;
    }
    clearError();
    // Supersede any photo solve or refine still in flight before the stream takes over.
    client.cancel();
    state.phase = 'live';
    state.solver = 'greedy';
    syncSolverRadios();
    state.job = 'idle';
    hideBusy();
    updateCameraUi();
    updateStage();
    updateOutputs();
    liveStep();
  } catch {
    cameraStarting = false;
    camera = null;
    // The message belongs to the Camera tab; on the photo tab the failure is silent.
    if (state.tab === 'camera') showError(T.cameraError);
    updateCameraUi();
  }
}

/** Stop the stream (switching to Photo, or a photo chosen from the Camera tab). */
function stopCamera(): void {
  if (camera) {
    camera.stop();
    camera = null;
  }
  video.srcObject = null;
  cancelLive();
  updateCameraUi();
}

/** Wait for the video to deliver a frame, then try the live step again. */
function scheduleLiveRetry(): void {
  if (liveTimer !== undefined) return;
  liveTimer = window.setTimeout(() => {
    liveTimer = undefined;
    if (state.phase === 'live') liveStep();
  }, LIVE_RETRY_MS);
}

function cancelLive(): void {
  liveBusy = false;
  if (liveTimer !== undefined) {
    window.clearTimeout(liveTimer);
    liveTimer = undefined;
  }
}

/**
 * R15: the frame is captured from the crop square only — the circle's square,
 * or the centre square until the ring is moved. The darkness map, the ghost,
 * the thumbnail and the solve all come from it.
 */
function tryCapture(): RgbaImage | null {
  try {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    return captureFrame(video, settings.mirror, 1024, settings.crop ?? centreCrop(vw, vh));
  } catch {
    return null;
  }
}

/** R15: when the stream's frame size changes, keep the crop square inside it. */
function syncCameraCrop(): void {
  const fw = video.videoWidth;
  const fh = video.videoHeight;
  if (!fw || !fh) return;
  if (settings.crop) settings.crop = clampCrop(settings.crop, fw, fh);
  cameraRing.render();
}

/**
 * One live step: grab the current video frame, solve it, and on the answer
 * apply the sequence and immediately take the next frame (latest frame wins;
 * one solve at a time, unless `force` — a settings change or Go live that
 * supersedes the solve in flight).
 */
function liveStep(force = false): void {
  if (state.phase !== 'live' || !camera) return;
  if (liveBusy && !force) return;
  if (video.readyState < 2 || video.videoWidth < 1) {
    scheduleLiveRetry();
    return;
  }
  const img = tryCapture();
  if (!img) {
    scheduleLiveRetry();
    return;
  }
  state.lastSource = img;
  state.darkness = darknessFromRgba(img.rgba, img.width, img.height, MAP_SIZE, settings.tone);
  liveBusy = true;
  client.solve(
    state.darkness,
    { pins: settings.pins, density: settings.density },
    {
      onResult(sequence) {
        liveBusy = false;
        // A solve that was in flight when Use frame was pressed becomes the frozen result.
        if (state.phase !== 'live' && state.phase !== 'frozen') return;
        setGhostSource(img); // R14: the frame this sequence was solved from
        applyLiveResult(sequence);
        if (state.phase === 'live') liveStep();
      },
      onError() {
        liveBusy = false;
        if (state.phase === 'live') liveStep();
      },
    },
  );
}

/**
 * Use frame: stop generating from the stream and freeze the frame and its
 * sequence. The camera keeps running and the preview keeps showing it; the
 * stream is simply no longer an input to generation until Go live.
 */
function useFrame(): void {
  if (state.phase !== 'live') return;
  state.phase = 'frozen';
  // A normal solve in flight is not cancelled: it may complete and be applied as the frozen result.
  updateStage();
  updateCameraUi();
  refreshControls();
}

/** Go live: resume generating from the stream, discarding the frozen capture. */
function goLive(): void {
  if (state.phase !== 'frozen' || !camera) return;
  // A refine still running on the frozen frame is dropped: the stream takes over (Greedy).
  if (state.job !== 'idle') {
    client.cancel();
    state.job = 'idle';
    hideBusy();
  }
  state.solver = 'greedy';
  syncSolverRadios();
  state.phase = 'live';
  updateStage();
  updateCameraUi();
  refreshControls();
  liveStep(true);
}

function enterCameraTab(): void {
  cancelPhotoCrop(); // a pending photo-crop solve belongs to the Photo tab
  if (!camera && !cameraStarting) void openCamera();
}

/** Leaving the Camera tab stops the stream and puts the photo (or the empty state) back. */
function leaveCameraTab(): void {
  const wasLive = state.phase === 'live' || state.phase === 'frozen';
  cancelLive();
  stopCamera();
  if (!wasLive) return;

  if (state.job !== 'idle') {
    client.cancel();
    state.job = 'idle';
    hideBusy();
  }
  state.solver = 'greedy';
  syncSolverRadios();
  if (state.photoDarkness) {
    // Back to the chosen photo: its darkness map is still there, re-derived
    // with the current tone (R21), and solved again.
    state.darkness = state.photoSource
      ? darknessFromRgba(state.photoSource.rgba, state.photoSource.width, state.photoSource.height, MAP_SIZE, settings.tone)
      : state.photoDarkness;
    state.photoDarkness = state.darkness;
    state.lastSource = state.photoSource;
    setGhostSource(state.photoSource); // R14: the ghost is the photo, not the last camera frame
    state.phase = 'photo';
    state.sequence = [];
    updateCameraUi();
    updateStage();
    updateOutputs();
    drawNow();
    startSolve();
    return;
  }
  state.darkness = null;
  state.lastSource = null;
  state.phase = 'empty';
  state.sequence = [];
  updateCameraUi();
  updateStage();
  updateOutputs();
  drawNow();
}

// ── Replay ("Show process") ────────────────────────────────────────────────

/** Number of windings (chords) in the current sequence. */
function replayWindings(): number {
  return Math.max(0, state.sequence.length - 1);
}

/** The elapsed replay time (s) at which replayIndex shows `index` at `speed`. */
function elapsedForIndex(index: number, speed: number): number {
  const windings = replayWindings();
  if (windings <= 0 || !Number.isFinite(speed)) return 0;
  return (Math.min(Math.max(index, 0), windings) / windings) * REPLAY_SECONDS / speed;
}

function syncReplaySpeedRadios(): void {
  const value = Number.isFinite(replay.speed) ? String(replay.speed) : 'instant';
  for (const radio of replaySpeedRadios) radio.checked = radio.value === value;
}

function stopReplayLoop(): void {
  if (replay.raf) {
    cancelAnimationFrame(replay.raf);
    replay.raf = 0;
  }
}

function startReplayLoop(): void {
  if (!replay.active || replay.raf || !replay.playing) return;
  replay.lastTs = 0;
  replay.raf = requestAnimationFrame(replayTick);
}

function replayTick(ts: number): void {
  replay.raf = 0;
  if (!replay.active || !replay.playing) return;
  if (replay.lastTs === 0) replay.lastTs = ts;
  replay.elapsed += Math.max(0, (ts - replay.lastTs) / 1000);
  replay.lastTs = ts;

  const windings = replayWindings();
  let index = replayIndex(replay.elapsed, windings, replay.speed);
  if (index >= windings) {
    // The end: the last winding is shown and the clock stops (Play restarts from 0).
    index = windings;
    replay.elapsed = elapsedForIndex(windings, replay.speed);
    replay.playing = false;
  }
  replay.index = index;
  drawReplay();
  updateReplayUi();
  if (replay.playing) replay.raf = requestAnimationFrame(replayTick);
}

function updateReplayUi(): void {
  const windings = replayWindings();
  const index = Math.min(Math.max(replay.index, 0), windings);
  const max = String(windings);
  const value = String(index);
  if (replayScrub.max !== max) replayScrub.max = max;
  if (replayScrub.value !== value) replayScrub.value = value;
  replayScrub.disabled = windings === 0;

  const sequence = state.sequence;
  const text =
    sequence.length >= 2 && index + 1 < sequence.length
      ? T.windingPin(index, windings, pinNumber(sequence[index]), pinNumber(sequence[index + 1]))
      : T.winding(index, windings);
  if (replayText.textContent !== text) replayText.textContent = text;

  // The toggle's icon and label are rebuilt only when playing flips, not on every tick.
  if (replayButtonPlaying !== replay.playing) {
    replayButtonPlaying = replay.playing;
    setButton(btnReplayToggle, replay.playing ? 'player-pause' : 'player-play', replay.playing ? T.pause : T.play);
  }
}

function enterReplay(): void {
  if (!hasChords() || state.phase === 'live' || replay.active) return;
  stopReplayLoop();
  replay.active = true;
  replay.playing = true;
  replay.speed = 1;
  replay.elapsed = 0;
  replay.index = 0;
  replay.lastTs = 0;
  replay.drawnIndex = -1;
  replayButtonPlaying = null;
  syncReplaySpeedRadios();
  toolbarMain.hidden = true;
  toolbarReplay.hidden = false;
  // The focused #btn-process just hid: keep keyboard focus on the replay toolbar.
  btnReplayToggle.focus();
  updateReplayUi();
  drawReplay();
  startReplayLoop();
}

/** Leave replay and redraw the clean artwork (Done, Esc, or a new sequence). */
function exitReplay(): void {
  if (!replay.active) return;
  replay.active = false;
  replay.playing = false;
  replay.drawnIndex = -1;
  stopReplayLoop();
  // The replay toolbar is about to hide: if it (or nothing) held focus, hand it back to Artwork.
  const hadFocus = toolbarReplay.contains(document.activeElement);
  toolbarReplay.hidden = true;
  toolbarMain.hidden = false;
  if (hadFocus || document.activeElement === document.body || document.activeElement === null) btnProcess.focus();
  drawNow();
}

function toggleReplayPlay(): void {
  if (!replay.active) return;
  if (replay.playing) {
    replay.playing = false;
    stopReplayLoop();
    updateReplayUi();
    return;
  }
  if (replay.index >= replayWindings()) {
    replay.index = 0;
    replay.elapsed = 0;
  }
  replay.playing = true;
  updateReplayUi();
  drawReplay();
  startReplayLoop();
}

/** The speed steps: 1×, 4×, 16× and instant (Infinity = show the final artwork). */
function setReplaySpeed(value: string): void {
  if (!replay.active) return;
  if (value === 'instant') {
    replay.speed = Infinity;
    replay.index = replayWindings();
    replay.playing = false;
    stopReplayLoop();
  } else {
    const speed = Number(value);
    replay.speed = Number.isFinite(speed) && speed > 0 ? speed : 1;
    // Keep the winding on screen where it is while the clock speeds up or slows down.
    replay.elapsed = elapsedForIndex(replay.index, replay.speed);
    replay.lastTs = 0;
  }
  updateReplayUi();
  drawReplay(true); // a speed change always repaints (instant jumps to the last winding)
  if (replay.playing) startReplayLoop();
}

/** Dragging the scrubber puts the clock where the shown winding equals the dragged value. */
function scrubReplay(): void {
  if (!replay.active) return;
  const windings = replayWindings();
  const target = Math.min(windings, Math.max(0, Math.round(Number(replayScrub.value))));
  if (!Number.isFinite(replay.speed)) {
    // instant has no clock to scrub: step back to 1× so the dragged winding can show
    replay.speed = 1;
    syncReplaySpeedRadios();
  }
  replay.index = target;
  replay.elapsed = elapsedForIndex(target, replay.speed);
  replay.lastTs = 0;
  if (replay.playing && target >= windings) {
    replay.playing = false;
    stopReplayLoop();
  }
  updateReplayUi();
  drawReplay();
  if (replay.playing) startReplayLoop();
}

// ── Exports ────────────────────────────────────────────────────────────────

/** Hand a Blob to the browser as a file download. */
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The pin sequence as plain text, with the winding marks only when the toggle is on (R9). */
function currentSequenceText(): string {
  return sequenceText(state.sequence, settings.pins, { turns: settings.turns });
}

/**
 * Render the artwork (showNumbers false) or the numbered pattern sheet
 * (showNumbers true) at 300 dpi: an offscreen px × px canvas drawn by the same
 * drawing code as the stage, PNG-encoded and given a pHYs chunk so it prints
 * at the board's physical size.
 */
async function artworkPng(showNumbers: boolean): Promise<Blob> {
  const px = exportPixelSize(displayDiameter(), settings.unit);
  const off = document.createElement('canvas');
  off.width = px;
  off.height = px;
  const c = off.getContext('2d');
  if (!c) throw new Error('Canvas 2D context is unavailable');
  c.fillStyle = settings.board;
  c.fillRect(0, 0, px, px);
  // The ghost is a viewing aid only (R14): the export is the clean artwork.
  drawArtwork(c, px, { ...makeSpec(state.sequence), showNumbers });
  const png = await new Promise<Blob>((resolve, reject) => {
    off.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed'))), 'image/png');
  });
  const bytes = withDpi(new Uint8Array(await png.arrayBuffer()), 300);
  return new Blob([new Uint8Array(bytes)], { type: 'image/png' });
}

let pngBusy = false;

async function savePng(sheet: boolean): Promise<void> {
  if (!hasChords() || pngBusy) return;
  pngBusy = true;
  clearError();
  refreshControls();
  try {
    const blob = await artworkPng(sheet);
    downloadBlob(blob, sheet ? 'from-threads-pattern-sheet.png' : 'from-threads-artwork.png');
  } catch {
    showError(T.pngError);
  } finally {
    pngBusy = false;
    refreshControls();
  }
}

let copiedTimer: number | undefined;

async function copySequence(): Promise<void> {
  if (!hasChords()) return;
  const text = currentSequenceText();
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    showError(T.copyError);
    return;
  }
  setButton(btnCopy, 'check', T.copied);
  if (copiedTimer !== undefined) window.clearTimeout(copiedTimer);
  copiedTimer = window.setTimeout(() => {
    copiedTimer = undefined;
    setButton(btnCopy, 'copy', T.copy);
  }, COPIED_MS);
}

function downloadTxt(): void {
  if (!hasChords()) return;
  downloadBlob(new Blob([currentSequenceText()], { type: 'text/plain;charset=utf-8' }), 'from-threads-pin-sequence.txt');
}

/** Print the pattern sheet: a new window, or a hidden iframe with srcdoc when the popup is blocked. */
function printSheet(): void {
  if (!hasChords()) return;
  const html = patternSheetHtml({
    sequence: state.sequence,
    pins: settings.pins,
    diameter: displayDiameter(),
    unit: settings.unit,
    turns: settings.turns,
  });
  const print = (w: Window | null | undefined): void => {
    if (!w) return;
    try {
      w.focus();
      w.print();
    } catch {
      /* the window refused printing: nothing more to do */
    }
  };
  const win = window.open('', '_blank');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    if (win.document.readyState === 'complete') window.setTimeout(() => print(win), 0);
    else win.addEventListener('load', () => print(win), { once: true });
    return;
  }
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  frame.srcdoc = html;
  frame.addEventListener(
    'load',
    () => {
      print(frame.contentWindow);
      window.setTimeout(() => frame.remove(), 60_000);
    },
    { once: true },
  );
  document.body.append(frame);
}

// ── Settings ───────────────────────────────────────────────────────────────

/** Write every input from `settings` (initial state, and after a unit switch). */
function applySettingsToInputs(): void {
  diameterInput.min = String(MIN_DIAMETER[settings.unit]);
  diameterInput.max = String(MAX_DIAMETER[settings.unit]);
  diameterInput.value = String(displayDiameter());
  diameterUnitEl.textContent = diameterUnit(settings.unit);
  diameterHint.textContent = T.diameterHint(MIN_DIAMETER[settings.unit], MAX_DIAMETER[settings.unit], diameterUnit(settings.unit));

  syncPinsRange(); // R24: the pin range follows the board size

  threadColourInput.value = settings.thread;
  threadHex.textContent = settings.thread;
  boardColourInput.value = settings.board;
  boardHex.textContent = settings.board;

  densityRange.value = String(settings.density);
  densityRange.setAttribute('aria-valuetext', `${settings.density}%`);
  densityVal.textContent = `${settings.density}%`;

  // R21: the tone group's labels and readouts come from strings.ts and settings.
  toneTitle.textContent = T.tone;
  brightnessLabel.textContent = T.brightness;
  contrastLabel.textContent = T.contrast;
  gammaLabel.textContent = T.gamma;
  detailLabel.textContent = T.detail;
  syncToneInputs();

  overlayToggle.checked = settings.overlay;
  overlayState.textContent = settings.overlay ? T.overlayOn : T.overlayOff;
  mirrorToggle.checked = settings.mirror;
  mirrorState.textContent = settings.mirror ? T.on : T.off;
  turnsToggle.checked = settings.turns;
  ghostToggle.checked = settings.ghost;

  for (const radio of unitRadios) radio.checked = radio.value === settings.unit;
  syncSolverRadios();
}

/**
 * Apply a diameter. `committed` marks the change/blur/step path: only then does the
 * pin range clamp `settings.pins`; live typing just shows the new range and the hint
 * (typing "10" on a 30 cm board must not squeeze the pins down to the "1" range).
 */
function commitDiameter(value: number, committed: boolean): void {
  settings.diameter = value;
  settings.diameterUnit = settings.unit;
  if (committed) syncPinsRange(); // R24: the pin range follows the board size, and clamps the count
  else showPinsRange(); // R24: the range and hint follow live — the count waits for the commit
  drawNow(); // thread width follows the board's physical diameter
  updateOutputs();
}

function onDiameterInput(): void {
  const raw = diameterInput.value.trim();
  if (raw === '') return;
  const value = Number(raw);
  if (!Number.isFinite(value)) return;
  // Out-of-range input is left alone until change/blur, so typing "1" in "15" does not clamp.
  if (value < MIN_DIAMETER[settings.unit] || value > MAX_DIAMETER[settings.unit]) return;
  if (value === settings.diameter && settings.diameterUnit === settings.unit) return;
  commitDiameter(value, false); // mid-typing: range and hint only, never a pin clamp
}

/** On change/blur: clamp into the unit's range, fall back to the default when unusable. */
function onDiameterCommit(): void {
  const raw = diameterInput.value.trim();
  const value = clampDiameter(raw === '' ? NaN : Number(raw), settings.unit);
  const changed = value !== settings.diameter || settings.diameterUnit !== settings.unit;
  diameterInput.value = String(value);
  if (changed) commitDiameter(value, true);
  // Typing may already have applied this diameter; the commit still clamps the pin count.
  else syncPinsRange();
}

/** R24: the pin range for the board as shown (spacing 2–25 mm around the rim). */
function currentPinsRange(): { min: number; max: number } {
  return pinsRange(displayDiameterMm());
}

/**
 * R24: show the pin range for the displayed board size — min/max on the slider
 * and the number input, the hint text. Leaves `settings.pins` alone: this is the
 * live-typing path, where a half-typed diameter is not a committed board size.
 */
function showPinsRange(): void {
  const { min, max } = currentPinsRange();
  pinsRangeInput.min = String(min);
  pinsRangeInput.max = String(max);
  pinsNum.min = String(min);
  pinsNum.max = String(max);
  pinsHint.textContent = T.pinsRangeHint(min, max, displayDiameter(), diameterUnit(settings.unit));
}

/**
 * R24: apply the pin range for the displayed board size and clamp `settings.pins`
 * into it — for a committed diameter only (change/blur/spinner, init, unit switch).
 * Callers redraw and update outputs; a clamped count reschedules the solve.
 */
function syncPinsRange(): void {
  showPinsRange();
  const { min, max } = currentPinsRange();
  const clamped = Math.min(max, Math.max(min, settings.pins));
  if (clamped !== settings.pins) {
    settings.pins = clamped;
    reschedule(); // the pin count is part of the solve
  }
  pinsRangeInput.value = String(settings.pins);
  if (pinsNum.value !== String(settings.pins)) pinsNum.value = String(settings.pins);
}

function setPins(next: number): void {
  if (!Number.isFinite(next)) return;
  const { min, max } = currentPinsRange();
  const value = Math.min(max, Math.max(min, Math.round(next)));
  pinsRangeInput.value = String(value);
  if (pinsNum.value !== String(value)) pinsNum.value = String(value);
  if (value === settings.pins) return;
  settings.pins = value;
  drawNow(); // the pin dots on the rim follow the count
  updateOutputs();
  reschedule();
}

function onPinsNumberInput(): void {
  const raw = pinsNum.value.trim();
  if (raw === '') return;
  const value = Number(raw);
  const { min, max } = currentPinsRange();
  if (!Number.isFinite(value) || value < min || value > max) return;
  setPins(value);
}

/** On change/blur: clamp into the board's pin range (an empty or unusable field keeps the current count). */
function onPinsNumberCommit(): void {
  const raw = pinsNum.value.trim();
  const parsed = raw === '' ? NaN : Number(raw);
  setPins(Number.isFinite(parsed) ? parsed : settings.pins);
}

function setDensity(next: number): void {
  const value = Number.isFinite(next) ? Math.min(100, Math.max(0, Math.round(next))) : settings.density;
  densityRange.value = String(value);
  if (value === settings.density) return;
  settings.density = value;
  densityRange.setAttribute('aria-valuetext', `${value}%`);
  densityVal.textContent = `${value}%`;
  updateOutputs();
  reschedule();
}

// ── Tone (R21) ─────────────────────────────────────────────────────────────
//
// Brightness (−100..100 → −1..1), contrast (50..200 % → 0.5..2) and gamma
// (50..200 % → 0.5..2) adjust the darkness map after its 1–99 % stretch;
// detail (R23, 0..100 % → 0..1) is the unsharp mask after the 3×3 blur (0 = off).
// They live in the Source panel, under the preview, in both tabs. A change
// re-derives the map from the last source pixels and solves again after the same
// beat as the other settings; live mode takes a fresh frame with the new tone.

type ToneKey = 'brightness' | 'contrast' | 'gamma' | 'detail';

let toneTimer: number | undefined;

function cancelToneSolve(): void {
  if (toneTimer !== undefined) {
    window.clearTimeout(toneTimer);
    toneTimer = undefined;
  }
}

/** Write the tone sliders and their readouts from `settings.tone`. */
function syncToneInputs(): void {
  const b = Math.round(settings.tone.brightness * 100);
  const c = Math.round(settings.tone.contrast * 100);
  const g = Math.round(settings.tone.gamma * 100);
  const d = Math.round(settings.tone.detail * 100);
  brightnessRange.value = String(b);
  brightnessVal.textContent = String(b);
  contrastRange.value = String(c);
  contrastRange.setAttribute('aria-valuetext', `${c}%`);
  contrastVal.textContent = `${c}%`;
  gammaRange.value = String(g);
  gammaRange.setAttribute('aria-valuetext', `${g}%`);
  gammaVal.textContent = `${g}%`;
  detailSlider.value = String(d);
  detailSlider.setAttribute('aria-valuetext', `${d}%`);
  detailVal.textContent = `${d}%`;
}

/** After the settings beat: re-derive darkness from the last source with the new tone and re-solve. */
function scheduleToneSolve(): void {
  if (toneTimer !== undefined) window.clearTimeout(toneTimer);
  cancelPendingSolve(); // a pending settings re-solve is superseded by this one
  toneTimer = window.setTimeout(() => {
    toneTimer = undefined;
    if (state.phase === 'live') {
      // Live: the next frame is captured with the new tone anyway — take it now.
      // A settings change returns to Greedy, as for the other sliders.
      state.solver = 'greedy';
      syncSolverRadios();
      liveStep(true);
      return;
    }
    const src = state.lastSource;
    if (!src || (state.phase !== 'photo' && state.phase !== 'frozen')) return;
    state.darkness = darknessFromRgba(src.rgba, src.width, src.height, MAP_SIZE, settings.tone);
    if (state.phase === 'photo') state.photoDarkness = state.darkness;
    // A settings change returns to Greedy (as for pins / density).
    state.solver = 'greedy';
    syncSolverRadios();
    clearError();
    startSolve();
  }, RESOLVE_DELAY_MS);
}

/** R21: one tone slider moved — store it (UI 100 % = 1), show it, re-solve. */
function setTone(key: ToneKey, value: number): void {
  // R23: detail runs 0..100 % (0 = off, the others start at their minimum 50 %).
  const min = key === 'brightness' ? -100 : key === 'detail' ? 0 : 50;
  const max = key === 'brightness' ? 100 : key === 'detail' ? 100 : 200;
  const cur = Math.round(settings.tone[key] * 100);
  const v = Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : cur;
  settings.tone[key] = v / 100;
  if (v === cur) {
    syncToneInputs();
    return;
  }
  syncToneInputs();
  scheduleToneSolve();
}

function setUnit(unit: Unit): void {
  if (unit === settings.unit) return;
  settings.unit = unit;
  applySettingsToInputs(); // the diameter is shown converted, the stored value keeps its unit
  updateOutputs(); // lengths in the new unit
  drawNow();
}

// ── Tabs ───────────────────────────────────────────────────────────────────

/** R17: the last source mode, remembered across a page refresh — the only persisted state. */
const MODE_KEY = 'from-threads:mode';

/** The stored mode: 'camera' only when it was stored; 'photo' for nothing, a bad value or blocked storage. */
function readStoredMode(): Tab {
  try {
    return window.localStorage.getItem(MODE_KEY) === 'camera' ? 'camera' : 'photo';
  } catch {
    return 'photo'; // private mode / storage blocked: the default still works
  }
}

/** Remember the mode (R17). Storage that refuses (private mode) is silently ignored. */
function storeMode(mode: Tab): void {
  try {
    window.localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* not remembered — the page still works */
  }
}

function setTab(next: Tab): void {
  const changed = next !== state.tab;
  state.tab = next;
  if (changed) storeMode(next); // R17: written on every switch, including a photo user's return to Photo
  for (const name of TABS) {
    const on = name === next;
    tabButtons[name].classList.toggle('on', on);
    tabButtons[name].setAttribute('aria-selected', String(on));
    tabButtons[name].tabIndex = on ? 0 : -1;
    tabPanels[name].hidden = !on;
  }
  renderCrops(); // each ring shows only on its own tab (R15)
  if (!changed) return;
  clearError();
  exitReplay();
  if (next === 'camera') enterCameraTab();
  else leaveCameraTab();
}

// ── Photo flow ─────────────────────────────────────────────────────────────

function pickFile(): void {
  fileInput.click();
}

function setPhotoPreview(file: File): void {
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  const url = URL.createObjectURL(file);
  state.photoUrl = url;
  photoThumb.src = url;
  photoThumb.alt = file.name;
  photoNameEl.textContent = file.name;
  photoMeta.textContent = file.name;
  photoThumb.onload = () => {
    if (photoThumb.naturalWidth > 0) {
      photoMeta.textContent = `${file.name} · ${photoThumb.naturalWidth} × ${photoThumb.naturalHeight}`;
    }
  };
}

let photoCropTimer: number | undefined;

function cancelPhotoCrop(): void {
  if (photoCropTimer !== undefined) {
    window.clearTimeout(photoCropTimer);
    photoCropTimer = undefined;
  }
}

/** R15: a moved photo circle re-solves after the same beat as the other settings. */
function schedulePhotoCropSolve(): void {
  cancelPhotoCrop();
  if (state.phase !== 'photo' || !state.photoFile) return;
  photoCropTimer = window.setTimeout(() => {
    photoCropTimer = undefined;
    void applyPhotoCrop();
  }, RESOLVE_DELAY_MS);
}

/**
 * R15: decode the photo again with its crop square and take the darkness map,
 * the ghost and the solve from that square only — the artwork is generated
 * from the selected area, with no deformation (the square is drawn 1:1).
 */
async function applyPhotoCrop(): Promise<void> {
  const file = state.photoFile;
  if (!file || state.phase !== 'photo') return;
  let img: RgbaImage;
  try {
    img = await decodeFile(file, 1024, settings.photoCrop ?? undefined);
  } catch {
    showError(T.photoError);
    return;
  }
  if (state.photoFile !== file || state.phase !== 'photo') return; // another photo, or the camera, took over
  state.lastSource = img;
  state.darkness = darknessFromRgba(img.rgba, img.width, img.height, MAP_SIZE, settings.tone);
  state.photoDarkness = state.darkness;
  state.photoSource = img;
  setGhostSource(img); // R14: the ghost is the crop square the sequence came from
  state.sequence = [];
  state.solver = 'greedy';
  state.job = 'idle';
  syncSolverRadios();
  hideBusy();
  updateOutputs(); // empty outputs while the new solve runs
  drawNow(); // bare board and pins
  startSolve();
}

async function loadPhoto(file: File): Promise<void> {
  clearError();
  cancelPendingSolve();
  cancelToneSolve();
  cancelPhotoCrop();
  cancelLive();
  stopCamera();
  exitReplay();
  client.cancel();
  state.job = 'idle';
  hideBusy();
  if (state.phase === 'live' || state.phase === 'frozen') {
    state.phase = 'empty';
    updateStage();
  }
  try {
    // The photo decoded to its natural aspect (≤ 1024): its pixels are the crop ring's frame (R15).
    const decoded = await decodeSize(file);
    state.photoFile = file;
    state.photoSize = decoded;
    settings.photoCrop = null; // a new photo starts at the centre square
    setPhotoPreview(file);
    // R15: the darkness map and the ghost come from the crop square only — the
    // centre square of a new photo.
    const img = await decodeFile(file, 1024, centreCrop(decoded.width, decoded.height));
    if (state.photoFile !== file) return; // another photo was chosen while decoding
    state.lastSource = img;
    state.darkness = darknessFromRgba(img.rgba, img.width, img.height, MAP_SIZE, settings.tone);
    state.photoDarkness = state.darkness;
    state.photoSource = img;
    setGhostSource(img); // R14: the ghost is the crop square of the decoded photo
    state.phase = 'photo';
    state.sequence = [];
    state.solver = 'greedy';
    setTab('photo');
    updateStage();
    updateOutputs(); // empty outputs while the first solve runs
    drawNow(); // bare board and pins
    startSolve();
  } catch {
    showError(T.photoError);
    refreshControls();
  }
}

function isFileDrag(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  return !!types && Array.from(types).includes('Files');
}

// ── Wiring ─────────────────────────────────────────────────────────────────

// Tabs (arrow keys move between them, as tab widgets should)
for (const name of TABS) {
  tabButtons[name].addEventListener('click', () => setTab(name));
  tabButtons[name].addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const other: Tab = name === 'camera' ? 'photo' : 'camera';
    setTab(other);
    tabButtons[other].focus();
  });
}

// Settings
diameterInput.addEventListener('input', onDiameterInput);
diameterInput.addEventListener('change', onDiameterCommit);
diameterInput.addEventListener('blur', onDiameterCommit);

pinsRangeInput.addEventListener('input', () => setPins(Number(pinsRangeInput.value)));
pinsNum.addEventListener('input', onPinsNumberInput);
pinsNum.addEventListener('change', onPinsNumberCommit);
pinsNum.addEventListener('blur', onPinsNumberCommit);

threadColourInput.addEventListener('input', () => {
  settings.thread = threadColourInput.value;
  threadHex.textContent = settings.thread;
  drawNow();
});
boardColourInput.addEventListener('input', () => {
  settings.board = boardColourInput.value;
  boardHex.textContent = settings.board;
  drawNow();
});

densityRange.addEventListener('input', () => setDensity(Number(densityRange.value)));

// Tone (R21): Source panel sliders, under the preview, in both tabs
brightnessRange.addEventListener('input', () => setTone('brightness', Number(brightnessRange.value)));
contrastRange.addEventListener('input', () => setTone('contrast', Number(contrastRange.value)));
gammaRange.addEventListener('input', () => setTone('gamma', Number(gammaRange.value)));
detailSlider.addEventListener('input', () => setTone('detail', Number(detailSlider.value)));

overlayToggle.addEventListener('change', () => {
  settings.overlay = overlayToggle.checked;
  overlayState.textContent = settings.overlay ? T.overlayOn : T.overlayOff;
  drawNow();
});

mirrorToggle.addEventListener('change', () => {
  settings.mirror = mirrorToggle.checked;
  mirrorState.textContent = settings.mirror ? T.on : T.off;
  applyMirror();
  if (state.phase === 'live') liveStep(true); // the next capture is mirrored too
});

// Winding direction (R9): output text only — never the artwork or the solver.
turnsToggle.addEventListener('change', () => {
  settings.turns = turnsToggle.checked;
});

// Source ghost (R14): view-only overlay under the threads; redraws at once, never exported.
ghostToggle.addEventListener('change', () => {
  settings.ghost = ghostToggle.checked;
  drawNow();
});

for (const radio of unitRadios) {
  radio.addEventListener('change', () => {
    if (radio.checked) setUnit(radio.value as Unit);
  });
}

for (const radio of solverRadios) {
  radio.addEventListener('change', () => {
    if (!radio.checked) return;
    if (radio.value === 'greedy') {
      state.solver = 'greedy';
      startSolve(); // live → a fresh stream solve; otherwise the current darkness
    } else if (state.darkness && hasChords() && state.phase !== 'live') {
      startRefine();
    } else {
      syncSolverRadios(); // nothing to refine yet (or live: keep generating)
    }
  });
}

btnRefine.addEventListener('click', () => {
  if (state.darkness && hasChords()) startRefine();
  else syncSolverRadios();
});
btnStop.addEventListener('click', stopRefine);

// Photo source
btnChoose.addEventListener('click', pickFile);
btnChange.addEventListener('click', pickFile);
btnCameraChoose.addEventListener('click', pickFile);
btnWind.addEventListener('click', () => {
  if (state.darkness && state.job === 'idle') startSolve();
});

// Camera: Start camera / Use frame / Go live
btnFrame.addEventListener('click', () => {
  if (state.phase === 'live') useFrame();
  else if (state.phase === 'frozen') goLive();
  else void openCamera();
});

// Replay
btnProcess.addEventListener('click', enterReplay);
btnReplayToggle.addEventListener('click', toggleReplayPlay);
btnReplayDone.addEventListener('click', exitReplay);
replayScrub.addEventListener('input', scrubReplay);
for (const radio of replaySpeedRadios) {
  radio.addEventListener('change', () => {
    if (radio.checked) setReplaySpeed(radio.value);
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && replay.active) {
    e.preventDefault();
    exitReplay();
  }
});

// Exports
btnSavePng.addEventListener('click', () => void savePng(false));
btnSheetPng.addEventListener('click', () => void savePng(true));
btnCopy.addEventListener('click', () => void copySequence());
btnTxt.addEventListener('click', downloadTxt);
btnSheet.addEventListener('click', printSheet);

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  fileInput.value = ''; // the same file can be chosen again
  if (file) void loadPhoto(file);
});

// Drag and drop anywhere on the page
let dragDepth = 0;

document.addEventListener('dragenter', (e) => {
  if (!isFileDrag(e)) return;
  dragDepth += 1;
  dropHint.hidden = false;
});

document.addEventListener('dragover', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
});

document.addEventListener('dragleave', (e) => {
  if (!isFileDrag(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropHint.hidden = true;
});

document.addEventListener('drop', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropHint.hidden = true;
  const file = e.dataTransfer?.files?.[0];
  if (file) void loadPhoto(file);
});

// R15: the stream's frame size can change (a device switch, the first frame) — keep the crop inside it
video.addEventListener('loadedmetadata', syncCameraCrop);
video.addEventListener('resize', syncCameraCrop);

// Redraw when the canvas box or the colour scheme changes
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => drawNow()).observe(canvas);
  const cropObserver = new ResizeObserver(() => renderCrops());
  cropObserver.observe(cameraPreview);
  cropObserver.observe(photoPreview);
}
window.addEventListener('resize', () => {
  drawNow();
  renderCrops();
});
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawNow);

// Icons (inline Tabler SVGs, from src/icons.ts)
for (const slot of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  const svg = ICONS[slot.dataset.icon ?? ''];
  if (svg) slot.innerHTML = svg;
}

// Initial state — R17: the last mode (Camera or Photo) is restored as if its tab was clicked
setTab(readStoredMode());
applySettingsToInputs();
applyMirror();
updateCameraUi();
updateStage();
updateOutputs();
drawNow();
renderCrops();
