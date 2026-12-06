"""Builds the app's pixel Antarctica backdrop layers into app/public/ui/.

The backdrop sits behind the whole app, so every layer is drawn very close to
the page colour (s0 #070a1c): the brightest pixel in the mountains and shelf
stays within a few percent of the base luminance. Layers are tileable
horizontally (320 px wide) and are scaled by whole numbers in CSS.

  bg-sky.png        320x180  dim stars, repeat in both directions
  bg-aurora.png     320x48   faint aurora curtain, repeat-x, drifts slowly
  bg-mountains.png  320x84   far ridges, a small iceberg and the ice shelf, repeat-x
  icicles.png       48x8     icicles under the header frame, repeat-x at 2x
  hero.png          the X banner with the violet sky bands recoloured to night blues

Run: python3 brand/src/make_ui_backdrop.py
"""
import math
import os
import random

from PIL import Image

import qpix as q

ROOT = os.path.dirname(q.BRAND)
OUT = os.path.join(ROOT, "app", "public", "ui")
W = 320

# Backdrop-only shades of the night palette. Each is a step above s0 and
# stays dim so text on top of the page keeps its contrast.
BASE = (7, 10, 28)          # s0, the page colour
STAR_DIM = (24, 33, 70)
STAR_MID = (38, 52, 98)
STAR_HI = (62, 82, 136)
AUR_G = (10, 40, 44)        # aurora green, heavily dimmed a1
AUR_B = (10, 30, 56)        # aurora blue, dimmed a2
RIDGE_FAR = (11, 16, 40)
RIDGE_FAR_SNOW = (17, 25, 56)
RIDGE_NEAR = (13, 20, 47)
RIDGE_NEAR_SNOW = (22, 33, 70)
SHELF = (14, 21, 48)
SHELF_TOP = (26, 39, 80)
SHELF_CRACK = (10, 15, 36)
BERG = (20, 30, 64)
BERG_SHADE = (14, 22, 50)


def lum(c):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(x) for x in c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def sky_tile():
    im = Image.new("RGBA", (W, 180), (0, 0, 0, 0))
    px = im.load()
    r = random.Random(41)
    for _ in range(34):
        x, y = r.randrange(W), r.randrange(180)
        px[x, y] = STAR_DIM + (255,)
    for _ in range(9):
        x, y = r.randrange(W), r.randrange(180)
        px[x, y] = STAR_MID + (255,)
    # two small cross stars
    for _ in range(2):
        x, y = r.randrange(2, W - 2), r.randrange(2, 178)
        px[x, y] = STAR_HI + (255,)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            px[x + dx, y + dy] = STAR_DIM + (255,)
    return im


def aurora_strip():
    """A curtain made of dithered vertical streaks; the period divides W so it tiles."""
    H = 48
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = im.load()
    for x in range(W):
        t = 2 * math.pi * x / W
        top = 8 + 5 * math.sin(t * 2) + 2 * math.sin(t * 5 + 1)
        length = 30 * (0.35 + 0.65 * max(0.0, math.sin(t * 3 + 0.6)))
        # vertical streaks: some columns are brighter than their neighbours
        streak = 0.55 + 0.45 * math.sin(t * 23) * math.sin(t * 9 + 2)
        if length < 4:
            continue
        for k in range(int(length)):
            y = int(top + k)
            if not 0 <= y < H:
                continue
            f = k / length
            col = AUR_G if f < 0.4 else AUR_B
            # fade in over the first fifth, then fade out toward the bottom
            env = min(1.0, f / 0.2) * (1.0 - f)
            if q.B4[y % 4][x % 4] < env * streak * 16:
                px[x, y] = col + (255,)
    return im


def ridge(peaks, base, slope):
    """Height profile (y of the top) from (x, height) peaks with stepped slopes; wraps at W."""
    out = []
    for x in range(W):
        h = 0
        for px_, ph in peaks:
            d = min(abs(x - px_), W - abs(x - px_))
            h = max(h, ph - d // slope)
        out.append(base - max(0, h))
    return out


def mountains_strip():
    H = 84
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = im.load()
    shelf_y = H - 22
    xs = list(range(W))
    far = ridge(((18, 30), (70, 22), (128, 38), (176, 26), (238, 34), (292, 24)), shelf_y, 2)
    near = ridge(((44, 16), (100, 22), (152, 12), (204, 20), (262, 14), (310, 18)), shelf_y, 1)
    for x in xs:
        for y in range(far[x], shelf_y):
            # snow cap: the top few rows of each ridge, with a jagged lower edge
            cap = 3 + (x * 7 % 5 == 0) + (x * 3 % 4 == 0)
            px[x, y] = (RIDGE_FAR_SNOW if y - far[x] < cap and shelf_y - far[x] > 12 else RIDGE_FAR) + (255,)
    for x in xs:
        for y in range(near[x], shelf_y):
            cap = 2 + (x * 5 % 3 == 0)
            snow = y - near[x] < cap and shelf_y - near[x] > 8
            px[x, y] = (RIDGE_NEAR_SNOW if snow else RIDGE_NEAR) + (255,)
    # a tiny far-away iceberg sitting on the shelf line
    bx = 214
    berg = [
        "....AA......",
        "...AAAA.....",
        "..AAAAAAs...",
        ".AAAAAAAss..",
        "AAAAAAAAsss.",
    ]
    for dy, row in enumerate(berg):
        for dx, v in enumerate(row):
            if v == "A":
                px[bx + dx, shelf_y - len(berg) + dy] = BERG + (255,)
            elif v == "s":
                px[bx + dx, shelf_y - len(berg) + dy] = BERG_SHADE + (255,)
    # ice shelf: flat, with a lit top edge and sparse cracks
    r = random.Random(5)
    for y in range(shelf_y, H):
        for x in xs:
            px[x, y] = SHELF + (255,)
    for x in xs:
        px[x, shelf_y] = SHELF_TOP + (255,)
        if x % 7 != 3:
            px[x, shelf_y + 1] = SHELF_TOP + (255,)
    for _ in range(14):
        x, y = r.randrange(W - 12), r.randrange(shelf_y + 5, H - 2)
        n = r.randrange(4, 12)
        for dx in range(n):
            px[(x + dx) % W, y] = SHELF_CRACK + (255,)
    return im


def icicles():
    """48x8 tile of icicles hanging from the header frame (shown at 2x)."""
    rows = [
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        "..BB.......BBB..............BB.........B.......",
        "..BB........BB..............BB.................",
        "..Bb........B...............b..................",
        "...b...........................................",
        "................................................",
        "................................................",
        "................................................",
    ]
    cols = {"A": (34, 51, 106), "B": (45, 90, 168), "b": (108, 180, 236)}
    im = Image.new("RGBA", (48, 8), (0, 0, 0, 0))
    px = im.load()
    for y, row in enumerate(rows):
        for x, v in enumerate(row):
            if v in cols:
                px[x, y] = cols[v] + (255,)
    return im


def recolour_hero():
    """X banner with the violet sky bands and violet aurora swapped for night blues."""
    src = os.path.join(q.BRAND, "logo", "x-banner-1500x500.png")
    im = Image.open(src).convert("RGB")
    swap = {
        q.PAL["s2"]: (16, 26, 66),
        q.PAL["s3"]: (24, 40, 92),
        q.PAL["a3"]: q.PAL["a2"],
    }
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            c = px[x, y]
            if c in swap:
                px[x, y] = swap[c]
    return im


def main():
    os.makedirs(OUT, exist_ok=True)
    q.save_png(sky_tile(), os.path.join(OUT, "bg-sky.png"))
    q.save_png(aurora_strip(), os.path.join(OUT, "bg-aurora.png"))
    q.save_png(mountains_strip(), os.path.join(OUT, "bg-mountains.png"))
    q.save_png(icicles(), os.path.join(OUT, "icicles.png"))
    q.save_png(recolour_hero(), os.path.join(ROOT, "app", "public", "hero.png"))
    base = lum(BASE)
    for name, c in (("star hi", STAR_HI), ("ridge snow", RIDGE_NEAR_SNOW), ("shelf top", SHELF_TOP), ("aurora", AUR_G)):
        print("%-11s contrast vs base %.2f:1" % (name, (lum(c) + 0.05) / (base + 0.05)))


if __name__ == "__main__":
    main()
