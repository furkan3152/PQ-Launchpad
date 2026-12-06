"""Antarctic scenes: the X banner and the two launch animations.

Everything is drawn on a native pixel grid with the brand palette and the
real Genesis trait layers (brand/genesis/traits.json), then scaled up with
nearest-neighbour so every pixel stays square.

    banner   logo/x-banner-1500x500.png    no text, the colony on the ice
    colony   animations/colony.{gif,mp4}   Genesis penguins pop out of the ice hole
    build    animations/build.{gif,mp4}    a creator drop assembled layer by layer
"""
import math
import os
import random
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
BRAND = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(BRAND, "genesis"))
import qpix as q  # noqa: E402
import genesis  # noqa: E402

P = q.PAL
B4 = q.bayer4()
MARK = Image.open(os.path.join(BRAND, "logo", "qwaddle-mark-native.png")).convert("RGBA")


def rgba(k):
    return P[k] + (255,)


# ------------------------------------------------------------------ scenery
def ridge(W, base, amp, seed, rough=0.35):
    """Mountain heights per column: summed sines plus a seeded random walk."""
    r = random.Random(seed)
    walk, h = 0.0, []
    ph = [r.random() * 6.28 for _ in range(3)]
    for x in range(W):
        walk = max(-1.0, min(1.0, walk + r.uniform(-rough, rough) * 0.3))
        # ridged noise: 1 - |sin| gives sharp peaks and soft valleys
        v = ((1 - 2 * abs(math.sin(x / 19.0 + ph[0]))) * 0.6
             + (1 - 2 * abs(math.sin(x / 7.0 + ph[1]))) * 0.25
             + math.sin(x / 3.1 + ph[2]) * 0.06 + walk * 0.2)
        h.append(int(base - amp * (0.5 + 0.5 * v)))
    return h


def mountains(im, heights, bottom, body, lit, cap, cap_depth=3):
    px = im.load()
    for x, top in enumerate(heights):
        prev = heights[x - 1] if x else top
        sun = top <= prev          # slope rising to the right is lit from the left
        for y in range(max(0, top), bottom):
            d = y - top
            if d < cap_depth + (1 if sun else 0):
                col = cap if sun or d < 1 else lit
            elif sun and d < cap_depth + 5 and B4[y % 4][x % 4] < 8:
                col = lit
            else:
                col = body
            px[x, y] = P[col]


def sea(im, top, bottom, t=0, n=1):
    """Dark open water with dithered aurora reflections that drift."""
    px = im.load()
    for y in range(top, bottom):
        for x in range(im.width):
            px[x, y] = P["s1"]
            k = (y - top)
            wave = math.sin(x / 6.0 + k * 1.3 + 2 * math.pi * t / n)
            if wave > 0.82 and k % 2 == 0:
                px[x, y] = P["a2"] if (x // 9) % 3 else P["a1"]
            elif wave > 0.55 and k % 2 == 0 and B4[y % 4][x % 4] < 6:
                px[x, y] = P["s3"]


def iceberg(im, x0, base, w, h, seed):
    """Flat-topped tabular iceberg with a lit face and a dark waterline."""
    r = random.Random(seed)
    px = im.load()
    top = base - h
    slant = [r.choice((0, 0, 1)) for _ in range(w)]
    for i in range(w):
        x = x0 + i
        if not 0 <= x < im.width:
            continue
        edge = 0 if 2 <= i < w - 2 else (2 if i in (0, w - 1) else 1)
        for y in range(top + edge + slant[i], base):
            if y == top + edge + slant[i]:
                col = "W"
            elif i < w * 0.62:
                col = "w" if (y - top) < 3 else ("b" if B4[y % 4][i % 4] < 9 else "w")
            else:
                col = "b" if (y - top) < 3 else "B"
            px[x, y] = P[col]
        if 0 <= base < im.height:
            px[x, base] = P["N"]


def ice_shelf(im, top, seed=3):
    """Foreground sea ice: snow with soft blue drifts and a cracked front edge."""
    r = random.Random(seed)
    px = im.load()
    W, H = im.size
    edge = [top + (1 if math.sin(x / 5.0) + r.uniform(-0.6, 0.6) > 0.9 else 0) for x in range(W)]
    for x in range(W):
        for y in range(edge[x], H):
            d = y - edge[x]
            if d == 0:
                col = "W"
            elif d == 1:
                col = "b"
            else:
                drift = math.sin(x / 13.0 + y / 3.0) + 0.6 * math.sin(x / 5.0 - y / 2.0)
                col = "w" if drift > 0.9 and B4[y % 4][x % 4] < 8 else "W"
            px[x, y] = P[col]
    # sparse cracks
    for _ in range(W // 25):
        x, y = r.randrange(W), r.randrange(top + 4, H - 1)
        for k in range(r.randrange(3, 7)):
            if 0 <= x < W and top < y < H:
                px[x, y] = P["w"]
            x += 1
            y += r.choice((0, 0, 1, -1))


def shadow(im, cx, y, w):
    px = im.load()
    for x in range(cx - w // 2, cx + w // 2 + 1):
        if 0 <= x < im.width and 0 <= y < im.height:
            px[x, y] = P["w"]
    for x in range(cx - w // 2 + 2, cx + w // 2 - 1):
        if 0 <= x < im.width and 0 <= y + 1 < im.height and B4[(y + 1) % 4][x % 4] < 8:
            px[x, y + 1] = P["w"]


def ice_hole(im, cx, cy, rx, ry, water="s1"):
    """Elliptical hole cut into the ice: dark water, a lit far wall, a snow lip."""
    px = im.load()
    for y in range(cy - ry - 2, cy + ry + 3):
        for x in range(cx - rx - 2, cx + rx + 3):
            if not (0 <= x < im.width and 0 <= y < im.height):
                continue
            e = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2
            e2 = ((x + 0.5 - cx) / (rx + 1.6)) ** 2 + ((y + 0.5 - cy) / (ry + 1.2)) ** 2
            if e <= 1.0:
                col = water
                if y < cy - ry + 2:
                    col = "B"          # far ice wall seen through the hole
                elif y < cy - ry + 3:
                    col = "N"
                px[x, y] = P[col]
            elif e2 <= 1.0:
                px[x, y] = P["K"] if y > cy else P["b"]


def _ripples(im, hx, hy, rx):
    px = im.load()
    for x in range(hx - rx + 3, hx + rx - 2):
        if (x // 2) % 3 == 0:
            px[x, hy + 2] = rgba("b")


def hole_mask(cx, cy, rx, ry, W, H):
    """Pixels where something rising out of the hole is visible (above the near lip)."""
    m = Image.new("L", (W, H), 255)
    px = m.load()
    for y in range(H):
        for x in range(W):
            e = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2
            if y >= cy and e > 1.0:
                px[x, y] = 0
            if y > cy + ry:
                px[x, y] = 0
    return m


def night(W, H, horizon, t=0, n=1, seed=11, aurora_strength=1.0, aurora_top=6):
    im = q.sky(W, H, horizon)
    q.stars(im, seed, W // 4, t, n, horizon)
    q.aurora(im, t, n, aurora_top, horizon * 0.55, aurora_strength)
    return im


def sprite(selection):
    return genesis.render_character(selection)


QELVIN = dict(genesis.QELVIN)


def colony_cast(seed, k):
    """k distinct Genesis characters, rerolling until bodies and hats differ."""
    rng = random.Random(seed)
    out, bodies = [], set()
    while len(out) < k:
        sel = genesis.random_traits(rng.randrange(1 << 30))
        if sel["Body"] in bodies:
            continue
        bodies.add(sel["Body"])
        out.append(sel)
    return out


# ------------------------------------------------------------------ banner
def banner():
    W, H = 300, 100
    horizon = 62
    im = night(W, H, horizon, t=3, n=16, seed=21, aurora_strength=0.85, aurora_top=2)
    mountains(im, ridge(W, 52, 18, seed=5), horizon, "s3", "g", "G", cap_depth=2)
    mountains(im, ridge(W, 60, 11, seed=9, rough=0.5), horizon, "N", "B", "w", cap_depth=3)
    sea(im, horizon, 72, t=2, n=16)
    iceberg(im, 58, 69, 26, 9, 1)
    iceberg(im, 210, 70, 18, 6, 2)
    iceberg(im, 262, 68, 12, 4, 3)
    ice_shelf(im, 72)
    im = im.convert("RGBA")

    # The colony first (behind), then the ice hole with Qelvin surfacing in front.
    hx, hy, rx, ry = 176, 90, 17, 5
    cast = colony_cast(42, 5)
    spots = [(96, 89), (126, 93), (226, 93), (256, 88), (284, 95)]
    for (cx, feet), sel in sorted(zip(spots, cast), key=lambda s: s[0][1]):
        flip = cx > hx
        shadow(im, cx, feet - 1, 18)
        s = sprite(sel)
        if flip:
            s = s.transpose(Image.FLIP_LEFT_RIGHT)
        im.alpha_composite(s, (cx - 16, feet - 31))
    ice_hole(im, hx, hy, rx, ry)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    layer.alpha_composite(sprite(QELVIN), (hx - 16, hy - 21))
    mask = hole_mask(hx, hy, rx, ry, W, H)
    im = im.convert("RGBA")
    im.paste(layer, (0, 0), Image.composite(layer, Image.new("RGBA", (W, H)), mask).split()[3])
    _ripples(im, hx, hy, rx)

    # A small flag planted by the hole: the only "logo" in the frame.
    px = im.load()
    fx, fy = 198, 70
    for y in range(fy, fy + 18):
        px[fx, y] = rgba("G")
    px[fx, fy - 1] = rgba("W")
    for y in range(fy, fy + 6):
        for x in range(fx + 1, fx + 10 - (y - fy) // 2 * 2):
            px[x, y] = rgba("P" if (x + 2 * y) % 7 else "p")
    px[fx + 3, fy + 2] = rgba("C")
    px[fx + 4, fy + 2] = rgba("C")
    px[fx + 3, fy + 3] = rgba("c")
    out = q.up(im.convert("RGB"), 5)
    q.save_png(out, os.path.join(BRAND, "logo", "x-banner-1500x500.png"))
    return out


# ------------------------------------------------------------------ animation 1: colony
def colony():
    W, H = 160, 90
    horizon = 50
    n_cast = 4
    cast = colony_cast(7, n_cast) + [QELVIN]
    hx, hy, rx, ry = 80, 72, 15, 5
    slots = [(18, 86), (46, 81), (114, 81), (142, 86)]
    RISE, HOP, PER = 6, 10, 18
    total = PER * n_cast + 34
    static = night(W, H, horizon)
    mountains(static, ridge(W, 42, 14, seed=5), horizon, "s3", "g", "G", cap_depth=2)
    mountains(static, ridge(W, 48, 8, seed=9, rough=0.5), horizon, "N", "B", "w", cap_depth=3)
    frames = []
    for f in range(total):
        im = night(W, H, horizon, t=f, n=total)
        im.paste(static.crop((0, 30, W, horizon)), (0, 30))
        sea(im, horizon, 60, t=f, n=total)
        iceberg(im, 16, 58, 18, 6, 4)
        iceberg(im, 128, 59, 14, 5, 5)
        ice_shelf(im, 60)
        ice_hole(im, hx, hy, rx, ry)
        im = im.convert("RGBA")
        # ripples on the water when someone surfaces
        phase = f % PER
        if f < PER * n_cast + 20 and phase < 4:
            px = im.load()
            for x in range(hx - 4 - phase * 2, hx + 5 + phase * 2):
                if hx - rx < x < hx + rx:
                    px[x, hy + 1] = rgba("b")
        standing = []
        for i in range(n_cast):
            start = i * PER
            if f >= start + RISE + HOP:
                standing.append((i, slots[i][0], slots[i][1], f - start - RISE - HOP))
        standing.sort(key=lambda s: s[2])
        for i, cx, feet, age in standing:
            bob = 1 if (age // 4) % 6 == 0 else 0
            shadow(im, cx, feet - 1, 18)
            s = sprite(cast[i])
            if cx > hx:
                s = s.transpose(Image.FLIP_LEFT_RIGHT)
            im.alpha_composite(s, (cx - 16, feet - 31 - bob))
        # the one currently surfacing or hopping
        i = f // PER
        local = f - i * PER
        mover = None
        if i < n_cast and local < RISE + HOP:
            mover = (cast[i], slots[i], local)
        elif i >= n_cast:
            local = f - n_cast * PER
            mover = (QELVIN, None, min(local, RISE))
        if mover:
            sel, slot, local = mover
            s = sprite(sel)
            if local < RISE or slot is None:
                k = min(local, RISE) / RISE
                y = int(hy + 8 - k * 29)
                layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
                layer.alpha_composite(s, (hx - 16, y))
                mask = hole_mask(hx, hy, rx, ry, W, H)
                im.paste(layer, (0, 0), Image.composite(layer, Image.new("RGBA", (W, H)), mask).split()[3])
            else:
                k = (local - RISE + 1) / HOP
                sx, sy = hx, hy + 2
                tx, ty = slot
                cx = int(sx + (tx - sx) * k)
                feet = int(sy + (ty - sy) * k - 10 * math.sin(math.pi * k))
                if tx > hx:
                    s = s.transpose(Image.FLIP_LEFT_RIGHT)
                shadow(im, cx, int(sy + (ty - sy) * k) - 1, 14)
                im.alpha_composite(s, (cx - 16, feet - 31))
        frames.append(im.convert("RGB"))
    q.export_animation(frames, "colony", scale=8, fps=10, poster_index=total - 1, gif_scale=4)


# ------------------------------------------------------------------ animation 2: build
def build():
    W, H = 160, 90
    data = genesis.load()
    cats = genesis.categories(data)
    pick = {
        "Background": "Aurora Night", "Body": "Rockhopper", "Belly": "Snowflake",
        "Feet": "Snow Boots", "Charm": "Vault Key", "Neck": "Quantum Scarf",
        "Eyes": "Determined", "Beak": "Classic", "Headwear": "Explorer Hood",
        "Held Item": "Lantern",
    }
    pal = genesis.palette_rgb(data)
    layers = [genesis.layer_indices(c, pick[c], data) for c in cats]
    STEP = 7
    SHUFFLE = 14
    HOLD = 26
    total = STEP * len(cats) + 8 + SHUFFLE + HOLD
    cx0, cy0, S2 = 48, 9, 2        # canvas at 2x: 64x64
    rng = random.Random(5)
    rolls = [genesis.random_traits(rng.randrange(1 << 30)) for _ in range(SHUFFLE)]
    minis = [genesis.random_traits(s) for s in (101, 202, 303, 404)]
    frames = []
    for f in range(total):
        im = night(W, H, 70, t=f, n=total, seed=4, aurora_strength=0.8)
        ice_shelf(im, 78, seed=8)
        im = im.convert("RGBA")
        px = im.load()
        # frosted panel behind the canvas
        for y in range(cy0 - 4, cy0 + 64 + 4):
            for x in range(cx0 - 4, cx0 + 64 + 4):
                edge = x in (cx0 - 4, cx0 + 67) or y in (cy0 - 4, cy0 + 67)
                if edge:
                    px[x, y] = rgba("K")
                elif B4[y % 4][x % 4] < 5:
                    px[x, y] = rgba("N")
                else:
                    px[x, y] = rgba("s1")
        built = f // STEP
        canvas = [0] * 1024
        if built >= len(cats) + 1 and f >= STEP * len(cats) + 8:
            r = f - STEP * len(cats) - 8
            sel = rolls[r] if r < SHUFFLE else pick
            canvas_img = genesis.render_token(sel)
        else:
            for li in range(min(built + 1, len(cats))):
                drop = 0
                if li == built:
                    local = f - li * STEP
                    drop = max(0, 12 - local * 4)
                    if li == 0:
                        drop = 0
                for i, v in enumerate(layers[li]):
                    if not v:
                        continue
                    if li == built and li == 0 and B4[(i // 32) % 4][(i % 32) % 4] >= (f - li * STEP + 1) * 3:
                        continue
                    y = i // 32 - drop
                    if 0 <= y < 32:
                        canvas[y * 32 + i % 32] = v
            canvas_img = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
            cp = canvas_img.load()
            for i, v in enumerate(canvas):
                if v:
                    cp[i % 32, i // 32] = pal[v - 1] + (255,)
        im.alpha_composite(q.up(canvas_img, S2), (cx0, cy0))
        # progress pips: one per category, purple once placed
        done = min(len(cats), f // STEP + (1 if f % STEP >= 3 else 0))
        for k in range(len(cats)):
            x = cx0 + 4 + k * 6
            y = cy0 + 70
            col = "P" if k < done else "g"
            for dx in range(3):
                for dy in range(3):
                    px[x + dx, y + dy] = rgba(col)
            if k < done:
                px[x + 1, y + 1] = rgba("C")
        sealed = f >= STEP * len(cats)
        if sealed:
            # ice-crystal corners snap onto the frame when the drop is sealed
            k = min(3, (f - STEP * len(cats)) // 2)
            for (ax, ay, sx, sy) in ((cx0 - 4, cy0 - 4, 1, 1), (cx0 + 67, cy0 - 4, -1, 1),
                                     (cx0 - 4, cy0 + 67, 1, -1), (cx0 + 67, cy0 + 67, -1, -1)):
                for d in range(3 + k * 2):
                    px[ax + sx * d, ay] = rgba("C")
                    px[ax, ay + sy * d] = rgba("C")
                px[ax + sx, ay + sy] = rgba("W")
        # minted siblings drift in on both sides after the shuffle
        after = f - (STEP * len(cats) + 8 + SHUFFLE)
        if after >= 0:
            for j, sel in enumerate(minis):
                appear = after - j * 3
                if appear < 0:
                    continue
                tok = genesis.render_token(sel)
                side = -1 if j % 2 == 0 else 1
                row = j // 2
                tx = (cx0 - 44) if side < 0 else (cx0 + 64 + 12)
                ty = cy0 + 6 + row * 38
                off = max(0, 10 - appear * 3) * side
                frame = Image.new("RGBA", (34, 34), rgba("K"))
                frame.alpha_composite(tok, (1, 1))
                im.alpha_composite(frame, (tx + off, ty))
        frames.append(im.convert("RGB"))
    q.export_animation(frames, "build", scale=8, fps=10, poster_index=total - 1, gif_scale=4)


if __name__ == "__main__":
    which = sys.argv[1:] or ["banner", "colony", "build"]
    for w in which:
        globals()[w]()
        print("done", w)
