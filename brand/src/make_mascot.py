"""Builds the Qelvin mascot files in brand/mascot/."""
import os

from PIL import Image

import qpix as q

OUT = os.path.join(q.BRAND, "mascot")


def card(sprite, k=3, size=128):
    """Sprite (scaled by k) standing on ice under a night sky, size x size native px."""
    im = q.sky(size, size, horizon=size - 22)
    q.stars(im, 11, 40, 0, 1, size - 22)
    q.aurora(im, 3, 24, 8, 30, 0.8)
    px = im.load()
    for y in range(size - 22, size):
        for x in range(size):
            px[x, y] = q.PAL["w"] if (y - (size - 22)) < 2 else (q.PAL["b"] if (x + y) % 9 == 0 else q.PAL["W"] if y < size - 14 else q.PAL["w"])
    big = q.up(sprite, k)
    im = im.convert("RGBA")
    x = (size - big.width) // 2
    y = size - 22 - big.height + 3 * k
    im.alpha_composite(big, (x, y))
    return im.convert("RGB")


def main():
    os.makedirs(OUT, exist_ok=True)
    idle = q.mascot("idle")
    q.save_png(idle, os.path.join(OUT, "qelvin-32.png"))
    q.save_png(q.up(idle, 16), os.path.join(OUT, "qelvin-512-transparent.png"))
    q.save_png(q.up(idle, 32), os.path.join(OUT, "qelvin-1024-transparent.png"))
    c = card(idle)
    q.save_png(c, os.path.join(OUT, "qelvin-card-128.png"))
    q.save_png(q.up(c, 4), os.path.join(OUT, "qelvin-512.png"))
    q.save_png(q.up(c, 8), os.path.join(OUT, "qelvin-1024.png"))

    poses = [
        ("idle", q.mascot("idle")),
        ("blink", q.mascot("idle", eyes="blink")),
        ("wave", q.mascot("wave")),
        ("wave-2", q.mascot("wave", wave_phase=1)),
        ("happy", q.mascot("happy")),
        ("shield", q.mascot("shield")),
        ("walk-1", q.mascot("idle", feet="stepL")),
        ("walk-2", q.mascot("idle", feet="stepR")),
    ]
    # raw sheet: 8 frames of 32x32 in a row, transparent
    sheet = Image.new("RGBA", (32 * len(poses), 32), (0, 0, 0, 0))
    for i, (_, im) in enumerate(poses):
        sheet.alpha_composite(im, (32 * i, 0))
    q.save_png(sheet, os.path.join(OUT, "qelvin-sheet-32.png"))
    q.save_png(q.up(sheet, 8), os.path.join(OUT, "qelvin-sheet-256.png"))
    for name, im in poses:
        q.save_png(q.up(im, 16), os.path.join(OUT, "poses", "qelvin-%s-512.png" % name))

    # labelled presentation sheet
    cols, cw, ch = 4, 44, 52
    pres = Image.new("RGB", (cols * cw + 8, 2 * ch + 22), q.PAL["s1"])
    q.draw_text_center(pres, pres.width // 2, 5, "QELVIN - POSES", q.PAL["c"], shadow=q.PAL["K"])
    for i, (name, im) in enumerate(poses):
        cx = 4 + (i % cols) * cw
        cy = 18 + (i // cols) * ch
        for y in range(cy, cy + ch - 4):
            for x in range(cx + 1, cx + cw - 1):
                pres.putpixel((x, y), q.PAL["s2"] if (x + y) % 2 else q.PAL["s1"])
        pres.paste(im, (cx + 6, cy + 2), im)
        q.draw_text_center(pres, cx + cw // 2, cy + ch - 13, name, q.PAL["W"], shadow=q.PAL["K"])
    q.save_png(q.up(pres, 6), os.path.join(OUT, "qelvin-poses-sheet.png"))


if __name__ == "__main__":
    main()
