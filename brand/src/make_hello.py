"""'Hello' intro animation, 11 s loop.

Qelvin waddles in under the aurora leaving footprints, blinks, waves and says
"gm, I'm Qelvin". The bubble pops, Qelvin looks up, and the aurora pours its
pixels down into the QWADDLE wordmark. Qelvin hops, then says "NFTs in a PQ
vault". The loop seam is a dithered fade; the exported frame list is rotated
so the first frame (thumbnail) already shows Qelvin."""
import math
import random

from PIL import Image

import qpix as q
from make_logo import icebergs, ice_ground

W, H = 128, 72  # x8 -> 1024x576 (16:9)
HORIZON = 49
N = 110         # frames (11 s at 10 fps)
SEAM = 4        # fade-in frames at the start of the timeline
FIRST = 16      # timeline frame the exported file starts on
FORM0 = 58      # wordmark starts forming from the aurora
WM_Y = 4
WALK_END = 26
CENTER_X = 28
GROUND_Y = 61   # sprite bottom line


def background(t):
    im = q.sky(W, H, HORIZON)
    q.stars(im, 21, 55, t, N, HORIZON)
    # the aurora dims while it "gives" its pixels to the wordmark, then recovers
    dim = 1.0
    if FORM0 - 2 <= t < FORM0 + 24:
        dim = 1.0 - 0.45 * math.sin(math.pi * (t - FORM0 + 2) / 26)
    q.aurora(im, t, N, 2, 24, dim)
    # shooting star
    if 8 <= t <= 13:
        k = t - 8
        x0, y0 = 20 + k * 8, 18 + k * 3
        px = im.load()
        for i in range(6):
            x, y = x0 - i * 3 // 2, y0 - i // 2
            if 0 <= x < W and 0 <= y < H:
                px[x, y] = q.PAL["W"] if i < 2 else q.PAL["c"] if i < 4 else q.PAL["b"]
    icebergs(im, HORIZON, seed=12)
    ice_ground(im, HORIZON)
    return im


def bubble(im, x, y, w, h, tail_x):
    px = im.load()
    for yy in range(y, y + h):
        for xx in range(x, x + w):
            corner = (xx in (x, x + w - 1)) and (yy in (y, y + h - 1))
            if corner:
                continue
            edge = xx in (x, x + w - 1) or yy in (y, y + h - 1)
            px[xx, yy] = q.PAL["K"] if edge else q.PAL["W"]
    # tail pointing down-left toward Qelvin
    for i in range(4):
        for j in range(4 - i):
            px[tail_x - i + j, y + h - 1 + i] = q.PAL["W"]
        px[tail_x - i - 1, y + h - 1 + i] = q.PAL["K"]
        px[tail_x + 4 - 2 * i, y + h - 1 + i] = q.PAL["K"] if i else q.PAL["W"]
    px[tail_x - 4, y + h + 3] = q.PAL["K"]


def sparkle(im, x, y, size, col="c"):
    px = im.load()
    for i in range(-size, size + 1):
        for (xx, yy) in ((x + i, y), (x, y + i)):
            if 0 <= xx < W and 0 <= yy < H:
                px[xx, yy] = q.PAL["W"] if i == 0 else q.PAL[col]


_WM = q.wordmark()
_WM_X = (W - _WM.width) // 2
_rng = random.Random(5)
# every opaque wordmark pixel gets a start point inside the aurora band and a
# delay that sweeps left to right, so the logo "pours" out of the sky
_PIXELS = []
for _y in range(_WM.height):
    for _x in range(_WM.width):
        _c = _WM.getpixel((_x, _y))
        if _c[3]:
            _PIXELS.append((_x, _y, _c, _rng.randrange(W), _rng.randrange(2, 22),
                            _x // 6 + _rng.randrange(0, 4), _rng.choice(("a1", "a2", "a3"))))
FORM_LEN = 6        # frames each pixel takes to fly into place
FORM_END = FORM0 + max(p[5] for p in _PIXELS) + FORM_LEN


def wordmark_forming(im, t):
    px = im.load()
    for (x, y, col, sx, sy, delay, ac) in _PIXELS:
        k = (t - FORM0 - delay) / FORM_LEN
        if k <= 0:
            continue
        tx, ty = _WM_X + x, WM_Y + y
        if k >= 1:
            px[tx, ty] = col
            continue
        e = 1 - (1 - k) ** 3                       # ease-out
        X = int(round(sx + (tx - sx) * e))
        Y = int(round(sy + (ty - sy) * e))
        ep = 1 - (1 - max(0.0, k - 0.18)) ** 3       # short comet trail
        Xp = int(round(sx + (tx - sx) * ep))
        Yp = int(round(sy + (ty - sy) * ep))
        if (Xp, Yp) != (X, Y) and 0 <= Xp < W and 0 <= Yp < H:
            px[Xp, Yp] = q.PAL["p"] + (255,)
        if 0 <= X < W and 0 <= Y < H:
            px[X, Y] = q.PAL["W" if k > 0.8 else ac] + (255,)


def bubble_text(im, t, t0, lines, speed=1):
    bx, by, bw, bh = 64, 21, 62, 22
    bubble(im, bx, by, bw, bh, bx + 6)
    n = max(0, t - t0) * speed
    l1, l2 = lines
    q.draw_text(im, bx + 4, by + 3, l1[:n], q.PAL["K"] + (255,))
    if n > len(l1):
        q.draw_text(im, bx + 4, by + 12, l2[:n - len(l1)], q.PAL["p"] + (255,))


def frame(t):
    im = background(t)
    # footprints left behind on the ice
    px = im.load()
    walk_t = min(t, WALK_END)
    for s in range(0, walk_t, 2):
        fx = int(-34 + (CENTER_X + 34) * s / WALK_END)
        foot_x = fx + (9 if (s // 2) % 2 == 0 else 21)
        if 0 <= foot_x < W - 2:
            for dx in range(4):
                px[foot_x + dx, GROUND_Y - 1] = q.PAL["b"]
            px[foot_x + 1, GROUND_Y] = q.PAL["b"]
            px[foot_x + 2, GROUND_Y] = q.PAL["b"]
    im = im.convert("RGBA")

    hop = 0
    if t < WALK_END:
        x = int(-34 + (CENTER_X + 34) * t / WALK_END)
        step = (t // 2) % 4
        feet = ("stepL", "stand", "stepR", "stand")[step]
        hop = 1 if step in (0, 2) else 0
        spr = q.mascot("idle", feet=feet)
    else:
        x = CENTER_X
        if t < 31:
            spr = q.mascot("idle", eyes="blink" if t == 28 else "open")
        elif t < 56:
            spr = q.mascot("wave", wave_phase=(t // 2) % 2)
        elif t < FORM_END:
            spr = q.mascot("think")                 # looks up at the sky
        else:
            spr = q.mascot("happy")
            k = t - FORM_END
            hop = [0, 2, 3, 2, 0, 0][k % 6] if k < 12 else 0
            if t in (N - 12, N - 11):
                spr = q.mascot("happy", eyes="blink")
    im.alpha_composite(spr, (x, GROUND_Y - 32 - hop))
    q.snow(im, t, N, 34, seed=4, cols=("W", "w", "c"))

    # speech bubbles with typewriter text
    if 32 <= t < 56:
        bubble_text(im, t, 33, ("GM,", "I'M QELVIN"))
    elif 56 <= t < 59:                               # bubble pops into sparkles
        ph = t - 56
        for (sx, sy) in ((70, 24), (95, 22), (120, 26), (78, 40), (110, 40), (95, 32)):
            sparkle(im, sx + (ph if sx > 95 else -ph), sy + (ph if sy > 30 else -ph), 2 - min(ph, 2) if ph < 2 else 1, "c")
    if FORM_END + 4 <= t:
        bubble_text(im, t, FORM_END + 5, ("NFTS IN A", "PQ VAULT"), speed=2)

    # wordmark poured from the aurora, then sparkles
    if t >= FORM0:
        wordmark_forming(im, t)
        if FORM_END <= t <= FORM_END + 10:
            ph = t - FORM_END
            for (sx, sy, d) in ((18, 6, 0), (110, 16, 2), (26, 18, 4), (104, 3, 6)):
                s_ = [1, 2, 1, 0][(ph + d) % 4]
                if s_:
                    sparkle(im, sx, sy, s_)

    out = im.convert("RGB")
    # loop seam: dithered fade in / out
    if t < SEAM:
        out = q.dither_fade(out, 1 - (t + 1) / (SEAM + 1))
    elif t >= N - 5:
        out = q.dither_fade(out, (t - (N - 6)) / 5)
    return out


def main():
    frames = [frame(t) for t in range(N)]
    # rotate so the file opens on Qelvin mid-waddle; the loop order is unchanged
    frames = frames[FIRST:] + frames[:FIRST]
    q.export_animation(frames, "hello", scale=8, fps=10, poster_index=96 - FIRST)


if __name__ == "__main__":
    main()
