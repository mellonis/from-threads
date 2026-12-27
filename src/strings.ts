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

  // Outputs
  threadLength: 'Thread length',
  windings: 'Windings',
  pinsUsed: 'Pins used',
  pinSequence: 'Pin sequence',
  windingDirection: 'Winding ↺',
  diameterHint: (min: number, max: number, unit: string) => `${min}–${max} ${unit}`,
  noValue: '—',
  approx: '≈',
  ofPins: (pins: number) => `of ${pins}`,
  threadLengthEmpty: 'wound + tails + 5% reserve',
  threadLengthBreakdown: (wound: string, tails: string, reserve: string) =>
    `${wound} wound + ${tails} tails + ${reserve} reserve (5%)`,
  windingsEmpty: 'of the density budget',
  windingsBudgetSub: (density: number, budget: number) => `density ${density}% · of ${budget} budget`,
  pinsUsedSub: (pins: number) => `distinct pins of ${pins}`,

  // States
  solving: 'Solving…',
  refining: 'Refining…',
  live: 'live',
  capturedPaused: 'Captured · live paused',
  cameraOff: 'camera off',

  // Empty states
  stageEmptyTitle: 'Your artwork will appear here',
  stageEmptyHint: 'Choose a photo to start.',
  noPhotoTitle: 'No photo yet',
  noPhotoHint: 'Choose a photo from disk, or drop one anywhere on the page.',
  dropHint: 'Drop the photo to wind it',

  // Errors
  photoError: 'Could not read that image — try another file.',
  solveError: (message: string) =>
    message ? `The solver could not finish: ${message}` : 'The solver could not finish.',
};
