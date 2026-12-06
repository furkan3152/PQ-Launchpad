"""Writes the UI copies of the logo mark, lockup, favicon and small Qelvin into app/public/.

The brand masters in brand/logo/ and brand/mascot/ keep the violet ring and scarf.
The app uses gold instead (the UI has no violet outside NFT art), so the copies
served from app/public/ get the same remap as the UI sprites:
  P #9b5cff -> Y #ffd24a, p #5b2fc0 -> y #b8891e, a3 #b06bff -> #ffe596 (gold highlight)

Run: python3 brand/src/make_ui_marks.py
"""
import os

from PIL import Image

import qpix as q

ROOT = os.path.dirname(q.BRAND)
PUB = os.path.join(ROOT, "app", "public")

SWAP = {
    q.PAL["P"]: q.PAL["Y"],
    q.PAL["p"]: q.PAL["y"],
    q.PAL["a3"]: (0xFF, 0xE5, 0x96),
}


def remap(im):
    im = im.convert("RGBA")
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a and (r, g, b) in SWAP:
                px[x, y] = SWAP[(r, g, b)] + (a,)
    return im


def main():
    jobs = [
        (os.path.join(q.BRAND, "logo", "qwaddle-mark-128.png"), "qwaddle-mark.png"),
        (os.path.join(q.BRAND, "logo", "favicon-32.png"), "favicon-32.png"),
        (os.path.join(q.BRAND, "logo", "qwaddle-lockup-4x.png"), "qwaddle-lockup.png"),
    ]
    for src, dst in jobs:
        if not os.path.exists(src):
            print("skip (missing)", src)
            continue
        q.save_png(remap(Image.open(src)), os.path.join(PUB, dst))
        print("wrote", dst)
    # small Qelvin used in the header pill and the old /qelvin/ poses
    for name in ["qelvin-32.png"] + ["qelvin/" + f for f in sorted(os.listdir(os.path.join(PUB, "qelvin")))]:
        path = os.path.join(PUB, name)
        q.save_png(remap(Image.open(path)), path)
        print("recoloured", name)


if __name__ == "__main__":
    main()
