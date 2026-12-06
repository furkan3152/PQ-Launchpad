"""Partner collections for the DEV-ONLY local chain seed.

These three small collections exist so a local Qwaddle stack shows partner
projects next to the official Qwaddle Genesis. They are only uploaded by
contracts/scripts/seed-dev.ts on the hardhat dev chain (chainId 31337).

Running this file writes, next to it:

  <slug>.json             traits in the same format as brand/genesis/traits.json
                          (palette hex list + categories of {name, weight, rle})
  previews/<slug>.png     16 seeded random tokens at x6

and checks every layer the way brand/genesis/verify_genesis.py does: each RLE
is (count, index) byte pairs with count 1..255 covering exactly 1024 pixels,
indices stay inside the palette, the bottom layer is fully opaque and names
are printable ASCII without quotes or backslashes.

Pass --sheets DIR to also write one sheet per collection with every trait.
"""
import json
import math
import os
import random
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
N = 32


# ------------------------------------------------------------------ canvas


class Layer:
    """32x32 grid of palette keys (None = transparent)."""

    def __init__(self):
        self.g = [[None] * N for _ in range(N)]

    def copy(self):
        o = Layer()
        o.g = [row[:] for row in self.g]
        return o

    def get(self, x, y):
        if 0 <= x < N and 0 <= y < N:
            return self.g[y][x]
        return None

    def px(self, x, y, k):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < N and 0 <= y < N:
            self.g[y][x] = k

    def rect(self, x0, y0, x1, y1, k):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.px(x, y, k)

    def ell(self, cx, cy, rx, ry, k, where=None):
        for y in range(N):
            for x in range(N):
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0:
                    if where is None or where(x, y):
                        self.g[y][x] = k

    def poly(self, pts, k):
        for y in range(N):
            for x in range(N):
                if _inside(x + 0.5, y + 0.5, pts):
                    self.g[y][x] = k

    def line(self, x0, y0, x1, y1, k):
        dx, dy = abs(x1 - x0), -abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        err = dx + dy
        while True:
            self.px(x0, y0, k)
            if x0 == x1 and y0 == y1:
                break
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy

    def outline(self, k, diag=False):
        src = [row[:] for row in self.g]
        nb = [(1, 0), (-1, 0), (0, 1), (0, -1)]
        if diag:
            nb += [(1, 1), (1, -1), (-1, 1), (-1, -1)]
        for y in range(N):
            for x in range(N):
                if src[y][x] is None:
                    for dx, dy in nb:
                        xx, yy = x + dx, y + dy
                        if 0 <= xx < N and 0 <= yy < N and src[yy][xx] is not None:
                            self.g[y][x] = k
                            break

    def recolor(self, frm, to, where=None):
        for y in range(N):
            for x in range(N):
                if self.g[y][x] in frm and (where is None or where(x, y)):
                    self.g[y][x] = to

    def stamp(self, rows, ox, oy, keymap=None):
        w = len(rows[0])
        for r in rows:
            assert len(r) == w, "ragged stamp row %r" % r
        for j, r in enumerate(rows):
            for i, ch in enumerate(r):
                if ch != ".":
                    self.px(ox + i, oy + j, (keymap or {}).get(ch, ch))

    def over(self, other):
        for y in range(N):
            for x in range(N):
                if other.g[y][x] is not None:
                    self.g[y][x] = other.g[y][x]
        return self

    def filled(self):
        return [(x, y) for y in range(N) for x in range(N) if self.g[y][x] is not None]


def _inside(x, y, pts):
    c = False
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            if x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                c = not c
    return c


def vgrad(layer, y0, y1, keys, dither=True):
    """Fill rows y0..y1 with bands of `keys`, ordered dithering at the seams."""
    span = y1 - y0 + 1
    n = len(keys)
    for y in range(y0, y1 + 1):
        t = (y - y0) / max(1, span - 1) * (n - 1)
        i = min(n - 2, int(t)) if n > 1 else 0
        f = t - i
        for x in range(N):
            if n == 1:
                k = keys[0]
            elif dither:
                # solid bands, ordered dithering only across a narrow seam
                g = min(1.0, max(0.0, (f - 0.3) / 0.4))
                thr = ([[0, 2], [3, 1]][y % 2][x % 2] + 0.5) / 4
                k = keys[i + 1] if g > thr else keys[i]
            else:
                k = keys[i + 1] if f > 0.5 else keys[i]
            layer.g[y][x] = k


# ------------------------------------------------------------------ format


def rle(indices):
    out = bytearray()
    i = 0
    while i < len(indices):
        v = indices[i]
        n = 1
        while i + n < len(indices) and indices[i + n] == v and n < 255:
            n += 1
        out += bytes([n, v])
        i += n
    return out.hex()


def encode(col):
    keys = [k for k, _ in col["palette"]]
    assert len(set(keys)) == len(keys), "duplicate palette key"
    hexes = [h for _, h in col["palette"]]
    assert len(set(hexes)) == len(hexes), "duplicate palette colour in " + col["name"]
    index = {k: i + 1 for i, k in enumerate(keys)}
    cats = []
    for cname, traits in col["categories"]:
        ts = []
        for tname, weight, layer in traits:
            flat = []
            for y in range(N):
                for x in range(N):
                    k = layer.g[y][x]
                    flat.append(0 if k is None else index[k])
            ts.append({"name": tname, "weight": weight, "rle": rle(flat)})
        cats.append({"name": cname, "traits": ts})
    return {
        "name": col["name"],
        "symbol": col["symbol"],
        "description": col["description"],
        "width": N,
        "height": N,
        "palette": hexes,
        "categories": cats,
    }


def decode(hexstr):
    raw = bytes.fromhex(hexstr)
    out = []
    for i in range(0, len(raw), 2):
        out.extend([raw[i + 1]] * raw[i])
    return out


def ok_name(s, lo=1, hi=32):
    return lo <= len(s) <= hi and all(32 <= ord(ch) < 127 for ch in s) and not any(ch in s for ch in "\"'\\`")


def verify(data):
    errs = []
    pal = data["palette"]
    if not 1 <= len(pal) <= 255:
        errs.append("palette size %d" % len(pal))
    if not ok_name(data["name"], 1, 64) or not ok_name(data["symbol"], 1, 16):
        errs.append("bad collection name or symbol")
    if not 1 <= len(data["categories"]) <= 16:
        errs.append("category count")
    used = set()
    for ci, cat in enumerate(data["categories"]):
        if not ok_name(cat["name"]):
            errs.append("category name %r" % cat["name"])
        if not 1 <= len(cat["traits"]) <= 64:
            errs.append("%s trait count" % cat["name"])
        names = [t["name"] for t in cat["traits"]]
        if len(set(names)) != len(names):
            errs.append("duplicate trait names in %s" % cat["name"])
        for t in cat["traits"]:
            where = "%s / %s" % (cat["name"], t["name"])
            if not ok_name(t["name"]):
                errs.append("trait name %r" % t["name"])
            if not (isinstance(t["weight"], int) and 1 <= t["weight"] <= 10000):
                errs.append("%s weight" % where)
            raw = bytes.fromhex(t["rle"])
            if len(raw) % 2:
                errs.append("%s odd RLE" % where)
                continue
            total = 0
            for i in range(0, len(raw), 2):
                n, v = raw[i], raw[i + 1]
                if not 1 <= n <= 255:
                    errs.append("%s run length %d" % (where, n))
                if v > len(pal):
                    errs.append("%s colour index %d" % (where, v))
                total += n
                if v:
                    used.add(v)
            if total != 1024:
                errs.append("%s covers %d pixels" % (where, total))
            if ci == 0 and 0 in decode(t["rle"]):
                errs.append("%s bottom layer has transparent pixels" % where)
    unused = len(pal) - len(used)
    if unused:
        errs.append("%d palette colours unused" % unused)
    return errs


# ----------------------------------------------------------------- preview


def compose(data, sel):
    pal = [tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) for h in data["palette"]]
    out = [0] * 1024
    for cat in data["categories"]:
        t = next(t for t in cat["traits"] if t["name"] == sel[cat["name"]])
        for i, v in enumerate(decode(t["rle"])):
            if v:
                out[i] = v
    im = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    p = im.load()
    for i, v in enumerate(out):
        if v:
            p[i % N, i // N] = pal[v - 1] + (255,)
    return im


def roll(data, seed):
    rng = random.Random(seed)
    return {
        c["name"]: rng.choices([t["name"] for t in c["traits"]], weights=[t["weight"] for t in c["traits"]])[0]
        for c in data["categories"]
    }


def grid(data, path, seed0=1, cols=4, rows=4, k=6, gap=6):
    side_w = cols * N * k + (cols + 1) * gap
    side_h = rows * N * k + (rows + 1) * gap
    sheet = Image.new("RGB", (side_w, side_h), (10, 14, 36))
    for i in range(cols * rows):
        im = compose(data, roll(data, seed0 + i)).resize((N * k, N * k), Image.NEAREST)
        sheet.paste(im, (gap + (i % cols) * (N * k + gap), gap + (i // cols) * (N * k + gap)), im)
    sheet.save(path)


def trait_sheet(data, path, k=4, gap=4):
    """Every trait on its own row per category, over a checker so gaps show."""
    rows = data["categories"]
    width = max(len(c["traits"]) for c in rows)
    W = width * (N * k + gap) + gap
    H = len(rows) * (N * k + gap) + gap
    sheet = Image.new("RGB", (W, H), (40, 40, 50))
    for r, cat in enumerate(rows):
        for i, t in enumerate(cat["traits"]):
            base = Image.new("RGBA", (N, N))
            bp = base.load()
            for y in range(N):
                for x in range(N):
                    bp[x, y] = (70, 70, 80, 255) if (x + y) % 2 else (90, 90, 100, 255)
            sel = {c["name"]: c["traits"][0]["name"] for c in data["categories"]}
            if r == 0:
                im = compose({**data, "categories": [cat]}, {cat["name"]: t["name"]})
            else:
                bg = compose({**data, "categories": [rows[0]]}, {rows[0]["name"]: rows[0]["traits"][0]["name"]})
                lay = compose({**data, "categories": [cat]}, {cat["name"]: t["name"]})
                im = bg
                im.alpha_composite(lay)
            del sel
            base.alpha_composite(im)
            big = base.resize((N * k, N * k), Image.NEAREST)
            sheet.paste(big, (gap + i * (N * k + gap), gap + r * (N * k + gap)))
    sheet.save(path)


# ============================================================ Polar Relics

RELICS_PALETTE = [
    ("K", "#0a0e24"),  # outline
    ("1", "#0e1438"),
    ("2", "#1a1650"),
    ("3", "#2a1d6b"),
    ("n", "#0b2a45"),
    ("m", "#12506e"),
    ("t", "#2a8fae"),
    ("4", "#2a1430"),
    ("5", "#4a1f3d"),
    ("6", "#7a2f3a"),
    ("7", "#0f2622"),
    ("8", "#1b3f37"),
    ("9", "#2d6455"),
    ("W", "#f5fbff"),
    ("w", "#cfe9fb"),
    ("b", "#6cb4ec"),
    ("B", "#2d5aa8"),
    ("N", "#1c2b5e"),
    ("C", "#3ff0ff"),
    ("c", "#b8fdff"),
    ("P", "#9b5cff"),
    ("p", "#5b2fc0"),
    ("v", "#d3b8ff"),
    ("Y", "#ffd24a"),
    ("y", "#b8891e"),
    ("Z", "#fff4c8"),
    ("z", "#6e4f12"),
    ("G", "#8a93b8"),
    ("g", "#4b5378"),
    ("H", "#c3cbe3"),
    ("R", "#ff4d6d"),
    ("r", "#a8264a"),
    ("E", "#fff0d8"),
    ("e", "#e2c497"),
    ("a", "#2bffb0"),
    ("A", "#16a37a"),
    ("O", "#ff9a3c"),
    ("o", "#d4601a"),
    ("X", "#232842"),
]


def relic_backdrop(wall, floor, kind):
    """wall: (dark, mid, light) keys; floor: (top, body) keys."""
    L = Layer()
    vgrad(L, 0, 25, [wall[0], wall[0], wall[1]])
    if kind in ("bricks", "ember"):
        for y in range(2, 25):
            if y % 4 == 1:
                for x in range(N):
                    L.g[y][x] = wall[0]
            else:
                off = 0 if (y // 4) % 2 else 4
                for x in range(N):
                    if (x + off) % 8 == 0:
                        L.g[y][x] = wall[0]
        # arch of light behind the pedestal
        L.ell(15.5, 16, 9.5, 13, wall[1], where=lambda x, y: y <= 25)
        L.ell(15.5, 17, 7.5, 11, wall[2], where=lambda x, y: y <= 25)
        L.ell(15.5, 16, 9.5, 13, wall[1], where=lambda x, y: y <= 25 and (x + y) % 2 == 0 and abs(x - 15.5) > 7)
    if kind == "ember":
        for tx in (3, 28):
            L.rect(tx, 9, tx, 12, "z")
            L.px(tx, 8, "O")
            L.px(tx, 7, "Y")
            L.px(tx - 1, 8, "o")
            L.px(tx + 1, 8, "o")
            L.px(tx, 6, "o")
    if kind == "cave":
        L.ell(15.5, 17, 8.5, 12, wall[2], where=lambda x, y: y <= 25)
        # icicles hanging from the ceiling
        for x, h in [(1, 3), (3, 5), (5, 2), (8, 4), (11, 2), (20, 3), (23, 5), (26, 2), (28, 4), (30, 2)]:
            for y in range(h):
                L.px(x, y, "w" if y < h - 1 else "c")
            L.px(x + 1, 0, "w")
            L.px(x + 1, 1, "b")
        L.rect(0, 0, 31, 0, "w")
    if kind == "moss":
        L.ell(15.5, 17, 8.5, 12, wall[2], where=lambda x, y: y <= 25)
        for x, y in [(2, 4), (6, 9), (27, 5), (29, 12), (4, 17), (25, 20), (9, 2), (22, 2)]:
            L.px(x, y, "9")
            L.px(x + 1, y, "A")
    if kind == "stars":
        rng = random.Random(7)
        for _ in range(30):
            x, y = rng.randrange(N), rng.randrange(24)
            L.px(x, y, rng.choice(["w", "b", "B", "W"]))
        for cx, cy in [(5, 5), (26, 8)]:
            L.px(cx, cy, "W")
            for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
                L.px(cx + dx, cy + dy, "b")
    if kind == "aurora":
        for x in range(N):
            yy = 7 + 3 * math.sin(x / 5.0)
            for d in range(-1, 6):
                y = int(yy + d)
                if 0 <= y < 25:
                    k = "a" if d <= 0 else ("A" if d < 3 else None)
                    if k and (d < 3 or (x + y) % 2):
                        L.g[y][x] = k
                    elif d >= 3 and (x + y) % 2 == 0:
                        L.g[y][x] = "9"
        rng = random.Random(3)
        for _ in range(14):
            L.px(rng.randrange(N), rng.randrange(20, 25), "B")
    # floor
    L.rect(0, 26, 31, 31, floor[1])
    L.rect(0, 26, 31, 26, floor[0])
    for x in range(0, N, 2):
        L.px(x, 28, floor[0] if x % 6 == 0 else floor[1])
    return L


def pedestal(top, side, dark, light, style):
    L = Layer()
    if style == "snow":
        L.ell(15.5, 26, 10, 6.5, "W", where=lambda x, y: y >= 20 and y <= 29)
        L.ell(16.5, 27, 9, 5, "w", where=lambda x, y: y >= 24 and y <= 29)
        L.rect(6, 29, 25, 29, "w")
        L.outline("K")
        for y in range(30, N):
            L.g[y] = [None] * N
        L.recolor(["K"], None, where=lambda x, y: y > 29)
        for x, y in [(10, 22), (14, 21), (19, 22)]:
            L.px(x, y, "c")
        return L
    # cap
    L.rect(7, 20, 24, 21, top)
    L.rect(7, 21, 24, 21, side)
    # column
    L.rect(10, 22, 21, 26, side)
    L.rect(10, 22, 11, 26, light)
    L.rect(19, 22, 21, 26, dark)
    # base
    L.rect(8, 27, 23, 28, top)
    L.rect(8, 28, 23, 28, side)
    L.rect(7, 29, 24, 29, dark)
    L.outline("K")
    L.recolor(["K"], None, where=lambda x, y: y > 30)
    L.rect(8, 20, 23, 20, light)
    if style == "ice":
        L.recolor([side], "b", where=lambda x, y: (x + y) % 5 == 0 and 22 <= y <= 26)
        L.px(13, 23, "W")
        L.px(13, 24, "c")
        L.px(16, 25, "c")
    if style == "stone":
        for x, y in [(14, 23), (15, 24), (15, 25), (17, 22), (12, 28)]:
            L.px(x, y, dark)
    if style == "brass":
        for x in (12, 15, 18):
            L.px(x, 24, "Z")
        for x in (10, 14, 18, 22):
            L.px(x, 28, "Z")
        L.rect(10, 22, 21, 22, "z")
    if style == "crystal":
        L.px(13, 23, "v")
        L.px(16, 24, "v")
        L.px(14, 25, "P")
        L.px(17, 22, "v")
        L.rect(8, 21, 23, 21, "p")
    if style == "obsidian":
        L.rect(12, 22, 12, 26, "C")
        L.rect(19, 22, 19, 26, "C")
        L.rect(8, 21, 23, 21, "C")
        L.rect(8, 28, 23, 28, "t")
    return L


def relic_gem():
    L = Layer()
    L.stamp([
        "....KKKKKKKK....",
        "...KWcKccKCbK...",
        "..KWccKccKCbbK..",
        ".KWcccKccKCbbBK.",
        "KKKKKKKKKKKKKKKK",
        "KWccccCCCCbbbBBK",
        ".KcccCCCCbbbBBK.",
        "..KccCCCbbbBBK..",
        "...KcCCCbbBBK...",
        "....KcCCbbBK....",
        ".....KcCbBK.....",
        "......KCBK......",
        ".......KK.......",
    ], 8, 7)
    L.recolor(["K"], "w", where=lambda x, y: y == 11 and 9 <= x <= 22)
    L.px(8, 11, "K")
    L.px(23, 11, "K")
    return L


def relic_egg():
    L = Layer()
    L.ell(15.5, 13, 5.2, 6.6, "E")
    L.ell(17.5, 15, 4, 5.6, "e", where=lambda x, y: (x - 13) + (y - 9) > 9)
    L.ell(13.5, 10, 1.6, 2.2, "W")
    for x, y in [(15, 9), (18, 12), (13, 15), (17, 17), (19, 15), (14, 12), (12, 13)]:
        L.px(x, y, "B" if (x + y) % 3 else "N")
    L.outline("K")
    # little nest
    L.ell(15.5, 19.2, 7, 1.6, "z")
    L.rect(9, 19, 22, 19, "y")
    for x in range(10, 22, 3):
        L.px(x, 18, "y")
    L.px(8, 19, "K")
    L.px(23, 19, "K")
    return L


def relic_rune():
    L = Layer()
    L.rect(11, 8, 20, 19, "G")
    L.rect(19, 8, 20, 19, "g")
    L.rect(11, 8, 12, 19, "H")
    L.recolor(["G", "H", "g"], None, where=lambda x, y: y == 8 and (x in (11, 20)))
    L.outline("K")
    L.stamp([
        "C..CC.",
        "CC.C..",
        "C..CC.",
        "......",
        ".C.C.C",
        "CCC.C.",
        ".C.C.C",
        "......",
        "CC.C..",
    ], 13, 10)
    for x, y in [(12, 10), (12, 14), (18, 17)]:
        L.px(x, y, "c")
    L.px(16, 13, "W")
    return L


def relic_compass():
    L = Layer()
    L.ell(15.5, 13.5, 6, 6, "Y")
    L.ell(16, 14, 5.6, 5.6, "y", where=lambda x, y: x + y > 31)
    L.ell(15.5, 13.5, 4.2, 4.2, "E")
    L.ell(15.5, 13.5, 4.2, 4.2, "e", where=lambda x, y: x + y > 31 and ((x - 15.5) ** 2 + (y - 13.5) ** 2) > 9)
    L.outline("K")
    L.rect(15, 6, 16, 6, "Y")
    L.rect(14, 5, 17, 5, "K")
    L.px(14, 6, "K")
    L.px(17, 6, "K")
    L.rect(15, 4, 16, 4, "K")
    # needle
    for y in range(10, 14):
        L.px(15, y, "R")
        L.px(16, y, "r")
    for y in range(14, 18):
        L.px(15, y, "H")
        L.px(16, y, "G")
    L.px(15, 9, "R")
    L.px(16, 9, "R")
    L.px(16, 13, "K")
    L.px(15, 14, "K")
    for x, y in [(12, 13), (19, 14), (15, 17), (16, 10)]:
        pass
    L.px(12, 13, "g")
    L.px(19, 14, "g")
    L.px(12, 10, "Z")
    L.px(11, 11, "Z")
    # feet so it rests on the cap
    L.rect(13, 19, 18, 19, "K")
    return L


def relic_crown():
    L = Layer()
    L.stamp([
        "..K.....KK.....K..",
        ".KcK...KccK...KcK.",
        ".KccK.KcWccK.KccK.",
        ".KcWcKccWcccKcccK.",
        ".KcWccccWccccccbK.",
        ".KcccccccccccbbbK.",
        ".KCCCCCCCCCCCCCbK.",
        ".KbRbbbbPbbbbRbBK.",
        ".KBBBBBBBBBBBBBBK.",
        "..KKKKKKKKKKKKKK..",
    ], 7, 10)
    return L


def relic_fish():
    L = Layer()
    L.ell(17.5, 14.5, 5.8, 3.7, "Y")
    L.ell(17.5, 16, 5.5, 2.6, "y", where=lambda x, y: y >= 16)
    L.poly([(7.5, 10.5), (12.8, 14.5), (7.5, 18.5), (9.3, 14.5)], "Y")
    L.poly([(7.5, 15), (12.8, 14.6), (7.5, 18.5)], "y")
    L.poly([(15, 11.2), (18.5, 8.6), (20, 11.2)], "y")
    L.outline("K")
    L.rect(14, 12, 20, 12, "Z")
    L.px(21, 13, "Z")
    L.px(21, 14, "K")
    L.px(20, 14, "W")
    for x in (15, 17):
        L.px(x, 14, "z")
        L.px(x + 1, 15, "z")
    L.px(23, 16, "z")
    # stand
    L.rect(15, 18, 18, 19, "z")
    L.rect(14, 19, 19, 19, "z")
    L.px(14, 18, "K")
    L.px(19, 18, "K")
    L.px(13, 19, "K")
    L.px(20, 19, "K")
    return L


def relic_hourglass():
    L = Layer()
    L.stamp([
        "KKKKKKKKKKKK",
        "KZYYYYYYYYyK",
        "KKKKKKKKKKKK",
        ".KwcWccccwK.",
        ".KwOOOOOOwK.",
        "..KwOOOOwK..",
        "...KwOOwK...",
        "....KwOK....",
        "....KcOK....",
        "...KcwOwK...",
        "..KcwwOwwK..",
        ".KcwwOOOwwK.",
        ".KwOOOOOOwK.",
        "KKKKKKKKKKKK",
        "KZYYYYYYYYyK",
        "KKKKKKKKKKKK",
    ], 10, 4)
    L.rect(10, 4, 10, 19, "K")
    return L


def relic_orb():
    L = Layer()
    L.ell(15.5, 12.5, 6.2, 6.2, "p")
    L.ell(15.5, 12.5, 6.2, 6.2, "3", where=lambda x, y: x + y > 31 and (x - 15.5) ** 2 + (y - 12.5) ** 2 > 16)
    for t in range(0, 60):
        a = t / 60 * 2 * math.pi
        r = 1 + t / 60 * 4.6
        x = 15.5 + r * math.cos(a * 1.6)
        y = 12.5 + r * math.sin(a * 1.6) * 0.8
        L.px(x, y, "a" if t % 20 < 12 else "C")
    L.px(15, 12, "W")
    L.px(16, 12, "c")
    L.outline("K")
    L.px(12, 8, "W")
    L.px(11, 9, "W")
    L.px(13, 8, "v")
    # claw stand
    L.stamp([
        "KYK....KYK",
        ".KYKKKKYK.",
        "KyYYYYYYyK",
        "KKKKKKKKKK",
    ], 11, 16)
    return L


def aura(kind):
    L = Layer()
    if kind == "sparkle":
        for cx, cy, big in [(6, 6, True), (25, 4, True), (27, 15, False), (4, 15, False), (22, 9, False)]:
            L.px(cx, cy, "W")
            for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
                L.px(cx + dx, cy + dy, "c")
            if big:
                for dx, dy in [(2, 0), (-2, 0), (0, 2), (0, -2)]:
                    L.px(cx + dx, cy + dy, "b")
    if kind == "halo":
        for x in range(N):
            for y in range(N):
                d = ((x - 15.5) / 5.5) ** 2 + ((y - 3) / 1.4) ** 2
                if 0.55 <= d <= 1.25:
                    L.g[y][x] = "Y" if y <= 3 else "y"
        L.px(15, 2, "Z")
        L.px(16, 2, "Z")
    if kind == "mist":
        rng = random.Random(11)
        for x in range(N):
            for y in range(17, 26):
                if abs(x - 15.5) > 8 and rng.random() < 0.35 - (25 - y) * 0.03:
                    L.g[y][x] = "w" if rng.random() < 0.5 else "c"
        for x in range(0, N):
            if abs(x - 15.5) > 8 and x % 3 != 1:
                L.px(x, 25, "w")
    if kind == "rays":
        for x0 in (3, 9, 22, 28):
            for y in range(0, 10):
                x = x0 + (y // 3) * (1 if x0 < 16 else -1)
                if (x + y) % 2 == 0:
                    L.px(x, y, "Z")
    if kind == "fireflies":
        for x, y, k in [(4, 8, "Y"), (7, 18, "a"), (26, 6, "a"), (28, 17, "Y"), (23, 2, "Y"), (3, 23, "a"), (29, 24, "Y")]:
            L.px(x, y, k)
            L.px(x + 1, y, "Z" if k == "Y" else "c")
    if kind == "frost":
        for x, y in [(2, 2), (29, 3), (1, 13), (30, 11)]:
            L.px(x, y, "W")
            for d in (1, 2):
                for dx, dy in [(d, 0), (-d, 0), (0, d), (0, -d)]:
                    L.px(x + dx, y + dy, "c" if d == 1 else "b")
            for dx, dy in [(1, 1), (-1, -1), (1, -1), (-1, 1)]:
                L.px(x + dx, y + dy, "b")
    return L


def polar_relics():
    return {
        "slug": "polar-relics",
        "name": "Polar Relics",
        "symbol": "RELIC",
        "description": "Artifacts recovered from under the Antarctic ice and kept on their pedestals: frost gems, "
        "old compasses, rune stones and stranger things. 32x32 pixels, stored fully on-chain.",
        "palette": RELICS_PALETTE,
        "categories": [
            ("Backdrop", [
                ("Vault Hall", 2400, relic_backdrop(("1", "2", "3"), ("X", "1"), "bricks")),
                ("Glacier Cave", 2200, relic_backdrop(("n", "m", "t"), ("b", "B"), "cave")),
                ("Ember Hall", 1800, relic_backdrop(("4", "5", "6"), ("6", "4"), "ember")),
                ("Moss Grotto", 1600, relic_backdrop(("7", "8", "9"), ("9", "7"), "moss")),
                ("Starfield", 1300, relic_backdrop(("1", "1", "2"), ("N", "1"), "stars")),
                ("Aurora Gallery", 700, relic_backdrop(("1", "1", "2"), ("8", "7"), "aurora")),
            ]),
            ("Pedestal", [
                ("Stone Plinth", 2600, pedestal("H", "G", "g", "H", "stone")),
                ("Ice Column", 2200, pedestal("c", "b", "B", "W", "ice")),
                ("Snow Mound", 1900, pedestal("W", "w", "b", "W", "snow")),
                ("Brass Stand", 1500, pedestal("Y", "y", "z", "Z", "brass")),
                ("Crystal Base", 1200, pedestal("v", "P", "p", "v", "crystal")),
                ("Obsidian", 600, pedestal("X", "X", "K", "g", "obsidian")),
            ]),
            ("Relic", [
                ("Frost Gem", 1800, relic_gem()),
                ("Penguin Egg", 1700, relic_egg()),
                ("Rune Stone", 1500, relic_rune()),
                ("Lost Compass", 1400, relic_compass()),
                ("Hourglass", 1300, relic_hourglass()),
                ("Golden Fish", 1000, relic_fish()),
                ("Ice Crown", 800, relic_crown()),
                ("Aurora Orb", 500, relic_orb()),
            ]),
            ("Aura", [
                ("None", 4000, Layer()),
                ("Sparkles", 1800, aura("sparkle")),
                ("Fireflies", 1400, aura("fireflies")),
                ("Frost Mist", 1200, aura("mist")),
                ("Snowflakes", 900, aura("frost")),
                ("Light Rays", 500, aura("rays")),
                ("Halo", 200, aura("halo")),
            ]),
        ],
    }


# ========================================================== Southern Skies

SKIES_PALETTE = [
    ("K", "#0a0e24"),
    ("0", "#070a1c"),
    ("1", "#0e1438"),
    ("2", "#1a1650"),
    ("3", "#2a1d6b"),
    ("4", "#4a2a7a"),
    ("5", "#8a3f8f"),
    ("6", "#e0607e"),
    ("7", "#ff9a5c"),
    ("8", "#ffd27a"),
    ("D", "#3a7cc7"),
    ("d", "#7cc0ee"),
    ("e", "#cdeaf9"),
    ("x", "#2b3347"),
    ("X", "#4b5570"),
    ("q", "#7a849e"),
    ("a", "#2bffb0"),
    ("A", "#13805f"),
    ("c", "#29c7ff"),
    ("C", "#1a6fa0"),
    ("v", "#c08bff"),
    ("V", "#6a3fc0"),
    ("R", "#ff4d6d"),
    ("r", "#8a1f3a"),
    ("W", "#f5fbff"),
    ("w", "#cfe9fb"),
    ("b", "#8fc3e6"),
    ("B", "#2d5aa8"),
    ("N", "#1c2b5e"),
    ("G", "#8a93b8"),
    ("g", "#4b5378"),
    ("L", "#2a2f45"),
    ("S", "#0b2a45"),
    ("s", "#1b5f80"),
    ("t", "#4fb0d0"),
    ("M", "#fff4c8"),
    ("m", "#e3cf8f"),
    ("Y", "#ffd24a"),
    ("H", "#d8413a"),
    ("h", "#8a1f2a"),
    ("o", "#6b4128"),
    ("O", "#ff9a3c"),
    ("u", "#a8744a"),
]


def sky(keys, stars):
    L = Layer()
    vgrad(L, 0, 31, keys)
    if stars:
        rng = random.Random(len(keys) * 7 + ord(keys[0]))
        for _ in range(26):
            x, y = rng.randrange(N), rng.randrange(18)
            L.px(x, y, rng.choice(["W", "w", "b", "B"]))
    return L


def aurora_band(L, base, amp, freq, phase, bright, mid, height):
    """A curtain: bright lower edge, a solid glow above it, then rays that fade upward."""
    for x in range(N):
        yc = int(round(base + amp * math.sin(x * freq + phase)))
        h = height + int(round(2.2 * math.sin(x * 0.7 + phase * 3)))
        L.px(x, yc, bright)
        L.px(x, yc - 1, bright)
        L.px(x, yc - 2, mid)
        L.px(x, yc - 3, mid)
        for d in range(4, h):
            if x % 2 == 0 and (d < h - 2 or (x // 2) % 2 == 0):
                L.px(x, yc - d, mid)
        L.px(x, yc + 1, mid if x % 2 else None)


def aurora(kind):
    L = Layer()
    if kind == "green":
        aurora_band(L, 11, 2.5, 0.22, 0.0, "a", "A", 8)
    if kind == "violet":
        aurora_band(L, 9, 3, 0.18, 1.5, "v", "V", 7)
    if kind == "cyan":
        aurora_band(L, 12, 2, 0.26, 2.4, "c", "C", 9)
    if kind == "twin":
        aurora_band(L, 7, 2, 0.2, 0.4, "v", "V", 5)
        aurora_band(L, 13, 2.5, 0.24, 2.0, "a", "A", 5)
    if kind == "crimson":
        aurora_band(L, 10, 3, 0.16, 0.8, "R", "r", 8)
        for x in range(N):
            yc = int(round(10 + 3 * math.sin(x * 0.16 + 0.8)))
            L.px(x, yc + 1, "a" if x % 2 == 0 else "A")
    return L


def sky_object(kind):
    L = Layer()
    if kind == "moon":
        L.ell(24.5, 6.5, 3.3, 3.3, "M")
        L.ell(25.5, 7.5, 2.5, 2.5, "m", where=lambda x, y: x + y > 33)
        L.px(23, 5, "W")
        L.px(25, 8, "m")
        L.px(24, 7, "m")
    if kind == "crescent":
        L.ell(24.5, 6.5, 3.3, 3.3, "M")
        L.ell(26.3, 5.6, 3.0, 3.0, None)
        L.px(22, 5, "W")
    if kind == "shooting":
        for i in range(7):
            L.px(27 - i, 3 + i // 2, "W" if i == 0 else ("w" if i < 3 else "b"))
        L.px(27, 2, "w")
        L.px(28, 3, "w")
    if kind == "comet":
        L.px(24, 7, "W")
        L.px(25, 7, "w")
        L.px(24, 8, "w")
        for i in range(1, 10):
            L.px(24 - i, 7 - i // 2, "c" if i < 4 else "C")
            if i < 6:
                L.px(24 - i, 8 - i // 2, "C")
    if kind == "sun":
        L.ell(24.5, 6.5, 2.2, 2.2, "Y")
        L.px(24, 6, "M")
        for x in range(N):
            for y in range(N):
                d = ((x - 24.5) ** 2 + (y - 6.5) ** 2) ** 0.5
                if 4.6 <= d <= 5.4 and (x + y) % 2 == 0:
                    L.g[y][x] = "M"
        L.px(18, 6, "W")
        L.px(30, 6, "W")
    if kind == "planets":
        L.px(5, 4, "W")
        L.px(6, 4, "M")
        L.px(9, 6, "R")
    return L


def terrain(kind):
    L = Layer()
    if kind == "peaks":
        L.poly([(-1, 26), (-1, 18), (4, 14), (8, 19), (14, 11), (20, 18), (24, 15), (33, 22), (33, 26)], "g")
        L.poly([(-1, 26), (-1, 22), (6, 18), (12, 22), (19, 17), (26, 21), (33, 18), (33, 26)], "G")
        for (px_, py_) in [(4, 14), (14, 11), (24, 15)]:
            L.poly([(px_ - 2.5, py_ + 2.6), (px_ + 0.5, py_ - 0.2), (px_ + 3.5, py_ + 2.6), (px_ + 1.5, py_ + 2), (px_, py_ + 3)], "W")
        L.rect(0, 25, 31, 31, "W")
        L.rect(0, 28, 31, 31, "w")
        for x in range(0, N, 4):
            L.px(x, 27, "w")
        for x in range(2, N, 5):
            L.px(x, 30, "b")
    if kind == "shelf":
        L.rect(0, 19, 31, 31, "S")
        L.rect(0, 19, 31, 19, "s")
        for x in range(1, N, 3):
            L.px(x, 21, "s")
            L.px(x + 1, 23, "s")
        for x in range(0, N, 5):
            L.px(x, 20, "t")
        L.poly([(-1, 31.5), (-1, 24), (33, 24), (33, 31.5)], "W")
        L.rect(0, 26, 31, 26, "w")
        L.rect(0, 27, 31, 31, "b")
        L.rect(0, 27, 31, 27, "w")
        for x in range(0, N, 3):
            L.px(x, 29, "w")
    if kind == "bay":
        L.rect(0, 18, 31, 31, "S")
        for y in range(18, 26):
            for x in range(N):
                if (x * 3 + y * 5) % 11 == 0:
                    L.g[y][x] = "s"
        L.poly([(2, 18.5), (4, 14), (8, 13), (10, 18.5)], "W")
        L.poly([(7, 18.5), (8, 13), (10, 18.5)], "w")
        L.poly([(21, 18.5), (23, 15), (27, 16), (29, 18.5)], "w")
        L.poly([(25, 18.5), (27, 16), (29, 18.5)], "b")
        L.rect(2, 19, 10, 19, "s")
        L.rect(21, 19, 29, 19, "s")
        L.ell(15.5, 28.5, 14, 4.2, "W", where=lambda x, y: y >= 25)
        L.ell(15.5, 29, 13, 3.5, "w", where=lambda x, y: y >= 28)
        L.rect(0, 31, 31, 31, "S")
        L.px(4, 29, "t")
        L.px(27, 28, "t")
    if kind == "erebus":
        L.poly([(-1, 26), (5, 20), (11, 12), (14, 10.5), (18, 10.5), (21, 12), (27, 20), (33, 26)], "L")
        L.poly([(9, 14.5), (11, 12), (14, 10.5), (18, 10.5), (21, 12), (23, 14.5), (20, 13.5), (17, 15), (15, 13.5), (12, 15)], "W")
        L.poly([(16, 26), (21, 12), (27, 20), (33, 26)], "x")
        L.poly([(21, 12), (23, 14.5), (21, 14)], "w")
        L.rect(14, 10, 17, 10, "O")
        L.px(15, 9, "R")
        for i, (sx, sy) in enumerate([(15, 8), (16, 7), (15, 6), (16, 5), (17, 4), (18, 3), (19, 2)]):
            L.px(sx, sy, "q")
            L.px(sx + 1, sy, "X" if i % 2 else "q")
            if i > 2:
                L.px(sx - 1, sy, "X")
        L.rect(0, 25, 31, 31, "W")
        L.rect(0, 28, 31, 31, "w")
        for x in range(1, N, 4):
            L.px(x, 27, "w")
    if kind == "dunes":
        for x in range(N):
            top = int(round(22 + 1.8 * math.sin(x * 0.35)))
            for y in range(top, N):
                L.g[y][x] = "w"
            L.px(x, top, "W")
            top2 = int(round(25 + 1.2 * math.sin(x * 0.5 + 2)))
            for y in range(top2, N):
                L.g[y][x] = "W"
            L.px(x, top2 + 1, "e" if False else "W")
            if x % 2 == 0:
                L.px(x, top2 + 3, "b")
        L.rect(0, 29, 31, 31, "w")
        for x in range(0, N, 3):
            L.px(x, 30, "b")
    if kind == "valley":
        L.poly([(-1, 26), (-1, 15), (6, 13), (12, 17), (18, 14), (25, 16), (33, 12), (33, 26)], "o")
        L.poly([(-1, 26), (-1, 19), (8, 18), (15, 21), (24, 19), (33, 20), (33, 26)], "u")
        for x, y in [(3, 14), (19, 15), (29, 13)]:
            L.px(x, y, "W")
            L.px(x + 1, y, "w")
        L.rect(0, 25, 31, 31, "u")
        L.rect(0, 25, 31, 25, "O")
        for y in range(26, N):
            for x in range(N):
                if (x * 7 + y * 3) % 9 == 0:
                    L.g[y][x] = "o"
    return L


def landmark(kind):
    L = Layer()
    if kind == "hut":
        L.rect(10, 20, 21, 25, "H")
        L.rect(10, 24, 21, 25, "h")
        L.poly([(9, 20.5), (12, 17), (20, 17), (23, 20.5)], "g")
        L.rect(10, 17, 21, 17, "G")
        L.rect(12, 21, 14, 22, "Y")
        L.rect(17, 21, 19, 25, "h")
        L.px(18, 23, "Y")
        L.outline("K")
        L.rect(19, 13, 20, 16, "g")
        L.px(19, 12, "K")
        L.px(20, 12, "K")
        L.px(18, 13, "K")
        L.px(21, 13, "K")
        L.px(20, 11, "q")
        L.px(21, 10, "q")
        L.px(21, 9, "X")
    if kind == "mast":
        for y in range(9, 26):
            L.px(15, y, "G")
            L.px(17, y, "g")
            if y % 3 == 0:
                L.px(16, y, "G")
            elif y % 3 == 1:
                L.px(16, y, None)
        L.rect(14, 25, 18, 25, "g")
        L.px(16, 8, "R")
        L.px(16, 7, "R")
        L.px(15, 7, "r")
        L.px(17, 7, "r")
        L.line(15, 12, 9, 25, "L")
        L.line(17, 12, 23, 25, "L")
        L.rect(13, 14, 14, 15, "W")
        L.rect(18, 17, 19, 18, "W")
    if kind == "tent":
        L.poly([(9, 25.5), (15.5, 16), (22, 25.5)], "O")
        L.poly([(15.5, 16), (22, 25.5), (17, 25.5)], "H")
        L.poly([(14, 25.5), (15.5, 21), (17, 25.5)], "h")
        L.outline("K")
        L.px(15, 15, "o")
        L.px(15, 14, "o")
        L.px(16, 14, "Y")
        L.line(9, 26, 6, 26, None)
    if kind == "penguins":
        for ox, big in [(11, True), (18, False)]:
            h = 7 if big else 6
            top = 26 - h
            L.rect(ox, top + 1, ox + 3, 25, "N")
            L.rect(ox + 1, top, ox + 2, top, "N")
            L.rect(ox + 1, top + 3, ox + 2, 24, "W")
            L.px(ox + 2, top + 1, "W")
            L.px(ox + 3, top + 2, "O")
            L.px(ox + 4, top + 2, "O")
            L.px(ox + 1, 25, "O")
            L.px(ox + 3, 25, "O")
            L.px(ox, 25, None)
        L.outline("K")
        L.px(13, 21, "K")
        L.px(20, 22, "K")
    if kind == "flag":
        L.rect(15, 11, 15, 25, "G")
        L.rect(16, 11, 22, 15, "O")
        L.rect(16, 14, 22, 15, "H")
        L.rect(18, 12, 19, 13, "W")
        L.px(22, 11, None)
        L.px(22, 15, None)
        L.outline("K")
        L.rect(13, 25, 17, 25, "w")
        L.px(15, 10, "Y")
    if kind == "igloo":
        L.ell(15.5, 25.5, 7, 6.5, "W", where=lambda x, y: y <= 25)
        L.ell(16.5, 25.5, 6, 5.5, "w", where=lambda x, y: y <= 25 and x > 17)
        for y in (21, 23):
            for x in range(9, 23):
                if L.get(x, y) is not None:
                    L.px(x, y, "b")
        for x, y in [(12, 20), (16, 22), (19, 20), (13, 24), (20, 24), (15, 19)]:
            L.px(x, y, "b")
        L.ell(15.5, 25.5, 2.2, 3, "N", where=lambda x, y: y <= 25)
        L.outline("K")
        L.recolor(["K"], None, where=lambda x, y: y > 25)
        L.px(15, 23, "Y")
    return L


def southern_skies():
    return {
        "slug": "southern-skies",
        "name": "Southern Skies",
        "symbol": "SKIES",
        "description": "Tiny Antarctic landscapes under the southern lights. Each one is a single 32x32 window "
        "onto the ice: a sky, its aurora, the land below and whoever lives there. Rendered on-chain.",
        "palette": SKIES_PALETTE,
        "categories": [
            ("Sky", [
                ("Polar Night", 2600, sky(["0", "1", "2", "3"], True)),
                ("Violet Hour", 2000, sky(["1", "3", "4", "5"], True)),
                ("Twilight", 1800, sky(["2", "4", "5", "6", "7"], True)),
                ("Ember Dusk", 1400, sky(["3", "5", "7", "8"], False)),
                ("Storm", 1200, sky(["x", "X", "q"], False)),
                ("Midnight Sun", 1000, sky(["D", "d", "e"], False)),
            ]),
            ("Aurora", [
                ("None", 2000, Layer()),
                ("Green Veil", 2600, aurora("green")),
                ("Violet Ribbon", 1800, aurora("violet")),
                ("Cyan Curtain", 1600, aurora("cyan")),
                ("Twin Veil", 1000, aurora("twin")),
                ("Crimson Arc", 400, aurora("crimson")),
            ]),
            ("Sky Object", [
                ("None", 3200, Layer()),
                ("Full Moon", 1800, sky_object("moon")),
                ("Crescent", 1600, sky_object("crescent")),
                ("Shooting Star", 1200, sky_object("shooting")),
                ("Comet", 900, sky_object("comet")),
                ("Sun Halo", 700, sky_object("sun")),
                ("Red Planet", 600, sky_object("planets")),
            ]),
            ("Land", [
                ("Snow Peaks", 2400, terrain("peaks")),
                ("Ice Shelf", 2200, terrain("shelf")),
                ("Iceberg Bay", 1900, terrain("bay")),
                ("Snow Dunes", 1700, terrain("dunes")),
                ("Mount Erebus", 1100, terrain("erebus")),
                ("Dry Valley", 700, terrain("valley")),
            ]),
            ("Outpost", [
                ("None", 2400, Layer()),
                ("Penguin Pair", 2000, landmark("penguins")),
                ("Research Hut", 1700, landmark("hut")),
                ("Expedition Tent", 1500, landmark("tent")),
                ("Igloo", 1300, landmark("igloo")),
                ("Flag", 1000, landmark("flag")),
                ("Radio Mast", 800, landmark("mast")),
            ]),
        ],
    }


# ============================================================== Krill Club

KRILL_PALETTE = [
    ("K", "#0a0e24"),
    ("1", "#0b2a45"),
    ("2", "#12506e"),
    ("3", "#2a8fae"),
    ("4", "#0c3a3a"),
    ("5", "#14605a"),
    ("6", "#2a9a8a"),
    ("7", "#070a1c"),
    ("8", "#101a3e"),
    ("9", "#1c2b5e"),
    ("i", "#2f6fbf"),
    ("j", "#6ab4ec"),
    ("W", "#f5fbff"),
    ("w", "#cfe9fb"),
    ("P", "#ff7f6a"),
    ("p", "#c9463f"),
    ("Q", "#ffc4ad"),
    ("G", "#e3eefb"),
    ("g", "#9fb5d4"),
    ("H", "#ffffff"),
    ("C", "#3ff0ff"),
    ("c", "#b8fdff"),
    ("t", "#1d8fb0"),
    ("Y", "#ffd24a"),
    ("y", "#b8891e"),
    ("Z", "#fff4c8"),
    ("V", "#b783ff"),
    ("v", "#6a3fc0"),
    ("U", "#e3cfff"),
    ("M", "#ff9ccf"),
    ("m", "#d45c9a"),
    ("R", "#ff4d6d"),
    ("O", "#ff9a3c"),
    ("a", "#2bffb0"),
    ("A", "#1d8f6a"),
    ("n", "#232842"),
    ("e", "#8a93b8"),
]

HEAD = (18.5, 15.5, 8.2, 6.9)
SEGMENTS = [(10.2, 18.8, 3.4, 4.3), (7.0, 21.4, 2.7, 3.4), (5.0, 24.2, 2.0, 2.5)]
HAT_BOTTOM = 10


def water(kind):
    L = Layer()
    if kind == "deep":
        vgrad(L, 0, 31, ["3", "2", "1", "1"])
        for x0 in (4, 13, 24):
            for y in range(0, 14):
                x = x0 + y // 3
                if (x + y) % 2 == 0:
                    L.px(x, y, "3" if y > 6 else "j")
    if kind == "teal":
        vgrad(L, 0, 31, ["6", "5", "4"])
        for x0 in (6, 20):
            for y in range(0, 12):
                if y % 2 == 0:
                    L.px(x0 + y // 4, y, "6")
    if kind == "trench":
        vgrad(L, 0, 31, ["9", "8", "7"])
        rng = random.Random(5)
        for _ in range(22):
            L.px(rng.randrange(N), rng.randrange(N), rng.choice(["e", "g", "9"]))
    if kind == "shallows":
        vgrad(L, 0, 31, ["j", "i", "2"])
        for y in (2, 5):
            for x in range(N):
                if (x + y * 3) % 7 < 3:
                    L.px(x, y, "w")
        for x in range(N):
            top = 29 + int(math.sin(x * 0.6) > 0.3)
            for y in range(top, N):
                L.px(x, y, "Z" if (x + y) % 3 else "y")
    if kind == "under_ice":
        vgrad(L, 0, 31, ["2", "1", "1"])
        for x in range(N):
            depth = 3 + int(round(1.5 * math.sin(x * 0.45) + math.sin(x * 1.3)))
            for y in range(depth):
                L.px(x, y, "W" if y < depth - 2 else ("w" if y < depth - 1 else "j"))
        for x in (6, 7, 19, 26):
            L.px(x, 5, "j")
            L.px(x, 6, "3")
    if kind == "glow":
        vgrad(L, 0, 31, ["8", "7", "7"])
        rng = random.Random(9)
        for _ in range(16):
            x, y = rng.randrange(N), rng.randrange(N)
            L.px(x, y, rng.choice(["C", "t", "a"]))
    return L


def krill_body(base, shade, light, legs, ghost=False):
    L = Layer()
    for cx, cy, rx, ry in reversed(SEGMENTS):
        L.ell(cx, cy, rx, ry, base)
    L.poly([(5.5, 24.5), (0.8, 25.6), (1.0, 29.4), (3.6, 27.8), (5.2, 30.4), (7.4, 26.4)], base)
    cx, cy, rx, ry = HEAD
    L.ell(cx, cy, rx, ry, base)
    L.poly([(24.5, 10.5), (29.5, 9.8), (26.5, 12.5)], base)  # rostrum
    # lower shading on every part
    for sx, sy, srx, sry in SEGMENTS + [HEAD]:
        L.ell(sx, sy, srx, sry, shade,
              where=lambda x, y, sy=sy, sry=sry: y > sy + sry * 0.45 and L.get(x, y) == base)
    L.recolor([base], shade, where=lambda x, y: x <= 4 and y >= 26)
    # seams between the tail segments and the head
    for sx, sy, srx, sry in SEGMENTS:
        seam = int(round(sx + srx - 0.4))
        for y in range(int(sy - sry) + 2, int(sy + sry) - 1):
            if L.get(seam, y) == base:
                L.px(seam, y, shade)
    # shine
    L.ell(16.5, 11.2, 4.2, 1.6, light, where=lambda x, y: L.get(x, y) == base)
    L.px(21, 10, light)
    L.px(12, 21 - 6, light)
    for sx, sy, srx, sry in SEGMENTS:
        L.px(sx, sy - sry + 1.5, light)
    if ghost:
        L.ell(15.5, 17.5, 2.2, 1.6, "Y", where=lambda x, y: L.get(x, y) is not None)
        L.px(9, 19, "a")
        L.px(10, 19, "a")
        L.px(7, 21, "A")
    L.outline("K")
    # little swimming legs
    for x in (8, 11, 14, 17, 20):
        y0 = 22 if x < 12 else 22
        top = next(y for y in range(31, 0, -1) if L.get(x, y) == "K")
        L.px(x, top + 1, legs)
        L.px(x - 1, top + 2, legs)
    # antennae
    L.line(20, 8, 24, 2, legs)
    L.line(22, 8, 30, 3, legs)
    L.px(24, 1, light)
    L.px(31, 2, light)
    return L


def eyes(kind):
    L = Layer()
    ex, ey = 21, 12  # top-left of the 4x4 eye
    if kind in ("big", "starry", "glow"):
        ring = "K" if kind != "glow" else "t"
        L.stamp([".oo.", "oooo", "oooo", ".oo."], ex, ey, {"o": ring})
        if kind == "big":
            L.px(ex + 1, ey + 1, "H")
            L.px(ex + 2, ey + 1, "H")
            L.px(ex + 1, ey + 2, "H")
        if kind == "starry":
            L.px(ex + 1, ey + 1, "Y")
            L.px(ex + 2, ey + 1, "Z")
            L.px(ex + 1, ey + 2, "Z")
            L.px(ex + 2, ey + 2, "y")
        if kind == "glow":
            L.rect(ex + 1, ey + 1, ex + 2, ey + 2, "C")
            L.px(ex + 1, ey + 1, "c")
    if kind == "happy":
        L.stamp([".KK.", "K..K"], ex, ey + 1)
    if kind == "sleepy":
        L.stamp(["KKKK", ".KK."], ex, ey + 2)
        L.stamp(["wwww", "..w.", ".w..", "wwww"], 26, 3)
    if kind == "shades":
        L.stamp(["KKKKKK", "KneKKK", "KKKKK.", ".KKK.."], ex - 1, ey)
        L.rect(13, ey, ex - 2, ey, "K")
    if kind == "hearts":
        L.stamp(["RR.RR", "RMRRR", "RRRRR", ".RRR.", "..R.."], ex - 1, ey)
    if kind != "shades":
        L.px(ex - 1, ey + 5, "R")
        L.px(ex, ey + 5, "M")
    L.px(ex + 4, ey + 5, "K")
    L.px(ex + 5, ey + 6, "K")
    L.px(ex + 6, ey + 5, "K")
    return L


def headwear(kind):
    L = Layer()

    def put(rows, ox):
        L.stamp(rows, ox, HAT_BOTTOM - len(rows) + 1)
        return HAT_BOTTOM - len(rows) + 1

    if kind == "beanie":
        top = put([
            "....KK....",
            "...KRRK...",
            "..KRRRRK..",
            ".KRRRRRRK.",
            "KWWWWWWWWK",
            "KwWwWwWwwK",
            ".KKKKKKKK.",
        ], 15)
        L.px(19, top - 1, "W")
        L.px(20, top - 1, "W")
        L.px(19, top - 2, "K")
        L.px(20, top - 2, "K")
    if kind == "party":
        top = put([
            "....K....",
            "...KYK...",
            "...KMK...",
            "..KMMaK..",
            "..KaMMK..",
            ".KMMaMMK.",
            ".KaMMMaK.",
            "KKKKKKKKK",
        ], 15)
        L.px(19, top - 1, "Y")
        L.px(19, top - 2, "Z")
    if kind == "captain":
        top = put([
            "..KKKKKKK...",
            ".KWWWWWWWK..",
            "KWWWWYWWWWK.",
            "KnnnnnnnnnK.",
            ".KKKKKKKnnnK",
            "........KKK.",
        ], 14)
    if kind == "crown":
        top = put([
            "K..K..K..K",
            "KYKKYKKYKK",
            "KYYYYYYYYK",
            "KYRYYCYYRK",
            "KyyyyyyyyK",
            ".KKKKKKKK.",
        ], 15)
        L.recolor(["K"], None, where=lambda x, y: y == top and x in (15, 18, 21, 24))
        for x in (15, 18, 21, 24):
            L.px(x, top, "Z")
    if kind == "flower":
        top = put([
            ".KK.KK.",
            "KMMKMMK",
            "KMMYMMK",
            ".KMMMK.",
            "KMMKMMK",
            ".KK.KK.",
        ], 17)
        L.px(19, top + 6, "A")
        L.px(20, top + 6, "a")
    if kind == "bucket":
        top = put([
            "...KKKKKK...",
            "..KOOOOOOK..",
            "..KOOOOOOK..",
            ".KKOOOOOOKK.",
            "KOOOOOOOOOOK",
            ".KKKKKKKKKK.",
        ], 14)
        L.rect(17, top + 3, 22, top + 3, "Y")
    return L


def extra(kind):
    L = Layer()
    if kind == "bubbles":
        for x, y, r in [(28, 18, 1), (29, 14, 0), (27, 10, 1), (3, 6, 1), (6, 3, 0)]:
            if r:
                L.stamp([".w.", "w.w", ".w."], x - 1, y - 1)
                L.px(x - 1, y - 1, "W")
            else:
                L.px(x, y, "w")
    if kind == "plankton":
        for x, y, k in [(3, 4, "a"), (7, 9, "A"), (28, 22, "a"), (25, 27, "A"), (2, 14, "a"), (12, 3, "A"), (29, 27, "a")]:
            L.px(x, y, k)
            L.px(x + 1, y + 1, k)
    if kind == "photophores":
        for x, y in [(8, 21), (11, 20), (14, 20), (17, 19), (20, 19), (23, 18)]:
            L.px(x, y + 1, "C")
        L.px(26, 4, "c")
    if kind == "fish":
        L.stamp([
            "..KKK..K",
            ".KjjjKKj",
            "KjKjjjjK",
            ".KjjjKKj",
            "..KKK..K",
        ], 2, 4)
        L.recolor(["j"], "i", where=lambda x, y: y == 7)
        L.px(4, 6, "W")
    if kind == "pearl":
        L.stamp([
            ".KKK.",
            "KWwwK",
            "KwwgK",
            ".KKK.",
        ], 25, 24)
        L.stamp([
            "KKKKKKK",
            "KeeeeeK",
            ".KKKKK.",
        ], 24, 28)
    return L


def krill_club():
    return {
        "slug": "krill-club",
        "name": "Krill Club",
        "symbol": "KRILL",
        "description": "The smallest members of the Southern Ocean, and the friendliest. A club of round little "
        "krill in hats, drawn on a 32x32 grid and stored on-chain trait by trait.",
        "palette": KRILL_PALETTE,
        "categories": [
            ("Water", [
                ("Deep Blue", 2600, water("deep")),
                ("Under the Ice", 2000, water("under_ice")),
                ("Kelp Teal", 1700, water("teal")),
                ("Shallows", 1500, water("shallows")),
                ("Trench", 1300, water("trench")),
                ("Glow Night", 900, water("glow")),
            ]),
            ("Body", [
                ("Classic", 3200, krill_body("P", "p", "Q", "p")),
                ("Bubblegum", 2000, krill_body("M", "m", "Q", "m")),
                ("Ghost", 1600, krill_body("G", "g", "H", "g", ghost=True)),
                ("Violet", 1400, krill_body("V", "v", "U", "v")),
                ("Glow", 1000, krill_body("C", "t", "c", "t")),
                ("Golden", 500, krill_body("Y", "y", "Z", "y")),
            ]),
            ("Eyes", [
                ("Big Eyes", 3200, eyes("big")),
                ("Happy", 2000, eyes("happy")),
                ("Sleepy", 1600, eyes("sleepy")),
                ("Starry", 1200, eyes("starry")),
                ("Shades", 900, eyes("shades")),
                ("Glowing", 700, eyes("glow")),
                ("Hearts", 400, eyes("hearts")),
            ]),
            ("Hat", [
                ("None", 3400, Layer()),
                ("Beanie", 1600, headwear("beanie")),
                ("Party Hat", 1300, headwear("party")),
                ("Bucket Hat", 1200, headwear("bucket")),
                ("Flower", 1100, headwear("flower")),
                ("Captain Cap", 900, headwear("captain")),
                ("Crown", 500, headwear("crown")),
            ]),
            ("Friend", [
                ("None", 4200, Layer()),
                ("Bubbles", 2000, extra("bubbles")),
                ("Plankton", 1500, extra("plankton")),
                ("Photophores", 1100, extra("photophores")),
                ("Fish Friend", 800, extra("fish")),
                ("Pearl", 400, extra("pearl")),
            ]),
        ],
    }


COLLECTIONS = [polar_relics, southern_skies, krill_club]


def main():
    sheets = None
    if "--sheets" in sys.argv:
        sheets = sys.argv[sys.argv.index("--sheets") + 1]
        os.makedirs(sheets, exist_ok=True)
    os.makedirs(os.path.join(HERE, "previews"), exist_ok=True)
    failed = False
    for make in COLLECTIONS:
        col = make()
        data = encode(col)
        errs = verify(data)
        slug = col["slug"]
        with open(os.path.join(HERE, slug + ".json"), "w") as f:
            json.dump(data, f, indent=1)
            f.write("\n")
        grid(data, os.path.join(HERE, "previews", slug + ".png"))
        if sheets:
            trait_sheet(data, os.path.join(sheets, slug + "-traits.png"))
        n_traits = sum(len(c["traits"]) for c in data["categories"])
        print("%-16s %d colours, %d layers, %d traits" % (data["name"], len(data["palette"]), len(data["categories"]), n_traits))
        for e in errs:
            print("  FAIL", e)
        failed = failed or bool(errs)
    if failed:
        sys.exit(1)
    print("OK: every RLE covers 1024 pixels with runs of 1..255")


if __name__ == "__main__":
    main()
