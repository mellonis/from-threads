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
import { captureFrame, decodeFile } from './image';
import type { RgbaImage } from './image';
import { withDpi } from './png';
import { darknessFromRgba } from './preprocess';
import { drawArtwork, drawReplayFrame, exportPixelSize, replayIndex } from './render';
import type { ArtworkSpec } from './render';
import { pinNumber, sequenceLine, sequenceText } from './sequence';
import { patternSheetHtml } from './sheet';
import { REFINE_ITERATIONS, sequenceStats, windingsBudget } from './solver';
import type { SequenceStats } from './solver';
import { T } from './strings';
import { DEFAULT_DIAMETER, MAX_DIAMETER, MIN_DIAMETER, clampDiameter, diameterUnit, formatLength, shownDiameter, threadLength } from './units';
import type { LengthAllowance } from './units';
import type { DarknessMap, Unit } from './types';
import { createSolverClient } from './worker-client';

/** Pin count bounds (design spec: 12–400). */
const PINS_MIN = 12;
const PINS_MAX = 400;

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
};

const state = {
  phase: 'empty' as Phase,
  tab: 'photo' as Tab,
  darkness: null as DarknessMap | null,
  /** The chosen photo's darkness map, kept so leaving the camera can restore it. */
  photoDarkness: null as DarknessMap | null,
  /** The chosen photo's pixels, so the Source ghost matches a restored photo solve (R14). */
  photoSource: null as RgbaImage | null,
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
const pinsRange = byId<HTMLInputElement>('pins-range');
const pinsNum = byId<HTMLInputElement>('pins-num');
const threadColourInput = byId<HTMLInputElement>('thread-colour');
const threadHex = byId<HTMLElement>('thread-hex');
const boardColourInput = byId<HTMLInputElement>('board-colour');
const boardHex = byId<HTMLElement>('board-hex');
const densityRange = byId<HTMLInputElement>('density-range');
const densityVal = byId<HTMLElement>('density-val');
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
const cameraLabel = byId<HTMLSpanElement>('camera-label');
const sourceError = byId<HTMLDivElement>('source-error');
const dropHint = byId<HTMLDivElement>('drop-hint');

const TABS: Tab[] = ['camera', 'photo'];
const tabButtons: Record<Tab, HTMLButtonElement> = { camera: byId('tab-camera'), photo: byId('tab-photo') };
const tabPanels: Record<Tab, HTMLElement> = { camera: byId('camera-body'), photo: byId('photo-body') };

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
 * One replay frame at the current replay index (drawReplayFrame hides the pin
 * numbers and the ghost). Nothing is redrawn while the index and the canvas
 * backing size are unchanged; `force` redraws anyway (resize, colour, Done, speed).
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

/** Debounced re-solve after a settings change that affects the solver. */
function reschedule(): void {
  cancelPendingSolve();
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

function tryCapture(): RgbaImage | null {
  try {
    return captureFrame(video, settings.mirror);
  } catch {
    return null;
  }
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
  state.darkness = darknessFromRgba(img.rgba, img.width, img.height);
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
    // Back to the chosen photo: its darkness map is still there, solve it again.
    state.darkness = state.photoDarkness;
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
  toolbarReplay.hidden = true;
  toolbarMain.hidden = false;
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

  pinsRange.value = String(settings.pins);
  pinsNum.value = String(settings.pins);

  threadColourInput.value = settings.thread;
  threadHex.textContent = settings.thread;
  boardColourInput.value = settings.board;
  boardHex.textContent = settings.board;

  densityRange.value = String(settings.density);
  densityRange.setAttribute('aria-valuetext', `${settings.density}%`);
  densityVal.textContent = `${settings.density}%`;

  overlayToggle.checked = settings.overlay;
  overlayState.textContent = settings.overlay ? T.overlayOn : T.overlayOff;
  mirrorToggle.checked = settings.mirror;
  mirrorState.textContent = settings.mirror ? T.on : T.off;
  turnsToggle.checked = settings.turns;
  ghostToggle.checked = settings.ghost;

  for (const radio of unitRadios) radio.checked = radio.value === settings.unit;
  syncSolverRadios();
}

function commitDiameter(value: number): void {
  settings.diameter = value;
  settings.diameterUnit = settings.unit;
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
  commitDiameter(value);
}

/** On change/blur: clamp into the unit's range, fall back to the default when unusable. */
function onDiameterCommit(): void {
  const raw = diameterInput.value.trim();
  const value = clampDiameter(raw === '' ? NaN : Number(raw), settings.unit);
  const changed = value !== settings.diameter || settings.diameterUnit !== settings.unit;
  diameterInput.value = String(value);
  if (changed) commitDiameter(value);
}

function setPins(next: number): void {
  if (!Number.isFinite(next)) return;
  const value = Math.min(PINS_MAX, Math.max(PINS_MIN, Math.round(next)));
  pinsRange.value = String(value);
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
  if (!Number.isFinite(value) || value < PINS_MIN || value > PINS_MAX) return;
  setPins(value);
}

/** On change/blur: clamp into 12–400 (an empty or unusable field keeps the current count). */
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

function setUnit(unit: Unit): void {
  if (unit === settings.unit) return;
  settings.unit = unit;
  applySettingsToInputs(); // the diameter is shown converted, the stored value keeps its unit
  updateOutputs(); // lengths in the new unit
  drawNow();
}

// ── Tabs ───────────────────────────────────────────────────────────────────

function setTab(next: Tab): void {
  const changed = next !== state.tab;
  state.tab = next;
  for (const name of TABS) {
    const on = name === next;
    tabButtons[name].classList.toggle('on', on);
    tabButtons[name].setAttribute('aria-selected', String(on));
    tabButtons[name].tabIndex = on ? 0 : -1;
    tabPanels[name].hidden = !on;
  }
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

async function loadPhoto(file: File): Promise<void> {
  clearError();
  cancelPendingSolve();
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
    const img = await decodeFile(file);
    setPhotoPreview(file);
    state.darkness = darknessFromRgba(img.rgba, img.width, img.height);
    state.photoDarkness = state.darkness;
    state.photoSource = img;
    setGhostSource(img); // R14: the ghost is the decoded photo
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

pinsRange.addEventListener('input', () => setPins(Number(pinsRange.value)));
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

// Redraw when the canvas box or the colour scheme changes
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => drawNow()).observe(canvas);
}
window.addEventListener('resize', drawNow);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawNow);

// Icons (inline Tabler SVGs, from src/icons.ts)
for (const slot of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  const svg = ICONS[slot.dataset.icon ?? ''];
  if (svg) slot.innerHTML = svg;
}

// Initial state
setTab('photo');
applySettingsToInputs();
applyMirror();
updateCameraUi();
updateStage();
updateOutputs();
drawNow();
