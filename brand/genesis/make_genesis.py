"""Qwaddle Genesis: layered 32x32 penguin collection.

Every trait is drawn here as pixel art on a 32x32 grid of palette keys.
Running this file writes:

  traits.json                       on-chain layer data (palette + RLE layers)
  layers/<category>/<trait>.png     each trait at native size, transparent
  previews/grid-64.png              64 seeded random tokens
  previews/rarity-sheet.png         every trait with its odds
  previews/showcase-1..6.png        hand-picked tokens at x16

Layer format (matches the contracts): 32x32 row-major, palette index 0 is
transparent, palette[i] in the JSON is colour index i + 1, each layer is a
hex string of (count, colour index) byte pairs covering exactly 1024 pixels.
"""
import json
import os
import random
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "src"))
import qpix  # noqa: E402

N_PX = 32

# ---------------------------------------------------------------- palette
# One shared palette. The opening block is the brand palette from qpix.PAL,
# the rest are the extra shades the collection needs. Keys are single
# characters so the layer grids below stay readable.
PALETTE = [
    # brand
    ("K", "#0a0e24"),  # outline, deepest navy
    ("N", "#1c2b5e"),  # navy back
    ("B", "#2d5aa8"),  # mid blue
    ("b", "#6cb4ec"),  # ice blue
    ("w", "#cfe9fb"),  # ice shade
    ("W", "#f5fbff"),  # snow white
    ("O", "#ff9a3c"),  # beak / feet orange
    ("o", "#d4601a"),  # dark orange
    ("P", "#9b5cff"),  # purple
    ("p", "#5b2fc0"),  # dark purple
    ("C", "#3ff0ff"),  # qubit cyan
    ("c", "#b8fdff"),  # pale cyan
    ("0", "#070a1c"),  # night sky 0
    ("1", "#0e1438"),  # night sky 1
    ("2", "#1a1650"),  # night sky 2
    ("3", "#2a1d6b"),  # night sky 3
    ("a", "#2bffb0"),  # aurora green
    ("e", "#29c7ff"),  # aurora blue
    ("v", "#b06bff"),  # aurora violet
    ("Y", "#ffd24a"),  # gold
    ("y", "#b8891e"),  # dark gold
    ("G", "#8a93b8"),  # steel
    ("g", "#4b5378"),  # dark steel
    ("R", "#ff4d6d"),  # red
    # collection extras
    ("r", "#a8264a"),  # deep red
    ("j", "#232842"),  # charcoal (adelie / rockhopper backs)
    ("h", "#3a4163"),  # slate highlight
    ("L", "#fff4c8"),  # pale sun
    ("l", "#ffe08a"),  # soft yellow
    ("m", "#ffb48c"),  # peach
    ("n", "#ff7f9e"),  # dawn pink
    ("q", "#b4508f"),  # dusk magenta
    ("Q", "#6a2f7a"),  # dusk plum
    ("u", "#0b2a45"),  # deep sea
    ("t", "#12506e"),  # sea teal
    ("T", "#2a8fae"),  # light teal
    ("i", "#a9dcef"),  # pale ice (day sky)
    ("x", "#4a2c1c"),  # dark wood
    ("X", "#8a5634"),  # wood
    ("F", "#ff9ccf"),  # pink
    ("f", "#d45c9a"),  # dark pink
    ("s", "#5d6d99"),  # blizzard mid
    ("S", "#b7c3dd"),  # blizzard light
    ("d", "#1d6b4f"),  # deep green
    ("D", "#3fbf7f"),  # green
    ("z", "#c97f2a"),  # amber (cocoa / lantern rim)
    ("Z", "#6b3a1e"),  # cocoa brown
]
KEYS = [k for k, _ in PALETTE]
assert len(set(KEYS)) == len(KEYS), "duplicate palette key"
assert len(PALETTE) <= 64
INDEX = {k: i + 1 for i, k in enumerate(KEYS)}  # 0 = transparent
RGB = {k: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) for k, h in PALETTE}


# ---------------------------------------------------------------- grid helpers
def blank():
    return [[None] * N_PX for _ in range(N_PX)]


def put(g, x, y, k):
    if 0 <= x < N_PX and 0 <= y < N_PX and k not in (None, "."):
        assert k in INDEX, k
        g[y][x] = k


def stamp(g, x0, y0, rows, mirror=False):
    """Draw string rows at (x0, y0); '.' is transparent."""
    for dy, row in enumerate(rows):
        for dx, k in enumerate(row):
            if k != ".":
                x = x0 + dx
                put(g, (N_PX - 1 - x) if mirror else x, y0 + dy, k)


def sym(g, x0, y0, rows):
    """Stamp on the left and mirrored on the right (symmetric about x=15.5)."""
    stamp(g, x0, y0, rows)
    stamp(g, x0, y0, rows, mirror=True)


def half(rows16):
    """Expand 16-wide left halves into full symmetric 32-wide rows."""
    out = []
    for r in rows16:
        assert len(r) == 16, (len(r), r)
        out.append(r + r[::-1])
    return out


def full(g, rows, y0=0):
    for dy, row in enumerate(rows):
        assert len(row) == 32, (len(row), row)
    stamp(g, 0, y0, rows)


def hline(g, x0, x1, y, k):
    for x in range(x0, x1 + 1):
        put(g, x, y, k)


def vline(g, x, y0, y1, k):
    for y in range(y0, y1 + 1):
        put(g, x, y, k)


def rect(g, x0, y0, x1, y1, k):
    for y in range(y0, y1 + 1):
        hline(g, x0, x1, y, k)


def bands(g, rows_keys):
    """Fill whole rows: list of (y0, y1, key)."""
    for y0, y1, k in rows_keys:
        rect(g, 0, y0, 31, y1, k)


def dither_row(g, y, k, phase=0, x0=0, x1=31):
    """Light 1-in-4 stipple of key k on the last row of a band (soft seam)."""
    for x in range(x0, x1 + 1):
        if (x + phase * 2) % 4 == 0:
            put(g, x, y, k)


# ================================================================= BACKGROUND
def bg_aurora_night():
    g = blank()
    bands(g, [(0, 9, "0"), (10, 16, "1"), (17, 22, "2"), (23, 25, "3")])
    dither_row(g, 9, "1", 0)
    dither_row(g, 16, "2", 1)
    dither_row(g, 22, "3", 0)
    # one aurora curtain sweeping across the top, bright lower hem
    # hem height per column (a slow S-curve) and ray length per column
    curve = [7, 7, 6, 6, 5, 5, 5, 5, 6, 6, 7, 7, 8, 8, 8, 8,
             8, 8, 7, 7, 6, 6, 6, 6, 7, 7, 8, 8, 9, 9, 9, 9]
    rays = [2, 3, 4, 3, 2, 3, 5, 4, 3, 2, 3, 4, 5, 3, 2, 3,
            4, 3, 2, 4, 5, 4, 3, 2, 3, 4, 3, 2, 3, 5, 4, 3]
    for x, hem in enumerate(curve):
        put(g, x, hem, "a")
        put(g, x, hem - 1, "a")
        put(g, x, hem - 2, "e")
        for y in range(hem - 3, hem - 3 - rays[x], -1):
            put(g, x, y, "v" if y < hem - 4 else "e")
        if rays[x] >= 4:
            put(g, x, hem - 3 - rays[x], "3")
    for x, y in ((2, 12), (29, 10), (6, 18), (26, 15), (13, 1), (22, 9), (3, 1), (30, 20)):
        put(g, x, y, "c")
    put(g, 28, 13, "W")
    # snowfield
    rect(g, 0, 26, 31, 31, "w")
    hline(g, 0, 31, 26, "W")
    for x in range(0, 32, 5):
        put(g, x + 1, 28, "b")
        put(g, x + 2, 28, "b")
    hline(g, 0, 31, 31, "b")
    return g


def bg_polar_dawn():
    g = blank()
    bands(g, [(0, 4, "3"), (5, 9, "Q"), (10, 14, "q"), (15, 19, "n"), (20, 23, "m"), (24, 25, "L")])
    dither_row(g, 4, "Q", 0)
    dither_row(g, 9, "q", 1)
    dither_row(g, 14, "n", 0)
    dither_row(g, 19, "m", 1)
    dither_row(g, 23, "L", 0)
    # sun rising behind the left ice shelf
    stamp(g, 0, 19, ["..LLL..", ".LLLLL.", "LLLLLLL", "LLLLLLL"])
    # distant ice shelf and sea
    hline(g, 0, 31, 24, "i")
    rect(g, 0, 25, 31, 27, "B")
    for x in range(0, 32, 3):
        put(g, x, 25, "m")
    hline(g, 0, 6, 24, "w")
    hline(g, 24, 31, 24, "w")
    stamp(g, 24, 22, ["...wwww.", ".wwwwwwW"])
    # foreground floe
    rect(g, 0, 28, 31, 31, "W")
    hline(g, 0, 31, 28, "w")
    hline(g, 0, 31, 31, "w")
    for x in (2, 3, 27, 28, 29):
        put(g, x, 29, "m")
    for x, y in ((25, 3), (6, 6), (29, 7)):
        put(g, x, y, "L")
    return g


def bg_midnight_sun():
    g = blank()
    bands(g, [(0, 7, "i"), (8, 15, "w"), (16, 22, "L")])
    dither_row(g, 7, "w", 0)
    dither_row(g, 15, "L", 1)
    # pale sun with ring, low in the upper right
    stamp(g, 24, 1, [
        "..llll..",
        ".lLLLLl.",
        "lLLWWLLl",
        "lLWWWWLl",
        "lLWWWWLl",
        "lLLWWLLl",
        ".lLLLLl.",
        "..llll..",
    ])
    # far mountains
    stamp(g, 0, 17, [
        "....w...........................",
        "...wiw...........ww.............",
        "..wiiiw.........wiiw.........w..",
        ".wiiiiiw..w....wiiiiw.......wiw.",
        "wiiiiiiiwwiw..wiiiiiiw.....wiiiw",
        "iiiiiiiiiiiiwwiiiiiiiiwwwwwiiiii",
    ])
    rect(g, 0, 23, 31, 31, "W")
    hline(g, 0, 31, 23, "w")
    # long blue shadow cast away from the sun
    for y, (x0, x1) in zip(range(27, 32), ((4, 14), (2, 13), (0, 12), (0, 11), (0, 10))):
        hline(g, x0, x1, y, "i")
    return g


def bg_blizzard():
    g = blank()
    bands(g, [(0, 11, "s"), (12, 21, "G"), (22, 31, "S")])
    dither_row(g, 11, "G", 0)
    dither_row(g, 21, "S", 1)
    # wind streaks: short slanted dashes in a deliberate staggered pattern
    streaks = [(1, 2), (9, 4), (20, 1), (27, 5), (4, 9), (16, 7), (25, 12), (0, 15),
               (11, 13), (29, 18), (3, 20), (19, 17), (7, 25), (24, 24), (14, 28), (28, 29)]
    for x, y in streaks:
        put(g, x, y, "W")
        put(g, x + 1, y, "W")
        put(g, x + 2, y + 1, "S")
    # drift
    rect(g, 0, 27, 31, 31, "W")
    stamp(g, 0, 25, [
        "wwww......................wwwwww",
        "WWWWww..................wwWWWWWW",
    ])
    hline(g, 0, 31, 27, "W")
    return g


def bg_ice_cave():
    g = blank()
    bands(g, [(0, 31, "u")])
    # arched cave mouth glowing behind the penguin
    import math
    for y in range(4, 25):
        for x in range(N_PX):
            d = math.hypot((x - 15.5) / 11.5, (y - 25.0) / 18.0)
            if d < 0.80:
                put(g, x, y, "w")
            elif d < 0.88:
                put(g, x, y, "b")
            elif d < 0.96:
                put(g, x, y, "T")
            elif d < 1.04:
                put(g, x, y, "t")
    # icicles along the ceiling
    tips = [3, 1, 5, 2, 1, 4, 2, 6, 3, 1, 2, 5, 1, 3, 2, 4, 1, 3, 6, 2, 1, 4, 2, 1, 5, 3, 1, 2, 4, 1, 3, 2]
    for x, n in enumerate(tips):
        for y in range(n):
            put(g, x, y, "b" if y < n - 1 else "c")
        put(g, x, 0, "w")
    # floor
    rect(g, 0, 25, 31, 31, "t")
    hline(g, 0, 31, 25, "T")
    hline(g, 6, 25, 25, "b")
    hline(g, 0, 31, 31, "u")
    # glowing crystals in the corners
    stamp(g, 0, 19, [".C.", ".cC", "CcC", "CCB", "BCB", "tBt"])
    stamp(g, 28, 20, ["..C.", ".CcC", ".CCB", "tBCB", "ttBt"])
    return g


def bg_under_ice():
    g = blank()
    bands(g, [(0, 9, "T"), (10, 19, "t"), (20, 31, "u")])
    dither_row(g, 9, "t", 0)
    dither_row(g, 19, "u", 1)
    # ice ceiling with a breathing hole of daylight
    rect(g, 0, 0, 31, 2, "w")
    hline(g, 0, 31, 3, "b")
    rect(g, 4, 0, 9, 2, "W")
    for x in (0, 2, 3, 12, 13, 19, 23, 24, 29, 31):
        put(g, x, 3, "w")
        put(g, x, 4, "b")
    # light rays falling from the hole
    for i in range(16):
        put(g, 5 + i // 2, 4 + i, "T" if i > 5 else "b")
        put(g, 8 + i // 2, 4 + i, "T" if i > 5 else "b")
    # bubbles
    for x, y in ((27, 9), (28, 6), (26, 13), (2, 14), (1, 11)):
        put(g, x, y, "c")
    stamp(g, 28, 15, [".c.", "c.c", ".c."])
    # sea floor, pebbles and a starfish
    rect(g, 0, 28, 31, 31, "g")
    hline(g, 0, 31, 28, "G")
    for x in (3, 4, 10, 18, 19, 26):
        put(g, x, 29, "s")
    stamp(g, 27, 27, [".R.", "RRR", "R.R"])
    return g


def bg_station_lights():
    g = blank()
    bands(g, [(0, 12, "0"), (13, 20, "1"), (21, 24, "2")])
    dither_row(g, 12, "1", 1)
    dither_row(g, 20, "2", 0)
    for x, y in ((4, 2), (18, 1), (9, 6), (2, 13), (23, 4), (13, 15)):
        put(g, x, y, "c")
    # radio mast with a red beacon
    vline(g, 28, 4, 24, "g")
    for y in range(6, 24, 3):
        put(g, 27, y, "g")
        put(g, 29, y + 1, "g")
    put(g, 28, 2, "R")
    put(g, 28, 3, "r")
    put(g, 27, 2, "r")
    put(g, 29, 2, "r")
    # station huts on the left horizon with warm windows
    stamp(g, 0, 17, [
        "..KKKKKK.......",
        ".KjjjjjjK......",
        "KjYjjYjjjKKKK..",
        "KjjjjjjjKjjjjK.",
        "KjjjjjjjKjOjjK.",
        "KjjjjjjjKjjjjK.",
    ])
    rect(g, 0, 23, 31, 31, "w")
    hline(g, 0, 31, 23, "W")
    # warm light spilling on the snow
    stamp(g, 0, 24, ["llLl....", ".lll....", "..l....."])
    for x in range(1, 32, 4):
        put(g, x, 27, "b")
    hline(g, 0, 31, 31, "b")
    return g


def bg_crystal_field():
    g = blank()
    bands(g, [(0, 8, "2"), (9, 16, "3"), (17, 22, "Q"), (23, 24, "q")])
    dither_row(g, 8, "3", 0)
    dither_row(g, 16, "Q", 1)
    dither_row(g, 22, "q", 0)
    # moon
    stamp(g, 2, 2, [".ww.", "wWWw", "wWWw", ".ww."])
    put(g, 3, 3, "w")
    rect(g, 0, 25, 31, 31, "w")
    hline(g, 0, 31, 25, "W")
    # crystal shards: tall faceted points, light left face, dark right face
    shard_l = [
        "..c....",
        ".cP....",
        ".cP..c.",
        "ccPP.cP",
        "cvPPcvP",
        "cvPpcvP",
        "vvPpvPp",
        "vPppvPp",
    ]
    stamp(g, 0, 17, shard_l)
    shard_r = [
        "....c..",
        "...cP..",
        ".c.cP..",
        "cPccPP.",
        "cPcvPPp",
        "vPvvPpp",
    ]
    stamp(g, 25, 19, shard_r)
    for x, y in ((12, 2), (21, 5), (27, 1), (8, 11)):
        put(g, x, y, "c")
    return g


def bg_iceberg_bay():
    g = blank()
    bands(g, [(0, 10, "e"), (11, 18, "i"), (19, 20, "w")])
    dither_row(g, 10, "i", 0)
    rect(g, 0, 21, 31, 26, "B")
    hline(g, 0, 31, 21, "b")
    for x, y in ((2, 23), (3, 23), (11, 24), (19, 22), (20, 22), (27, 25)):
        put(g, x, y, "b")
    # icebergs
    stamp(g, 0, 12, [
        "..W.....",
        ".WWw....",
        "WWWww...",
        "WWWwww..",
        "WWWWwww.",
        "WWWWwwww",
        "WWWWwwwb",
        "WWWwwwbb",
        "BbbbbBBB",
    ])
    stamp(g, 25, 15, [
        "...WW..",
        "..WWWw.",
        ".WWWwww",
        "WWWWwwb",
        "WWWwwbb",
        "bbbbBBB",
    ])
    # clouds
    stamp(g, 1, 3, [".WWW...", "WWWWWW.", ".wwwww."])
    stamp(g, 23, 5, ["..WW....", ".WWWWW..", "wwwwwww."])
    rect(g, 0, 27, 31, 31, "W")
    hline(g, 0, 31, 27, "w")
    hline(g, 0, 31, 31, "w")
    return g


def bg_inside_the_vault():
    g = blank()
    bands(g, [(0, 31, "g")])
    # brushed steel wall: subtle vertical seams
    for x in (3, 10, 21, 28):
        vline(g, x, 0, 24, "s")
    # the round vault door behind the penguin (big ring, rivets)
    import math
    for y in range(N_PX):
        for x in range(N_PX):
            d = math.hypot(x - 15.5, y - 13.5)
            if 14.2 <= d < 15.6:
                put(g, x, y, "K")
            elif 12.8 <= d < 14.2:
                put(g, x, y, "G")
            elif 11.8 <= d < 12.8:
                put(g, x, y, "s")
            elif d < 11.8:
                put(g, x, y, "h")
    for ang in range(0, 360, 30):
        a = math.radians(ang)
        put(g, round(15.5 + 13.5 * math.cos(a)), round(13.5 + 13.5 * math.sin(a)), "C")
    # floor
    rect(g, 0, 26, 31, 31, "j")
    hline(g, 0, 31, 26, "G")
    for x in range(0, 32, 4):
        put(g, x, 28, "h")
    return g


def bg_absolute_zero():
    import math
    g = blank()
    bands(g, [(0, 31, "0")])
    # rime frost creeping in from the four corners, with crystal spikes
    for cx, cy in ((0, 0), (31, 0), (0, 31), (31, 31)):
        for y in range(N_PX):
            for x in range(N_PX):
                d = math.hypot(x - cx, y - cy)
                if d < 3.5:
                    put(g, x, y, "w")
                elif d < 5.0:
                    put(g, x, y, "b")
                elif d < 6.0:
                    put(g, x, y, "B")
        for ang in (12, 45, 78):
            a = math.radians(ang)
            sx = 1 if cx == 0 else -1
            sy = 1 if cy == 0 else -1
            for r in range(5, 10 if ang == 45 else 8):
                put(g, round(cx + sx * r * math.cos(a)), round(cy + sy * r * math.sin(a)), "b" if r < 8 else "B")
    for x, y in ((12, 2), (20, 4), (3, 14), (28, 13), (16, 1)):
        put(g, x, y, "B")
    stamp(g, 26, 17, [".c.", "cWc", ".c."])
    stamp(g, 3, 19, [".c.", "cWc", ".c."])
    return g


# ================================================================= BODY
# The body silhouette is identical for every species so all hats, scarves,
# feet and held items fit. Template keys: K outline, N back, B back light,
# F face, f face shade, W belly, w belly shade.
BODY_HALF = [
    "................",  # 0
    "................",  # 1
    "................",  # 2
    "..........KKKKKK",  # 3
    "........KKNNNNNN",  # 4
    ".......KNNNNNNNN",  # 5
    "......KNNBBNNNNN",  # 6
    "......KNBNNNNNNN",  # 7
    ".....KNNNNFFFNNN",  # 8
    ".....KNNNFFFFFNN",  # 9
    ".....KNNFFFFFFFN",  # 10
    ".....KNNFFFFFFFN",  # 11
    ".....KNNFFFFFFFF",  # 12
    ".....KNNfFFFFFFF",  # 13
    "......KNNFFFFFFF",  # 14
    "......KNNNfFFFFF",  # 15
    ".....KNNNNNfWWWW",  # 16
    "....KNNNNNWWWWWW",  # 17
    "...KNNNNWWWWWWWW",  # 18
    "..KNKNNWWWWWWWWW",  # 19
    ".KNNKNNWWWWWWWWW",  # 20
    ".KNNKNWWWWWWWWWW",  # 21
    ".KNNKNWWWWWWWWWW",  # 22
    ".KBNKNwWWWWWWWWW",  # 23
    "..KBKNwWWWWWWWWW",  # 24
    "...KKNwwWWWWWWWW",  # 25
    "....KNNwwWWWWWWW",  # 26
    "....KNNNwwwwwwww",  # 27
    ".....KNNNNNNNNNN",  # 28
    "......KKKKKKKKKK",  # 29
    "................",  # 30
    "................",  # 31
]
BODY_ROWS = half(BODY_HALF)


def body(colors, extra=None):
    g = blank()
    for y, row in enumerate(BODY_ROWS):
        for x, k in enumerate(row):
            if k != ".":
                put(g, x, y, colors.get(k, k))
    if extra:
        extra(g)
    return g


def _emperor_extra(g):
    # golden ear patches fading into the white face
    sym(g, 6, 11, ["l.", "YY", "Yl", "l."])


def _dark_face(g, back, light):
    """Dark head down to the chin, white eye rings (Adelie look)."""
    for y in range(8, 16):
        for x in range(6, 26):
            if g[y][x] in ("F", "f", "W", "w", "b"):
                g[y][x] = back
    ring = [
        ".WW.",
        "WWWW",
        "WWWW",
        "WWWW",
        ".WW.",
    ]
    stamp(g, 9, 9, ring)
    stamp(g, 19, 9, ring)
    sym(g, 7, 6, ["." + light])


def _adelie_extra(g):
    _dark_face(g, "j", "h")


def _chinstrap_extra(g):
    # white face up to a neat cap line, thin dark strap under the chin
    for y in range(7, 9):
        for x in range(7, 25):
            if g[y][x] in ("N", "B"):
                g[y][x] = "W"
    sym(g, 6, 7, ["g"])
    sym(g, 8, 8, ["W"])
    for x in range(8, 24):
        put(g, x, 15, "K" if x in (8, 9, 22, 23) else "g")
    for x in range(8, 24):
        if g[14][x] in ("g",):
            g[14][x] = "W"
    sym(g, 7, 14, ["g"])
    put(g, 7, 15, "g")
    put(g, 24, 15, "g")


def _gentoo_extra(g):
    _dark_face(g, "N", "B")
    # the white bonnet band over the crown linking both eyes
    sym(g, 9, 5, [".WWW", "WWWw", "WW..", "W..."])
    hline(g, 13, 18, 5, "W")
    hline(g, 13, 18, 4, "w")


def _rockhopper_extra(g):
    _dark_face(g, "j", "h")
    # wild yellow brow plumes that break out of the silhouette
    sym(g, 3, 3, [
        "Y........",
        ".Y.Y.....",
        "..YlY....",
        "...lYY...",
        ".....lYYY",
    ])


def _little_blue_extra(g):
    sym(g, 7, 6, ["..b"])
    sym(g, 6, 8, ["b"])


def _glacier_extra(g):
    # crack lines and a frozen sparkle in the ice body
    for x, y in ((7, 18), (6, 19), (6, 20), (7, 21), (3, 21), (2, 22)):
        put(g, x, y, "W")
    for x, y in ((24, 8), (24, 9), (23, 10), (25, 22), (24, 23), (26, 24)):
        put(g, x, y, "c")
    put(g, 9, 5, "W")
    put(g, 10, 6, "W")


def _obsidian_extra(g):
    for x, y in ((9, 5), (10, 5), (8, 6), (7, 20), (2, 21), (2, 22), (25, 11), (24, 12)):
        put(g, x, y, "P")
    put(g, 9, 6, "v")


def _aurora_extra(g):
    # aurora light flowing down the back in soft bands
    order = ["v", "v", "P", "e", "e", "a", "a", "e", "P", "v"]
    for y in range(3, 30):
        for x in range(N_PX):
            if g[y][x] == "N":
                g[y][x] = order[((y + (x if x < 16 else 31 - x) // 3) // 3) % len(order)]
            elif g[y][x] == "B":
                g[y][x] = "c"


def _starlit_extra(g):
    for x, y in ((9, 5), (21, 4), (7, 10), (24, 12), (3, 21), (28, 22), (8, 27), (23, 27), (13, 4)):
        put(g, x, y, "W" if (x + y) % 2 else "c")
    put(g, 18, 6, "l")
    sym(g, 6, 18, ["c"])


BODIES = [
    ("Emperor", 1600, dict(N="N", B="B", F="W", f="b", W="W", w="w"), _emperor_extra),
    ("Adelie", 1600, dict(N="j", B="h", F="W", f="w", W="W", w="w"), _adelie_extra),
    ("Chinstrap", 1500, dict(N="g", B="G", F="W", f="w", W="W", w="w"), _chinstrap_extra),
    ("Gentoo", 1500, dict(N="N", B="B", F="W", f="w", W="W", w="w"), _gentoo_extra),
    ("Rockhopper", 1100, dict(N="j", B="h", F="W", f="w", W="W", w="w"), _rockhopper_extra),
    ("Little Blue", 1000, dict(N="B", B="b", F="W", f="w", W="W", w="w"), _little_blue_extra),
    ("Glacier", 600, dict(K="K", N="b", B="c", F="W", f="w", W="c", w="w"), _glacier_extra),
    ("Obsidian", 600, dict(N="0", B="p", F="S", f="G", W="S", w="G"), _obsidian_extra),
    ("Aurora", 250, dict(N="N", B="c", F="W", f="w", W="W", w="w"), _aurora_extra),
    ("Starlit", 250, dict(N="1", B="2", F="W", f="w", W="W", w="w"), _starlit_extra),
]


# ================================================================= BELLY
def belly_plain():
    return blank()


def belly_freckles():
    g = blank()
    for x, y in ((9, 21), (11, 22), (10, 24), (22, 21), (20, 22), (21, 24)):
        put(g, x, y, "i")
    return g


def belly_snowflake():
    g = blank()
    stamp(g, 13, 22, [
        ".b.b.",
        "..b..",
        "bbwbb",
        "..b..",
        ".b.b.",
    ])
    return g


def belly_frost_fern():
    g = blank()
    stamp(g, 7, 19, [
        ".....i",
        "...i.b",
        "....bb",
        ".i.bi.",
        "..bb..",
        "i.b..i",
        ".bb.b.",
        ".bbb..",
        "bb....",
    ])
    return g


def belly_patch():
    g = blank()
    stamp(g, 18, 22, [
        "GgGgG",
        "gSSSg",
        "GSwSG",
        "gSSSg",
        "GgGgG",
    ])
    return g


def belly_hash_mark():
    g = blank()
    stamp(g, 13, 22, [
        ".b.b.",
        "bbbbb",
        ".b.b.",
        "bbbbb",
        ".b.b.",
    ])
    return g


def belly_krill_stain():
    g = blank()
    stamp(g, 17, 24, [".n..", "nFn.", ".nFn", "..n."])
    put(g, 15, 27, "n")
    return g


def belly_merkle_tattoo():
    g = blank()
    stamp(g, 12, 21, [
        "...P...",
        "..p.p..",
        ".P...P.",
        "p.p.p.p",
        "C.C.C.C",
    ])
    return g


def belly_heart():
    g = blank()
    stamp(g, 13, 23, [".n.n.", "nFnFn", ".nFn.", "..n.."])
    return g


def belly_glow_core():
    g = blank()
    stamp(g, 12, 21, [
        "..ccc..",
        ".cCCCc.",
        "cCCWCCc",
        "cCWWWCc",
        "cCCWCCc",
        ".cCCCc.",
        "..ccc..",
    ])
    return g


BELLIES = [
    ("Plain", 4000, belly_plain),
    ("Freckles", 1200, belly_freckles),
    ("Snowflake", 1000, belly_snowflake),
    ("Frost Fern", 900, belly_frost_fern),
    ("Heart", 800, belly_heart),
    ("Stitched Patch", 700, belly_patch),
    ("Krill Stain", 600, belly_krill_stain),
    ("Hash Mark", 400, belly_hash_mark),
    ("Merkle Tattoo", 250, belly_merkle_tattoo),
    ("Glow Core", 150, belly_glow_core),
]


# ================================================================= FEET
FOOT_L, FOOT_R = 7, 19


def _feet(rows, dy=29):
    g = blank()
    stamp(g, FOOT_L, dy, rows)
    stamp(g, FOOT_R, dy, rows)
    return g


def feet_orange():
    return _feet(["KOOOOK", "KOooOK", ".KKKK."])


def feet_pink():
    return _feet(["KFFFFK", "KFffFK", ".KKKK."])


def feet_golden():
    return _feet(["KYlYYK", "KYyyYK", ".KKKK."])


def feet_snow_boots():
    return _feet([
        "WwWWwW",
        "KGGGGK",
        "KggggK",
    ], dy=28)


def feet_red_wellies():
    g = _feet(["KRRRRK", "KRRrRK", "KKKKKK"])
    return g


def feet_striped_socks():
    return _feet(["KPWPWK", "KWPWPK", ".KKKK."])


def feet_ice_skates():
    g = _feet(["KOOOOK", "KKKKKK", "GG.GGG"])
    return g


def feet_snowshoes():
    g = blank()
    for x0 in (5, 17):
        stamp(g, x0, 29, [
            "..KOOOOK..",
            "xXKOooOKXx",
            ".xxxxxxxx.",
        ])
    return g


def feet_swim_fins():
    g = blank()
    stamp(g, 3, 29, ["....KOOOOK", ".KKeeeeeeK", "KeeBeeBeK."])
    stamp(g, 19, 29, ["KOOOOK....", "KeeeeeeKK.", ".KeBeeBeeK"])
    return g


def feet_ice_floe():
    g = blank()
    stamp(g, 0, 28, [
        ".......KOOOOK......KOOOOK.......",
        "WWWWWWWKOooOKWWWWWWKOooOKWWWWWWw",
        "wwwwwwwwKKKKwwwwwwwwKKKKwwwwwwwb",
        "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbB",
    ])
    return g


FEET = [
    ("Orange", 4200, feet_orange),
    ("Pink", 1400, feet_pink),
    ("Snow Boots", 1000, feet_snow_boots),
    ("Red Wellies", 900, feet_red_wellies),
    ("Striped Socks", 800, feet_striped_socks),
    ("Ice Skates", 600, feet_ice_skates),
    ("Snowshoes", 500, feet_snowshoes),
    ("Swim Fins", 300, feet_swim_fins),
    ("Ice Floe", 200, feet_ice_floe),
    ("Golden", 100, feet_golden),
]


# ================================================================= CHARM
def _cord(g):
    put(g, 13, 16, "g")
    put(g, 18, 16, "g")


def charm_none():
    return blank()


def charm_qubit_amulet():
    g = blank()
    stamp(g, 13, 16, [
        ".KKKK.",
        "KPCCPK",
        "KCcCCK",
        "KCCcCK",
        "KPCCPK",
        ".KKKK.",
    ])
    return g


def charm_vault_key():
    g = blank()
    stamp(g, 14, 16, [
        ".KK.",
        "KGGK",
        "KCGK",
        ".KK.",
        ".KG.",
        ".KGK",
        ".KG.",
        ".KGK",
        "..K.",
    ])
    return g


def charm_ice_gem():
    g = blank()
    stamp(g, 13, 16, [
        ".KKKK.",
        "KcWbbK",
        "KcbbBK",
        ".KbBK.",
        "..KK..",
    ])
    return g


def charm_merkle_pendant():
    g = blank()
    stamp(g, 12, 16, [
        "..KKKK..",
        ".KYYYYK.",
        "KYyCyyYK",
        "KYyyyyYK",
        "KYCyyCYK",
        ".KYYYYK.",
        "..KKKK..",
    ])
    put(g, 14, 19, "C")
    put(g, 16, 18, "y")
    return g


def charm_compass():
    g = blank()
    stamp(g, 13, 16, [
        ".KKKK.",
        "KyYYyK",
        "KYWRYK",
        "KYGWYK",
        "KyYYyK",
        ".KKKK.",
    ])
    return g


def charm_station_pass():
    g = blank()
    stamp(g, 13, 16, [
        ".K..K.",
        "KKKKKK",
        "KWWWWK",
        "KWbbWK",
        "KWbbWK",
        "KGGGGK",
        "KKKKKK",
    ])
    return g


def charm_ice_bell():
    g = blank()
    stamp(g, 13, 16, [
        "..KK..",
        ".KcbK.",
        ".KcbK.",
        "KcbbBK",
        "KKKKKK",
        "..KK..",
    ])
    put(g, 15, 21, "C")
    return g


def charm_medal():
    g = blank()
    stamp(g, 13, 16, [
        "KPPK..",
        ".KPK..",
        ".KKKK.",
        "KYlYYK",
        "KYYyYK",
        ".KKKK.",
    ])
    return g


CHARMS = [
    ("None", 3600, charm_none),
    ("Qubit Amulet", 1200, charm_qubit_amulet),
    ("Vault Key", 1000, charm_vault_key),
    ("Ice Gem", 1000, charm_ice_gem),
    ("Compass", 900, charm_compass),
    ("Station Pass", 900, charm_station_pass),
    ("Ice Bell", 700, charm_ice_bell),
    ("Merkle Pendant", 400, charm_merkle_pendant),
    ("Medal of Waddle", 300, charm_medal),
]


# ================================================================= NECK
def neck_none():
    return blank()


def _wrap_scarf(main, dark, light, tail):
    """Two-row knit wrap around the neck with a tail falling on the left."""
    g = blank()
    hline(g, 7, 24, 15, main)
    hline(g, 8, 11, 15, light)
    hline(g, 6, 25, 16, main)
    for x in range(8, 25, 3):
        put(g, x, 16, dark)
    stamp(g, 8, 17, [
        "K" + main + dark + "K",
        "K" + tail + tail + "K",
        "K" + main + dark + "K",
        ".KKK",
    ])
    return g


def neck_quantum_scarf():
    return _wrap_scarf("P", "p", "v", "P")


def neck_ice_scarf():
    return _wrap_scarf("e", "B", "c", "W")


def neck_candy_scarf():
    g = blank()
    for x in range(7, 25):
        put(g, x, 15, "R" if (x // 2) % 2 == 0 else "W")
    for x in range(6, 26):
        put(g, x, 16, "r" if (x // 2) % 2 == 0 else "w")
    stamp(g, 8, 17, ["KRrK", "KWwK", "KRrK", ".KKK"])
    return g


def neck_forest_scarf():
    return _wrap_scarf("D", "d", "a", "Y")


def neck_bow_tie():
    g = blank()
    stamp(g, 12, 15, [
        "KK..KK",
        "KRKKRK",
        "KrRRrK",
        "KRKKRK",
        "KK..KK",
    ])
    put(g, 14, 16, "K")
    put(g, 17, 16, "K")
    return g


def neck_bandana():
    g = blank()
    stamp(g, 6, 14, [
        "KKKKKKKKKKKKKKKKKKKK",
        "KBBWBBBBBBBBBBBBWBBK",
        ".KBBBBWBBBBWBBBBBBK.",
        "..KKBBBBBWBBBBBBKK..",
        "....KKBBBBBBBBKK....",
        "......KKBBWBKK......",
        "........KKKK........",
    ])
    return g


def neck_hash_chain():
    g = blank()
    # a zig-zag chain of links that dips to the chest: block after block
    path = [(8, 15), (9, 16), (10, 16), (11, 17), (12, 17), (13, 18), (14, 18),
            (17, 18), (18, 18), (19, 17), (20, 17), (21, 16), (22, 16), (23, 15)]
    for i, (x, y) in enumerate(path):
        put(g, x, y, "Y" if i % 2 == 0 else "y")
    stamp(g, 14, 17, ["KKKK", "KYlK", "KyYK", "KKKK"])
    return g


def neck_fur_collar():
    g = blank()
    full(g, half([
        ".......SW.SWW.SW",
        "......SSWSSSWSSS",
        ".....KSSSSSSSSSS",
        ".....KGSSGSSSGSS",
        "......KGgGGgGGgG",
    ]), y0=13)
    return g


NECKS = [
    ("None", 2600, neck_none),
    ("Quantum Scarf", 1500, neck_quantum_scarf),
    ("Ice Scarf", 1300, neck_ice_scarf),
    ("Candy Scarf", 1100, neck_candy_scarf),
    ("Forest Scarf", 900, neck_forest_scarf),
    ("Bow Tie", 1000, neck_bow_tie),
    ("Bandana", 800, neck_bandana),
    ("Fur Collar", 500, neck_fur_collar),
    ("Hash Chain", 300, neck_hash_chain),
]


# ================================================================= EYES
EYE_DX = 10  # right eye = left eye shifted 10 columns


def _eyes(rows_left, x0=8, y0=8, rows_right=None, mirror_right=False):
    g = blank()
    stamp(g, x0, y0, rows_left)
    if mirror_right:
        stamp(g, x0, y0, rows_left, mirror=True)
    else:
        stamp(g, x0 + EYE_DX, y0, rows_right or rows_left)
    return g


def eyes_bright():
    return _eyes([
        "......",
        "......",
        "..cK..",
        "..KK..",
        "..KK..",
    ])


def eyes_sleepy():
    return _eyes([
        "......",
        "......",
        "......",
        ".KKKK.",
        "..KK..",
    ])


def eyes_happy():
    return _eyes([
        "......",
        "......",
        "..KK..",
        ".K..K.",
        "......",
    ])


def eyes_determined():
    return _eyes([
        ".KKK..",
        "....K.",
        "..cK..",
        "..KK..",
        "..KK..",
    ], rows_right=[
        "..KKK.",
        ".K....",
        "..cK..",
        "..KK..",
        "..KK..",
    ])


def eyes_side_eye():
    return _eyes([
        "......",
        "......",
        ".KKKK.",
        "...KK.",
        "...KK.",
    ])


def eyes_wink():
    return _eyes([
        "......",
        "......",
        "..KK..",
        ".K..K.",
        "......",
    ], rows_right=[
        "......",
        "......",
        "..cK..",
        "..KK..",
        "..KK..",
    ])


def eyes_starry():
    return _eyes([
        "......",
        ".KKKK.",
        ".KWKK.",
        ".KKcK.",
        "..KK..",
    ])


def eyes_qubit_glow():
    return _eyes([
        "......",
        "..KK..",
        ".KcCK.",
        ".KCCK.",
        "..KK..",
    ])


def eyes_hearts():
    return _eyes([
        "......",
        ".R.R..",
        "RRRRR.",
        ".RRR..",
        "..R...",
    ], x0=8)


def eyes_night_shades():
    g = blank()
    stamp(g, 6, 9, [
        "KKKKKKKKKKKKKKKKKKKK",
        ".KhhhhKKKKKKKKhhhhK.",
        ".KjjGjK......KjjGjK.",
        "..KjjK........KjjK..",
    ])
    return g


def eyes_monocle():
    g = eyes_bright()
    stamp(g, 18, 8, [
        ".YYYY.",
        "Y....Y",
        "Y....Y",
        "Y....Y",
        "Y....Y",
        ".YYYY.",
    ])
    vline(g, 23, 14, 16, "y")
    return g


EYES = [
    ("Bright", 2800, eyes_bright),
    ("Happy", 1300, eyes_happy),
    ("Sleepy", 1200, eyes_sleepy),
    ("Determined", 1100, eyes_determined),
    ("Side Eye", 1000, eyes_side_eye),
    ("Wink", 800, eyes_wink),
    ("Starry", 700, eyes_starry),
    ("Night Shades", 500, eyes_night_shades),
    ("Monocle", 300, eyes_monocle),
    ("Hearts", 200, eyes_hearts),
    ("Qubit Glow", 100, eyes_qubit_glow),
]


# ================================================================= BEAK
def _beak(top, mid, bot):
    g = blank()
    stamp(g, 14, 12, ["." + top * 2 + ".", mid * 4, "." + bot * 2 + "."])
    return g


def beak_classic():
    return _beak("O", "O", "o")


def beak_ink():
    return _beak("g", "g", "K")


def beak_coral():
    return _beak("R", "R", "r")


def beak_golden():
    g = _beak("Y", "Y", "y")
    put(g, 15, 12, "L")
    return g


def beak_laughing():
    g = blank()
    stamp(g, 14, 12, [".OO.", "OOOO", "KrrK", ".oo."])
    return g


def beak_bubblegum():
    g = _beak("O", "O", "o")
    stamp(g, 12, 12, [
        "..fff..",
        ".fFFFf.",
        "fFWFFFf",
        "fFFFFFf",
        "fFFFFFf",
        ".fFFFf.",
        "..fff..",
    ])
    return g


def beak_fish_tail():
    g = _beak("O", "O", "o")
    stamp(g, 17, 13, ["KG..", ".KGK", "..KGb", ".KbKb", ".K.K"])
    return g


def beak_frost_moustache():
    g = _beak("O", "O", "o")
    stamp(g, 11, 13, ["Wwc", "c.w", "..c"])
    stamp(g, 18, 13, ["cwW", "w.c", "c.."])
    return g


def beak_whistling():
    g = blank()
    stamp(g, 15, 12, ["OO", "OO", "oo"])
    stamp(g, 18, 9, [".PP", ".P.", "PP."])
    return g


BEAKS = [
    ("Classic", 4200, beak_classic),
    ("Ink", 1400, beak_ink),
    ("Coral", 1200, beak_coral),
    ("Laughing", 900, beak_laughing),
    ("Whistling", 700, beak_whistling),
    ("Frost Moustache", 600, beak_frost_moustache),
    ("Fish Tail", 500, beak_fish_tail),
    ("Bubblegum", 350, beak_bubblegum),
    ("Golden", 150, beak_golden),
]


# ================================================================= HEADWEAR
def hat_none():
    return blank()


def hat_crystal_crest():
    g = blank()
    stamp(g, 12, 0, [
        "..K.K.K..",
        ".KcKWKcK.",
        ".KCCCCCK.",
    ])
    return g


def _beanie(main, dark, light, pom, pom_dark):
    g = blank()
    rows = half([
        "..............KK",
        ".............KMM",
        "..........KKKKMm",
        "........KKAAAAAA",
        ".......KACAAAAAA",
        ".....KDADADADADA",
        ".....KDADADADADA",
        ".....KKKKKKKKKKK",
    ])
    rows = [r.replace("M", pom).replace("m", pom_dark).replace("A", main)
            .replace("D", dark).replace("C", light) for r in rows]
    full(g, rows)
    # shade the right side of the dome
    for y in (3, 4):
        for x in range(20, 25):
            if g[y][x] == main:
                g[y][x] = dark
    return g


def hat_knit_beanie():
    return _beanie("P", "p", "v", "W", "w")


def hat_ushanka():
    g = blank()
    full(g, half([
        "................",
        "...........KKKKK",
        ".........KKXXXXX",
        "........KXZXXXXX",
        ".......KXZXXXXXX",
        ".......KXXXXXXXX",
        ".....KKWWWWWWWWW",
        "....KWWwWWWWwWWW",
        "....KWwWWWwWWWWw",
        "...KWWWKKKKKKKKK",
        "...KwWWK........",
        "...KWWwK........",
        "...KWwWK........",
        "...KwWWK........",
        "....KKK.........",
    ]))
    for y in range(2, 6):
        for x in range(20, 26):
            if g[y][x] == "X":
                g[y][x] = "Z"
    return g


def hat_explorer_hood():
    g = blank()
    full(g, half([
        "................",
        "..........KKKKKK",
        "........KKRRRRRR",
        "......KKRRRRRRRR",
        ".....KRRRRRRRRRR",
        "....KRRRWSWWWSWW",
        "....KRRSWWWSWWWS",
        "...KRRSWW.......",
        "...KRRWWS.......",
        "...KRSWW........",
        "...KRWWS........",
        "...KRSWW........",
        "...KrWWS........",
        "...KrSWW........",
        "...KrrWWS.......",
        "....KrrSWW......",
        ".....KKrSW......",
    ]))
    for y in range(1, 17):
        for x in range(16, 32):
            if g[y][x] == "R":
                g[y][x] = "r"
    for x, y in ((9, 3), (10, 3), (8, 4)):
        put(g, x, y, "n")
    return g


def hat_snow_goggles():
    g = blank()
    full(g, half([
        "................",
        "................",
        "................",
        "................",
        ".......KKKKKKKKK",
        ".....KgKOlOOKgKK",
        ".....KgKOOOoKgKK",
        "......KKKKKKKKKK",
    ]))
    return g


def hat_fish_hat():
    g = blank()
    stamp(g, 5, 0, [
        ".......KKKK..........",
        "....KKKgGGgKKKK....KK",
        "..KKggggggggggggKK.KbK",
        ".KWKGGGGGGGGGGGGGGKbbK",
        "KoKKGGwGGGwGGGwGGGGbK.",
        ".KwwwwwwwwwwwwwwwKKbbK",
        "..KKKKKKKKKKKKKKK..KK.",
    ])
    return g


def hat_qubit_halo():
    g = blank()
    stamp(g, 9, 0, [
        "...cCCCCCCc...",
        ".CC........CC.",
        "...cCCCCCCc...",
    ])
    for x, y in ((9, 1), (22, 1), (15, 0)):
        put(g, x, y, "W")
    return g


def hat_frost_crown():
    g = blank()
    stamp(g, 8, 0, [
        "..c....c....c...",
        ".cWc..cWc..cWc..",
        ".cWc.cWWWc.cWc..",
        "KbcbKbcCcbKbcbK.",
        "KCbCbCbCbCbCbCK.",
        "KKKKKKKKKKKKKKK.",
    ])
    # mirror check: crown is 15 wide at x=8..22 -> shift for symmetry
    g2 = blank()
    for y in range(N_PX):
        for x in range(N_PX):
            if g[y][x]:
                put(g2, x + 1, y, g[y][x])
    return g2


def hat_headphones():
    g = blank()
    full(g, half([
        "................",
        "................",
        "..........KKKKKK",
        "........KKggGGGG",
        ".......KgKKKKKKK",
        "......KgK.......",
        "......KgK.......",
        "...KKKKgK.......",
        "..KPPKgKK.......",
        "..KPvKgK........",
        "..KPPKgK........",
        "..KpPKgK........",
        "..KppKKK........",
        "...KKKK.........",
    ]))
    return g


def hat_snow_pile():
    g = blank()
    full(g, half([
        "...........KKKKK",
        ".........KKWWWWW",
        "........KWWWWWWW",
        ".......KWWwWWWWW",
        "......KWWWWWWWWW",
        "......KwwwwwwwWw",
        ".......KKKbKKKKK",
    ]))
    put(g, 9, 7, "b")
    put(g, 18, 1, "c")
    put(g, 12, 2, "c")
    return g


def hat_antenna():
    g = blank()
    stamp(g, 12, 0, [
        "...R....",
        "..RrR...",
        "...R....",
        "...g....",
        ".KKKKK..",
    ])
    vline(g, 15, 3, 3, "G")
    stamp(g, 10, 3, ["...KGGGK..", "..KGGGGGK."])
    put(g, 20, 1, "R")
    put(g, 21, 2, "r")
    return g


def hat_headlamp():
    g = blank()
    hline(g, 6, 25, 6, "K")
    hline(g, 7, 24, 7, "R")
    hline(g, 6, 25, 8, "K")
    stamp(g, 13, 4, [".KKKK.", "KGLLGK", "KGLlGK", "KKKKKK"])
    return g


HEADWEAR = [
    ("None", 2200, hat_none),
    ("Knit Beanie", 1400, hat_knit_beanie),
    ("Snow Pile", 1200, hat_snow_pile),
    ("Crystal Crest", 1000, hat_crystal_crest),
    ("Ushanka", 900, hat_ushanka),
    ("Headphones", 800, hat_headphones),
    ("Snow Goggles", 800, hat_snow_goggles),
    ("Explorer Hood", 600, hat_explorer_hood),
    ("Headlamp", 500, hat_headlamp),
    ("Fish Hat", 300, hat_fish_hat),
    ("Antenna", 200, hat_antenna),
    ("Qubit Halo", 70, hat_qubit_halo),
    ("Frost Crown", 30, hat_frost_crown),
]


# ================================================================= HELD ITEM
# The lower right flipper (rows 21-25) stays in front of every held item:
# items are cut around it so the flipper tip reads as gripping the item.
FLIPPER_TIP = {(x, y) for y in range(21, 26) for x in range(27, 31)
               if BODY_ROWS[y][x] != "."}


def held(fn):
    def wrapped():
        g = fn()
        for x, y in FLIPPER_TIP:
            g[y][x] = None
        return g
    wrapped.__name__ = fn.__name__
    return wrapped


def item_none():
    return blank()


@held
def item_fish():
    # held round the middle: head pokes out over the belly, tail on the right
    g = blank()
    stamp(g, 20, 21, [
        "..KKKKKKKKK..",
        ".KGGGGGGGGGKK",
        "KWKGGGGGGGGKbK",
        "KoGwwwwwwwwbbK",
        ".KwwwwwwwwwKbK",
        "..KKKKKKKKK.KK",
    ])
    return g


@held
def item_snowball():
    # cradled under the flipper tip, out past the belly so it reads on white
    g = blank()
    stamp(g, 26, 24, [
        ".KKKK.",
        "KWWWwK",
        "KWWwwK",
        "KWwwbK",
        "KwwbbK",
        ".KKKK.",
    ])
    return g


@held
def item_ice_axe():
    g = blank()
    stamp(g, 25, 11, [
        "KKKKKKK",
        "KGGGGWK",
        ".KKxKKK",
        "...xX..",
    ])
    for y in range(15, 31):
        put(g, 28, y, "x")
        put(g, 29, y, "X")
    put(g, 28, 31, "K")
    put(g, 29, 31, "K")
    return g


@held
def item_flag():
    g = blank()
    for y in range(3, 31):
        put(g, 28, y, "x")
    put(g, 28, 2, "Y")
    stamp(g, 29, 3, ["PPv", "PCP", "PPP", "pp."])
    return g


@held
def item_lantern():
    g = blank()
    stamp(g, 26, 23, [
        "..KK..",
        ".K..K.",
        ".K..K.",
        "KKKKKK",
        "KzLlzK",
        "KLLLlK",
        "KzlLzK",
        "KKKKKK",
    ])
    return g


@held
def item_hot_cocoa():
    g = blank()
    stamp(g, 23, 17, [
        "..w...",
        "...w..",
        "..w...",
        ".w....",
        "KKKKK.",
        "KZZZK..",
        "KRRrKKK",
        "KWWWK.K",
        "KRRrKKK",
        "KRRrK..",
        ".KKK...",
    ])
    return g


@held
def item_balloon():
    g = blank()
    stamp(g, 25, 3, [
        ".KKKKK.",
        "KcCCCCK",
        "KcCCCeK",
        "KCCCCeK",
        "KCCCeeK",
        ".KCeeK.",
        "..KKK..",
        "...K...",
    ])
    put(g, 26, 4, "W")
    for y, x in zip(range(11, 26), [28, 28, 29, 29, 29, 28, 28, 28, 29, 29, 29, 29, 29, 29, 29]):
        put(g, x, y, "G")
    return g


@held
def item_snow_globe():
    g = blank()
    stamp(g, 23, 19, [
        "..KKKKK..",
        ".KceeWeK.",
        "KcWeeeeeK",
        "KeeeKKKeK",
        "KeWKWWWKK",
        "KeeKWjWKK",
        "KWWWWWWWK",
        ".KXXXXXK.",
        ".KKKKKKK.",
    ])
    return g


@held
def item_thermometer():
    g = blank()
    stamp(g, 27, 9, [
        ".KK.",
        "KWWK",
        "KWWK",
        "KGWK",
        "KWWK",
        "KGWK",
        "KWWK",
        "KGWK",
        "KWWK",
        "KWWK",
        "KWWK",
        "KWWK",
        "KWWK",
        "KWWK",
        "KWWK",
        "KWWK",
        "KWWK",
        "KCWK",
        "KCCK",
        "KCcK",
        "KCCK",
        ".KK.",
    ])
    return g


@held
def item_mini_vault():
    g = blank()
    stamp(g, 24, 23, [
        "...KKK..",
        "...K.K..",
        "KKKKKKKK",
        "KGGGGGGK",
        "KGGKCKgK",
        "KGGCcCgK",
        "KGGKCKgK",
        "KggggggK",
        "KKKKKKKK",
    ])
    return g


@held
def item_merkle_kite():
    g = blank()
    stamp(g, 23, 0, [
        "....K....",
        "...KCK...",
        "..KCWCK..",
        ".KCPCPCK.",
        "KCPPCPPCK",
        ".KPPCPPK.",
        "..KPCPK..",
        "...KPK...",
        "....K....",
    ])
    # tail of little hash nodes and the string down to the flipper
    for x, y in ((26, 10), (25, 12), (26, 14)):
        put(g, x, y, "C")
    for y, x in zip(range(9, 24), [27, 27, 28, 28, 28, 28, 29, 29, 29, 29, 29, 29, 29, 29, 29]):
        put(g, x, y, "G")
    return g


HELD = [
    ("None", 3000, item_none),
    ("Fish", 1300, item_fish),
    ("Snowball", 1100, item_snowball),
    ("Hot Cocoa", 900, item_hot_cocoa),
    ("Ice Axe", 800, item_ice_axe),
    ("Lantern", 800, item_lantern),
    ("Expedition Flag", 700, item_flag),
    ("Qubit Balloon", 500, item_balloon),
    ("Thermometer", 400, item_thermometer),
    ("Snow Globe", 300, item_snow_globe),
    ("Mini Vault", 250, item_mini_vault),
    ("Merkle Kite", 100, item_merkle_kite),
]


BACKGROUNDS = [
    ("Aurora Night", 1500, bg_aurora_night),
    ("Polar Dawn", 1400, bg_polar_dawn),
    ("Midnight Sun", 1200, bg_midnight_sun),
    ("Blizzard", 1100, bg_blizzard),
    ("Iceberg Bay", 1100, bg_iceberg_bay),
    ("Station Lights", 1000, bg_station_lights),
    ("Ice Cave", 900, bg_ice_cave),
    ("Under the Ice", 800, bg_under_ice),
    ("Crystal Field", 600, bg_crystal_field),
    ("Inside the Vault", 250, bg_inside_the_vault),
    ("Absolute Zero", 150, bg_absolute_zero),
]


def _bodies():
    return [(n, w, (lambda c=c, e=e: body(c, e))) for n, w, c, e in BODIES]


# Draw order: list order, bottom layer at the top of the list.
CATEGORIES = [
    ("Background", BACKGROUNDS),
    ("Body", _bodies()),
    ("Belly", BELLIES),
    ("Feet", FEET),
    ("Neck", NECKS),
    ("Charm", CHARMS),
    ("Eyes", EYES),
    ("Beak", BEAKS),
    ("Headwear", HEADWEAR),
    ("Held Item", HELD),
]


# ================================================================= encoding
def grid_indices(g):
    return [INDEX[g[y][x]] if g[y][x] else 0 for y in range(N_PX) for x in range(N_PX)]


def rle_encode(idx):
    out = bytearray()
    i = 0
    while i < len(idx):
        v = idx[i]
        n = 1
        while i + n < len(idx) and idx[i + n] == v and n < 255:
            n += 1
        out += bytes((n, v))
        i += n
    return out.hex()


def grid_image(g):
    im = Image.new("RGBA", (N_PX, N_PX), (0, 0, 0, 0))
    px = im.load()
    for y in range(N_PX):
        for x in range(N_PX):
            if g[y][x]:
                px[x, y] = RGB[g[y][x]] + (255,)
    return im


def slug(s):
    return s.lower().replace(" ", "-")


def build():
    layers = {}  # (cat, trait) -> grid
    cats_json = []
    for cname, traits in CATEGORIES:
        tj = []
        for tname, weight, fn in traits:
            g = fn()
            assert len(tname) <= 32 and tname.isascii(), tname
            assert 1 <= weight <= 10000
            layers[(cname, tname)] = g
            tj.append({"name": tname, "weight": weight, "rle": rle_encode(grid_indices(g))})
        assert len(tj) <= 64
        cats_json.append({"name": cname, "traits": tj})
    assert len(cats_json) <= 16
    data = {
        "name": "Qwaddle Genesis",
        "symbol": "QWG",
        "description": (
            "Qelvin's extended family: Antarctic penguins drawn pixel by pixel on a "
            "32x32 grid and stored fully on-chain as layered traits. Each one waddles "
            "out of a vault that opens only with a hash-based (LMS) signature plus "
            "the holder's wallet."
        ),
        "width": N_PX,
        "height": N_PX,
        "palette": [h for _, h in PALETTE],
        "categories": cats_json,
    }
    return data, layers


def write_outputs(data, layers):
    import shutil
    shutil.rmtree(os.path.join(HERE, "layers"), ignore_errors=True)
    with open(os.path.join(HERE, "traits.json"), "w") as f:
        json.dump(data, f, indent=1)
        f.write("\n")
    for (cname, tname), g in layers.items():
        qpix.save_png(grid_image(g), os.path.join(HERE, "layers", slug(cname), slug(tname) + ".png"))


if __name__ == "__main__":
    data, layers = build()
    write_outputs(data, layers)
    import previews
    previews.make_all()
    print("palette colours:", len(PALETTE))
    for c in data["categories"]:
        print("%-11s %2d traits" % (c["name"], len(c["traits"])))
