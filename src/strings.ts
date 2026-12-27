/**
 * Every string the page shows, in one place.
 *
 * `main.ts` writes nothing to the screen that does not come from here; the
 * static labels in `index.html` carry the same text and are listed here too,
 * so there is one vocabulary for the whole page.
 */
export const T = {
  // Page
  title: 'From Threads',
  subtitle: 'photo string art',

  // Topbar tabs
  tabCamera: 'Camera',
  tabPhoto: 'Photo',

  // Panels
  source: 'Source',
  settings: 'Settings',
  artwork: 'Artwork',
  outputs: 'Outputs',

  // Settings
  diameter: 'Diameter',
  pins: 'Pins',
  threadColour: 'Thread colour',
  boardColour: 'Board colour',
  threadDensity: 'Thread density',
  solver: 'Solver',
  greedy: 'Greedy',
  refine: 'Refine',
  units: 'Units',
  metric: 'Metric',
  imperial: 'Imperial',
  pinNumbers: 'Pin numbers',
  mirrorCamera: 'Mirror camera',
  on: 'on',
  off: 'off',
  overlayOn: 'overlay on',
  overlayOff: 'overlay off',

  // Buttons
  startCamera: 'Start camera',
  useFrame: 'Use frame',
  goLive: 'Go live',
  choosePhoto: 'Choose photo…',
  windPhoto: 'Wind this photo',
  changePhoto: 'Change…',
  showProcess: 'Show process',
  stop: 'Stop',
  copy: 'Copy',
  downloadTxt: 'Download .txt',
  printSheet: 'Print pattern sheet',
  savePng: 'Save PNG · 300 dpi',
  saveSheetPng: 'Sheet PNG · 300 dpi',
  sourceGhost: 'Source ghost',
  copied: 'Copied',
  startingCamera: 'Starting camera…',
  pause: 'Pause',
  play: 'Play',
  done: 'Done',
  scrubWinding: 'Scrub the winding',
  replaySpeed: 'Replay speed',
  speed1: '1×',
  speed4: '4×',
  speed16: '16×',
  speedInstant: 'instant',

  // Outputs
  threadLength: 'Thread length',
  windings: 'Windings',
  pinsUsed: 'Pins used',
  pinSequence: 'Pin sequence',
  windingDirection: 'Winding ↺',
  diameterHint: (min: number, max: number, unit: string) => `${min}–${max} ${unit}`,
  // R24: the Pins row's hint — the range the current board allows, e.g. "38–400 for 30 cm"
  pinsRangeHint: (min: number, max: number, diameter: number, unit: string) =>
    `${min}–${max} for ${diameter} ${unit}`,
  noValue: '—',
  approx: '≈',
  ofPins: (pins: number) => `of ${pins}`,
  threadLengthEmpty: 'wound + tails + 5% reserve',
  threadLengthBreakdown: (wound: string, tails: string, reserve: string) =>
    `${wound} wound + ${tails} tails + ${reserve} reserve (5%)`,
  windingsEmpty: 'of the density budget',
  windingsBudgetSub: (density: number, budget: number) => `density ${density}% · of ${budget} budget`,
  pinsUsedSub: (pins: number) => `distinct pins of ${pins}`,

  // Replay
  winding: (k: number, windings: number) => `winding ${k} / ${windings}`,
  windingPin: (k: number, windings: number, a: number, b: number) =>
    `winding ${k} / ${windings} · pin ${a} → ${b}`,

  // Crop circle (R15): the area the artwork is generated from (the ring's aria-label)
  cropCircle: 'Crop area — drag to move, corner to resize',

  // Tone (R21): the Source panel's tone group, under the preview, in both tabs
  tone: 'Tone',
  brightness: 'Brightness',
  contrast: 'Contrast',
  gamma: 'Gamma',
  detail: 'Detail', // R23: unsharp mask after the blur (0 = off)

  // States
  solving: 'Solving…',
  refining: 'Refining…',
  live: 'live',
  capturedPaused: 'Captured · live paused',
  cameraOff: 'camera off',
  cameraLive: 'camera live',

  // Empty states
  stageEmptyTitle: 'Your artwork will appear here',
  stageEmptyHint: 'Choose a photo to start.',
  noPhotoTitle: 'No photo yet',
  noPhotoHint: 'Choose a photo from disk, or drop one anywhere on the page.',
  dropHint: 'Drop the photo to wind it',

  // Errors
  photoError: 'Could not read that image — try another file.',
  cameraError: 'Camera unavailable — choose a photo instead.',
  copyError: 'Could not copy — the clipboard was refused.',
  pngError: 'Could not create the PNG.',
  solveError: (message: string) =>
    message ? `The solver could not finish: ${message}` : 'The solver could not finish.',
};
