"""Builds the Qelvin UI sprite sheets into app/public/ui/qelvin/.

Every sheet is a single row of 40x40 frames (the 32x32 mascot sits at x=4,
y=8, so there is room above for jumps, Zzz, thought dots and confetti).
The app plays them with CSS steps(); the frame counts and timings below must
match QELVIN_POSES in app/src/components/Qelvin.tsx.

  idle       8 frames  breathe + blink
  wave       2 frames  flipper wave
  happy      6 frames  little jump
  walk       4 frames  waddle in place (loading)
  sleep      4 frames  eyes shut, Zzz (empty states)
  think      4 frames  looking up, thought dots
  shield     4 frames  shield shimmer (security)
  celebrate  8 frames  jump + snow and confetti burst (success)
  sad        4 frames  eyes down, sweat drop (errors)

The UI sprites wear the gold scarf: the violet scarf keys (P, p) and the violet
confetti (a3) are swapped for gold (Y, y) and orange (O) via UI_REMAP when the
sheets are written, so the app shows no violet outside NFT art.

Run: python3 brand/src/make_ui_sprites.py  (also writes a 6x preview sheet to brand/mascot/)
"""
import math
import os

from PIL import Image

import qpix as q

ROOT = os.path.dirname(q.BRAND)
OUT = os.path.join(ROOT, "app", "public", "ui", "qelvin")
F = 40          # frame size
MX, MY = 4, 8   # mascot offset inside the frame


def breathe(g):
    """Head and shoulders drop one pixel: remove a belly row, add an empty top row."""
    return [["."] * 32] + [r[:] for r in g[:24]] + [r[:] for r in g[25:]]


def frame(g, dy=0, extras=(), behind=False):
    """Compose one 40x40 frame from a mascot grid and extra (x, y, colour key) pixels.
    With behind=True the extras only fill empty pixels (they pass behind Qelvin)."""
    im = Image.new("RGBA", (F, F), (0, 0, 0, 0))
    m = q.grid_to_image(g)
    im.alpha_composite(m, (MX, MY + dy))
    px = im.load()
    for x, y, k in extras:
        if 0 <= x < F and 0 <= y < F and (not behind or px[x, y][3] == 0):
            px[x, y] = q.PAL[k] + (255,)
    return im


def glyph(rows, x0, y0, k):
    return [(x0 + dx, y0 + dy, k) for dy, row in enumerate(rows) for dx, v in enumerate(row) if v == "#"]


Z_SMALL = ["###", "..#", ".#.", "###"]
Z_BIG = ["####", "...#", "..#.", ".#..", "####"]


def sad_grid():
    g = q.mascot_grid("idle")
    # pupils looking down, a flat worried brow
    for x in (10, 11, 20, 21):
        for y in (10, 11, 12):
            g[y][x] = "W"
        for y in (11, 12, 13):
            g[y][x] = "K"
    g[11][10] = "c"
    g[11][20] = "c"
    return g


def shimmer(g, i):
    """Shift light pixels across the shield (cols 21-30, rows 17-25 of the mascot grid)."""
    g = [r[:] for r in g]
    for y in range(17, 26):
        for x in range(21, 31):
            if g[y][x] in "bC" and (x + y + i * 2) % 8 in (0, 1):
                g[y][x] = "c"
    if i % 2 == 0:
        g[1][13] = "W"
    return g


def burst(i, cx=20, cy=12):
    """Pixel confetti and snow flying out from above the head; frame i of 8."""
    if i == 0:
        return []
    out = []
    cols = ["a1", "Y", "b", "O", "W", "C", "Y", "a1", "W", "O", "b", "W"]
    r = 6 + i * 3
    for n, col in enumerate(cols):
        a = 2 * math.pi * n / len(cols) + 0.3
        x = int(round(cx + math.cos(a) * r))
        y = int(round(cy + math.sin(a) * r * 0.8 + i * 0.6))
        if i >= 6 and n % 2:
            continue
        out.append((x, y, col))
        if i < 4:
            out.append((x + 1, y, col))
    return out


def poses():
    idle = q.mascot_grid("idle")
    blink = q.mascot_grid("idle", eyes="blink")
    happy = q.mascot_grid("happy")
    seq = {}
    seq["idle"] = [frame(g) for g in (idle, idle, breathe(idle), breathe(idle), idle, idle, breathe(idle), blink)]
    seq["wave"] = [frame(q.mascot_grid("wave", wave_phase=p)) for p in (0, 1)]
    seq["happy"] = [frame(breathe(happy)), frame(happy, -3), frame(happy, -6), frame(happy, -7), frame(happy, -4), frame(happy)]
    seq["walk"] = [
        frame(q.mascot_grid("idle", feet="stepL")),
        frame(idle, -1),
        frame(q.mascot_grid("idle", feet="stepR")),
        frame(idle, -1),
    ]
    sleep = q.mascot_grid("idle", eyes="blink")
    zs = [
        glyph(Z_SMALL, 30, 9, "w"),
        glyph(Z_SMALL, 31, 6, "w"),
        glyph(Z_SMALL, 32, 3, "b") + glyph(Z_BIG, 28, 9, "w"),
        glyph(Z_BIG, 30, 5, "w"),
    ]
    seq["sleep"] = [frame(sleep if i % 2 == 0 else breathe(sleep), 0, zs[i]) for i in range(4)]
    think = q.mascot_grid("think")
    dots = [(30, 8), (33, 4), (36, 1)]
    seq["think"] = []
    for i in range(4):
        ex = []
        for (x, y) in dots[:i]:
            ex += [(x, y, "w"), (x + 1, y, "w"), (x, y + 1, "w"), (x + 1, y + 1, "b")]
        seq["think"].append(frame(think, 0, ex))
    shield = q.mascot_grid("shield")
    seq["shield"] = [frame(shimmer(shield, i)) for i in range(4)]
    jump = [0, -3, -6, -7, -5, -2, 0, 0]
    seq["celebrate"] = [frame(breathe(happy) if i in (0, 6) else happy, jump[i], burst(i), behind=True) for i in range(8)]
    sad = sad_grid()
    drop = [(32, 11), (32, 12), (32, 14), (32, 16)]
    seq["sad"] = []
    for i in range(4):
        x, y = drop[i]
        ex = [(x, y - 1, "c"), (x, y, "b"), (x + 1, y, "b"), (x, y + 1, "b"), (x + 1, y + 1, "B")] if i < 3 else []
        seq["sad"].append(frame(sad if i % 2 == 0 else breathe(sad), 0, ex))
    return seq


# violet -> UI accent colours (the scarf becomes gold, violet confetti becomes orange)
UI_REMAP = {"P": "Y", "p": "y", "a3": "O"}


def ui_colours(im):
    swap = {q.PAL[a]: q.PAL[b] for a, b in UI_REMAP.items()}
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a and (r, g, b) in swap:
                px[x, y] = swap[(r, g, b)] + (a,)
    return im


def main():
    os.makedirs(OUT, exist_ok=True)
    seq = {k: [ui_colours(f) for f in v] for k, v in poses().items()}
    for name, frames in seq.items():
        sheet = Image.new("RGBA", (F * len(frames), F), (0, 0, 0, 0))
        for i, f in enumerate(frames):
            sheet.alpha_composite(f, (F * i, 0))
        q.save_png(sheet, os.path.join(OUT, name + ".png"))
        print("%-10s %d frames" % (name, len(frames)))
    # preview: every pose on its own row, 6x, over the night panel colour
    rows = len(seq)
    cols = max(len(v) for v in seq.values())
    prev = Image.new("RGBA", (cols * F, rows * F), (15, 23, 54, 255))
    for r, (name, frames) in enumerate(seq.items()):
        for c, f in enumerate(frames):
            prev.alpha_composite(f, (c * F, r * F))
    q.save_png(q.up(prev, 6), os.path.join(q.BRAND, "mascot", "qelvin-ui-sprites-preview.png"))


if __name__ == "__main__":
    main()
