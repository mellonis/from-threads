#!/usr/bin/env python3
"""Generate the From Threads icons: the FT monogram strung from thread.

One geometry function, ``build_geometry()``, is the single source of truth: the
SVG and every raster (PNG, ICO) are drawn from it, so the shapes cannot drift
apart.  Run from anywhere:

    python3 scripts/make-icons.py

Writes into ``public/``:

    icon.svg               32x32 viewBox, black rounded square, white thread FT
    apple-touch-icon.png   180x180, opaque full-bleed black (iOS masks corners itself)
    icon-32.png            32x32, transparent corners
    icon-16.png            16x16, transparent corners
    favicon.ico            16, 32 and 48 px frames

The frame is mellonis.ru's ``icon.svg`` (black rounded square, rx 6); the glyph
is the letters F and T made of white thread on a board of pins: a ring of 24
pins on a radius-11.5 circle, and the letters as straight chords between pins.
Rasters are drawn at 4x and downsampled with LANCZOS.
"""

from __future__ import annotations

import math
import pathlib
from typing import NamedTuple

from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"

# --- the frame ---------------------------------------------------------------
SIZE = 32.0  # the viewBox: 32 units square
CENTER = SIZE / 2.0
CORNER_RADIUS = 6.0  # rx of the black rounded square
GROUND = (0, 0, 0)  # #000 board

# --- the pins ----------------------------------------------------------------
RING_RADIUS = 11.5  # radius of the pin ring
PIN_COUNT = 24  # pins, 15 degrees apart, pin 0 at 12 o'clock going clockwise
PIN_RADIUS = 0.55  # radius of a pin head

# --- the thread --------------------------------------------------------------
THREAD_WIDTH = 1.5  # stroke width of a thread (round caps extend it by 0.75)
THREAD_CAP = THREAD_WIDTH / 2.0

# --- the letters (the middle of the board, so they read at 16 px) -------------
LETTER_LEFT = 9.5  # x of the F's spine
LETTER_RIGHT = 22.5  # x of the T's top-bar right end
LETTER_TOP = 9.5  # cap line of both letters, y
LETTER_BOTTOM = 22.5  # baseline of both letters, y
F_TOP_BAR_TO = 13.7  # the F's top bar runs from the spine to here
F_MIDDLE_BAR_TO = 12.6  # the F's middle bar is shorter: spine to here
T_BAR_FROM = 18.5  # the T's top bar runs from here to LETTER_RIGHT

# --- what the geometry has to hold up to (checked by check_geometry) ---------
MIN_PIN_CLEARANCE = 0.9  # thread edge to pin edge: the letters must not melt into the ring
MIN_LETTER_GAP = 2.0  # F's top bar to T's top bar: the two letters must not merge
MIN_BAR_LENGTH = 2.5  # a bar shorter than this reads as a dot

# --- raster ------------------------------------------------------------------
SUPERSAMPLE = 4  # draw 4x, downsample with LANCZOS
ICO_SIZES = [(16, 16), (32, 32), (48, 48)]
APPLE_SIZE = 180

Point = tuple[float, float]


class Chord(NamedTuple):
    """One piece of thread: a straight chord between two pins."""

    name: str
    start: Point
    end: Point


class Geometry(NamedTuple):
    pins: list[Point]  # every pin head on the board (ring + letter vertices)
    ring: list[Point]  # the ring of pins
    chords: list[Chord]  # the thread
    letter_pins: list[Point]  # pins the letters are wound around


def pin_on_ring(k: int) -> Point:
    """Pin k of the ring: 12 o'clock is k = 0, clockwise, 15 degrees apart."""
    angle = math.radians(k * 360.0 / PIN_COUNT)
    return (
        CENTER + RING_RADIUS * math.sin(angle),
        CENTER - RING_RADIUS * math.cos(angle),
    )


def nearest_ring_pin(point: Point) -> tuple[int, Point, float]:
    """The ring pin nearest to ``point``: (index, position, distance)."""
    best_k, best, best_d = 0, pin_on_ring(0), math.dist(point, pin_on_ring(0))
    for k in range(1, PIN_COUNT):
        p = pin_on_ring(k)
        d = math.dist(point, p)
        if d < best_d:
            best_k, best, best_d = k, p, d
    return best_k, best, best_d


def build_geometry() -> Geometry:
    """The FT monogram as thread between pins, in the 32x32 viewBox.

    The letters sit in the middle of the board (x and y 9.5..22.5) so they stay
    readable at 16 px.  Each stroke is a chord between two pins: a pin sits at
    every thread endpoint and the thread's round cap is that pin's head.

    Why the endpoints are *their own* pins and not ring pins: snapping them to
    the ring was tried and does not make letters.  The ring is 11.5 units out,
    so the F's middle bar -- which starts at the spine's midpoint (9.5, 16) --
    snaps to the ring's leftmost pin at (4.5, 16), 5.2 units away, and both of
    its endpoints land on that same pin; the top bar of the F snaps to (7.87,
    7.87) and (13.02, 4.89), a 30-degree diagonal.  So the ring is the board's
    pin frame and the letters are wound around their own pins inside it.
    """
    middle = (LETTER_TOP + LETTER_BOTTOM) / 2.0
    t_stem_x = (T_BAR_FROM + LETTER_RIGHT) / 2.0

    chords = [
        # F: spine, top bar, middle bar
        Chord("F spine", (LETTER_LEFT, LETTER_TOP), (LETTER_LEFT, LETTER_BOTTOM)),
        Chord("F top bar", (LETTER_LEFT, LETTER_TOP), (F_TOP_BAR_TO, LETTER_TOP)),
        Chord("F middle bar", (LETTER_LEFT, middle), (F_MIDDLE_BAR_TO, middle)),
        # T: top bar, stem down from its middle
        Chord("T top bar", (T_BAR_FROM, LETTER_TOP), (LETTER_RIGHT, LETTER_TOP)),
        Chord("T stem", (t_stem_x, LETTER_TOP), (t_stem_x, LETTER_BOTTOM)),
    ]

    # Every thread endpoint is a pin; shared corners (the F's spine top, the
    # T's stem top) are one pin, not two.
    letter_pins: list[Point] = []
    for chord in chords:
        for point in (chord.start, chord.end):
            if point not in letter_pins:
                letter_pins.append(point)

    ring = [pin_on_ring(k) for k in range(PIN_COUNT)]
    return Geometry(pins=ring + letter_pins, ring=ring, chords=chords, letter_pins=letter_pins)


# --- checks ------------------------------------------------------------------


def segment_distance(point: Point, chord: Chord) -> float:
    """Distance from ``point`` to the segment (not the infinite line)."""
    (ax, ay), (bx, by) = chord.start, chord.end
    dx, dy = bx - ax, by - ay
    span = dx * dx + dy * dy
    t = 0.0 if span == 0 else max(0.0, min(1.0, ((point[0] - ax) * dx + (point[1] - ay) * dy) / span))
    return math.hypot(point[0] - (ax + t * dx), point[1] - (ay + t * dy))


def check_geometry(geometry: Geometry) -> list[str]:
    """Assert the design constraints and report the numbers."""
    report: list[str] = []
    by_name = {c.name: c for c in geometry.chords}

    # the letters must not melt into the ring of pins
    clearance = min(
        segment_distance(pin, chord) - PIN_RADIUS - THREAD_CAP
        for chord in geometry.chords
        for pin in geometry.ring
    )
    assert clearance >= MIN_PIN_CLEARANCE, f"letter pin clearance {clearance:.2f} < {MIN_PIN_CLEARANCE}"
    report.append(f"closest thread-to-ring-pin gap  {clearance:.2f} units")

    # the F's top bar and the T's top bar must not merge into one line
    gap = (
        T_BAR_FROM - THREAD_CAP
    ) - (
        F_TOP_BAR_TO + THREAD_CAP
    )
    assert gap >= MIN_LETTER_GAP, f"F/T gap {gap:.2f} < {MIN_LETTER_GAP}"
    report.append(f"F-to-T gap on the cap line      {gap:.2f} units")

    # nothing may be so short that it reads as a dot
    shortest = min(chords_length(geometry.chords), key=lambda pair: pair[1])
    assert shortest[1] + 2 * THREAD_CAP >= MIN_BAR_LENGTH, f"{shortest[0]} is only {shortest[1]:.2f}"
    report.append(f"shortest bar                    {shortest[0]} {shortest[1]:.2f} units")

    # and the F's middle bar really is the F's middle
    assert abs((by_name["F middle bar"].start[1]) - (LETTER_TOP + LETTER_BOTTOM) / 2.0) < 1e-9
    report.append(f"letters occupy                  x {LETTER_LEFT}..{LETTER_RIGHT}, y {LETTER_TOP}..{LETTER_BOTTOM}")
    return report


def chords_length(chords: list[Chord]) -> list[tuple[str, float]]:
    return [(c.name, math.dist(c.start, c.end)) for c in chords]


# --- SVG ---------------------------------------------------------------------


def num(value: float) -> str:
    """A coordinate for the SVG: two decimals, no trailing zeros."""
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return "0" if text in ("-0", "") else text


def svg_document(geometry: Geometry) -> str:
    """The 32x32 icon as SVG, written from the same geometry as the rasters."""
    lines = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">',
        f'  <rect width="32" height="32" rx="{num(CORNER_RADIUS)}" fill="#000"/>',
        '  <g fill="#fff">',
        "    <!-- the ring of pins -->",
    ]
    lines += [f'    <circle cx="{num(x)}" cy="{num(y)}" r="{num(PIN_RADIUS)}"/>' for x, y in geometry.ring]
    lines += ["    <!-- the pins the letters are wound around (under the thread caps) -->"]
    lines += [f'    <circle cx="{num(x)}" cy="{num(y)}" r="{num(PIN_RADIUS)}"/>' for x, y in geometry.letter_pins]
    lines += [
        "  </g>",
        f'  <g fill="none" stroke="#fff" stroke-width="{num(THREAD_WIDTH)}" stroke-linecap="round">',
        "    <!-- the letters, strung pin to pin (F: spine, top, middle; T: top, stem) -->",
    ]
    lines += [
        f'    <line x1="{num(c.start[0])}" y1="{num(c.start[1])}" '
        f'x2="{num(c.end[0])}" y2="{num(c.end[1])}"/><!-- {c.name} -->'
        for c in geometry.chords
    ]
    lines += ["  </g>", "</svg>", ""]
    return "\n".join(lines)


# --- raster ------------------------------------------------------------------


def render_icon(geometry: Geometry, px: int, *, rounded: bool, opaque: bool) -> Image.Image:
    """Draw the icon at ``px`` px: 4x supersampled, then LANCZOS down to size.

    ``rounded`` keeps the black rounded square (transparent corners); ``opaque``
    fills the whole square black (for the iOS touch icon, which iOS masks).
    """
    hi = px * SUPERSAMPLE
    scale = hi / SIZE  # hi-res pixels per viewBox unit

    if opaque:
        image = Image.new("RGB", (hi, hi), GROUND)
    else:
        image = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    if rounded and not opaque:
        draw.rounded_rectangle((0, 0, hi - 1, hi - 1), radius=CORNER_RADIUS * scale, fill=(0, 0, 0, 255))

    white = (255, 255, 255, 255) if image.mode == "RGBA" else (255, 255, 255)

    # pins
    pin_r = PIN_RADIUS * scale
    for x, y in geometry.pins:
        draw.ellipse((x * scale - pin_r, y * scale - pin_r, x * scale + pin_r, y * scale + pin_r), fill=white)

    # thread: a straight line per chord, with a round cap at each end
    half = THREAD_CAP * scale
    for chord in geometry.chords:
        a = (chord.start[0] * scale, chord.start[1] * scale)
        b = (chord.end[0] * scale, chord.end[1] * scale)
        draw.line((a, b), fill=white, width=max(1, round(THREAD_WIDTH * scale)))
        for cx, cy in (a, b):
            draw.ellipse((cx - half, cy - half, cx + half, cy + half), fill=white)

    return image.resize((px, px), Image.Resampling.LANCZOS)


# --- main --------------------------------------------------------------------


def main() -> None:
    geometry = build_geometry()
    for line in check_geometry(geometry):
        print(f"  {line}")

    PUBLIC.mkdir(parents=True, exist_ok=True)

    # the SVG, from the same geometry
    (PUBLIC / "icon.svg").write_text(svg_document(geometry), encoding="utf-8")

    # rounded square, transparent corners, for the browser
    small = {16: render_icon(geometry, 16, rounded=True, opaque=False)}
    small[32] = render_icon(geometry, 32, rounded=True, opaque=False)
    small[48] = render_icon(geometry, 48, rounded=True, opaque=False)
    small[16].save(PUBLIC / "icon-16.png")
    small[32].save(PUBLIC / "icon-32.png")

    # one .ico holding 16, 32 and 48 px frames, each rendered from the geometry
    small[48].save(
        PUBLIC / "favicon.ico",
        format="ICO",
        sizes=ICO_SIZES,
        append_images=[small[16], small[32]],
    )

    # iOS: an opaque full-bleed black square (iOS puts its own rounded mask on it)
    render_icon(geometry, APPLE_SIZE, rounded=False, opaque=True).save(PUBLIC / "apple-touch-icon.png")

    for name in ("icon.svg", "apple-touch-icon.png", "icon-32.png", "icon-16.png", "favicon.ico"):
        path = PUBLIC / name
        print(f"  {name:24} {path.stat().st_size:6d} bytes")


if __name__ == "__main__":
    main()
