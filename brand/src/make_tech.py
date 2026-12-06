"""'Technical' animation, 15 s loop.

1. An NFT is minted straight into the ice vault and the vault locks.
2. The wallet's classical (ECDSA) key tries to open it alone: blocked, frozen.
3. Qelvin builds a hash-chain (LMS / Winternitz style) signature, one block at a
   time, and an LMS key forms from it.
4. Beta rule: the LMS signature AND the linked wallet are both needed, so the
   wallet key thaws, both keys go in together and the vault opens.
5. End card (held long enough to read).

The loop seam is a dithered fade through black; the exported frame list is
rotated so the first frame (thumbnail) is a clean scene, not a fade."""
from PIL import Image

import qpix as q

W, H = 128, 72  # x8 -> 1024x576 (16:9)
N = 150         # 15 s at 10 fps
SEAM = 3        # fade-in frames at the start of the timeline
FLOOR = 52
VX, VY = 88, 22          # vault top-left (32 x 30)
SHIELD_X = 80

P = q.PAL


def rect(px, x0, y0, x1, y1, col):
    for y in range(max(0, y0), min(H, y1 + 1)):
        for x in range(max(0, x0), min(W, x1 + 1)):
            px[x, y] = col


def stamp(im, pat, x, y, cmap=None, k=1):
    px = im.load()
    for dy, row in enumerate(pat):
        for dx, v in enumerate(row):
            if v == ".":
                continue
            key = cmap.get(v, v) if cmap else v
            for sy in range(k):
                for sx in range(k):
                    X, Y = x + dx * k + sx, y + dy * k + sy
                    if 0 <= X < W and 0 <= Y < H:
                        px[X, Y] = P[key]


GEM = [
    "..KKKKK..",
    ".KcCCPPK.",
    "KcCCPPppK",
    "KKKKKKKKK",
    ".KCCPPpK.",
    "..KCPpK..",
    "...KPK...",
    "....K....",
]

KEY = [
    ".KKK.........",
    "KYYYK........",
    "KYKYKKKKKKKKK",
    "KYKYYYYYYYYYK",
    "KYYYKKKKKYKYK",
    ".KKK....KKKK.",
]

QKEY = [
    ".KKK.........",
    "KCCCK........",
    "KCKCKKKKKKKKK",
    "KCKccccccccCK",
    "KCCCKKKKKCKCK",
    ".KKK....KKKK.",
]

XMARK = [
    "RR...RR",
    ".RR.RR.",
    "..RRR..",
    ".RR.RR.",
    "RR...RR",
]


def background(t):
    im = q.sky(W, H, FLOOR)
    q.stars(im, 33, 30, t, N, FLOOR)
    px = im.load()
    for y in range(FLOOR, H):
        for x in range(W):
            d = y - FLOOR
            px[x, y] = P["c"] if d == 0 else (P["w"] if d < 3 else (P["b"] if (x * 5 + y * 3) % 17 == 0 else P["w"]))
    return im


def vault(im, door_open, label=True):
    px = im.load()
    x0, y0, x1, y1 = VX, VY, VX + 31, VY + 29
    rect(px, x0, y0, x1, y1, P["K"])
    rect(px, x0 + 1, y0 + 1, x1 - 1, y1 - 1, P["b"])
    rect(px, x0 + 1, y0 + 1, x1 - 1, y0 + 3, P["w"])          # frosty top
    for i in range(4):                                         # ice glints
        px[x0 + 3 + i, y0 + 6 + i] = P["W"]
    for x in range(x0 + 2, x1 - 1, 5):                         # icicles
        px[x, y1] = P["c"]
        px[x, y1 + 1] = P["b"]
    # door frame
    dx0, dy0, dx1, dy1 = x0 + 8, y0 + 7, x1 - 8, y1 - 5
    rect(px, dx0, dy0, dx1, dy1, P["K"])
    if door_open < 1:
        rect(px, dx0 + 1, dy0 + 1, dx1 - 1, dy1 - 1, P["N"])
        rect(px, dx0 + 1, dy0 + 1, dx1 - 1, dy0 + 1, P["B"])
        # lock dial
        cx, cy = (dx0 + dx1) // 2, (dy0 + dy1) // 2
        stamp(im, [".KKK.", "KCcCK", "KcKcK", "KCcCK", ".KKK."], cx - 2, cy - 2)
    else:
        rect(px, dx0 + 1, dy0 + 1, dx1 - 1, dy1 - 1, P["s0"])
        rect(px, dx0 - 3, dy0, dx0, dy1, P["N"])                # door swung open
        rect(px, dx0 - 3, dy0, dx0 - 3, dy1, P["K"])
    if label:
        q.draw_text_center(im, VX + 16, VY - 9, "VAULT", P["c"], shadow=P["K"])


def shield(im, t, level, flash=False):
    """Hash-patterned ice wall. level: 0..1 visible fraction (grows from the floor)."""
    px = im.load()
    top, bot = VY - 2, FLOOR - 1
    hgt = bot - top
    vis_top = bot - int(hgt * level)
    tile = ["KCCK", "CbBC", "CBbC", "KCCK"]
    for y in range(vis_top, bot + 1):
        for x in range(SHIELD_X - 2, SHIELD_X + 6):
            v = tile[(y - top) % 4][(x - SHIELD_X + 2) % 4]
            if flash:
                col = {"K": "b", "C": "W", "b": "c", "B": "c"}[v]
            else:
                wave = (y - top + t * 2) % 16 < 2
                col = {"K": "N", "C": "C" if wave else "b", "b": "B", "B": "N"}[v]
            px[x, y] = P[col]
    for y in range(vis_top, bot + 1):
        px[SHIELD_X - 3, y] = P["K"]
        px[SHIELD_X + 6, y] = P["K"]


def caption(im, text, col="W"):
    px = im.load()
    rect(px, 0, 59, W - 1, H - 1, P["K"])
    rect(px, 0, 59, W - 1, 59, P["p"])
    q.draw_text_center(im, W // 2, 62, text, P[col])


def hash_chain(im, lit, x0=3, y0=3, n=5):
    """Winternitz-style chain of hash blocks; `lit` of them glow, arrows between."""
    px = im.load()
    for i in range(n):
        bx = x0 + i * 16
        on = i < lit
        fill = "p" if on else "N"
        rect(px, bx, y0, bx + 10, y0 + 10, P["K"])
        rect(px, bx + 1, y0 + 1, bx + 9, y0 + 9, P[fill])
        rect(px, bx + 1, y0 + 1, bx + 9, y0 + 1, P["C" if on else "g"])
        q.draw_text(im, bx + 3, y0 + 3, "H", P["W"] if on else P["G"])
        if i < n - 1:
            col = P["C"] if i + 1 < lit else P["g"]
            for ax in range(bx + 12, bx + 15):
                px[ax, y0 + 5] = col
            px[bx + 13, y0 + 4] = col
            px[bx + 13, y0 + 6] = col
        if on and i == lit - 1:
            for (ax, ay) in ((bx - 1, y0 - 1), (bx + 11, y0 - 1), (bx - 1, y0 + 11), (bx + 11, y0 + 11)):
                if 0 <= ax < W and 0 <= ay < H:
                    px[ax, ay] = P["W"]


def frame(t):
    im = background(t)
    cap, cap_col = "", "W"
    ECX, ECY = SHIELD_X - 29, 30          # ECDSA key contact position
    REST = (SHIELD_X - 37, FLOOR - 12)    # where the frozen key rests

    # ---- scene 1: NFT is minted into the vault, vault locks (0-27)
    door_open = 1 if (t <= 15) or (116 <= t <= 124) else 0
    vault(im, door_open, label=True)
    if t <= 14:
        gx = int(6 + (VX + 7 - 6) * min(1, t / 13))
        gy = 28 + (1 if (t // 2) % 2 else 0)
        stamp(im, GEM, gx, gy, k=2)
        if t < 10:
            q.draw_text(im, gx + 1, gy - 9, "NFT", P["P"], shadow=P["K"])
        cap = "MINT -> YOUR PQ VAULT"
    elif t <= 27:
        cap, cap_col = "VAULT LOCKED", "c"

    # ice shield rises after the door closes, drops when both keys arrive
    level = 0.0
    if 17 <= t < 112:
        level = min(1.0, (t - 16) / 5)
    elif 112 <= t < 116:
        level = 1 - (t - 111) / 4
    if level > 0:
        shield(im, t, level, flash=(t in (38, 39)))

    # ---- scene 2: the wallet's ECDSA key alone is blocked and frozen (28-60)
    if 28 <= t <= 38:
        kx = int(-26 + (ECX + 26) * (t - 28) / 10)
        stamp(im, KEY, kx, ECY, k=2)
        q.draw_text(im, max(0, kx - 1), ECY - 9, "ECDSA", P["Y"], shadow=P["K"])
        cap, cap_col = "WALLET KEY (ECDSA)", "Y"
    elif 39 <= t <= 104:
        k = t - 39
        kx = ECX - min(8, k * 3)
        ky = min(REST[1], ECY + max(0, k - 2) * 2)
        stamp(im, KEY, kx, ky, {"Y": "w", "K": "B"}, k=2)
        px = im.load()
        if k >= 2:  # ice crystals on the frozen key
            for (cx, cy) in ((kx + 2, ky - 1), (kx + 7, ky + 1), (kx + 11, ky - 1), (kx - 1, ky + 3)):
                if 0 <= cx < W and 0 <= cy < H:
                    px[cx, cy] = P["c"]
        if k < 12 and k % 4 != 3:
            stamp(im, XMARK, SHIELD_X - 17, 15, k=2)
        if t <= 60:
            cap, cap_col = ("WALLET KEY (ECDSA)", "Y") if t <= 44 else ("ALONE: NO ACCESS", "R")

    # ---- scene 3: Qelvin builds a hash-chain signature (61-104)
    if t >= 61:
        qx = min(4, -32 + (t - 61) * 6)
        walking = qx < 4
        feet = ("stepL", "stand", "stepR", "stand")[t % 4] if walking else "stand"
        pose = "happy" if t >= 116 else "idle"
        eyes = "focus" if (68 <= t < 116 and pose == "idle") else None
        spr = q.mascot(pose, eyes=eyes, feet=feet)
        hop = [0, 2, 3, 2, 0, 0][(t - 116) % 6] if t >= 116 else (1 if walking and t % 2 == 0 else 0)
        rgba = im.convert("RGBA")
        rgba.alpha_composite(spr, (qx, FLOOR - 31 - hop))
        im = rgba.convert("RGB")
    if 66 <= t <= 115:
        lit = max(0, min(5, (t - 68) // 5 + 1))
        hash_chain(im, lit)
    if 61 <= t <= 90:
        cap, cap_col = "HASH CHAIN SIGNATURE", "C"
    if 91 <= t <= 104:
        k = min(1, (t - 91) / 8)
        kx = int(34 + (ECX - 34) * k)
        stamp(im, QKEY, kx, 28, k=2)
        q.draw_text(im, kx + 4, 19, "LMS", P["C"], shadow=P["K"])
        cap, cap_col = "LMS / NIST SP 800-208", "C"

    # ---- scene 4: beta rule, LMS signature + linked wallet together (105-124)
    if 105 <= t <= 115:
        k = t - 105
        slide = min(4, max(0, k - 4))                    # both keys push in
        gx = int(REST[0] + (ECX - REST[0]) * min(1, k / 3)) + slide
        thaw = None if k >= 3 else {"Y": "w", "K": "B"}
        stamp(im, KEY, gx, REST[1], thaw, k=2)
        stamp(im, QKEY, ECX + slide, 28, k=2)
        q.draw_text(im, ECX + slide + 4, 19, "LMS", P["C"], shadow=P["K"])
        cap, cap_col = "LMS SIG + WALLET", "C"
    if 116 <= t <= 124:
        cap, cap_col = "BOTH SIGNED: OPEN", "C"
        # the NFT floats out of the vault and over to its owner
        k = min(1, (t - 116) / 6)
        gx = int(VX + 7 + (8 - VX - 7) * k)
        gy = int(28 - 24 * k + 6 * k * (1 - k) * -4)
        stamp(im, GEM, gx, gy, k=2)
        px = im.load()
        for (sx, sy) in ((gx - 3, gy + 6), (gx + 20, gy + 2), (gx + 9, gy - 3)):
            if (t + sx) % 2 == 0 and 0 <= sx < W and 0 <= sy < H:
                px[sx, sy] = P["W"]

    # ---- scene 5: end card (125-149)
    if t >= 125:
        if t == 125:
            im = q.dither_fade(im, 0.5, P["K"])
        else:
            im = Image.new("RGB", (W, H), P["K"])
            q.stars(im, 33, 30, t, N, H)
            px = im.load()
            for (y0, y1) in ((4, 20), (23, 44), (60, 70)):   # keep text rows clear
                rect(px, 8, y0, W - 9, y1, P["K"])
            hash_chain(im, min(5, (t - 126) // 2 + 1), x0=26, y0=46, n=5)
            rgba = im.convert("RGBA")
            wm = q.wordmark()
            rgba.alpha_composite(wm, ((W - wm.width) // 2, 6))
            im = rgba.convert("RGB")
            q.draw_text_center(im, W // 2, 25, "POST-QUANTUM VAULT", P["c"], shadow=P["K"])
            q.draw_text_center(im, W // 2, 35, "NIST SP 800-208 LMS", P["W"], shadow=P["K"])
            q.draw_text_center(im, W // 2, 62, "UNAUDITED BETA", P["Y"], shadow=P["K"])
        cap = ""

    if cap:
        caption(im, cap, cap_col)

    # loop seam: fade in from / out to black
    if t < SEAM:
        im = q.dither_fade(im, 1 - (t + 1) / (SEAM + 1), P["K"])
    elif t >= N - 3:
        im = q.dither_fade(im, (t - (N - 4)) / 3, P["K"])
    return im


def main():
    frames = [frame(t) for t in range(N)]
    # Start the file on the first clean frame; the fade-in frames move to the
    # end, right after the fade-out, so the loop stays seamless.
    frames = frames[SEAM:] + frames[:SEAM]
    q.export_animation(frames, "tech", scale=8, fps=10, poster_index=100 - SEAM)


if __name__ == "__main__":
    main()
