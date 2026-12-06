"""Builds the hero and banner art for the app into app/public/.

  hero.png                      500x166 native, served at 3x (1500x498): home hero.
                                Night sky, a thin low aurora strip, ice ridges and
                                the shelf. Four penguins stand in the right quarter
                                (the CSS anchors the image to the right edge) so the
                                mint box never covers them, and the snow in front
                                of them stays clear for the "Just minted" strip.
  ui/genesis-banner.png         500x100 native at 3x (1500x300): Genesis collection
                                banner, eight full-body Genesis penguins on the shelf.
  ui/shelf-strip.png            160x20 ice-shelf strip (repeat-x), the floor tokens
                                stand on in partner banners.
  ui/snow-ledge.png             32x6 snow ledge (repeat-x), finishes banner bottoms.

Snow is moonlit blue-grey, not white, so the art stays calm on the eyes.
No violet: the aurora is a1 green at about 30% over the sky, the Qelvin scarf is gold.

Run: python3 brand/src/make_ui_banners.py
"""
import math
import os
import random
import sys

from PIL import Image

import qpix as q

sys.path.insert(0, os.path.join(q.BRAND, "genesis"))
import genesis  # noqa: E402

ROOT = os.path.dirname(q.BRAND)
PUB = os.path.join(ROOT, "app", "public")

NIGHT = [(7, 10, 28), (10, 14, 36), (13, 19, 46), (17, 26, 60), (22, 34, 76)]
STAR_A = (90, 112, 168)
STAR_B = (160, 190, 230)
RIDGE_FAR = (30, 46, 96)
RIDGE_FAR_CAP = (78, 104, 160)
RIDGE_NEAR = (36, 62, 124)
RIDGE_NEAR_CAP = (150, 190, 230)
SEA = (12, 22, 52)
SEA_GLINT = (44, 120, 150)
# moonlit snow: blue-grey, well below the white of the penguin bellies so it
# never glares behind the hero and the characters still read against it
SNOW = (92, 124, 180)
SNOW_2 = (118, 154, 206)
SNOW_3 = (74, 102, 156)
SNOW_EDGE = (150, 190, 230)

# hand-picked Genesis looks for the art (cool colours, no violet traits)
CREW = [
    {"Body": "Emperor", "Neck": "Ice Scarf", "Eyes": "Happy", "Headwear": "Knit Beanie", "Feet": "Orange"},
    {"Body": "Adelie", "Eyes": "Bright", "Held Item": "Fish", "Feet": "Pink"},
    {"Body": "Glacier", "Belly": "Snowflake", "Eyes": "Wink", "Headwear": "Snow Pile", "Feet": "Snow Boots"},
    {"Body": "Gentoo", "Neck": "Candy Scarf", "Eyes": "Determined", "Headwear": "Headlamp", "Feet": "Orange"},
    {"Body": "Rockhopper", "Eyes": "Side Eye", "Held Item": "Hot Cocoa", "Feet": "Red Wellies"},
    {"Body": "Chinstrap", "Neck": "Forest Scarf", "Eyes": "Bright", "Headwear": "Ushanka", "Feet": "Orange"},
    {"Body": "Little Blue", "Eyes": "Happy", "Held Item": "Snowball", "Feet": "Striped Socks"},
    {"Body": "Starlit", "Eyes": "Starry", "Charm": "Ice Gem", "Headwear": "Explorer Hood", "Feet": "Snowshoes"},
]

VIOLET = {q.PAL["P"]: q.PAL["Y"], q.PAL["p"]: q.PAL["y"], q.PAL["a3"]: q.PAL["O"], q.PAL["s3"]: NIGHT[3], q.PAL["s2"]: NIGHT[2]}


def no_violet(im):
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            p = px[x, y]
            if len(p) == 4:
                if p[3] and p[:3] in VIOLET:
                    px[x, y] = VIOLET[p[:3]] + (p[3],)
            elif p in VIOLET:
                px[x, y] = VIOLET[p]
    return im


def character(sel):
    return no_violet(genesis.render_character(sel))


def night_sky(W, H, horizon):
    im = Image.new("RGB", (W, H), NIGHT[0])
    px = im.load()
    n = len(NIGHT) - 1
    for y in range(horizon):
        t = y / max(1, horizon - 1) * n
        i = min(n - 1, int(t))
        f = t - i
        for x in range(W):
            px[x, y] = NIGHT[i + 1] if q.B4[y % 4][x % 4] < f * 16 else NIGHT[i]
    return im


def blend(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def sky_stars(im, seed, count, bottom):
    r = random.Random(seed)
    px = im.load()
    for i in range(count):
        x, y = r.randrange(im.width), r.randrange(bottom)
        px[x, y] = STAR_B if i % 6 == 0 else STAR_A


def thin_aurora(im, top, amp=3, alpha=0.3):
    """A two-row ribbon of a1 green at ~30% over the sky, with a dimmer a2 row under it."""
    px = im.load()
    for x in range(im.width):
        y = int(round(top + amp * math.sin(x / 37.0) + 1.5 * math.sin(x / 13.0 + 1)))
        on = 0.5 + 0.5 * math.sin(x / 23.0 + 0.7)
        if on < 0.18:
            continue
        for k, (col, a) in enumerate(((q.PAL["a1"], alpha), (q.PAL["a1"], alpha * 0.8), (q.PAL["a2"], alpha * 0.45))):
            yy = y + k
            if 0 <= yy < im.height and (k < 2 or q.B4[yy % 4][x % 4] < 8):
                px[x, yy] = blend(px[x, yy], col, a * on)


def ridges(im, base, seed, far_peaks, near_peaks):
    px = im.load()
    W = im.width

    def prof(peaks, slope):
        out = []
        for x in range(W):
            h = 0
            for p, ph in peaks:
                h = max(h, ph - abs(x - p) // slope)
            out.append(base - max(0, h))
        return out

    far, near = prof(far_peaks, 2), prof(near_peaks, 1)
    for x in range(W):
        for y in range(far[x], base):
            cap = 3 + (x * 7 % 5 == 0)
            px[x, y] = RIDGE_FAR_CAP if y - far[x] < cap and base - far[x] > 10 else RIDGE_FAR
    for x in range(W):
        for y in range(near[x], base):
            cap = 2 + (x * 5 % 3 == 0)
            px[x, y] = RIDGE_NEAR_CAP if y - near[x] < cap and base - near[x] > 6 else RIDGE_NEAR


def sea_and_shelf(im, sea_y, shelf_y, seed):
    px = im.load()
    r = random.Random(seed)
    W, H = im.size
    for y in range(sea_y, shelf_y):
        for x in range(W):
            px[x, y] = SEA
    for _ in range(W // 10):
        x, y = r.randrange(W - 8), r.randrange(sea_y + 1, shelf_y)
        for dx in range(r.randrange(3, 8)):
            px[x + dx, y] = SEA_GLINT
    for y in range(shelf_y, H):
        for x in range(W):
            d = y - shelf_y
            if d == 0:
                c = SNOW_2 if x % 9 in (0, 1) else SNOW_EDGE
            elif d < 3:
                c = SNOW_2 if q.B4[y % 4][x % 4] < 6 else SNOW
            else:
                c = SNOW
            px[x, y] = c
    # soft snow drifts (dithered SNOW_2 / SNOW_3 patches)
    for _ in range(W // 18):
        cx, cy = r.randrange(W), r.randrange(shelf_y + 4, H)
        rw, rh = r.randrange(8, 22), r.randrange(2, 4)
        for y in range(cy - rh, cy + rh + 1):
            for x in range(cx - rw, cx + rw + 1):
                if 0 <= x < W and shelf_y + 3 < y < H:
                    e = ((x - cx) / rw) ** 2 + ((y - cy) / rh) ** 2
                    if e < 1 and q.B4[y % 4][x % 4] < (1 - e) * 10:
                        px[x, y] = SNOW_3 if e < 0.3 else SNOW_2


def shadow(im, x, y, w):
    px = im.load()
    for dx in range(w):
        if 0 <= x + dx < im.width and 0 <= y < im.height:
            px[x + dx, y] = SNOW_3


def place(im, sprite, x, feet_y):
    """Stand a 32x32 character so its lowest opaque row sits on feet_y."""
    bbox = sprite.getbbox()
    bottom = bbox[3] if bbox else 32
    shadow(im, x + bbox[0] + 2, feet_y, bbox[2] - bbox[0] - 4)
    shadow(im, x + bbox[0] + 4, feet_y + 1, bbox[2] - bbox[0] - 8)
    rgba = im.convert("RGBA")
    rgba.alpha_composite(sprite, (x, feet_y - bottom + 1))
    return rgba.convert("RGB")


def hero():
    W, H = 500, 166
    horizon = 96
    im = night_sky(W, H, horizon)
    sky_stars(im, 3, 70, horizon - 20)
    thin_aurora(im, 16)
    ridges(im, horizon, 9,
           ((40, 22), (120, 34), (210, 26), (300, 40), (390, 30), (470, 36)),
           ((80, 14), (170, 20), (250, 12), (340, 24), (430, 16), (496, 20)))
    sea_and_shelf(im, horizon, 106, 4)
    # four of the crew stand at the back of the shelf in the right quarter of the
    # frame; the app's animated Qelvin pops out of an ice hole just left of them
    feet = 132
    for x, sel in zip([382, 410, 438, 466], [CREW[1], CREW[0], CREW[3], CREW[6]]):
        im = place(im, character(sel), x, feet)
    return im


def genesis_banner():
    W, H = 500, 100
    horizon = 46
    im = night_sky(W, H, horizon)
    sky_stars(im, 11, 50, horizon - 8)
    thin_aurora(im, 9, amp=2)
    ridges(im, horizon, 5,
           ((30, 14), (110, 22), (190, 16), (270, 24), (350, 18), (440, 22)),
           ((70, 8), (150, 12), (230, 7), (320, 13), (400, 9), (480, 11)))
    sea_and_shelf(im, horizon, 54, 8)
    feet = 86
    # the row starts right of the left 18%, where the collection avatar overlaps the banner
    span = 50
    x0 = 96
    for i, sel in enumerate(CREW):
        im = place(im, character(sel), x0 + i * span, feet + (i % 2))
    return im


def shelf_strip():
    """160x20, repeat-x: a lit ice edge over a dim shelf (stays darker than text panels)."""
    W, H = 160, 20
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = im.load()
    r = random.Random(2)
    lit, mid, dim, crack = (108, 150, 200), (40, 66, 120), (24, 38, 78), (16, 26, 58)
    for y in range(H):
        for x in range(W):
            if y == 0:
                c = lit if x % 11 not in (3, 4) else mid
            elif y < 3:
                c = mid if q.B4[y % 4][x % 4] < 9 else dim
            else:
                c = dim
            px[x, y] = c + (255,)
    for _ in range(8):
        x, y = r.randrange(W - 10), r.randrange(5, H - 1)
        for dx in range(r.randrange(4, 10)):
            px[x + dx, y] = crack + (255,)
    return im


def snow_ledge():
    """32x6, repeat-x: a snow ledge with drips, drawn at 2x over a banner bottom."""
    rows = [
        "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
        "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
        "wwWWWWwwwwWWWWWWwwwWWWWWWWwwwWWW",
        "bwwWWwbbbwwWWWwwbbwwWWWWwwbbwwWw",
        ".bwwwb...bwwwwb..bbwwwwwb..bwwb.",
        "..bbb.....bbbb.....bbbbb....bb..",
    ]
    cols = {"W": q.PAL["W"], "w": q.PAL["w"], "b": q.PAL["b"]}
    im = Image.new("RGBA", (32, 6), (0, 0, 0, 0))
    px = im.load()
    for y, row in enumerate(rows):
        for x, v in enumerate(row):
            if v in cols:
                px[x, y] = cols[v] + (255,)
    return im


def main():
    os.makedirs(os.path.join(PUB, "ui"), exist_ok=True)
    q.save_png(q.up(hero(), 3), os.path.join(PUB, "hero.png"))
    q.save_png(q.up(genesis_banner(), 3), os.path.join(PUB, "ui", "genesis-banner.png"))
    q.save_png(shelf_strip(), os.path.join(PUB, "ui", "shelf-strip.png"))
    q.save_png(snow_ledge(), os.path.join(PUB, "ui", "snow-ledge.png"))
    print("wrote hero.png, ui/genesis-banner.png, ui/shelf-strip.png, ui/snow-ledge.png")


if __name__ == "__main__":
    main()
