"""Builds the QWADDLE wordmark, X avatar and X banner in brand/logo/."""
import os

from PIL import Image

import qpix as q

OUT = os.path.join(q.BRAND, "logo")


def ice_ground(im, top):
    px = im.load()
    for y in range(top, im.height):
        for x in range(im.width):
            d = y - top
            if d == 0:
                col = "c"
            elif d < 3:
                col = "W"
            elif (x * 3 + y * 7) % 23 == 0:
                col = "b"
            elif d > 10 and (x + y) % 2 == 0:
                col = "w"
            else:
                col = "W" if d < 8 else "w"
            px[x, y] = q.PAL[col]


def icebergs(im, horizon, seed=3):
    import random
    r = random.Random(seed)
    px = im.load()
    x = -10
    while x < im.width:
        w = r.randrange(18, 40)
        h = r.randrange(6, 14)
        for i in range(w):
            t = i / w
            top = horizon - int(h * (1 - abs(2 * t - 1)) ** 0.8)
            for y in range(top, horizon):
                X = x + i
                if 0 <= X < im.width:
                    px[X, y] = q.PAL["B"] if t < 0.5 else q.PAL["N"]
                    if y == top:
                        px[X, y] = q.PAL["b"]
        x += w + r.randrange(-6, 12)


def main():
    os.makedirs(OUT, exist_ok=True)
    wm = q.wordmark()
    q.save_png(wm, os.path.join(OUT, "qwaddle-wordmark-1x.png"))
    for k in (2, 4, 8, 16):
        q.save_png(q.up(wm, k), os.path.join(OUT, "qwaddle-wordmark-%dx.png" % k))

    # lockup: mascot + wordmark, transparent
    lock = Image.new("RGBA", (32 + 4 + wm.width, 32), (0, 0, 0, 0))
    lock.alpha_composite(q.mascot("idle"), (0, 0))
    lock.alpha_composite(wm, (36, 16 - wm.height // 2 + 2))
    for k in (4, 8):
        q.save_png(q.up(lock, k), os.path.join(OUT, "qwaddle-lockup-%dx.png" % k))

    # X avatar 400x400: native 25x25 (x16), mascot head on a frosty disc
    av = Image.new("RGBA", (25, 25), q.PAL["s2"] + (255,))
    px = av.load()
    for y in range(25):
        for x in range(25):
            d = ((x - 12) ** 2 + (y - 12) ** 2) ** 0.5
            if d < 8:
                px[x, y] = q.PAL["s3"] + (255,)
            elif d < 11 and (x + y) % 2 == 0:
                px[x, y] = q.PAL["s3"] + (255,)
    for (sx, sy) in ((3, 4), (21, 3), (2, 18), (22, 20), (19, 9)):
        px[sx, sy] = q.PAL["c"] + (255,)
    av.alpha_composite(q.mascot("idle"), (-4, 2))
    q.save_png(q.up(av, 16).convert("RGB"), os.path.join(OUT, "x-avatar-400.png"))

    # X banner 1500x500: native 300x100 (x5)
    W, H, horizon = 300, 100, 74
    bn = q.sky(W, H, horizon)
    clean = bn.copy()
    q.stars(bn, 5, 140, 0, 1, horizon)
    q.aurora(bn, 5, 40, 6, 34, 1.0)
    icebergs(bn, horizon)
    icebergs(clean, horizon)
    ice_ground(bn, horizon)
    q.snow(bn, 0, 1, 40, seed=9, bottom=horizon)
    wm2 = q.up(wm, 2)
    bx = 136 - wm2.width // 2
    # keep the tagline rows free of stars / snowflakes so they never read as
    # stray punctuation between words
    ty0 = 16 + wm2.height + 3
    box = (bx - 24, ty0, bx + wm2.width + 24, ty0 + 21)
    bn.paste(clean.crop(box), box[:2])
    bn = bn.convert("RGBA")
    bn.alpha_composite(wm2, (bx, 16))
    tag = "POST-QUANTUM NFT LAUNCHPAD"
    q.draw_text_center(bn, bx + wm2.width // 2, 16 + wm2.height + 5, tag, q.PAL["c"] + (255,), shadow=q.PAL["K"] + (255,))
    sub = "VAULT | LMS SIGNATURES | BETA"
    q.draw_text_center(bn, bx + wm2.width // 2, 16 + wm2.height + 15, sub, q.PAL["w"] + (255,), shadow=q.PAL["K"] + (255,))
    m = q.up(q.mascot("wave"), 2)
    bn.alpha_composite(m, (226, horizon - m.height + 8))
    q.save_png(q.up(bn.convert("RGB"), 5), os.path.join(OUT, "x-banner-1500x500.png"))


if __name__ == "__main__":
    main()
