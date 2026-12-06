"""Qwaddle mark, "Ice Hole".

Qelvin pops up through a round fishing hole cut in the sea ice. The snow
rim of the hole is the ring of the Q, and his purple scarf, trailing out
over the ice to the lower right, is the tail of the Q.

Run:  python3 brand/src/make_logo_icehole.py   (writes brand/logo/)
"""
import math
import os
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import qpix as q  # noqa: E402

P = q.PAL
OUT = os.path.join(os.path.dirname(HERE), "logo")

S = 38                 # native mark canvas
CX, CY = 18.0, 17.0    # hole centre
R_OUT = 15.2           # outer edge of the snow rim
R_IN = 10.2            # edge of the hole
DEPTH = 2              # visible thickness of the ice slab


def _in(x, y, r, dy=0.0):
    return (x + 0.5 - CX) ** 2 + (y + 0.5 - CY - dy) ** 2 <= r * r


# ------------------------------------------------------------ hand-drawn parts
# Each part is (x, y, rows). "." is see-through.

# ice-crystal crest, sitting on Qelvin's head and poking over the far rim
CREST = (14, 3, [
    "...KK...",
    "K.KcCK.K",
    "KcKCCKcK",
    "KCCCCCCK",
])

# head and shoulders (14 wide), centred on the hole
HEAD = (11, 7, [
    "....KKKKKK....",
    "..KKNNNNNNKK..",
    ".KNNBBNNNNNNK.",
    ".KNBBNNNNNNNK.",
    "KNNBNNNNNNNNNK",
    "KNNWWWNNWWWNNK",
    "KNWcKWWWWcKWNK",
    "KNWKKWWWWKKWNK",
    "KNWKKWWWWKKWNK",
    "KNbWWWOOWWWbNK",
    "KNNWWWooWWWNNK",
    "KPPPPPPPPPPPPK",
    "KppppppppppppK",
    "KNNWWKCCKWWNNK",
])

# the body below the waterline: a soft dark shape through the water
BODY = (11, 21, [
    ".NNNNNNNNNNNN.",
    "..NNNNNNNNNN..",
    "...NNNNNNNN...",
    ".....NNNN.....",
])

# ripples spreading from where he broke the surface
RIPPLE = (8, 21, [
    "www",
    "...",
    ".bb",
])
RIPPLE_R = (25, 21, [
    "www",
    "...",
    "bb.",
])

# left flipper raised in a wave ("gm"), over the snow rim
WAVE = (5, 9, [
    "..KK...",
    ".KBNK..",
    ".KBNwK.",
    "KBNNwK.",
    "KNNNwK.",
    ".KNNNwK",
    "..KNNNN",
    "...KNNN",
])

# a few hand-placed snow glints on the rim
GLINTS = [(8, 6, "w"), (27, 5, "w"), (4, 23, "w")]


# the scarf end: it slips out of the hole and over the ice = the Q's tail.
# "v" is the light violet highlight (aurora violet).
TAIL = (20, 20, [
    "KPPvK.......",
    ".KpPvK......",
    ".KpPPvK.....",
    "..KpPPvK....",
    "...KpPPvK...",
    "....KpPPK...",
    ".....KpPvK..",
    "......KpPvK.",
    ".......KPKvKP",
    ".......KPKPKP",
    "........K.K.K",
])
# Short on purpose: the fringe ends on the rim, so the mark stays round and
# sits inside a circle crop (X, Discord) without a spike sticking out.

ALIAS = {"v": "a3"}


def _stamp(g, part, mirror_about=None):
    x0, y0, rows = part
    for dy, row in enumerate(rows):
        for dx, v in enumerate(row):
            if v == ".":
                continue
            x = x0 + dx
            if mirror_about is not None:
                x = mirror_about - x
            if 0 <= x < len(g[0]) and 0 <= y0 + dy < len(g):
                g[y0 + dy][x] = v


def _outline(g, col="K"):
    H, W = len(g), len(g[0])
    add = []
    for y in range(H):
        for x in range(W):
            if g[y][x] != ".":
                continue
            for ax, ay in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                X, Y = x + ax, y + ay
                if 0 <= X < W and 0 <= Y < H and g[Y][X] not in ".K":
                    add.append((x, y))
                    break
    for x, y in add:
        g[y][x] = col


def ring_grid():
    g = [["." for _ in range(S)] for _ in range(S)]
    hole = lambda x, y: _in(x, y, R_IN)
    # front face of the ice slab (visible below the rim)
    for y in range(S):
        for x in range(S):
            if _in(x, y, R_OUT, DEPTH) and not _in(x, y, R_OUT):
                g[y][x] = "b" if _in(x, y, R_OUT, 1) else "B"
    # top face of the snow rim, light from the upper left
    for y in range(S):
        for x in range(S):
            if _in(x, y, R_OUT) and not hole(x, y):
                dx, dy = x + 0.5 - CX, y + 0.5 - CY
                d = math.hypot(dx, dy)
                lit = (dx + dy) / max(d, 1e-6)
                col = "W"
                if lit > 0.35 and d > R_OUT - 1.3:
                    col = "w"
                g[y][x] = col
    # lip: rim pixels touching the hole
    for y in range(S):
        for x in range(S):
            if g[y][x] in "Ww" and any(hole(x + a, y + b) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                g[y][x] = "K"
    # the hole: far inner wall, then water
    for y in range(S):
        for x in range(S):
            if hole(x, y):
                if not _in(x, y, R_IN, 1):
                    g[y][x] = "w"
                elif not _in(x, y, R_IN, DEPTH):
                    g[y][x] = "b"
                else:
                    g[y][x] = "B"
    _outline(g)
    return g


def mark_grid():
    g = ring_grid()
    _stamp(g, BODY)
    _stamp(g, RIPPLE)
    _stamp(g, RIPPLE_R)
    _stamp(g, CREST)
    _stamp(g, HEAD)
    for x, y, v in GLINTS:
        g[y][x] = v
    _stamp(g, WAVE)
    _stamp(g, TAIL)
    return g


def grid_img(g):
    h, w = len(g), len(g[0])
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = im.load()
    for y in range(h):
        for x in range(w):
            v = g[y][x]
            if v != ".":
                px[x, y] = P[ALIAS.get(v, v)] + (255,)
    return im


def save(im, name):
    os.makedirs(OUT, exist_ok=True)
    q.save_png(im, os.path.join(OUT, name))


# ------------------------------------------------------------ wordmark
# Snow-block letters, 10 rows tall with 2-pixel strokes. They get the same
# outline and the same ice-slab front face as the rim of the hole, and the
# Q borrows Qelvin's scarf for its tail.
GLYPHS = {
    "Q": [".######.", "########", "##....##", "##....##", "##....##",
          "##....##", "##....##", "##....##", "########", ".######."],
    "W": ["##......##", "##......##", "##......##", "##..##..##", "##..##..##",
          "##..##..##", "##..##..##", "##########", "##########", ".###..###."],
    "A": [".######.", "########", "##....##", "##....##", "########",
          "########", "##....##", "##....##", "##....##", "##....##"],
    "D": ["#######.", "########", "##....##", "##....##", "##....##",
          "##....##", "##....##", "##....##", "########", "#######."],
    "L": ["##.....", "##.....", "##.....", "##.....", "##.....",
          "##.....", "##.....", "##.....", "#######", "#######"],
    "E": ["#######", "#######", "##.....", "##.....", "######.",
          "######.", "##.....", "##.....", "#######", "#######"],
}

Q_TAIL = (4, 6, [   # stamped over the Q after outlining, from the glyph origin
    "KPvK....",
    ".KPvK...",
    "..KPvK..",
    "...KPvK.",
    "....KPvK",
    "....KPKP",
    ".....K.K",
])
Q_EXTRA_GAP = 3     # room for the tail before the W


def wordmark_grid(word="QWADDLE", gap=2):
    pad = 2
    W = sum(len(GLYPHS[c][0]) for c in word) + gap * (len(word) - 1) + pad * 2 + 2
    W += Q_EXTRA_GAP * word.count("Q")
    H = 10 + DEPTH + pad * 2 + 2
    g = [["." for _ in range(W)] for _ in range(H)]
    solid = set()
    x = pad
    origins = []
    for ch in word:
        rows = GLYPHS[ch]
        origins.append((ch, x))
        for gy, row in enumerate(rows):
            for gx, v in enumerate(row):
                if v == "#":
                    solid.add((x + gx, pad + gy))
        x += len(rows[0]) + gap + (Q_EXTRA_GAP if ch == "Q" else 0)
    # ice-slab front face below each stroke (nearest stroke wins)
    for (sx, sy) in solid:
        for d in range(DEPTH, 0, -1):
            p = (sx, sy + d)
            if p not in solid and not (d == 2 and (sx, sy + 1) not in solid and g[p[1]][p[0]] == "b"):
                if g[p[1]][p[0]] != "b":
                    g[p[1]][p[0]] = "b" if d == 1 else "B"
    # snow top face with a cool shade on the right-hand side of each stroke
    for (sx, sy) in solid:
        g[sy][sx] = "w" if (sx + 1, sy) not in solid and (sx + 1, sy - 1) not in solid else "W"
    _outline(g)
    for ch, ox in origins:
        if ch == "Q":
            tx, ty, rows = Q_TAIL
            _stamp(g, (ox + tx, pad + ty, rows))
    return g


# ------------------------------------------------------------ profile picture
PFP = 44          # native size, x9 = 396, centred on a 400 canvas
FLAKES = [(7, 9, "g"), (13, 3, "g"), (36, 5, "g"), (41, 17, "g"), (3, 27, "g"),
          (9, 40, "g"), (29, 41, "g"), (40, 33, "g"), (25, 1, "g")]
SPARKS = [(4, 15), (39, 9), (6, 35)]


def pfp_image(mark):
    bg = Image.new("RGBA", (PFP, PFP), P["s1"] + (255,))
    px = bg.load()
    # centre the mark's silhouette (ring + slab + scarf) on the circle crop
    x0, y0, x1, y1 = mark.getbbox()
    ox = (PFP - (x1 - x0)) // 2 - x0
    oy = (PFP - (y1 - y0 + 2)) // 2 - y0
    # shadow of the ice slab on the night ice
    a = mark.split()[3]
    for y in range(S):
        for x in range(S):
            if a.getpixel((x, y)):
                X, Y = ox + x + 1, oy + y + 2
                if 0 <= X < PFP and 0 <= Y < PFP:
                    px[X, Y] = P["s0"] + (255,)
    for x, y, v in FLAKES:
        px[x, y] = P[v] + (255,)
    for x, y in SPARKS:
        px[x, y] = P["w"] + (255,)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            px[x + dx, y + dy] = P["G"] + (255,)
    bg.alpha_composite(mark, (ox, oy))
    return bg


def circle_preview(im, size):
    """How X shows the avatar: smooth downscale + circle crop (preview only)."""
    small = im.convert("RGB").resize((size, size), Image.LANCZOS)
    big = 8
    mask = Image.new("L", (size * big, size * big), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * big - 1, size * big - 1), fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(small, (0, 0), mask)
    return out


def main():
    mark = grid_img(mark_grid())
    save(mark, "qwaddle-mark-native.png")
    for size in (64, 128, 256, 512, 1024):
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        big = q.up(mark, max(1, size // S))
        canvas.alpha_composite(big, ((size - big.width) // 2, (size - big.height) // 2))
        save(canvas, "qwaddle-mark-%d.png" % size)
    for size in (16, 32):
        save(mark.resize((size, size), Image.NEAREST), "favicon-%d.png" % size)

    pfp = pfp_image(mark)
    p400 = Image.new("RGBA", (400, 400), P["s1"] + (255,))
    big = q.up(pfp, 400 // PFP)
    p400.alpha_composite(big, ((400 - big.width) // 2, (400 - big.height) // 2))
    save(p400.convert("RGB"), "x-avatar-400.png")
    save(circle_preview(p400, 48), "x-avatar-preview-48.png")

    word = grid_img(wordmark_grid())
    save(q.up(word, 4), "qwaddle-wordmark-4x.png")
    gap = 4
    LW = S + gap + word.width
    lock = Image.new("RGBA", (LW, S), (0, 0, 0, 0))
    lock.alpha_composite(mark, (0, 0))
    lock.alpha_composite(word, (S + gap, (S - word.height) // 2 + 1))
    save(q.up(lock, 4), "qwaddle-lockup-4x.png")
    save(q.up(lock, 8), "qwaddle-lockup-8x.png")


if __name__ == "__main__":
    main()
