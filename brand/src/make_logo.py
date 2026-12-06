"""Builds the QWADDLE wordmark and mascot lockups in brand/logo/.

ice_ground() and icebergs() are shared with the animations.
"""
import os

from PIL import Image

import qpix as q

OUT = os.path.join(q.BRAND, "proposals", "vault-crest")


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
    # The logo mark, X avatar and X banner are built by make_identity.py.


if __name__ == "__main__":
    main()
