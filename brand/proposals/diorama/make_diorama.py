"""Direction C "Aurora Market Diorama": Qelvin's ice market under the aurora.

Builds the logo mark, X avatar and X banner into brand/proposals/diorama/.
Run:  python3 brand/proposals/diorama/make_diorama.py
"""
import math
import os
import random
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "src"))
import qpix as q  # noqa: E402

P = q.PAL
B4 = q.B4


def rgba(key):
    return P[key] + (255,)


def save(im, name):
    """Save without any text chunks / metadata."""
    path = os.path.join(HERE, name)
    clean = Image.new(im.mode, im.size)
    clean.frombytes(im.tobytes())
    clean.save(path, optimize=True)
    return path


# ------------------------------------------------------------------ primitives
class Canvas:
    def __init__(self, im):
        self.im = im
        self.px = im.load()
        self.W, self.H = im.size
        self.rgba = im.mode == "RGBA"

    def col(self, key):
        v = P[key] if isinstance(key, str) else key
        return v + (255,) if self.rgba and len(v) == 3 else v

    def set(self, x, y, key):
        if 0 <= x < self.W and 0 <= y < self.H:
            self.px[x, y] = self.col(key)

    def get(self, x, y):
        return self.px[x, y]

    def rect(self, x0, y0, x1, y1, key):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.set(x, y, key)

    def hline(self, x0, x1, y, key):
        for x in range(x0, x1 + 1):
            self.set(x, y, key)

    def vline(self, x, y0, y1, key):
        for y in range(y0, y1 + 1):
            self.set(x, y, key)

    def sprite(self, rows, x, y, cmap=None, flip=False):
        for dy, row in enumerate(rows):
            if flip:
                row = row[::-1]
            for dx, v in enumerate(row):
                if v in ". ":
                    continue
                self.set(x + dx, y + dy, (cmap or {}).get(v, v))

    def line(self, x0, y0, x1, y1, key, dash=None):
        n = max(abs(x1 - x0), abs(y1 - y0))
        for i in range(n + 1):
            if dash and (i // dash[0]) % 2 == 1:
                continue
            t = i / max(1, n)
            self.set(round(x0 + (x1 - x0) * t), round(y0 + (y1 - y0) * t), key)

    def paste(self, src, x, y):
        sp = src.load()
        for yy in range(src.height):
            for xx in range(src.width):
                v = sp[xx, yy]
                if len(v) == 4 and v[3] == 0:
                    continue
                self.set(x + xx, y + yy, v[:3])


# ------------------------------------------------------------------ props
def gem_rows(size=7):
    if size == 5:
        return [".KKK.", "KcLDK", "KLDdK", ".KdK.", "..K.."]
    return [
        "..KKK..",
        ".KcLLK.",
        "KcLLDDK",
        "KLLDDdK",
        ".KDDdK.",
        "..KdK..",
        "...K...",
    ]


GEMS = {
    "cyan": {"c": "W", "L": "c", "D": "C", "d": "B"},
    "violet": {"c": "W", "L": "a3", "D": "P", "d": "p"},
    "mint": {"c": "W", "L": "a1", "D": "a2", "d": "B"},
}


def gem(cv, x, y, kind="cyan", size=7):
    cv.sprite(gem_rows(size), x, y, GEMS[kind])


def sparkle(cv, x, y, key="W", arm="b"):
    cv.set(x, y, key)
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        cv.set(x + dx, y + dy, arm)


MINI_PENGUIN = [
    "..KKK..",
    ".KNNNK.",
    "KNWNWNK",
    "KNKOKNK",
    "KNWWWNK",
    "KPPPPPK",
    "KNWWWNK",
    ".KWWWK.",
    ".OK.KO.",
]


def mini_penguin(cv, x, y, scarf="P", flip=False):
    cv.sprite(MINI_PENGUIN, x, y, {"P": scarf}, flip)


def stall(cv, x, y, w, sign, awning=("P", "W"), goods=("cyan", "violet", "mint")):
    """Market stall. (x, y) is the top-left of the sign board; base sits at y+33."""
    # sign board
    tw = q.text_width(sign)
    bw = tw + 6
    bx = x + (w - bw) // 2
    cv.rect(bx, y, bx + bw - 1, y + 10, "K")
    cv.rect(bx + 1, y + 1, bx + bw - 2, y + 9, "N")
    cv.hline(bx + 1, bx + bw - 2, y + 1, "B")
    q.draw_text(cv.im, bx + 3, y + 2, sign, cv.col("C"))
    # awning with scalloped stripes
    ay = y + 11
    cv.hline(x - 1, x + w, ay, "K")
    for yy in range(ay + 1, ay + 6):
        for xx in range(x - 1, x + w + 1):
            k = awning[0] if ((xx - x) // 4) % 2 == 0 else awning[1]
            cv.set(xx, yy, k)
        cv.set(x - 2 + (yy - ay) // 6, yy, "K")
        cv.set(x + w + 1, yy, "K")
    for xx in range(x - 1, x + w + 1):
        k = awning[0] if ((xx - x) // 4) % 2 == 0 else awning[1]
        if (xx - x) % 4 in (1, 2):
            cv.set(xx, ay + 6, k)
            cv.set(xx, ay + 7, "K")
        else:
            cv.set(xx, ay + 6, "K")
    # posts
    for px_ in (x, x + w - 1):
        cv.vline(px_, ay + 7, y + 33, "K")
        cv.vline(px_ + (1 if px_ == x else -1), ay + 8, y + 32, "G")
    # back wall (dim)
    for yy in range(ay + 8, y + 26):
        for xx in range(x + 2, x + w - 2):
            cv.set(xx, yy, "s1" if B4[yy % 4][xx % 4] < 10 else "N")
    # hanging lantern
    lx = x + w // 2
    cv.vline(lx, ay + 8, ay + 9, "G")
    cv.rect(lx - 1, ay + 10, lx + 1, ay + 12, "K")
    cv.set(lx, ay + 11, "Y" if sign == "MINT" else "C")
    # counter
    cy = y + 26
    cv.rect(x + 1, cy, x + w - 2, y + 33, "K")
    cv.rect(x + 2, cy + 1, x + w - 3, y + 32, "w")
    cv.hline(x + 2, x + w - 3, cy + 1, "W")
    for xx in range(x + 4, x + w - 3, 6):
        cv.vline(xx, cy + 3, y + 32, "b")
    # goods on the counter
    n = len(goods)
    span = w - 8
    for i, kind in enumerate(goods):
        gx = x + 4 + int(span * (i + 0.5) / n) - 3
        gem(cv, gx, cy - 7, kind)


def igloo(cv, cx, base, r):
    for y in range(base - r, base + 1):
        for x in range(cx - r - 1, cx + r + 2):
            d = math.hypot((x - cx) / (r + 0.5), (y - base) / (r + 0.5))
            if d <= 1.0:
                inner = d < 1.0 - 1.2 / r
                if not inner:
                    cv.set(x, y, "K")
                    continue
                k = "W" if (x - cx) < r * 0.2 else "w"
                if (base - y) % 4 == 0:
                    k = "b"
                elif ((x + (base - y) // 4 * 3) % 7) == 0:
                    k = "b"
                cv.set(x, y, k)
    # door
    dw = max(3, r // 2)
    for y in range(base - dw - 1, base + 1):
        for x in range(cx - dw // 2 - 1, cx + dw // 2 + 2):
            edge = x in (cx - dw // 2 - 1, cx + dw // 2 + 1) or y == base - dw - 1
            cv.set(x, y, "K" if edge else "s0")
    # warm glow inside the door
    cv.set(cx, base - 1, "y")


def vault(cv, x, y, w=60, h=46):
    """Ice vault building, top-left at (x, y)."""
    # roof slab
    cv.rect(x - 2, y, x + w + 1, y + 5, "K")
    cv.rect(x - 1, y + 1, x + w, y + 4, "W")
    cv.hline(x - 1, x + w, y + 4, "w")
    for xx in range(x + 1, x + w, 5):  # icicles
        ln = 2 + (xx * 7) % 3
        cv.vline(xx, y + 6, y + 5 + ln, "c")
    # walls of ice blocks
    wy = y + 6
    cv.rect(x, wy, x + w - 1, y + h, "K")
    for yy in range(wy, y + h):
        for xx in range(x + 1, x + w - 1):
            row = (yy - wy) // 6
            mortar = (yy - wy) % 6 == 5 or (xx - x + row * 5) % 10 == 0
            if mortar:
                k = "b"
            elif (yy - wy) % 6 == 0 or (xx - x + row * 5) % 10 == 1:
                k = "W"
            else:
                k = "w"
            cv.set(xx, yy, k)
    cv.vline(x + w - 2, wy, y + h - 1, "b")
    # sign
    sw = q.text_width("VAULT") + 6
    sx = x + (w - sw) // 2
    cv.rect(sx, y - 12, sx + sw - 1, y - 2, "K")
    cv.rect(sx + 1, y - 11, sx + sw - 2, y - 3, "p")
    cv.hline(sx + 1, sx + sw - 2, y - 11, "P")
    q.draw_text(cv.im, sx + 3, y - 10, "VAULT", cv.col("W"))
    cv.vline(sx + 3, y - 2, y - 1, "G")
    cv.vline(sx + sw - 4, y - 2, y - 1, "G")
    # round vault door
    cx, cy, r = x + w // 2, y + 6 + (h - 6) // 2 + 1, 14
    for yy in range(cy - r - 1, cy + r + 2):
        for xx in range(cx - r - 1, cx + r + 2):
            d = math.hypot(xx - cx, yy - cy)
            if d <= r + 0.5:
                if d > r - 0.8:
                    k = "K"
                elif d > r - 2.8:
                    k = "C" if (math.atan2(yy - cy, xx - cx) * 8 / math.pi) % 2 < 1 else "B"
                elif d > r - 3.8:
                    k = "K"
                else:
                    k = "N" if (xx - cx) + (yy - cy) > -4 else "B"
                cv.set(xx, yy, k)
    # dial: a Bloch-sphere style lock
    for yy in range(cy - 5, cy + 6):
        for xx in range(cx - 5, cx + 6):
            d = math.hypot(xx - cx, yy - cy)
            if d <= 5.4:
                cv.set(xx, yy, "K" if d > 4.4 else ("p" if d > 3.4 else "P"))
    for dx in range(-3, 4):
        cv.set(cx + dx, cy, "c")
    cv.vline(cx, cy - 3, cy + 3, "c")
    cv.set(cx + 1, cy - 1, "C")
    cv.set(cx + 2, cy - 2, "C")
    cv.set(cx, cy, "W")
    # bolts
    for a in range(0, 360, 45):
        bx = cx + round((r - 5.5) * math.cos(math.radians(a)))
        by = cy + round((r - 5.5) * math.sin(math.radians(a)))
        cv.set(bx, by, "G")
    # steps
    cv.rect(cx - 12, y + h, cx + 12, y + h + 1, "K")
    cv.hline(cx - 11, cx + 11, y + h, "w")
    return cx, cy


def hash_chain(cv, x, y, n=4, active=3):
    """Little hash blocks floating over the vault, linked."""
    for i in range(n):
        bx = x + i * 10
        on = i < active
        cv.rect(bx, y, bx + 6, y + 6, "K")
        cv.rect(bx + 1, y + 1, bx + 5, y + 5, "p" if on else "g")
        cv.hline(bx + 1, bx + 5, y + 1, "P" if on else "G")
        # tiny "#" glyph
        g = "C" if on else "G"
        cv.set(bx + 2, y + 2, g); cv.set(bx + 4, y + 2, g)
        cv.hline(bx + 2, bx + 4, y + 3, g)
        cv.set(bx + 2, y + 4, g); cv.set(bx + 4, y + 4, g)
        if i < n - 1:
            cv.hline(bx + 7, bx + 9, y + 3, "C" if i < active - 1 else "g")


def sled(cv, x, y, goods=("violet", "cyan", "mint")):
    """Sled loaded with gems; (x,y) top-left of the load area. ~20 wide."""
    # runners
    cv.hline(x, x + 19, y + 11, "K")
    cv.hline(x + 1, x + 18, y + 10, "G")
    cv.set(x + 19, y + 10, "K"); cv.set(x + 20, y + 9, "K"); cv.set(x + 20, y + 10, "G")
    cv.set(x - 1, y + 10, "K")
    # crate
    cv.rect(x + 1, y + 4, x + 17, y + 9, "K")
    cv.rect(x + 2, y + 5, x + 16, y + 8, "B")
    cv.hline(x + 2, x + 16, y + 5, "b")
    for xx in (x + 6, x + 12):
        cv.vline(xx, y + 6, y + 8, "N")
    gem(cv, x + 1, y - 2, goods[0])
    gem(cv, x + 6, y - 4, goods[1])
    gem(cv, x + 11, y - 2, goods[2])


def lantern_string(cv, x0, x1, y, sag=4, cols=("C", "P", "a1", "c")):
    pts = []
    for x in range(x0, x1 + 1):
        t = (x - x0) / max(1, x1 - x0)
        yy = y + round(sag * 4 * t * (1 - t))
        cv.set(x, yy, "g")
        pts.append((x, yy))
    for i, (x, yy) in enumerate(pts[3:-3:6]):
        k = cols[i % len(cols)]
        cv.set(x, yy + 1, k)
        cv.set(x, yy + 2, k)


def merkle_constellation(cv, ox, oy):
    """A Merkle tree drawn as a star constellation; the leaves are NFT gems."""
    root = (ox + 34, oy)
    mids = [(ox + 16, oy + 12), (ox + 52, oy + 12)]
    leaves = [(ox + 6, oy + 25), (ox + 25, oy + 25), (ox + 43, oy + 25), (ox + 62, oy + 25)]
    for m in mids:
        cv.line(root[0], root[1], m[0], m[1], "b", dash=(2, 1))
    for i, l in enumerate(leaves):
        m = mids[i // 2]
        cv.line(m[0], m[1], l[0], l[1], "b", dash=(2, 1))
    # root: bright qubit star
    for dx, dy in ((0, -2), (0, 2), (-2, 0), (2, 0)):
        cv.set(root[0] + dx, root[1] + dy, "b")
    for dx, dy in ((0, -1), (0, 1), (-1, 0), (1, 0)):
        cv.set(root[0] + dx, root[1] + dy, "C")
    cv.set(*root, "W")
    for m in mids:
        sparkle(cv, m[0], m[1], "W", "c")
    kinds = ("cyan", "violet", "mint", "cyan")
    for l, k in zip(leaves, kinds):
        gem(cv, l[0] - 3, l[1] - 1, k)


def footprints(cv, x0, x1, y):
    for i, x in enumerate(range(x0, x1, 5)):
        yy = y + (i % 2) * 2
        cv.set(x, yy, "b"); cv.set(x + 1, yy, "b")
        cv.set(x, yy - 1, "w")


TREE = [
    "....C....",
    "...KWK...",
    "..KWwbK..",
    "...KwK...",
    "..KWwbK..",
    ".KWwwbbK.",
    "..KKwKK..",
    ".KWwwbbK.",
    "KWWwwbbbK",
    "KKKKgKKKK",
    "....g....",
]


def ice_tree(cv, x, base, h=14):
    """Little crystal pine; (x, base) is the trunk foot. h>=14 draws it 2x tall."""
    rows = TREE
    if h >= 16:
        # taller variant: repeat the lower tier once more
        rows = TREE[:6] + ["..KKwKK..", ".KWwwbbK."] + TREE[6:]
    cv.sprite(rows, x - 4, base - len(rows) + 1)


def lamp_post(cv, x, base, h=26):
    cv.vline(x, base - h, base, "K")
    cv.vline(x + 1, base - h + 1, base, "g")
    cv.rect(x - 2, base - h - 5, x + 3, base - h, "K")
    cv.rect(x - 1, base - h - 4, x + 2, base - h - 1, "C")
    cv.set(x - 1, base - h - 4, "W")
    cv.hline(x - 3, x + 4, base - h - 6, "K")
    cv.hline(x - 1, x + 2, base, "K")
    # glow halo on the snow / sky
    for dx, dy in ((-4, -3), (5, -3)):
        cv.set(x + dx, base - h + dy, "B")


def fishing_hole(cv, cx, cy):
    for y in range(cy - 3, cy + 4):
        for x in range(cx - 9, cx + 10):
            d = math.hypot((x - cx) / 9.0, (y - cy) / 3.2)
            if d <= 1.0:
                k = "K" if d > 0.82 else ("B" if y < cy else "N")
                cv.set(x, y, k)
    cv.hline(cx - 4, cx - 1, cy - 1, "b")
    # a tiny fish peeking out
    cv.sprite([".KK.", "KbWK", "KbbK"], cx + 2, cy - 4, {})


def ice_cracks(cv, pts):
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        cv.line(x0, y0, x1, y1, "b")


# ------------------------------------------------------------------ portrait
def portrait_grid():
    """Qelvin waving, eyes open with sparkle, cheeks: the avatar face."""
    g = q.mascot_grid("wave", eyes="open")
    # brighter eye sparkles (2 px catch-light)
    for x in (10, 20):
        g[10][x] = "W"
    g[10][11] = "c"
    g[10][21] = "c"
    return g


def aurora_disc(N, cx, cy, r, halo_c=(20, 23)):
    """Night-sky disc with an aurora halo arching over Qelvin's head. RGBA."""
    im = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    cv = Canvas(im)
    bands = ["s1", "s2", "s3", "s3"]
    for y in range(N):
        for x in range(N):
            if math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r:
                continue
            tt = min(2.999, max(0.0, (y / N) * 3))
            i = int(tt)
            f = tt - i
            cv.set(x, y, bands[i + 1] if B4[y % 4][x % 4] < f * 16 else bands[i])
    # aurora halo: concentric bands, green outside -> blue -> violet inside
    hx, hy = halo_c
    for y in range(N):
        for x in range(N):
            if math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r:
                continue
            d = math.hypot(x + 0.5 - hx, (y + 0.5 - hy) * 1.08)
            if y > hy + 2:
                continue
            fade = 1.0 if y < hy - 6 else max(0.0, (hy + 2 - y) / 8.0)
            for r0, r1, k, dens in ((16.6, 17.6, "a1", 0.5), (15.4, 16.6, "a1", 1.0),
                                    (14.2, 15.4, "a2", 1.0), (13.0, 14.2, "a3", 1.0),
                                    (11.8, 13.0, "a3", 0.4)):
                if r0 <= d < r1 and B4[y % 4][x % 4] < dens * fade * 16:
                    cv.set(x, y, k)
    # stars
    for (x, y, k) in ((6, 12, "W"), (9, 7, "b"), (31, 9, "b"), (34, 15, "W"), (14, 4, "b"), (27, 4, "W")):
        if im.getpixel((x, y))[3]:
            cv.set(x, y, k)
    return im


def build_portrait(N=40, transparent=False, oy=8):
    cx = cy = N / 2
    r = N / 2
    base = Image.new("RGBA", (N, N), (0, 0, 0, 0) if transparent else rgba("s0"))
    base.alpha_composite(aurora_disc(N, cx, cy, r - 0.01, halo_c=(20, oy + 15)))
    cv = Canvas(base)
    sparkle(cv, 7, 18, "W", "b")
    sparkle(cv, 33, 22, "c", "B")
    pg = q.grid_to_image(portrait_grid())
    ox = 4
    sp = pg.load()
    inside = lambda X, Y, m=0: math.hypot(X + 0.5 - cx, Y + 0.5 - cy) <= r - m
    for y in range(pg.height):
        for x in range(pg.width):
            v = sp[x, y]
            if v[3] == 0:
                continue
            X, Y = ox + x, oy + y
            if inside(X, Y, 2.0):
                cv.set(X, Y, v[:3])
    # snow drift hides the feet and grounds the bust
    drift = oy + 27
    for y in range(drift, N):
        for x in range(N):
            if not inside(x, y, 2.0):
                continue
            top = drift + round(1.2 * math.sin(x / 3.0))
            if y < top:
                continue
            k = "W" if y == top else ("b" if B4[y % 4][x % 4] < 6 else "w")
            cv.set(x, y, k)
    # rim: dark outline + cyan ring (crest may overlap the top)
    crest = {(ox + x, oy + y) for y in range(3) for x in range(32) if sp[x, y][3]}
    for y in range(N):
        for x in range(N):
            d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
            if (x, y) in crest:
                continue
            if r - 1 < d <= r:
                cv.set(x, y, "K")
            elif r - 2 < d <= r - 1:
                cv.set(x, y, "C" if y < cy + 6 else "P")
    return base


# ------------------------------------------------------------------ banner
def build_banner():
    W, H = 375, 125
    horizon = 84
    im = q.sky(W, horizon + 1, horizon)
    im = im.convert("RGBA")
    full = Image.new("RGBA", (W, H), rgba("s0"))
    full.alpha_composite(im)
    cv = Canvas(full)
    rnd = random.Random(42)

    # stars
    for _ in range(170):
        x, y = rnd.randrange(W), rnd.randrange(horizon - 6)
        cv.set(x, y, rnd.choice(("W", "b", "b", "G")))
    # aurora curtain (static frame of the shared helper, kept thin and high)
    rgb = full.convert("RGB")
    q.aurora(rgb, 7, 40, top=-2, height=26, strength=1.0)
    full = rgb.convert("RGBA")
    cv = Canvas(full)
    for x, y in ((112, 10), (300, 34), (348, 12), (20, 40), (250, 8)):
        sparkle(cv, x, y)

    # Merkle-tree constellation, top-left (well above the avatar zone)
    merkle_constellation(cv, 14, 20)

    # shooting star top right
    for i in range(10):
        cv.set(352 - i, 46 + i // 2, "W" if i < 2 else ("c" if i < 5 else "B"))

    # distant ice ridges
    for x in range(W):
        h1 = 8 + 5 * math.sin(x / 23.0) + 3 * math.sin(x / 9.0 + 1)
        top = int(horizon - h1)
        for y in range(top, horizon + 1):
            k = "B" if y == top else ("N" if B4[y % 4][x % 4] < 10 else "s2")
            cv.set(x, y, k)
        # snow caps
        if math.sin(x / 23.0) > 0.6:
            cv.set(x, top, "w")

    # ice ground
    for y in range(horizon, H):
        for x in range(W):
            if y == horizon:
                k = "c"
            elif y < horizon + 3:
                k = "W"
            else:
                k = "w" if B4[y % 4][x % 4] < 3 + (y - horizon) // 6 else "W"
            cv.set(x, y, k)
    for _ in range(140):
        x, y = rnd.randrange(W), rnd.randrange(horizon + 3, H)
        cv.set(x, y, "b")

    # aurora reflection on the ice (sparse dither)
    for y in range(horizon + 1, horizon + 7):
        for x in range(W):
            if B4[y % 4][x % 4] == 0 and (x // 9) % 3 != 2:
                cv.set(x, y, "a2" if (x // 9) % 3 == 0 else "a3")

    # igloo village on the left (decorative; partly under the avatar)
    igloo(cv, 18, horizon + 8, 11)
    igloo(cv, 50, horizon + 5, 8)
    ice_tree(cv, 74, horizon + 4, 16)
    ice_tree(cv, 84, horizon + 2, 11)
    mini_penguin(cv, 30, horizon + 3, "a2")

    # wordmark + tagline
    wm = q.up(q.wordmark(), 2)
    wx = 186 - wm.width // 2
    full.alpha_composite(wm, (wx, 11))
    cv = Canvas(full)
    t1 = "POST-QUANTUM NFT LAUNCHPAD + MARKET"
    q.draw_text(full, 186 - q.text_width(t1) // 2, 44, t1, rgba("W"), shadow=rgba("K"))
    t2 = "LMS VAULT | NIST SP 800-208 | TESTNET BETA"
    q.draw_text(full, 186 - q.text_width(t2) // 2, 54, t2, rgba("C"), shadow=rgba("K"))

    # market street
    base = horizon + 22  # ground line for stalls
    lantern_string(cv, 92, 292, 65, sag=4)
    stall(cv, 96, base - 33, 36, "MINT", awning=("P", "W"), goods=("cyan", "violet"))
    stall(cv, 140, base - 33, 44, "MARKET", awning=("C", "W"), goods=("mint", "violet", "cyan"))
    # shoppers
    mini_penguin(cv, 128, base - 8, "a1")
    mini_penguin(cv, 186, base - 9, "C", flip=True)
    lamp_post(cv, 200, base - 1, 24)
    ice_tree(cv, 364, base - 2, 18)
    fishing_hole(cv, 330, base + 10)
    ice_cracks(cv, [(232, 113), (238, 116), (247, 115), (255, 119), (262, 118)])
    ice_cracks(cv, [(110, 115), (116, 112), (124, 113)])

    # vault on the right
    vx, vy, vw, vh = 298, base - 45, 56, 44
    vault(cv, vx, vy, vw, vh)
    hash_chain(cv, 302, 28, n=4, active=3)

    # Qelvin hauling the freshly minted gems to the vault
    qx, qy = 246, base - 30
    sled(cv, 210, base - 11)
    cv.line(231, base - 6, qx + 3, qy + 22, "G")  # tow rope to left flipper
    footprints(cv, 196, 244, base + 2)
    footprints(cv, 132, 182, base + 4)
    mascot = q.mascot("idle", feet="stepL")
    full.alpha_composite(mascot, (qx, qy))
    cv = Canvas(full)
    # a gem floating from sled toward the vault door (motion dots)
    gem(cv, 283, base - 32, "cyan")
    for i, (dx, dy) in enumerate(((278, base - 26), (274, base - 22))):
        cv.set(dx, dy, "c")

    # snow
    for _ in range(60):
        x, y = rnd.randrange(W), rnd.randrange(horizon)
        cv.set(x, y, "w")

    return full.convert("RGB")


def safezone_preview(banner):
    im = banner.copy().convert("RGBA")
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    o = ov.load()
    W, H = im.size
    for x in range(W):
        for y in (60, 440):
            o[x, y] = (255, 77, 109, 255)
            o[x, y + 1] = (255, 77, 109, 255)
    # avatar circle: x 20..330, y 330..640 (bottom part hangs off canvas)
    cx, cy, r = 175, 485, 155
    for y in range(H):
        for x in range(W):
            d = math.hypot(x - cx, y - cy)
            if d <= r:
                o[x, y] = (255, 77, 109, 90) if d < r - 3 else (255, 77, 109, 255)
    im.alpha_composite(ov)
    return im.convert("RGB")


def main():
    # logo mark: portrait badge on transparency
    mark = build_portrait(transparent=True)
    save(mark, "logo-mark-native.png")
    big = q.up(mark, 12)  # 480
    canvas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    canvas.alpha_composite(big, (16, 16))
    save(canvas, "logo-mark-512.png")

    # avatar: opaque, designed for the circle crop
    av = build_portrait(transparent=False).convert("RGB")
    av400 = q.up(av, 10)
    save(av400, "x-avatar-400.png")
    save(av400.resize((48, 48), Image.LANCZOS), "avatar-48.png")
    save(av400.resize((32, 32), Image.LANCZOS), "avatar-32.png")

    bn = build_banner()
    b1500 = q.up(bn, 4)
    save(b1500, "x-banner-1500x500.png")
    save(safezone_preview(b1500), "banner-safezone-preview.png")


if __name__ == "__main__":
    main()
