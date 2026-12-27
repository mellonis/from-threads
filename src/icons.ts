/**
 * Inline Tabler icons (MIT) — the set mellonis.ru and poetry.mellonis.ru use.
 *
 * Each value is a complete `<svg>` string, 24×24 viewBox, 16 px in a button,
 * `currentColor` throughout and `aria-hidden`, so it inherits the text colour
 * and is never announced. The buttons in index.html carry an empty
 * `<span class="ic" data-icon="…">` that main.ts fills from this map.
 */

const SIZE = 16;

function stroke(paths: string): string {
  return (
    `<svg viewBox="0 0 24 24" width="${SIZE}" height="${SIZE}" fill="none" stroke="currentColor" ` +
    `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
  );
}

function filled(paths: string): string {
  return `<svg viewBox="0 0 24 24" width="${SIZE}" height="${SIZE}" fill="currentColor" aria-hidden="true">${paths}</svg>`;
}

export const ICONS: Record<string, string> = {
  'player-play': filled(
    '<path d="M6 4v16a1 1 0 0 0 1.524 .852l13 -8a1 1 0 0 0 0 -1.704l-13 -8a1 1 0 0 0 -1.524 .852z"/>',
  ),
  'player-pause': filled(
    '<path d="M9 4h-2a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h2a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2z"/>' +
      '<path d="M17 4h-2a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h2a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2z"/>',
  ),
  'player-stop': filled(
    '<path d="M17 4h-10a3 3 0 0 0 -3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3 -3v-10a3 3 0 0 0 -3 -3z"/>',
  ),
  copy: stroke(
    '<path d="M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666"/>' +
      '<path d="M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1"/>',
  ),
  download: stroke(
    '<path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2"/>' +
      '<path d="M7 11l5 5l5 -5"/><path d="M12 4l0 12"/>',
  ),
  printer: stroke(
    '<path d="M17 17h2a2 2 0 0 0 2 -2v-4a2 2 0 0 0 -2 -2h-14a2 2 0 0 0 -2 2v4a2 2 0 0 0 2 2h2"/>' +
      '<path d="M17 9v-4a2 2 0 0 0 -2 -2h-6a2 2 0 0 0 -2 2v4"/>' +
      '<path d="M7 15a2 2 0 0 1 2 -2h6a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-6a2 2 0 0 1 -2 -2l0 -4"/>',
  ),
  camera: stroke(
    '<path d="M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2"/>' +
      '<path d="M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/>',
  ),
  photo: stroke(
    '<path d="M15 8h.01"/>' +
      '<path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12"/>' +
      '<path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5"/>' +
      '<path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3"/>',
  ),
  refresh: stroke(
    '<path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4"/>' +
      '<path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/>',
  ),
  check: stroke('<path d="M5 12l5 5l10 -10"/>'),
};
