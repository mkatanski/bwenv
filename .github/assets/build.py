#!/usr/bin/env python3
"""Build the README graphics.

Writes each graphic as an SVG with the Departure Mono font embedded, then renders it to a 2x PNG
with headless Google Chrome. The PNGs are what the README shows.

    python3 .github/assets/build.py [name ...]

Names: header, how-it-works, mark, social-preview. No name builds them all. Set CHROME to the
Chrome binary if it is not in the usual macOS place. Pixel art (icons, the mark, the wordmark) is
drawn below as rows of '#' and '.', so changing it means changing those rows.
"""

import base64
import os
import subprocess
import sys
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parent
FONT_FILE = HERE / "fonts" / "DepartureMono-Regular.woff2"
CHROME = os.environ.get(
    "CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
)

BG = "#0d1117"
CARD = "#10161d"
BORDER = "#283039"
DOT = "#1c232c"
BOX = "#161c24"
TEXT = "#e6edf3"
SOFT = "#b1bac4"
DIM = "#7d8590"
ACCENT = "#4ade80"
ACCENT_DARK = "#166534"
BLOCK = "#ff6b4a"

# Departure Mono is monospaced: every glyph is 350 units wide on a 550-unit em, and its caps are
# 400 units tall. One font pixel is size / 11, so sizes that are multiples of 5.5 stay sharp at 2x.
ADVANCE = 350 / 550
CAP = 400 / 550


def num(value: float) -> str:
    return f"{value:.2f}".rstrip("0").rstrip(".")


def text_width(label: str, size: float) -> float:
    return len(label) * size * ADVANCE


# --- pixel art --------------------------------------------------------------------------------

ICONS = {
    "vault": [
        "##########",
        "#........#",
        "#.######.#",
        "#.#....#.#",
        "#.#.##.###",
        "#.#.##.###",
        "#.#....#.#",
        "#.######.#",
        "#........#",
        "##########",
    ],
    "file": [
        "######....",
        "#....##...",
        "#....#.#..",
        "#....####.",
        "#.......#.",
        "#.#####.#.",
        "#.......#.",
        "#.####..#.",
        "#.......#.",
        "#########.",
    ],
    "braces": [
        "..##..##..",
        ".#......#.",
        ".#......#.",
        ".#......#.",
        "#........#",
        ".#......#.",
        ".#......#.",
        ".#......#.",
        "..##..##..",
        "..........",
    ],
    "terminal": [
        "##########",
        "#........#",
        "#.#......#",
        "#..#.....#",
        "#...#....#",
        "#..#.....#",
        "#.#..###.#",
        "#........#",
        "#........#",
        "##########",
    ],
    "robot": [
        "....##....",
        "....##....",
        "##########",
        "#........#",
        "#.##..##.#",
        "#.##..##.#",
        "#........#",
        "#..####..#",
        "#........#",
        "##########",
    ],
    "shield": [
        "##########",
        "#........#",
        "#...##...#",
        "#..####..#",
        "#...##...#",
        "#...##...#",
        "#........#",
        ".#......#.",
        "..#....#..",
        "...####...",
    ],
    "hash": [
        "..#...#...",
        "..#...#...",
        "#########.",
        "..#...#...",
        "..#...#...",
        "..#...#...",
        "#########.",
        "..#...#...",
        "..#...#...",
        "..........",
    ],
    "question": [
        "..######..",
        ".##....##.",
        ".......##.",
        "......##..",
        ".....##...",
        "....##....",
        "....##....",
        "..........",
        "....##....",
        "....##....",
    ],
    "lock": [
        "...####...",
        "..##..##..",
        "..#....#..",
        "..#....#..",
        "##########",
        "##########",
        "####..####",
        "####..####",
        "##########",
        "##########",
    ],
}

# The mark: a padlock whose body holds a shell prompt.
SHACKLE = [
    "....########....",
    "...##########...",
    "..###......###..",
    "..##........##..",
    "..##........##..",
    "..##........##..",
]
BODY = [
    "################",
    "################",
    "###.############",
    "####.###########",
    "#####.##########",
    "####.###########",
    "###.####.....###",
    "################",
    "################",
    "################",
]
MARK_COLUMNS = 16
MARK_ROWS = len(SHACKLE) + len(BODY)

LETTERS = {
    "B": ["#####.", "##..##", "##..##", "#####.", "##..##", "##..##", "#####."],
    "W": ["##...##", "##...##", "##.#.##", "##.#.##", "#######", "###.###", "##...##"],
    "E": ["######", "##....", "##....", "#####.", "##....", "##....", "######"],
    "N": ["##..##", "###.##", "######", "##.###", "##..##", "##..##", "##..##"],
    "V": ["##...##", "##...##", "##...##", ".##.##.", ".##.##.", "..###..", "...#..."],
}
LETTER_ROWS = 7


def pixels(rows: list[str], x: float, y: float, cell: float, fill: str) -> str:
    """One path for a grid of '#' cells, merging each horizontal run into one rectangle."""
    parts = []
    for r, row in enumerate(rows):
        c = 0
        while c < len(row):
            if row[c] != "#":
                c += 1
                continue
            end = c
            while end < len(row) and row[end] == "#":
                end += 1
            w = (end - c) * cell
            parts.append(
                f"M{num(x + c * cell)} {num(y + r * cell)}h{num(w)}v{num(cell)}h{num(-w)}z"
            )
            c = end
    return f'<path fill="{fill}" d="{"".join(parts)}"/>'


def icon(name: str, x: float, y: float, cell: float, fill: str) -> str:
    return pixels(ICONS[name], x, y, cell, fill)


def mark(x: float, y: float, cell: float) -> str:
    return pixels(SHACKLE, x, y, cell, TEXT) + pixels(
        BODY, x, y + len(SHACKLE) * cell, cell, ACCENT
    )


def wordmark_width(word: str, cell: float) -> float:
    return (sum(len(LETTERS[ch][0]) for ch in word) + len(word) - 1) * cell


def wordmark(word: str, x: float, y: float, cell: float) -> str:
    """Block letters with a hard green shadow one cell down and to the right."""
    shadow, face = [], []
    cursor = x
    for ch in word:
        rows = LETTERS[ch]
        shadow.append(pixels(rows, cursor + cell / 2, y + cell / 2, cell, ACCENT_DARK))
        face.append(pixels(rows, cursor, y, cell, TEXT))
        cursor += (len(rows[0]) + 1) * cell
    return "".join(shadow + face)


# --- shapes -----------------------------------------------------------------------------------


def text(
    x: float,
    y: float,
    label: str,
    size: float,
    fill: str = TEXT,
    anchor: str = "start",
) -> str:
    extra = "" if anchor == "start" else f' text-anchor="{anchor}"'
    return (
        f'<text x="{num(x)}" y="{num(y)}" font-size="{num(size)}" fill="{fill}"{extra}>'
        f"{escape(label)}</text>"
    )


def rect(x: float, y: float, w: float, h: float, fill: str, stroke: str = "", sw: float = 2) -> str:
    if not stroke:
        return f'<rect x="{num(x)}" y="{num(y)}" width="{num(w)}" height="{num(h)}" fill="{fill}"/>'
    return (
        f'<rect x="{num(x + sw / 2)}" y="{num(y + sw / 2)}" width="{num(w - sw)}" '
        f'height="{num(h - sw)}" fill="{fill}" stroke="{stroke}" stroke-width="{num(sw)}"/>'
    )


def hline(x1: float, x2: float, y: float, color: str, thick: float = 2) -> str:
    return rect(min(x1, x2), y - thick / 2, abs(x2 - x1), thick, color)


def vline(x: float, y1: float, y2: float, color: str, thick: float = 2) -> str:
    return rect(x - thick / 2, min(y1, y2), thick, abs(y2 - y1), color)


def dashed(x1: float, x2: float, y: float, color: str, dash: float = 8, gap: float = 6) -> str:
    out, pos = [], x1
    while pos < x2:
        out.append(hline(pos, min(pos + dash, x2), y, color))
        pos += dash + gap
    return "".join(out)


def vdashed(x: float, y1: float, y2: float, color: str, dash: float = 8, gap: float = 6) -> str:
    out, pos = [], y1
    while pos < y2:
        out.append(vline(x, pos, min(pos + dash, y2), color))
        pos += dash + gap
    return "".join(out)


ARROW = ["#...", "##..", "###.", "####", "###.", "##..", "#..."]


def arrow(x_tip: float, y: float, color: str, cell: float = 2) -> str:
    """A pixel arrowhead pointing right, its tip at x_tip, centered on y."""
    return pixels(ARROW, x_tip - 4 * cell, y - 3.5 * cell, cell, color)


def chip(x: float, y: float, label: str, filled: bool) -> tuple[str, float]:
    size, pad, h = 16.5, 14, 32
    w = text_width(label, size) + 2 * pad
    shape = rect(x, y, w, h, ACCENT) if filled else rect(x, y, w, h, BOX, BORDER)
    baseline = y + h / 2 + size * CAP / 2
    return shape + text(x + pad, baseline, label, size, BG if filled else TEXT), w


def node(
    x: float,
    y: float,
    w: float,
    icon_name: str,
    title: str,
    lines: tuple[str, ...] = (),
    stroke: str = BORDER,
    accent: str = TEXT,
    size: float = 22,
) -> tuple[str, float]:
    """A box with an icon and a title, and optional dim lines under it. Returns (svg, height)."""
    head = 44 if size >= 22 else 36
    cell = 2 if size >= 22 else 1.5
    h = head + (len(lines) * 24 + 10 if lines else 0)
    pad = 14
    baseline = y + head / 2 + size * CAP / 2
    icon_size = 10 * cell
    out = [rect(x, y, w, h, BOX, stroke)]
    out.append(icon(icon_name, x + pad, y + (head - icon_size) / 2, cell, accent))
    out.append(text(x + pad + icon_size + 10, baseline, title, size, accent))
    for i, line in enumerate(lines):
        out.append(text(x + pad, y + head + 16 + i * 24, line, 16.5, DIM))
    return "".join(out), h


# --- documents --------------------------------------------------------------------------------


def document(w: int, h: int, body: str, card: bool = True) -> str:
    font = base64.b64encode(FONT_FILE.read_bytes()).decode()
    background = ""
    if card:
        background = (
            f'<rect x="1" y="1" width="{w - 2}" height="{h - 2}" rx="14" fill="{CARD}" '
            f'stroke="{BORDER}" stroke-width="2"/>'
            f'<rect x="2" y="2" width="{w - 4}" height="{h - 4}" rx="13" fill="url(#dots)"/>'
        )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" shape-rendering="crispEdges">
<!-- Generated by .github/assets/build.py. Font: Departure Mono by Helena Zhang, SIL Open Font License 1.1 (fonts/LICENSE). -->
<defs>
<style>
@font-face {{ font-family: "Departure Mono"; src: url(data:font/woff2;base64,{font}) format("woff2"); }}
text {{ font-family: "Departure Mono", ui-monospace, monospace; }}
</style>
<pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><rect x="7" y="7" width="2" height="2" fill="{DOT}"/></pattern>
</defs>
{background}
{body}
</svg>
"""


def header() -> tuple[int, int, str]:
    w, h = 1200, 360
    out = []

    # A shell prompt in the corner, and the version on the other side.
    out.append(text(48, 52, "$", 16.5, ACCENT))
    out.append(text(48 + 2 * 10.5, 52, "bwenv sync --env local", 16.5, DIM))
    out.append(rect(48 + 25 * 10.5, 40, 10.5, 15, ACCENT))
    out.append(text(w - 48, 52, "MIT · BUN · v0.1", 16.5, DIM, "end"))

    # Mark and wordmark, bottoms aligned.
    cell_mark, cell_word = 7, 14
    top = 96
    out.append(mark(48, top, cell_mark))
    bottom = top + MARK_ROWS * cell_mark
    word_x = 48 + MARK_COLUMNS * cell_mark + 36
    out.append(wordmark("BWENV", word_x, bottom - LETTER_ROWS * cell_word, cell_word))
    word_right = word_x + wordmark_width("BWENV", cell_word)

    # Rule, tagline, chips.
    rule_y = bottom + 26
    out.append(hline(48, word_right, rule_y, BORDER, 3))
    out.append(hline(48, 48 + MARK_COLUMNS * cell_mark, rule_y, ACCENT, 3))
    out.append(text(48, rule_y + 40, "LOCAL SECRET FILES, REBUILT FROM YOUR VAULT", 22, SOFT))
    x = 48
    for label, filled in (("BITWARDEN", True), ("DOTENV", False), ("CLAUDE CODE GUARD", False)):
        svg, cw = chip(x, rule_y + 62, label, filled)
        out.append(svg)
        x += cw + 12

    # A small graph of where the values go.
    files = [".ENV", ".DEV.VARS", "~/.KEYS"]
    fx, fw, fh, gap = 1000, 152, 36, 22
    total = len(files) * fh + (len(files) - 1) * gap
    fy0 = 176 - total / 2 + 14
    centers = [fy0 + i * (fh + gap) + fh / 2 for i in range(len(files))]
    vx, vw = 790, 150
    vault_svg, vh = node(vx, centers[1] - 22, vw, "vault", "VAULT", stroke=ACCENT, accent=ACCENT)
    out.append(text(vx, centers[1] - 22 - 14, "BITWARDEN", 16.5, DIM))
    out.append(text(fx, fy0 - 14, "GIT-IGNORED", 16.5, DIM))
    bus = 960
    out.append(hline(vx + vw, bus, centers[1], ACCENT))
    out.append(vline(bus, centers[0], centers[-1], ACCENT))
    for cy, label in zip(centers, files):
        out.append(hline(bus, fx - 2, cy, ACCENT))
        out.append(arrow(fx - 2, cy, ACCENT))
        svg, _ = node(fx, cy - fh / 2, fw, "file", label, size=16.5)
        out.append(svg)
    out.append(vault_svg)
    return w, h, "".join(out)


def how_it_works() -> tuple[int, int, str]:
    w, h = 1200, 620
    out = []
    left = 48

    # Lane 1: restore.
    out.append(text(left, 56, "01", 16.5, ACCENT))
    out.append(text(left + 3 * 10.5, 56, "RESTORE: ONE COMMAND REBUILDS EVERY FILE", 16.5, DIM))

    a_svg, a_h = node(
        left, 88, 300, "braces", "BWENV.JSON", ("committed to the repo", "says WHAT and WHERE")
    )
    b_y = 88 + a_h + 28
    b_svg, b_h = node(
        left,
        b_y,
        300,
        "vault",
        "BITWARDEN VAULT",
        ("your own vault", "holds the VALUES"),
        stroke=ACCENT,
        accent=ACCENT,
    )
    a_mid = 88 + 22
    b_mid = b_y + 22
    sync_x, sync_w = 452, 236
    sync_mid = (a_mid + b_mid) / 2
    sync_svg, sync_h = node(
        sync_x, sync_mid - 22, sync_w, "terminal", "BWENV SYNC", stroke=ACCENT, accent=ACCENT
    )
    join_x = 396
    out.append(hline(left + 300, join_x, a_mid, BORDER))
    out.append(hline(left + 300, join_x, b_mid, ACCENT))
    out.append(vline(join_x, a_mid, sync_mid, BORDER))
    out.append(vline(join_x, sync_mid, b_mid, ACCENT))
    out.append(hline(join_x, sync_x - 2, sync_mid, ACCENT))
    out.append(arrow(sync_x - 2, sync_mid, ACCENT))

    # Files on disk.
    files = [".ENV", ".DEV.VARS", "~/.MY-APP-KEYS"]
    fx, fw, fh, gap = 868, 284, 36, 18
    fy0 = sync_mid - (len(files) * fh + (len(files) - 1) * gap) / 2
    centers = [fy0 + i * (fh + gap) + fh / 2 for i in range(len(files))]
    bus = 800
    out.append(hline(sync_x + sync_w, bus, sync_mid, ACCENT))
    out.append(vline(bus, centers[0], centers[-1], ACCENT))
    for cy, label in zip(centers, files):
        out.append(hline(bus, fx - 2, cy, ACCENT))
        out.append(arrow(fx - 2, cy, ACCENT))
        svg, _ = node(fx, cy - fh / 2, fw, "file", label, size=16.5)
        out.append(svg)
    out.append(text(fx, fy0 - 14, "ON DISK · GIT-IGNORED", 16.5, DIM))

    # State, under sync.
    state_y = sync_mid + 22 + 64
    state_svg, state_h = node(
        sync_x,
        state_y,
        sync_w,
        "hash",
        "STATE",
        ("hashes, never values",),
    )
    out.append(vdashed(sync_x + sync_w / 2, sync_mid + 22, state_y, DIM))
    note_y = state_y + 22
    out.append(text(fx, note_y - 10, "EDITED BY HAND?", 16.5, BLOCK))
    out.append(text(fx, note_y + 14, "a CONFLICT, left alone:", 16.5, DIM))
    out.append(text(fx, note_y + 38, "keep yours, or --force", 16.5, DIM))
    out.append(dashed(sync_x + sync_w, fx - 16, note_y, DIM))

    out += [a_svg, b_svg, sync_svg, state_svg]

    # Lane 2: guard.
    lane2 = 418
    out.append(hline(left, w - left, lane2 - 36, BORDER))
    out.append(text(left, lane2, "02", 16.5, ACCENT))
    out.append(text(left + 3 * 10.5, lane2, "GUARD: AGENTS NEVER SEE A VALUE", 16.5, DIM))
    row_y = lane2 + 32
    steps = [
        ("robot", "AGENT", ("reads, greps, edits",), BORDER, TEXT, 236),
        ("shield", "PRETOOLUSE HOOK", ("bwenv hook claude",), BORDER, TEXT, 280),
        ("question", "IS-SECRET?", ("bwenv is-secret",), BORDER, TEXT, 220),
        ("lock", "BLOCKED", ("try: bwenv list",), BLOCK, BLOCK, 220),
    ]
    gap2 = (w - 2 * left - sum(s[5] for s in steps)) / (len(steps) - 1)
    x = left
    prev_right = None
    for icon_name, title, lines, stroke, accent, sw in steps:
        if prev_right is not None:
            color = BLOCK if title == "BLOCKED" else BORDER
            out.append(hline(prev_right, x - 2, row_y + 22, color))
            out.append(arrow(x - 2, row_y + 22, color))
        svg, _ = node(x, row_y, sw, icon_name, title, lines, stroke, accent)
        out.append(svg)
        prev_right = x + sw
        x += sw + gap2

    # Footer.
    out.append(hline(left, w - left, h - 60, BORDER))
    out.append(text(left, h - 28, "NO COMMAND EVER PRINTS A VALUE.", 16.5, ACCENT))
    out.append(
        text(w - left, h - 28, "vault commands refuse under CLAUDECODE=1", 16.5, DIM, "end")
    )
    return w, h, "".join(out)


def mark_only() -> tuple[int, int, str]:
    size = 256
    cell = 12
    x = (size - MARK_COLUMNS * cell) / 2
    y = (size - MARK_ROWS * cell) / 2
    return size, size, mark(x, y, cell)


def social_preview() -> tuple[int, int, str]:
    w, h = 1280, 640
    out = []
    cell_mark, cell_word = 10, 20
    word_w = wordmark_width("BWENV", cell_word)
    group_w = MARK_COLUMNS * cell_mark + 48 + word_w
    x0 = (w - group_w) / 2
    top = 170
    out.append(mark(x0, top, cell_mark))
    bottom = top + MARK_ROWS * cell_mark
    word_x = x0 + MARK_COLUMNS * cell_mark + 48
    out.append(wordmark("BWENV", word_x, bottom - LETTER_ROWS * cell_word, cell_word))
    out.append(hline(x0, x0 + group_w, bottom + 40, BORDER, 3))
    out.append(hline(x0, x0 + MARK_COLUMNS * cell_mark, bottom + 40, ACCENT, 3))
    out.append(text(w / 2, bottom + 96, "LOCAL SECRET FILES, REBUILT FROM YOUR VAULT", 27.5, SOFT, "middle"))
    labels = (("BITWARDEN", True), ("DOTENV", False), ("CLAUDE CODE GUARD", False))
    widths = [text_width(label, 16.5) + 28 for label, _ in labels]
    x = (w - (sum(widths) + 12 * (len(widths) - 1))) / 2
    for label, filled in labels:
        svg, cw = chip(x, bottom + 128, label, filled)
        out.append(svg)
        x += cw + 12
    return w, h, "".join(out)


BUILDERS = {
    "header": (header, True),
    "how-it-works": (how_it_works, True),
    "mark": (mark_only, True),
    "social-preview": (social_preview, True),
}


def render(name: str, w: int, h: int) -> None:
    svg = HERE / f"{name}.svg"
    png = HERE / f"{name}.png"
    subprocess.run(
        [
            CHROME,
            "--headless",
            "--disable-gpu",
            "--hide-scrollbars",
            "--force-device-scale-factor=2",
            "--default-background-color=00000000",
            f"--window-size={w},{h}",
            f"--screenshot={png}",
            svg.as_uri(),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def main(names: list[str]) -> None:
    for name in names or list(BUILDERS):
        if name not in BUILDERS:
            sys.exit(f"Unknown graphic {name!r}. Known: {', '.join(BUILDERS)}")
        build, card = BUILDERS[name]
        w, h, body = build()
        (HERE / f"{name}.svg").write_text(document(w, h, body, card))
        render(name, w, h)
        print(f"{name}: {w}x{h} -> {name}.svg, {name}.png ({w * 2}x{h * 2})")


if __name__ == "__main__":
    main(sys.argv[1:])
