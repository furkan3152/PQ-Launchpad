"""Direction B, "Q Monogram": a chunky pixel Q that is the Qwaddle mark.

The Q ring is a vault porthole made of ice; Qelvin looks out through the
counter (face, purple scarf, Bloch-sphere amulet) and the ice-crystal crest
sits on top of the ring. The Q tail is a short hash chain: three linked
blocks stepping down to the right, the last one lit cyan.

Run:  python3 brand/proposals/monogram/make_monogram.py
"""
import os
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "src"))
import qpix as q  # noqa: E402

P = q.PAL
OUT = HERE

# ---------------------------------------------------------------- mark geometry
R_OUT = 15.3      # ring outer "radius" (superellipse)
R_IN = 10.8       # counter radius
EXP = 2.5         # superellipse exponent: rounder than a square, chunkier than a circle
RING = 30         # ring box is RING x RING cells


def _se(x, y, cx, cy, r, n=EXP):
    return (abs(x - cx) / r) ** n + (abs(y - cy) / r) ** n <= 1.0


# Qelvin's face inside the counter (20 x 20, mirrored from a 10-column half).
_FACE_HALF = [
    "NNNNNNNNNN",  # 0
    "NNNNNNNNNN",  # 1
    "NNBBNNNNNN",  # 2
    "NBNNNNNNNN",  # 3
    "NNNNWWWNNN",  # 4
    "NNNWWWWWNN",  # 5
    "NNWWcKWWWN",  # 6
    "NNWWKKWWWN",  # 7
    "NNWWKKWWWW",  # 8
    "NPWWWWWWWO",  # 9
    "NNbWWWWWOO",  # 10
    "NNNWWWWWWo",  # 11
    "NNPPPPPPPP",  # 12 scarf
    "NNPpPPPPPP",  # 13
    "NNNpppppKK",  # 14 scarf shadow + amulet top
    "NNWWWWWKPC",  # 15 Bloch-sphere amulet
    "NWWWWWWKCc",  # 16
    "NWWWWWWKCC",  # 17
    "NWWWWWWWKK",  # 18
    "NWWWWWWWWW",  # 19
]


def _face():
    rows = []
    for half in _FACE_HALF:
        rows.append(half + half[::-1])
    return rows


# Ice-crystal crest from Qelvin, slightly widened for the monogram.
_CREST = [
    ".....K.....",
    ".K..KCK..K.",
    "KcK.KWK.KcK",
    "KCKKKCKKKCK",
    ".KCCCCCCCK.",
]


def mark_layers():
    """Return dict (x, y) -> palette key for the mark in a local grid, plus size."""
    cells = {}
    ox, oy = 1, 5                     # ring origin (room for crest + outline)
    cx, cy = ox + (RING - 1) / 2, oy + (RING - 1) / 2

    # 1. ring body with a vertical ice ramp (same ramp family as the wordmark)
    ramp = ["W", "W", "W", "W", "c", "c", "c", "w", "w", "w", "w",
            "w", "b", "b", "b", "b", "b", "b", "b", "B", "B", "B"]
    face = _face()
    for y in range(oy - 1, oy + RING + 1):
        for x in range(ox - 1, ox + RING + 1):
            if not _se(x, y, cx, cy, R_OUT):
                continue
            if _se(x, y, cx, cy, R_IN):
                fx, fy = int(x - (cx - 9.5)), int(y - (cy - 9.5))
                if 0 <= fx < 20 and 0 <= fy < 20:
                    cells[(x, y)] = face[fy][fx]
                else:
                    cells[(x, y)] = "N"
            else:
                t = (y - oy) / (RING - 1)
                cells[(x, y)] = ramp[min(len(ramp) - 1, max(0, int(t * len(ramp))))]

    # 2. inner rim: dark ring around the counter so the porthole reads deep
    inner = [(x, y) for (x, y) in cells if _se(x, y, cx, cy, R_IN)]
    inner_set = set(inner)
    for (x, y) in inner:
        if any((x + dx, y + dy) not in inner_set for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            cells[(x, y)] = "K"
    # specular glint on the ring (top-left) and a cool rim at bottom-right
    for (x, y) in [(ox + 6, oy + 3), (ox + 5, oy + 4), (ox + 4, oy + 5), (ox + 7, oy + 2), (ox + 3, oy + 7)]:
        if (x, y) in cells:
            cells[(x, y)] = "W"
    # 3. tail: hash chain of three linked blocks crossing the ring at
    #    bottom-right and stepping out, like the stroke of a Q
    TS, T0 = 4, 8                      # block size, start offset from centre
    blocks = []
    for i, (fill, hi) in enumerate((("c", "W"), ("C", "W"), ("C", "W"))):
        o = T0 + i * TS
        blocks.append((int(cx + o) - 1, int(cy + o) - 1, TS, fill, hi))
    for (bx, by, s_, fill, hi) in blocks:
        for y in range(by - 1, by + s_ + 1):           # dark frame per block
            for x in range(bx - 1, bx + s_ + 1):
                cells[(x, y)] = "K"
    for (bx, by, s_, fill, hi) in blocks:
        for y in range(by, by + s_):
            for x in range(bx, bx + s_):
                cells[(x, y)] = fill
        cells[(bx, by)] = hi
        cells[(bx + 1, by)] = hi
        cells[(bx, by + 1)] = hi
        cells[(bx + s_ - 1, by + s_ - 1)] = "B" if fill != "C" else "c"
    # 4. crest on top of the ring
    crest_x = int(cx) - 5
    for dy, row in enumerate(_CREST):
        for dx, v in enumerate(row):
            if v != ".":
                cells[(crest_x + dx, oy - 4 + dy)] = v
    return cells


def render_mark(outline=True, shadow=True):
    cells = mark_layers()
    xs = [x for x, _ in cells]
    ys = [y for _, y in cells]
    minx, miny = min(xs) - 1, min(ys) - 1
    W = max(xs) - minx + 3
    H = max(ys) - miny + 3
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = im.load()
    occ = {(x - minx, y - miny) for (x, y) in cells}
    ring = set()
    if outline:
        for (x, y) in occ:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                k = (x + dx, y + dy)
                if k not in occ and 0 <= k[0] < W and 0 <= k[1] < H:
                    ring.add(k)
                    px[k] = P["K"] + (255,)
    if shadow:   # a 1px purple ledge under the outline's lower edges
        solid = occ | ring
        for (x, y) in solid:
            k = (x, y + 1)
            if k not in solid and k[1] < H:
                px[k] = P["p"] + (255,)
    for (x, y), v in cells.items():
        px[x - minx, y - miny] = P[v] + (255,)
    return im


# ---------------------------------------------------------------- backgrounds
def night(W, H, seed=5, stars=40, avoid=()):
    import random
    im = q.sky(W, H, H)
    r = random.Random(seed)
    px = im.load()
    for _ in range(stars):
        x, y = r.randrange(W), r.randrange(H)
        if any(a <= x <= c_ and b <= y <= d for (a, b, c_, d) in avoid):
            continue
        px[x, y] = P["W"] if r.random() < 0.3 else P["b"]
    return im.convert("RGBA")


def glow_disc(im, cx, cy, r0, r1, col="s3", col2="p"):
    """Dithered halo: solid col inside r0, fading Bayer dither to r1."""
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
            if d < r0:
                px[x, y] = P[col] + (255,)
            elif d < r1:
                t = 1 - (d - r0) / (r1 - r0)
                if q.B4[y % 4][x % 4] < t * 16:
                    px[x, y] = P[col] + (255,)


# ---------------------------------------------------------------- avatar
def make_avatar(mark):
    N = 50                       # native; x8 -> 400
    av = night(N, N, seed=11, stars=0)
    px = av.load()
    # diagonal two-tone ground: deep sky top-left, violet bottom-right
    for y in range(N):
        for x in range(N):
            t = (x + y) / (2 * N - 2)
            px[x, y] = P["s1"] + (255,)
            if q.B4[y % 4][x % 4] < t * 14:
                px[x, y] = P["s2"] + (255,)
    glow_disc(av, 23, 24, 15, 21, "s3")
    for (sx, sy, cc) in ((9, 10, "c"), (40, 8, "W"), (7, 33, "b"), (43, 20, "b"), (14, 43, "c")):
        px[sx, sy] = P[cc] + (255,)
    # thin stepped purple rim just inside X's circular crop
    for y in range(N):
        for x in range(N):
            d = ((x - 24.5) ** 2 + (y - 24.5) ** 2) ** 0.5
            if 22.6 <= d < 23.7:
                px[x, y] = P["p"] + (255,)
    mx = (N - mark.width) // 2 - 1
    my = (N - mark.height) // 2 - 1
    av.alpha_composite(mark, (mx, my))
    return av


# ---------------------------------------------------------------- banner
def merkle_constellation(im, x0, y0, w, levels=3, col="g", node="b", root="C"):
    """A small binary Merkle tree drawn like a star constellation."""
    px = im.load()
    rows = []
    for lv in range(levels + 1):
        n = 2 ** lv
        y = y0 + lv * 7
        xs = [x0 + int((i + 0.5) * w / n) for i in range(n)]
        rows.append((y, xs))
    for lv in range(levels):
        y, xs = rows[lv]
        y2, xs2 = rows[lv + 1]
        for i, x in enumerate(xs):
            for ch in (xs2[2 * i], xs2[2 * i + 1]):
                # stepped line: down 2, across, down to child
                for yy in range(y + 1, y + 3):
                    px[x, yy] = P[col]
                a, b = sorted((x, ch))
                for xx in range(a, b + 1):
                    px[xx, y + 3] = P[col]
                for yy in range(y + 3, y2):
                    px[ch, yy] = P[col]
    for lv, (y, xs) in enumerate(rows):
        for x in xs:
            c = root if lv == 0 else node
            px[x, y] = P[c]
            if lv == 0:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    px[x + dx, y + dy] = P["c"]


def hash_chain(im, x0, x1, y, lit_from, s=6, gap=3):
    """Row of linked hash blocks. Blocks left of lit_from are spent (dim)."""
    d = ImageDraw.Draw(im)
    x = x0
    i = 0
    while x + s <= x1:
        spent = x + s <= lit_from
        if spent:
            edge, fill, hi = P["g"], P["s2"], P["g"]
        else:
            edge, fill, hi = P["K"], P["B"], P["b"]
        d.rectangle([x, y, x + s - 1, y + s - 1], fill=fill + (255,), outline=edge + (255,))
        d.point([(x + 1, y + 1), (x + 2, y + 1), (x + 1, y + 2)], fill=hi + (255,))
        if x + s + gap <= x1:
            link = P["g"] if spent else P["C"]
            d.line([x + s, y + s // 2 - 1, x + s + gap - 1, y + s // 2 - 1], fill=link + (255,))
            d.line([x + s, y + s // 2, x + s + gap - 1, y + s // 2], fill=(P["s1"] if spent else P["p"]) + (255,))
        last = (x, y)
        x += s + gap
        i += 1
    lx, ly = last
    d.rectangle([lx, ly, lx + s - 1, ly + s - 1], fill=P["C"] + (255,), outline=P["K"] + (255,))
    d.point([(lx + 1, ly + 1), (lx + 2, ly + 1), (lx + 1, ly + 2)], fill=P["W"] + (255,))
    return x


def pill(im, x, y, text, bg="p", fg="W", edge="K"):
    """UI-style tag: purple box with stepped (cut) corners, like the app's .beta."""
    w = q.text_width(text) + 6
    h = 11
    d = ImageDraw.Draw(im)
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=P[bg] + (255,))
    d.rectangle([x - 1, y + 1, x + w, y + h - 2], fill=P[bg] + (255,))
    # outline (stepped)
    for X in range(x, x + w):
        im.putpixel((X, y - 1), P[edge] + (255,))
        im.putpixel((X, y + h), P[edge] + (255,))
    for Y in range(y + 1, y + h - 1):
        im.putpixel((x - 2, Y), P[edge] + (255,))
        im.putpixel((x + w + 1, Y), P[edge] + (255,))
    for (X, Y) in [(x - 1, y), (x + w, y), (x - 1, y + h - 1), (x + w, y + h - 1)]:
        im.putpixel((X, Y), P[edge] + (255,))
    # inset highlight on top edge, darker bottom edge
    for X in range(x, x + w):
        im.putpixel((X, y), P["P"] + (255,))
    q.draw_text(im, x + 3, y + 2, text, P[fg])
    return x + w + 2


def make_banner(mark):
    W, H = 300, 100              # native; x5 -> 1500x500
    bn = night(W, H, seed=21, stars=70, avoid=[(14, 10, 215, 70)])
    big = q.up(mark, 2)
    mx, my = 222, 8
    glow_disc(bn, mx + 32, my + 44, 30, 46, "s3")
    # hash chain along the lower safe band: spent one-time keys (dim) on the
    # left, live blocks on the right feeding into the Q
    hash_chain(bn, 76, mx + 14, 79, lit_from=150)
    bn.alpha_composite(big, (mx, my))
    wm = q.up(q.wordmark(), 2)
    bn.alpha_composite(wm, (20, 14))
    pill(bn, 166, 24, "BETA")
    q.draw_text(bn, 24, 48, "POST-QUANTUM NFT LAUNCHPAD", P["c"], shadow=P["K"])
    q.draw_text(bn, 24, 58, "NIST SP 800-208 LMS VAULT", P["w"], shadow=P["K"])
    return bn


def safezone_preview(banner_big):
    im = banner_big.convert("RGBA").copy()
    ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.rectangle([0, 0, im.width, 59], fill=(255, 77, 109, 60))
    d.rectangle([0, 441, im.width, im.height], fill=(255, 77, 109, 60))
    d.line([0, 60, im.width, 60], fill=(255, 77, 109, 255), width=2)
    d.line([0, 440, im.width, 440], fill=(255, 77, 109, 255), width=2)
    d.ellipse([20, 330, 330, 640], fill=(255, 210, 74, 70), outline=(255, 210, 74, 255), width=3)
    im.alpha_composite(ov)
    return im.convert("RGB")


def save(im, name):
    path = os.path.join(OUT, name)
    im.save(path, optimize=True)   # no text chunks are written
    return path


def main():
    mark = render_mark()
    save(mark, "logo-mark-native.png")
    k = 512 // max(mark.size)
    m512 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    big = q.up(mark, k)
    m512.alpha_composite(big, ((512 - big.width) // 2, (512 - big.height) // 2))
    save(m512, "logo-mark-512.png")

    av = q.up(make_avatar(mark), 8).convert("RGB")
    save(av, "x-avatar-400.png")
    # circle-cropped previews, as X shows them
    mask = Image.new("L", (400, 400), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, 399, 399], fill=255)
    circ = Image.new("RGB", (400, 400), (255, 255, 255))
    circ.paste(av, (0, 0), mask)
    save(circ.resize((48, 48), Image.LANCZOS), "avatar-48.png")
    save(circ.resize((32, 32), Image.LANCZOS), "avatar-32.png")

    bn = q.up(make_banner(mark), 5).convert("RGB")
    save(bn, "x-banner-1500x500.png")
    save(safezone_preview(bn), "banner-safezone-preview.png")
    print("mark", mark.size, "scale512", k)


if __name__ == "__main__":
    main()
