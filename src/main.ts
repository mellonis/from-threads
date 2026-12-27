/**
 * From Threads — page wiring.
 *
 * Settings state, the solver worker client, the photo flow (file or drop →
 * darkness map → solve), live outputs and the busy state. Camera live mode,
 * replay and the exports come in the next task; the controls for them exist
 * but are not wired here.
 */

import './styles.css';

import { ICONS } from './icons';
import { decodeFile } from './image';
import { darknessFromRgba } from './preprocess';
import { drawArtwork } from './render';
import type { ArtworkSpec } from './render';
import { sequenceLine } from './sequence';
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
  mirror: false,
  turns: true,
};

const state = {
  phase: 'empty' as Phase,
  tab: 'photo' as Tab,
  darkness: null as DarknessMap | null,
  sequence: [] as number[],
  solver: 'greedy' as SolverKind,
  job: 'idle' as Job,
  photoUrl: null as string | null,
};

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

const btnProcess = byId<HTMLButtonElement>('btn-process');
const btnSavePng = byId<HTMLButtonElement>('btn-save-png');
const btnCopy = byId<HTMLButtonElement>('btn-copy');
const btnTxt = byId<HTMLButtonElement>('btn-txt');
const btnSheet = byId<HTMLButtonElement>('btn-sheet');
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

/** Draw the current sequence (the bare board when empty) at the canvas' own pixel size. */
function drawNow(): void {
  if (!ctx || canvas.hidden) return;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  if (cssW < 2 || cssH < 2) return;

  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(cssW * dpr));
  const h = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const px = Math.min(w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate((w - px) / 2, (h - px) / 2);
  drawArtwork(ctx, px, makeSpec(state.sequence));
  ctx.restore();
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

  btnProcess.disabled = !has;
  btnSavePng.disabled = !has;
  btnCopy.disabled = !has;
  btnTxt.disabled = !has;
  btnSheet.disabled = !has;
  btnRefine.disabled = !has || state.darkness === null || state.job !== 'idle';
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
  state.job = 'idle';
  state.solver = solver;
  state.sequence = sequence;
  hideBusy();
  syncSolverRadios();
  drawNow();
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
  if (!state.darkness) return;
  solveTimer = window.setTimeout(() => {
    solveTimer = undefined;
    if (!state.darkness) return;
    // A settings change returns to Greedy.
    state.solver = 'greedy';
    syncSolverRadios();
    startSolve();
  }, RESOLVE_DELAY_MS);
}

function startSolve(): void {
  const darkness = state.darkness;
  if (!darkness) return;
  cancelPendingSolve();
  clearError();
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
  if (!darkness || !hasChords()) {
    syncSolverRadios();
    return;
  }
  cancelPendingSolve();
  clearError();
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
  state.tab = next;
  for (const name of TABS) {
    const on = name === next;
    tabButtons[name].classList.toggle('on', on);
    tabButtons[name].setAttribute('aria-selected', String(on));
    tabButtons[name].tabIndex = on ? 0 : -1;
    tabPanels[name].hidden = !on;
  }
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
  client.cancel();
  state.job = 'idle';
  hideBusy();
  try {
    const img = await decodeFile(file);
    setPhotoPreview(file);
    state.darkness = darknessFromRgba(img.rgba, img.width, img.height);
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
});

// Winding direction (R9): output text only — never the artwork or the solver.
turnsToggle.addEventListener('change', () => {
  settings.turns = turnsToggle.checked;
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
      startSolve();
    } else if (state.darkness && hasChords()) {
      startRefine();
    } else {
      syncSolverRadios(); // nothing to refine yet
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
updateStage();
updateOutputs();
drawNow();
