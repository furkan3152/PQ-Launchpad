"""Shared pixel-art toolkit for the Qwaddle brand assets.

Everything here is drawn procedurally: palette, a small 5x7 pixel font,
the chunky QWADDLE wordmark glyphs and the Qelvin mascot sprite.
"""
import math
import os
import subprocess

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
BRAND = os.path.dirname(HERE)

# ---------------------------------------------------------------- palette
PAL = {
    # mascot
    "K": (10, 14, 36),      # outline / deepest navy
    "N": (28, 43, 94),      # navy back
    "B": (45, 90, 168),     # mid blue (back highlight)
    "b": (108, 180, 236),   # icy blue
    "w": (207, 233, 251),   # ice shade
    "W": (245, 251, 255),   # snow white
    "O": (255, 154, 60),    # beak / feet orange
    "o": (212, 96, 26),     # dark orange
    "P": (155, 92, 255),    # quantum purple
    "p": (91, 47, 192),     # dark purple
    "C": (63, 240, 255),    # qubit cyan glow
    "c": (184, 253, 255),   # pale cyan
    # scenery
    "s0": (7, 10, 28),
    "s1": (14, 20, 56),
    "s2": (26, 22, 80),
    "s3": (42, 29, 107),
    "a1": (43, 255, 176),   # aurora green
    "a2": (41, 199, 255),   # aurora blue
    "a3": (176, 107, 255),  # aurora violet
    "Y": (255, 210, 74),    # classical key gold
    "y": (184, 137, 30),
    "G": (138, 147, 184),   # steel grey
    "g": (75, 83, 120),
    "R": (255, 77, 109),    # blocked red
}

HEX = {k: "#%02x%02x%02x" % v for k, v in PAL.items()}


def c(key):
    return PAL[key]


def palette_image():
    """A P-mode image holding exactly the brand palette (for GIF export)."""
    cols = list(PAL.values())
    flat = []
    for col in cols:
        flat += list(col)
    flat += [0, 0, 0] * (256 - len(cols))
    im = Image.new("P", (1, 1))
    im.putpalette(flat)
    return im


# ---------------------------------------------------------------- pixel font 5x7
_F = {
    "A": [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "B": ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
    "C": [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
    "D": ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
    "E": ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
    "F": ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
    "G": [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
    "H": ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "I": ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
    "J": ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
    "K": ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
    "L": ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
    "M": ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
    "N": ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
    "O": [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "P": ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
    "Q": [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
    "R": ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
    "S": [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
    "T": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
    "U": ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "V": ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
    "W": ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
    "X": ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
    "Y": ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
    "Z": ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
    "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
    "1": [".#.", "##.", ".#.", ".#.", ".#.", ".#.", "###"],
    "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
    "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
    "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
    "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
    "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
    "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
    ".": [".", ".", ".", ".", ".", ".", "#"],
    ",": ["..", "..", "..", "..", "..", ".#", "#."],
    "!": ["#", "#", "#", "#", "#", ".", "#"],
    "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
    "'": ["#", "#", ".", ".", ".", ".", "."],
    "-": ["....", "....", "....", "####", "....", "....", "...."],
    ":": [".", "#", ".", ".", ".", "#", "."],
    "/": ["....#", "...#.", "...#.", "..#..", ".#...", ".#...", "#...."],
    "+": [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
    "=": [".....", ".....", "#####", ".....", "#####", ".....", "....."],
    ">": ["#...", ".#..", "..#.", "...#", "..#.", ".#..", "#..."],
    "<": ["...#", "..#.", ".#..", "#...", ".#..", "..#.", "...#"],
    "(": ["..#", ".#.", "#..", "#..", "#..", ".#.", "..#"],
    ")": ["#..", ".#.", "..#", "..#", "..#", ".#.", "#.."],
    "*": [".....", "#.#.#", ".###.", "#####", ".###.", "#.#.#", "....."],
    "%": ["##..#", "##.#.", "...#.", "..#..", ".#...", ".#.##", "#..##"],
    "|": [".", ".", ".", "#", ".", ".", "."],   # rendered as a middle dot
    " ": ["...", "...", "...", "...", "...", "...", "..."],
}


def text_width(s, spacing=1):
    w = 0
    for ch in s.upper():
        g = _F.get(ch, _F["?"])
        w += len(g[0]) + spacing
    return max(0, w - spacing)


def draw_text(im, x, y, s, col, shadow=None, spacing=1, max_chars=None):
    """Draw text with the 5x7 font onto an RGB(A) image. Returns end x."""
    px = im.load()
    W, H = im.size
    if max_chars is not None:
        s = s[:max_chars]
    cx = x
    for ch in s.upper():
        g = _F.get(ch, _F["?"])
        for gy, row in enumerate(g):
            for gx, v in enumerate(row):
                if v == "#":
                    if shadow is not None:
                        sx, sy = cx + gx + 1, y + gy + 1
                        if 0 <= sx < W and 0 <= sy < H:
                            px[sx, sy] = shadow
                    X, Y = cx + gx, y + gy
                    if 0 <= X < W and 0 <= Y < H:
                        px[X, Y] = col
        cx += len(g[0]) + spacing
    return cx


def draw_text_center(im, cx, y, s, col, shadow=None, max_chars=None):
    full = s if max_chars is None else s[:max_chars]
    x = cx - text_width(s) // 2
    return draw_text(im, x, y, full, col, shadow)


# ---------------------------------------------------------------- wordmark glyphs (7 wide, 10 tall)
_LOGO = {
    # Q: a ring whose tail cuts through the bottom-right and drops below the
    # baseline, so it can never be read as an O; the tail tip glows (qubit).
    "Q": [".#####..", "##...##.", "##...##.", "##...##.", "##...##.",
          "##...##.", "##.####.", "##..###.", ".######.", ".....###"],
    "W": ["##.....##", "##.....##", "##.....##", "##..#..##", "##.###.##",
          "##.###.##", "#########", ".###.###.", ".##...##.", "........."],
    "A": ["..###..", ".##.##.", "##...##", "##...##", "##...##",
          "#######", "##...##", "##...##", "##...##", "......."],
    "D": ["#####..", "##..##.", "##...##", "##...##", "##...##",
          "##...##", "##...##", "##..##.", "#####..", "......."],
    "L": ["##.....", "##.....", "##.....", "##.....", "##.....",
          "##.....", "##.....", "#######", "#######", "......."],
    "E": ["#######", "#######", "##.....", "##.....", "######.",
          "######.", "##.....", "#######", "#######", "......."],
}


def wordmark(word="QWADDLE", spacing=2, outline=True, shadow=True, glow_q=True):
    """Render the pixel wordmark on a transparent RGBA image (native pixels)."""
    gh = 10
    pad = 2
    W = sum(len(_LOGO[ch][0]) for ch in word) + (len(word) - 1) * spacing + pad * 2 + 1
    H = gh + pad * 2 + 1
    mask = Image.new("L", (W, H), 0)
    m = mask.load()
    x = pad
    for ch in word:
        g = _LOGO[ch]
        for gy, row in enumerate(g):
            for gx, v in enumerate(row):
                if v == "#":
                    m[x + gx, pad + gy] = 255
        x += len(g[0]) + spacing
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    o = out.load()
    # vertical gradient fill (rows of letter body 0..8)
    ramp = ["W", "W", "W", "c", "c", "w", "b", "b", "b", "b"]
    inside = lambda X, Y: 0 <= X < W and 0 <= Y < H and m[X, Y] == 255
    if shadow:
        for Y in range(H):
            for X in range(W):
                if inside(X - 1, Y - 1) and not inside(X, Y):
                    o[X, Y] = PAL["p"] + (255,)
    if outline:
        for Y in range(H):
            for X in range(W):
                if inside(X, Y):
                    continue
                if any(inside(X + dx, Y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    o[X, Y] = PAL["K"] + (255,)
    for Y in range(H):
        for X in range(W):
            if inside(X, Y):
                o[X, Y] = PAL[ramp[min(9, Y - pad)]] + (255,)
    if glow_q and word.startswith("Q"):
        # the Q's tail is a glowing qubit pixel
        for tx, ty in ((pad + 6, pad + 9), (pad + 7, pad + 9)):
            o[tx, ty] = PAL["C"] + (255,)
    return out


# ---------------------------------------------------------------- Qelvin sprite (32x32)
# Left half (16 columns); mirrored to make the symmetric base body.
_HALF = [
    "...............c",  # 0  ice-crystal crest tip
    ".............c.C",  # 1
    ".............CCC",  # 2
    "..........KKKKKK",  # 3
    "........KKNNNNNN",  # 4
    ".......KNNNNNNNN",  # 5
    "......KNNBBNNNNN",  # 6
    "......KNBNNNNNNN",  # 7
    ".....KNNNNWWWNNN",  # 8
    ".....KNNNWWWWWNN",  # 9
    ".....KNNWWKKWWWN",  # 10
    ".....KNNWWKKWWWN",  # 11
    ".....KNNWWWWWWWO",  # 12
    ".....KNNbWWWWWOO",  # 13
    "......KNNWWWWWWo",  # 14
    "......KNPPPPPPPP",  # 15
    ".....KNNPpPPPPPP",  # 16
    "....KNNNNppWWWWW",  # 17
    "...KNNNNWWWWWWWW",  # 18
    "..KNKNNWWWWWWWWW",  # 19
    ".KNNKNNWWWWWWWWW",  # 20
    ".KNNKNWWWWWWWWWW",  # 21
    ".KNNKNWWWWWWWWWW",  # 22
    ".KBNKNwWWWWWWWWW",  # 23
    "..KBKNwWWWWWWWWW",  # 24
    "...KKNwwWWWWWWWW",  # 25
    "....KNNwwWWWWWWW",  # 26
    "....KNNNwwwwwwww",  # 27
    ".....KNNNNNNNNNN",  # 28
    "......KKKKKKKKKK",  # 29
    ".......KOOOOK...",  # 30
    ".......KKKKKK...",  # 31
]


# Ice-crystal crest: three outlined crystal points so it stays readable on
# both dark and light backgrounds (drawn over rows 0-2, centred on col 16).
_CREST = [
    "..K.K.K..",
    ".KcKWKcK.",
    ".KCCCCCK.",
]


def _base_grid():
    g = []
    for row in _HALF:
        assert len(row) == 16, row
        g.append(list(row + row[::-1]))
    for y in range(len(_CREST)):
        g[y] = ["."] * 32
    for dy, row in enumerate(_CREST):
        for dx, v in enumerate(row):
            if v != ".":
                g[dy][12 + dx] = v
    return g


def _put(g, x, y, ch):
    if 0 <= y < len(g) and 0 <= x < len(g[0]):
        g[y][x] = ch


def _amulet(g, glow=True):
    # Bloch-sphere amulet hanging from the scarf: ring + orbit + state arrow
    pat = [
        ".KKKK.",
        "KPCCPK",
        "KCcCCK" if glow else "KPcPPK",
        "KCCcCK" if glow else "KPPcPK",
        "KPCCPK",
        ".KKKK.",
    ]
    for dy, row in enumerate(pat):
        for dx, v in enumerate(row):
            if v != ".":
                _put(g, 13 + dx, 16 + dy, v)


def _eyes(g, mode="open"):
    # eye pupils live at cols 10-11 and 20-21, rows 10-11
    if mode == "open":
        for x in (10, 11, 20, 21):
            for y in (10, 11, 12):
                _put(g, x, y, "K")
        _put(g, 10, 10, "c")
        _put(g, 20, 10, "c")
    elif mode == "blink":
        for x in (10, 11, 20, 21):
            _put(g, x, 10, "W")
            _put(g, x, 11, "K")
    elif mode == "happy":  # ^ ^ shaped
        for x in (10, 11, 20, 21):
            _put(g, x, 10, "W")
            _put(g, x, 11, "W")
        for (x, y) in ((9, 11), (10, 10), (11, 10), (12, 11),
                       (19, 11), (20, 10), (21, 10), (22, 11)):
            _put(g, x, y, "K")
    elif mode == "focus":  # determined look
        for x in (10, 11, 20, 21):
            for y in (10, 11, 12):
                _put(g, x, y, "K")
        _put(g, 11, 10, "c")
        _put(g, 21, 10, "c")
        for x in (9, 10, 11, 12):
            _put(g, x, 9, "N")
        for x in (19, 20, 21, 22):
            _put(g, x, 9, "N")


def _cheeks(g):
    _put(g, 8, 13, "P")
    _put(g, 23, 13, "P")


def _erase_flipper(g, side):
    """Remove the side flipper (cols 1-3 or 28-30) and close the body outline."""
    cols = (1, 2, 3) if side == "L" else (28, 29, 30)
    for y in range(18, 26):
        for x in cols:
            g[y][x] = "."
    edge = 4 if side == "L" else 27
    for y in range(19, 26):
        g[y][edge] = "K"
    inner = 5 if side == "L" else 26
    for y in range(19, 25):
        if g[y][inner] in "KN":
            g[y][inner] = "N"


def _raised_flipper(g, side, phase=0):
    """A flipper lifted up for a wave. phase 0/1 changes the angle."""
    if side == "R":
        pats = {
            0: (11, ["....KK.", "...KBNK", "...KNNK", "..KNNK.", ".KNNNK.",
                     "KNNNK..", "NNNK...", "NNK...."]),
            1: (10, ["...KK..", "..KBNK.", "..KNNK.", "..KNNK.", "..KNNK.",
                     ".KNNNK.", ".KNNK..", "KNNNK..", "NNNK..."]),
        }
        oy, pat = pats[phase]
        for dy, row in enumerate(pat):
            for dx, v in enumerate(row):
                if v != ".":
                    _put(g, 25 + dx, oy + dy, v)
    else:
        mirror = [row[::-1] for row in g]
        _raised_flipper(mirror, "R", phase)
        for y in range(len(g)):
            g[y] = mirror[y][::-1]


def _feet(g, mode="stand"):
    for y in (30, 31):
        for x in range(32):
            g[y][x] = "."
    L, R = 7, 19
    liftL = mode == "stepL"
    liftR = mode == "stepR"
    for x0, lift in ((L, liftL), (R, liftR)):
        if lift:
            for dx, v in enumerate("KOOOOK"):
                _put(g, x0 + dx, 29, v)
            for dx, v in enumerate("KKKKKK"):
                _put(g, x0 + dx, 30, v)
        else:
            for dx, v in enumerate("KOOOOK"):
                _put(g, x0 + dx, 29, v)
            for dx, v in enumerate("KOooOK"):
                _put(g, x0 + dx, 30, v)
            for dx, v in enumerate(".KKKK."):
                if v != ".":
                    _put(g, x0 + dx, 31, v)


def _shield(g):
    """Holds a hexagonal hash-lattice ice shield in front of the right flipper."""
    pat = [
        "...KKKK...",
        "..KCbbCK..",
        ".KbCbbCbK.",
        "KbbbCCbbbK",
        "KCCCbbCCCK",
        "KbbbCCbbbK",
        ".KbCbbCbK.",
        "..KCbbCK..",
        "...KKKK...",
    ]
    ox, oy = 21, 17
    for dy, row in enumerate(pat):
        for dx, v in enumerate(row):
            if v != ".":
                _put(g, ox + dx, oy + dy, v)


def mascot_grid(pose="idle", eyes=None, feet="stand", wave_phase=0, glow=True):
    g = _base_grid()
    _amulet(g, glow)
    _feet(g, feet)
    if pose == "idle":
        _eyes(g, eyes or "open")
    elif pose == "wave":
        _erase_flipper(g, "R")
        _raised_flipper(g, "R", wave_phase)
        _eyes(g, eyes or "happy")
        _cheeks(g)
    elif pose == "happy":
        _erase_flipper(g, "L")
        _erase_flipper(g, "R")
        _raised_flipper(g, "L", 0)
        _raised_flipper(g, "R", 0)
        _eyes(g, eyes or "happy")
        _cheeks(g)
    elif pose == "shield":
        _erase_flipper(g, "R")
        _eyes(g, eyes or "focus")
        _shield(g)
    elif pose == "think":
        # pupils shifted up and to the right: looking up at the sky
        _eyes(g, eyes or "open")
        for x in (10, 11, 20, 21):
            for y in (10, 11, 12):
                _put(g, x, y, "W")
        for x in (11, 12, 21, 22):
            for y in (9, 10, 11):
                _put(g, x, y, "K")
        _put(g, 11, 9, "c")
        _put(g, 21, 9, "c")
    return g


def grid_to_image(g, transparent=True, bg=None):
    h, w = len(g), len(g[0])
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0) if transparent else (bg or PAL["s1"]) + (255,))
    px = im.load()
    for y in range(h):
        for x in range(w):
            v = g[y][x]
            if v != ".":
                px[x, y] = PAL[v] + (255,)
    return im


def mascot(pose="idle", **kw):
    return grid_to_image(mascot_grid(pose, **kw))


# ---------------------------------------------------------------- helpers
def up(im, k):
    return im.resize((im.width * k, im.height * k), Image.NEAREST)


def paste(dst, src, x, y, flip=False):
    if flip:
        src = src.transpose(Image.FLIP_LEFT_RIGHT)
    dst.alpha_composite(src, (int(x), int(y))) if dst.mode == "RGBA" else dst.paste(src, (int(x), int(y)), src)


def save_png(im, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, optimize=True)


def bayer4():
    return [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]


B4 = bayer4()


def dither_fade(im, amount, col=PAL["s0"]):
    """Ordered-dither fade toward a colour. amount in [0,1]."""
    if amount <= 0:
        return im
    out = im.copy()
    px = out.load()
    thr = amount * 16
    for y in range(out.height):
        row = B4[y % 4]
        for x in range(out.width):
            if row[x % 4] < thr:
                px[x, y] = col if out.mode == "RGB" else col + (255,)
    return out


def export_animation(frames, name, scale=6, fps=10, poster_index=None, gif_scale=None):
    """frames: list of RGB native-resolution images. Writes GIF, MP4 and poster PNG."""
    outdir = os.path.join(BRAND, "animations")
    os.makedirs(outdir, exist_ok=True)
    gs = gif_scale or scale
    pal = palette_image()
    gif_frames = []
    for f in frames:
        p = f.convert("RGB").quantize(palette=pal, dither=Image.Dither.NONE)
        gif_frames.append(p.resize((f.width * gs, f.height * gs), Image.NEAREST))
    gif_path = os.path.join(outdir, name + ".gif")
    gif_frames[0].save(gif_path, save_all=True, append_images=gif_frames[1:],
                       duration=int(1000 / fps), loop=0, optimize=False, disposal=1)
    W, H = frames[0].width * scale, frames[0].height * scale
    mp4_path = os.path.join(outdir, name + ".mp4")
    cmd = ["ffmpeg", "-y", "-loglevel", "error",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "%dx%d" % (W, H), "-r", str(fps), "-i", "-",
           "-vf", "fps=30", "-c:v", "libx264", "-preset", "slow", "-crf", "14",
           "-tune", "animation", "-pix_fmt", "yuv420p", "-profile:v", "high",
           "-movflags", "+faststart", "-map_metadata", "-1", mp4_path]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for f in frames:
        proc.stdin.write(up(f.convert("RGB"), scale).tobytes())
    proc.stdin.close()
    proc.wait()
    if poster_index is None:
        poster_index = len(frames) // 2
    save_png(up(frames[poster_index].convert("RGB"), scale), os.path.join(outdir, name + "-poster.png"))
    return gif_path, mp4_path


# ---------------------------------------------------------------- scenery
def lerp(a, b, t):
    return a + (b - a) * t


def sky(W, H, horizon):
    """Banded, dithered night sky."""
    im = Image.new("RGB", (W, H), PAL["s0"])
    px = im.load()
    bands = ["s0", "s1", "s2", "s3"]
    for y in range(horizon):
        t = y / max(1, horizon - 1) * (len(bands) - 1)
        i = min(len(bands) - 2, int(t))
        f = t - i
        for x in range(W):
            px[x, y] = PAL[bands[i + 1]] if B4[y % 4][x % 4] < f * 16 else PAL[bands[i]]
    return im


def stars(im, seed, count, t, n, horizon):
    import random
    r = random.Random(seed)
    px = im.load()
    for i in range(count):
        x, y = r.randrange(im.width), r.randrange(horizon - 4)
        ph = r.random()
        k = r.choice((1, 2))
        v = math.sin(2 * math.pi * (k * t / n + ph))
        if v > 0.55:
            px[x, y] = PAL["W"]
            if v > 0.9 and r.random() < 0.6:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    if 0 <= x + dx < im.width and 0 <= y + dy < im.height:
                        px[x + dx, y + dy] = PAL["b"]
        elif v > -0.3:
            px[x, y] = PAL["b"]


def aurora(im, t, n, top, height, strength=1.0):
    """Animated curtain aurora built from vertical dithered streaks."""
    px = im.load()
    W = im.width
    for x in range(W):
        ph = 2 * math.pi * t / n
        base = top + 6 * math.sin(x / 17.0 + ph) + 3 * math.sin(x / 7.0 - 2 * ph)
        length = height * (0.55 + 0.45 * math.sin(x / 11.0 + 3 * ph) * math.sin(x / 29.0 - ph))
        length *= strength
        if length < 2:
            continue
        for k in range(int(length)):
            y = int(base + k)
            if y < 0 or y >= im.height:
                continue
            f = k / length
            if f < 0.15:
                col = "a1"
            elif f < 0.5:
                col = "a2"
            else:
                col = "a3"
            density = 1.0 - f * 0.9
            if B4[y % 4][x % 4] < density * 16 * (0.6 + 0.4 * math.sin(x * 0.9 + ph * 2)):
                px[x, y] = PAL[col]


def snow(im, t, n, count, seed=7, top=0, bottom=None, cols=("W", "w")):
    import random
    r = random.Random(seed)
    px = im.load()
    H = (bottom or im.height) - top
    for i in range(count):
        x0 = r.randrange(im.width)
        y0 = r.randrange(H)
        k = r.choice((1, 1, 2))
        sway = r.choice((1, 2))
        m = r.choice((1, 2, 3))
        y = top + int((y0 + t * H * k / n) % H)
        x = int((x0 + sway * math.sin(2 * math.pi * (m * t / n) + i)) % im.width)
        col = PAL[cols[i % len(cols)]]
        px[x, y] = col
        if i % 5 == 0 and 0 < x < im.width - 1:
            px[x + 1, y] = PAL["w"]
