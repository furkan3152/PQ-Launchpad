"""Direction A "Vault Crest": Qelvin guarding a hexagonal ice-vault badge.

Builds the logo mark, X avatar and X banner into brand/proposals/emblem/.
Run:  python3 brand/proposals/emblem/make_emblem.py
"""
import math
import os
import random
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "src"))
import qpix as q  # noqa: E402

P = q.PAL


def rgba(key):
    return P[key] + (255,)


def save(im, name):
    """Save without any text chunks / metadata."""
    path = os.path.join(HERE, name)
    clean = Image.new(im.mode, im.size)
    clean.frombytes(im.tobytes())
    clean.save(path, optimize=True)
    return path


# ---------------------------------------------------------------- hexagon geometry
# Flat-top hexagon on an even grid with clean 1:2 pixel stairs on the slanted sides.
HEX_H = 19      # rows above / below the centre line
HEX_R = 21      # half-width on the centre rows


def hex_level(dx, dy, R=HEX_R, H=HEX_H):
    """Depth (in pixels) of cell (dx, dy) inside the hexagon; <0 = outside.

    Offsets are measured from a centre that lies between cells, so cells run
    -R..R-1 and -H..H-1 and the shape is exactly symmetric.
    """
    ax = dx if dx >= 0 else -dx - 1
    ay = dy if dy >= 0 else -dy - 1
    vert = H - 1 - ay
    hw = R - 1 - ay // 2
    side = hw - ax
    return min(vert, side)


# ---------------------------------------------------------------- Qelvin bust (28 wide, left half mirrored)
_BUST = [
    "..........KKKK",  # 0 top of head
    ".......KKKNNNN",
    ".....KKNNNNNNN",
    "....KNNBBNNNNN",
    "...KNBBNNNNNNN",
    "...KNBNNNNNNNN",
    "..KNNNNNWWWNNN",  # 6 face lobes
    "..KNNNNWWWWWNN",
    "..KNNNWWWWWWWN",
    ".KNNNWWWWWWWWN",
    ".KNNWWWcKKWWWW",  # 10 eyes
    ".KNNWWWKKKWWWW",
    ".KNNWWWKKKWWWO",  # 12 beak
    ".KNNWWWWWWWWOO",
    ".KNNWPWWWWWWOo",
    ".KNNbWWWWWWWWW",
    "..KNNWWWWWWWWW",
    "..KPPPPPPPPPPP",  # 17 scarf
    ".KPPpPPPPPPPPP",
    ".KpppppppppPPP",
    "..KNNWWWWWWWWW",  # 20 body
    "..KNNWWWWWWWWW",
    "..KNNwWWWWWWWW",
    "..KNNwWWWWWWWW",
    "...KNwwWWWWWWW",
    "...KNNwwWWWWWW",
    "....KNNwwwwwww",
    ".....KKKKKKKKK",
    "......KOOOOK..",  # 28 feet
    "......KKKKKK..",
]

_CREST_HALF = [
    "...........K",
    "..........KW",
    "..........Kc",
    "....KK....KC",
    "...KWcK..KcC",
    "...KcCK..KCC",
    "....KCCKKCCC",
]
_CREST = [r + r[::-1] for r in _CREST_HALF]


def bust_grid(eyes="open"):
    g = [list(r + r[::-1]) for r in _BUST]
    crest = [list(r) for r in _CREST]
    if eyes == "happy":
        for x in (7, 8, 9, 18, 19, 20):
            for y in (10, 11, 12):
                g[y][x] = "W"
        for (x, y) in ((7, 11), (8, 10), (9, 11), (18, 11), (19, 10), (20, 11)):
            g[y][x] = "K"
    return crest + g, len(crest)


def amulet_grid():
    return [
        "..KKKK..",
        ".KPCCPK.",
        "KCCcCCCK",
        "KCCCcCCK",
        "KCCCCcCK",
        ".KPCCPK.",
        "..KKKK..",
    ]


# ---------------------------------------------------------------- the mark
MARK_W, MARK_H = 48, 48


def mark(eyes="open"):
    W, H = MARK_W, MARK_H
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = im.load()
    cx, cy = W // 2, H // 2 + 2          # hexagon centre (between cells)
    inside = {}
    for y in range(H):
        for x in range(W):
            dx, dy = x - cx, y - cy
            lv = hex_level(dx, dy)
            if lv < 0:
                continue
            inside[(x, y)] = lv
            lit = dy < -2 or (dx < -6 and dy < 4)
            if lv == 0:
                col = "K"
            elif lv == 1:
                col = "c" if lit else "b"
            elif lv == 2:
                col = "b" if lit else "B"
            elif lv == 3:
                col = "B" if lit else "N"
            elif lv == 4:
                col = "K"
            else:
                # ice-vault interior: frosted, darker toward the floor
                t = (dy + HEX_H) / (2 * HEX_H)
                bands = ["w", "b", "B"]
                f = min(0.999, max(0.0, (t - 0.2) / 0.7)) * 2
                i = int(f)
                col = bands[i + 1] if q.B4[y % 4][x % 4] < (f - i) * 16 else bands[i]
            px[x, y] = rgba(col)
    # vault bolts on the rim corners
    R, Hh = HEX_R, HEX_H
    for bx, by in ((-12, -Hh + 2), (11, -Hh + 2), (-12, Hh - 3), (11, Hh - 3),
                   (-R + 2, -1), (R - 3, -1), (-R + 2, 0), (R - 3, 0)):
        px[cx + bx, cy + by] = rgba("W")
    # Qelvin bust; the head and crest break out through the top of the frame
    g, ch = bust_grid(eyes)
    ox, oy = cx - 14, cy - Hh + 2 - ch
    for gy, row in enumerate(g):
        for gx, v in enumerate(row):
            if v == ".":
                continue
            X, Y = ox + gx, oy + gy
            px[X, Y] = rgba(v)
    # amulet = the vault lock on the bottom rim
    a = amulet_grid()
    ax, ay = cx - 4, oy + ch + 19
    for gy, row in enumerate(a):
        for gx, v in enumerate(row):
            if v != ".":
                px[ax + gx, ay + gy] = rgba(v)
    return im


def trim(im, pad=1):
    bb = im.getbbox()
    out = Image.new("RGBA", (bb[2] - bb[0] + 2 * pad, bb[3] - bb[1] + 2 * pad), (0, 0, 0, 0))
    out.alpha_composite(im.crop(bb), (pad, pad))
    return out


# ---------------------------------------------------------------- avatar
def avatar():
    N = 50
    im = Image.new("RGBA", (N, N), rgba("s0"))
    px = im.load()
    c = N / 2
    for y in range(N):
        for x in range(N):
            r = math.hypot(x + 0.5 - c, y + 0.5 - c)
            t = r / (N / 2)
            # radial glow: s3 at centre fading to s0 at the rim, ordered dither
            bands = ["s3", "s2", "s1", "s0"]
            f = min(0.999, max(0.0, (t - 0.25) / 0.75)) * (len(bands) - 1)
            i = int(f)
            frac = f - i
            k = bands[min(3, i + 1)] if q.B4[y % 4][x % 4] < frac * 16 else bands[i]
            px[x, y] = rgba(k)
    for sx, sy, col in ((9, 10, "c"), (40, 8, "W"), (6, 30, "b"), (43, 33, "c"), (37, 43, "b"), (12, 42, "W")):
        px[sx, sy] = rgba(col)
    m = trim(mark(), 0)
    im.alpha_composite(m, ((N - m.width) // 2, (N - m.height) // 2))
    return im


# ---------------------------------------------------------------- banner
BW, BH, BK = 375, 125, 4          # native banner grid, x4 -> 1500x500


def honeycomb(im, x0, y0, x1, y1, col_fn):
    """Faint hash-lattice honeycomb (flat-top hexes, 1:2 stairs)."""
    lay = Image.new("L", im.size, 0)
    d = ImageDraw.Draw(lay)
    a, s, h = 6, 2, 8
    cw = a + s
    for i in range(-2, (x1 - x0) // cw + 3):
        for j in range(-2, (y1 - y0) // h + 3):
            X = x0 + i * cw
            Y = y0 + j * h + (h // 2 if i % 2 else 0)
            pts = [(X + s, Y), (X + s + a, Y), (X + 2 * s + a, Y + h // 2),
                   (X + s + a, Y + h), (X + s, Y + h), (X, Y + h // 2), (X + s, Y)]
            d.line(pts, fill=255)
    lp = lay.load()
    px = im.load()
    for y in range(max(0, y0), min(im.height, y1)):
        for x in range(max(0, x0), min(im.width, x1)):
            if lp[x, y]:
                c = col_fn(x, y)
                if c:
                    px[x, y] = P[c]
    return lay


def chip(im, x, y, text, fill, shade, ink, rim="K"):
    """App-style pixel button: dark outline, inset shade on the bottom/right."""
    tw = q.text_width(text)
    w, h = tw + 10, 13
    px = im.load()
    for yy in range(h):
        for xx in range(w):
            edge = xx in (0, w - 1) or yy in (0, h - 1)
            corner = (xx in (0, w - 1)) and (yy in (0, h - 1))
            if corner:
                continue
            if edge:
                col = rim
            elif xx >= w - 2 or yy >= h - 2:
                col = shade
            else:
                col = fill
            px[x + xx, y + yy] = P[col]
    q.draw_text(im, x + 5, y + 3, text, P[ink])
    return x + w


def banner():
    W, H = BW, BH
    im = q.sky(W, H, H)
    px = im.load()
    ecx, ecy = 134, 62                 # emblem centre
    # hash lattice, brightening toward the emblem, fading out to the left
    def lattice_col(x, y):
        r = math.hypot(x - ecx, (y - ecy) * 1.15)
        if 184 <= x <= 370 and 14 <= y <= 100:      # keep the copy block calm
            return "s2" if (x + y) % 2 == 0 and r < 150 else None
        fade = max(0.0, min(1.0, 1.0 - (r - 40) / 120.0))
        if q.B4[y % 4][x % 4] >= fade * 16:
            return None
        return "p" if r < 58 else "s3"
    lay = honeycomb(im, -4, -3, W + 8, H + 8, lattice_col)
    # lit hash nodes on a few lattice vertices
    rnd = random.Random(11)
    lp = lay.load()
    nodes = 0
    while nodes < 14:
        x, y = rnd.randrange(30, 250), rnd.randrange(6, H - 6)
        if lp[x, y] and lp[x + 1, y] and not lp[x, y - 1]:
            px[x, y] = P["C" if nodes % 3 else "a1"]
            nodes += 1
    q.stars(im, 5, 70, 7, 40, H)
    for tx, ty, big in ((34, 30, 1), (62, 58, 0), (20, 66, 0), (356, 108, 0), (176, 106, 1), (242, 10, 0)):
        px[tx, ty] = P["W"]
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            px[tx + dx, ty + dy] = P["c"]
        if big:
            for dx, dy in ((2, 0), (-2, 0), (0, 2), (0, -2)):
                px[tx + dx, ty + dy] = P["b"]
    # glow rings behind the emblem (dithered)
    for y in range(H):
        for x in range(W):
            r = math.hypot(x + 0.5 - ecx, y + 0.5 - ecy)
            if r < 44:
                t = r / 44
                if q.B4[y % 4][x % 4] < (1 - t) * 14:
                    px[x, y] = P["s3"] if t > 0.6 else P["p"] if t > 0.35 else P["p"]
            if 48.5 <= r < 49.5 and (x + y) % 3:
                px[x, y] = P["s3"]
            if 53.5 <= r < 54.5 and (x * 7 + y) % 5 == 0:
                px[x, y] = P["B"]
    # emblem at 2x of the native grid
    m = trim(mark(), 0)
    m2 = q.up(m, 2)
    im = im.convert("RGBA")
    im.alpha_composite(m2, (ecx - m2.width // 2, ecy - m2.height // 2))
    # wordmark + copy block
    bx = 190
    wm = q.up(q.wordmark(), 2)
    im.alpha_composite(wm, (bx - 4, 18))
    q.draw_text(im, bx, 58, "NFT LAUNCHPAD + MARKETPLACE", P["W"], shadow=P["K"])
    q.draw_text(im, bx, 70, "POST-QUANTUM VAULT", P["C"], shadow=P["K"])
    x = chip(im, bx - 1, 84, "SP 800-208 LMS", "C", "a2", "K")
    chip(im, x + 4, 84, "TESTNET BETA", "P", "p", "W")
    return im.convert("RGB")


def safezone_preview(b):
    pv = b.copy()
    over = Image.new("RGBA", pv.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(over)
    d.rectangle((0, 0, pv.width, 59), fill=(255, 77, 109, 70))
    d.rectangle((0, 441, pv.width, pv.height), fill=(255, 77, 109, 70))
    d.line((0, 60, pv.width, 60), fill=(255, 77, 109, 255), width=3)
    d.line((0, 440, pv.width, 440), fill=(255, 77, 109, 255), width=3)
    d.ellipse((20, 330, 330, 640), fill=(255, 77, 109, 90), outline=(255, 255, 255, 255), width=4)
    d.rectangle((20, 330, 330, 500), outline=(255, 210, 74, 255), width=2)
    pv = Image.alpha_composite(pv.convert("RGBA"), over)
    return pv.convert("RGB")


def circle_preview(im, size, method):
    small = im.convert("RGB").resize((size, size), method)
    k = 4
    big = small.resize((size * k, size * k), Image.NEAREST)
    mask = Image.new("L", big.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big.width - 1, big.height - 1), fill=255)
    out = Image.new("RGB", big.size, (255, 255, 255))
    out.paste(big, (0, 0), mask)
    return small, out


def main():
    m = mark()
    native = trim(m)
    save(native, "logo-mark-native.png")
    canvas = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    canvas.alpha_composite(native, ((64 - native.width) // 2, (64 - native.height) // 2))
    save(q.up(canvas, 8), "logo-mark-512.png")

    av = avatar()
    av400 = q.up(av, 8).convert("RGB")
    save(av400, "x-avatar-400.png")
    s48 = av400.resize((48, 48), Image.LANCZOS)
    s32 = av400.resize((32, 32), Image.LANCZOS)
    save(s48, "avatar-48.png")
    save(s32, "avatar-32.png")

    b = banner()
    b1500 = q.up(b, BK)
    save(b1500, "x-banner-1500x500.png")
    save(safezone_preview(b1500), "banner-safezone-preview.png")


if __name__ == "__main__":
    main()
