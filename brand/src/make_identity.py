"""Builds the Qwaddle "Vault Crest" identity in brand/logo/.

The mark is a flat-top hexagonal ice vault. Qelvin stands in the vault window,
his ice-crystal crest breaking through the top of the frame, and a steel lock
dial with a glowing keyhole sits on the bottom rim.

Outputs (all pixel art, integer nearest-neighbour scaling only):
  qwaddle-mark-native.png, qwaddle-mark-{64,128,256,512,1024}.png  (transparent)
  qwaddle-lockup-horizontal-4x.png                                  (transparent)
  favicon-16.png, favicon-32.png
  x-avatar-400.png       (X profile photo, made for the circular crop)
  x-banner-1500x500.png  (X header)
"""
import math
import os
import random

from PIL import Image, ImageDraw

import qpix as q

OUT = os.path.join(q.BRAND, "proposals", "vault-crest")
P = q.PAL


def rgba(key):
    return P[key] + (255,)


def save(im, name):
    """Write a PNG from raw pixels only (no text chunks)."""
    os.makedirs(OUT, exist_ok=True)
    clean = Image.new(im.mode, im.size)
    clean.frombytes(im.tobytes())
    path = os.path.join(OUT, name)
    clean.save(path, optimize=True)
    return path


def stamp(im, grid, x0, y0):
    px = im.load()
    for gy, row in enumerate(grid):
        for gx, v in enumerate(row):
            if v != ".":
                px[x0 + gx, y0 + gy] = rgba(v) if im.mode == "RGBA" else P[v]


# ---------------------------------------------------------------- hexagon geometry
# Flat-top hexagon on an even grid with clean 1:2 stairs on the slanted sides.
HEX_H = 19      # rows above / below the centre line
HEX_R = 21      # half-width on the centre rows


def hex_level(dx, dy, R=HEX_R, H=HEX_H):
    """Depth (in pixels) of cell (dx, dy) inside the hexagon; <0 = outside.

    The centre lies between cells, so cells run -R..R-1 and -H..H-1 and the
    shape is exactly symmetric.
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
    ".KNNNWWWWWWWWW",
    "..KNNPPPPPPPPP",  # 16 scarf (stops inside the body outline)
    "..KNPPPPPPPPPP",
    "..KNpPPPPPPPPP",
    "..KNNppppppppp",  # 19 darker underside
    "..KNNWWwpppppp",  # 20 the scarf dips at the front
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

# knot + short tail stub on the viewer's right (drawn after mirroring)
_KNOT = {
    (22, 16): "K", (23, 16): "K",
    (21, 17): "P", (22, 17): "P", (23, 17): "K",
    (21, 18): "P", (22, 18): "p", (23, 18): "P", (24, 18): "K",
    (21, 19): "p", (22, 19): "P", (23, 19): "P", (24, 19): "K",
    (22, 20): "p", (23, 20): "P", (24, 20): "K",
    (22, 21): "K", (23, 21): "p", (24, 21): "K",
    (23, 22): "K",
}

_AMULET = [
    "..KKKK..",
    ".KPCCPK.",
    "KCCcCCCK",
    "KCCCcCCK",
    "KCCCCcCK",
    ".KPCCPK.",
    "..KKKK..",
]

# steel lock dial with a glowing keyhole, set into the bottom rim
_DIAL = [
    "..KKKKKK..",
    ".KWWWWWGK.",
    "KWWWKKWWGK",
    "KWWKCCKWGK",
    "KWWKCCKGGK",
    "KWGKCCKGgK",
    "KWGGKKGGgK",
    ".KGGGGggK.",
    "..KKKKKK..",
]


def bust_grid(eyes="open"):
    g = [list(r + r[::-1]) for r in _BUST]
    for (x, y), v in _KNOT.items():
        g[y][x] = v
    crest = [list(r) for r in _CREST]
    if eyes == "happy":
        for x in (7, 8, 9, 18, 19, 20):
            for y in (10, 11, 12):
                g[y][x] = "W"
        for (x, y) in ((7, 11), (8, 10), (9, 11), (18, 11), (19, 10), (20, 11)):
            g[y][x] = "K"
    return crest + g, len(crest)


# ---------------------------------------------------------------- the mark
MARK_W, MARK_H = 48, 50


def mark(eyes="open"):
    W, H = MARK_W, MARK_H
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = im.load()
    cx, cy = W // 2, 26                    # hexagon centre (between cells)
    split = 3                              # interior: icy above, deep blue below
    for y in range(H):
        for x in range(W):
            dx, dy = x - cx, y - cy
            lv = hex_level(dx, dy)
            if lv < 0:
                continue
            top = dy < 0
            if lv == 0:
                col = "K"
            elif lv == 1:
                col = "c" if top else "b"
            elif lv == 2:
                col = "b" if top else "B"
            elif lv == 3:
                col = "B" if top else "N"
            elif lv == 4:
                col = "K"
            else:
                col = "b" if dy < split else "B"
                if lv == 5 and dy < split:
                    col = "w"                       # frosted inner edge catches light
            px[x, y] = rgba(col)
    # Qelvin; the crest breaks out through the top of the frame
    g, ch = bust_grid(eyes)
    ox, oy = cx - 14, cy - HEX_H + 2 - ch
    stamp(im, g, ox, oy)
    stamp(im, _AMULET, cx - 4, oy + ch + 21)
    # the vault lock dial on the bottom rim
    stamp(im, _DIAL, cx - 5, cy + HEX_H - 7)
    return im


def trim(im, pad=1):
    bb = im.getbbox()
    out = Image.new("RGBA", (bb[2] - bb[0] + 2 * pad, bb[3] - bb[1] + 2 * pad), (0, 0, 0, 0))
    out.alpha_composite(im.crop(bb), (pad, pad))
    return out


def centred(im, size):
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
    return out


# ---------------------------------------------------------------- favicon (own 16x16 drawing)
_FAV = [
    "......KCCK......",
    "..KK.KCccCK.KK..",
    ".KccKKNNNNKKccK.",
    ".KcKNNNNNNNNKcK.",
    "KcKNNWWNNWWNNKcK",
    "KcKNWWWWWWWWNKcK",
    "KbKNWKWWWWKWNKbK",
    "KbKNWKWOOWKWNKbK",
    "KbKNPWWOOWWPNKbK",
    "KBKNPPPPPPPPNKBK",
    "KBKNWpPCCPpWNKBK",
    ".KBKNWWCCWWNKBK.",
    ".KBKKOKWWKOKKBK.",
    "..KBBKKGGKKBBK..",
    "...KKKGCCGKKK...",
    "......KKKK......",
]


def favicon():
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    stamp(im, _FAV, 0, 0)
    return im


# ---------------------------------------------------------------- avatar
def avatar():
    N = 50
    im = Image.new("RGBA", (N, N), rgba("s0"))
    px = im.load()
    c = N / 2
    bands = ["s3", "s2", "s1", "s0"]
    for y in range(N):
        for x in range(N):
            t = math.hypot(x + 0.5 - c, y + 0.5 - c) / (N / 2)
            f = min(0.999, max(0.0, (t - 0.3) / 0.7)) * (len(bands) - 1)
            i = int(f)
            k = bands[min(3, i + 1)] if q.B4[y % 4][x % 4] < (f - i) * 16 else bands[i]
            px[x, y] = rgba(k)
    m = trim(mark(), 0)
    im.alpha_composite(m, ((N - m.width) // 2, (N - m.height) // 2 + 1))
    return im


# ---------------------------------------------------------------- banner
BW, BH, BK = 375, 125, 4          # native banner grid, x4 -> 1500x500
ECX, ECY = 124, 62                # emblem centre (native)
COPY_X = 174


def honeycomb(size, x0, y0, x1, y1):
    """Hash-lattice honeycomb (flat-top hexes, 1:2 stairs) as an L mask."""
    lay = Image.new("L", size, 0)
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
    return lay


def aurora_band(im, x0, x1):
    """A calm aurora ribbon over the top-left sky: clean stepped bands."""
    px = im.load()
    for x in range(x0, x1):
        base = int(round(40 + 9 * math.sin(x / 26.0 + 0.4)))
        fade = 1.0 if x < x1 - 36 else (x1 - x) / 36.0
        rows = [("a1", 1.0), ("a2", 1.0), ("a2", 0.5), ("a3", 0.5),
                ("a3", 0.25), ("p", 0.5), ("p", 0.25), ("s3", 0.5), ("s3", 0.25)]
        for k, (col, dens) in enumerate(rows):
            y = base - k
            if y < 16:
                break
            d = dens * fade
            if d >= 1.0 or (d >= 0.5 and (x + y) % 2 == 0) or (d >= 0.25 and x % 2 == 0 and y % 2 == 0) \
                    or (d > 0.1 and x % 4 == 0 and y % 2 == 0):
                px[x, y] = P[col]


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
            px[x + xx, y + yy] = rgba(col)
    q.draw_text(im, x + 5, y + 3, text, rgba(ink))
    return x + w


def bold_text(im, x, y, text, col, shadow):
    """Heavier 5x7 text: each glyph struck twice, one pixel apart."""
    q.draw_text(im, x + 1, y + 1, text, shadow, spacing=2)
    q.draw_text(im, x + 2, y + 1, text, shadow, spacing=2)
    q.draw_text(im, x, y, text, col, spacing=2)
    q.draw_text(im, x + 1, y, text, col, spacing=2)


def hash_chain(im, x_head, x_tail, y, lit_count, s=6, gap=3):
    """LMS one-time keys as a hash chain. The head block (glowing) sits at
    x_head; live blocks follow, then spent (grey) blocks out to x_tail."""
    d = ImageDraw.Draw(im)
    x = x_head
    i = 0
    while x + s <= x_tail:
        if i == 0:
            edge, fill, hi = "K", "C", "W"
        elif i <= lit_count:
            edge, fill, hi = "K", "B", "b"
        else:
            edge, fill, hi = "g", "s2", "g"
        d.rectangle([x, y, x + s - 1, y + s - 1], fill=rgba(fill), outline=rgba(edge))
        d.point([(x + 1, y + 1), (x + 2, y + 1), (x + 1, y + 2)], fill=rgba(hi))
        nx = x + s + gap
        if nx + s <= x_tail:
            spent = i + 1 > lit_count
            d.line([x + s, y + s // 2 - 1, nx - 1, y + s // 2 - 1], fill=rgba("g" if spent else "C"))
            d.line([x + s, y + s // 2, nx - 1, y + s // 2], fill=rgba("s1" if spent else "p"))
        x = nx
        i += 1


def banner():
    W, H = BW, BH
    sky = q.sky(W, H, H)
    px = sky.load()
    aurora_band(sky, 0, 150)
    # hash lattice: brightest round the emblem, fading out; calm behind the copy
    lay = honeycomb((W, H), -4, -3, W + 8, H + 8).load()
    for y in range(H):
        for x in range(W):
            if not lay[x, y]:
                continue
            r = math.hypot(x - ECX, (y - ECY) * 1.15)
            if x >= COPY_X - 6:
                if (x + y) % 2 == 0 and r < 150:
                    px[x, y] = P["s2"]
                continue
            fade = max(0.0, min(1.0, 1.0 - (r - 40) / 110.0))
            if q.B4[y % 4][x % 4] < fade * 16:
                px[x, y] = P["p"] if r < 58 else P["s3"]
    # a few lit hash nodes on lattice vertices near the emblem
    rnd = random.Random(11)
    nodes = 0
    while nodes < 10:
        x, y = rnd.randrange(70, COPY_X - 10), rnd.randrange(18, 104)
        r = math.hypot(x - ECX, (y - ECY) * 1.15)
        if 50 < r < 80 and lay[x, y] and lay[x + 1, y] and not lay[x, y - 1]:
            px[x, y] = P["C" if nodes % 3 else "a1"]
            nodes += 1
    # glow behind the emblem
    for y in range(H):
        for x in range(W):
            r = math.hypot(x + 0.5 - ECX, y + 0.5 - ECY)
            if r < 44 and q.B4[y % 4][x % 4] < (1 - r / 44) * 14:
                px[x, y] = P["s3"] if r > 26 else P["p"]
            if 48.5 <= r < 49.5 and (x + y) % 3:
                px[x, y] = P["s3"]
    im = sky.convert("RGBA")
    # LMS hash chain along the bottom of the safe band, live end at the vault
    hash_chain(im, ECX + 30, 371, 100, lit_count=12)
    # emblem at 2x of the native mark
    m2 = q.up(trim(mark(), 0), 2)
    im.alpha_composite(m2, (ECX - m2.width // 2, ECY - m2.height // 2 + 1))
    # copy block
    wm = q.up(q.wordmark(), 2)
    im.alpha_composite(wm, (COPY_X - 4, 16))
    bold_text(im, COPY_X, 52, "NFT LAUNCHPAD + MARKETPLACE", rgba("W"), rgba("K"))
    q.draw_text(im, COPY_X, 65, "POST-QUANTUM VAULT", rgba("C"), shadow=rgba("K"))
    x = chip(im, COPY_X - 1, 79, "NIST SP 800-208 LMS", "C", "a2", "K")
    chip(im, x + 4, 79, "TESTNET BETA", "P", "p", "W")
    return im.convert("RGB")


def lockup():
    m = trim(mark(), 0)
    wm = q.wordmark()
    k = 2                                   # wordmark at 2x so it holds its own next to the mark
    wm2 = q.up(wm, k)
    gap = 4
    out = Image.new("RGBA", (m.width + gap + wm2.width, m.height), (0, 0, 0, 0))
    out.alpha_composite(m, (0, 0))
    out.alpha_composite(wm2, (m.width + gap, (m.height - wm2.height) // 2 + 2))
    return out


def main():
    native = trim(mark())
    save(native, "qwaddle-mark-native.png")
    for size, k in ((64, 1), (128, 2), (256, 4), (512, 8), (1024, 16)):
        save(q.up(centred(native, 64), k), "qwaddle-mark-%d.png" % size)
    save(q.up(lockup(), 4), "qwaddle-lockup-horizontal-4x.png")
    fav = favicon()
    save(fav, "favicon-16.png")
    save(q.up(fav, 2), "favicon-32.png")
    save(q.up(avatar(), 8).convert("RGB"), "x-avatar-400.png")
    save(q.up(banner(), BK), "x-banner-1500x500.png")


if __name__ == "__main__":
    main()
