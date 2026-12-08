"""Aurora Seals: round sleepy seals under aurora skies (art for gen.py).

Layers, bottom first: Sky, Ground, Fur, Eyes, Snout, Headwear, Cozy.
Every seal shares one round body, so every trait fits every fur.
"""
import math

from gen import N, G, outline, ellipse_mask, shade, vgrad, sparkle

INK = "#1e1a3c"  # outline: dusky indigo
WHITE = "#ffffff"

NAME = "Aurora Seals"
SYMBOL = "ASEAL"
DESCRIPTION = (
    "444 round, sleepy seals napping on the ice under the northern lights. Hand-placed 32x32 "
    "pixel art, every layer stored on-chain. A free partner drop on the Qwaddle testnet by the "
    "Aurora Seals studio. Please do not wake them."
)


# ---------------------------------------------------------------- body
def body_mask():
    return ellipse_mask(15.5, 21.0, 11.5, 9.0, p=2.15)


FLIPPER = [(4, 25), (3, 26), (4, 26), (2, 27), (3, 27), (4, 27), (3, 28), (4, 28)]


def belly_mask():
    return ellipse_mask(15.5, 26.5, 7.5, 4.0)


def muzzle_mask():
    return ellipse_mask(15.5, 21.5, 3.6, 2.1)


FURS = [
    # name, weight, hi, mid, lo, belly, muzzle
    ("Harp White", 1500, "#ffffff", "#eef4fb", "#b9c8dc", "#ffffff", "#ffffff"),
    ("Silver", 1300, "#eef2f8", "#c4ccdb", "#8791ab", "#e2e8f2", "#eef2f8"),
    ("Harbor Spots", 1200, "#d6dae2", "#a8aebf", "#6f7690", "#d0d4de", "#e0e4ec"),
    ("Cocoa", 1000, "#e0b898", "#b07c58", "#744a32", "#e6c8ac", "#f0d8c0"),
    ("Blush", 900, "#fff0f6", "#ffd0e2", "#e294b4", "#fff4f8", "#fff8fb"),
    ("Leopard", 800, "#e4e8ee", "#c2c8d4", "#868ea6", "#e4e8ee", "#eef0f4"),
    ("Midnight", 700, "#8a90c0", "#5c6296", "#373c6a", "#787eb0", "#a0a6d4"),
    ("Mint", 600, "#e4fff4", "#b4f0d8", "#6cc4a8", "#e8fff6", "#f2fffa"),
    ("Starfur", 300, "#6a60b8", "#46408e", "#2c2866", "#58509e", "#8a82cc"),
    ("Aurora", 150, "#c8fff0", "#6ae8c8", "#3a8ab8", "#e0fff6", "#e8fffa"),
    ("Golden", 50, "#fff4b8", "#f4c84a", "#b8862c", "#fff0b0", "#fff8d8"),
]


def fur(name, hi, mid, lo, belly, muzzle):
    m = body_mask()
    flips = set(FLIPPER) | {(31 - x, y) for x, y in FLIPPER}
    g = G()
    for p in flips:
        g.set(p[0], p[1], lo)
    shade(m, hi, mid, lo, g, hi_rows=1)
    b = belly_mask() & m
    for (x, y) in b:
        if (x, y + 1) in m and g.get(x, y) != lo:
            g.set(x, y, belly)
    for p in muzzle_mask():
        g.set(p[0], p[1], muzzle)
    if name == "Harbor Spots":
        for x, y in ((8, 15), (10, 13), (21, 14), (23, 17), (7, 20), (24, 22), (12, 26), (20, 27), (18, 13)):
            g.set(x, y, lo)
    if name == "Leopard":
        for x, y in ((8, 15), (9, 14), (21, 13), (22, 14), (24, 19), (7, 21), (8, 22), (11, 27), (20, 26), (21, 26), (16, 13)):
            g.set(x, y, "#4a4f66")
    if name == "Starfur":
        for x, y in ((9, 14), (20, 13), (24, 18), (7, 22), (13, 27), (22, 26), (15, 13)):
            g.set(x, y, "#ffe27a" if (x + y) % 3 else WHITE)
    if name == "Aurora":  # the northern lights in the fur, green on top to violet below
        for (x, y) in m:
            if g.get(x, y) == mid:
                g.set(x, y, "#6ae8c8" if y < 17 else "#6ad0e8" if y < 21 else "#8aa8ff" if y < 25 else "#b48aff")
    if name == "Golden":
        sparkle(g, 9, 15, "#fff4b8", WHITE)
        sparkle(g, 23, 24, "#fff4b8", WHITE)
    outline(g, INK)
    return g


# ---------------------------------------------------------------- sky
RAY = [3, 5, 4, 6, 3, 4, 5, 3, 6, 4, 3, 5, 4, 6, 5, 3]


def aurora(g, base, amp, period, phase, cols, length=5):
    """A curtain: a bright hem at y = base + amp*sin(...) with rays of varied length above it."""
    for x in range(N):
        hem = int(round(base + amp * math.sin(2 * math.pi * x / period + phase)))
        ray = max(2, length - 3 + RAY[(x + int(phase * 7)) % len(RAY)] // 2 + (1 if RAY[x % len(RAY)] > 4 else 0))
        for k in range(ray):
            c = cols[min(len(cols) - 1, k * len(cols) // ray)]
            g.set(x, hem - k, c)


def sky(name):
    g = G()
    stars = ((2, 2), (6, 9), (11, 4), (19, 1), (24, 7), (29, 3), (27, 12), (4, 15), (13, 11), (30, 17))
    if name == "Green Aurora":
        vgrad(g, [(0, 7, "#0c1238"), (8, 15, "#141c4c"), (16, 31, "#1c2a5e")])
        for x, y in stars:
            g.set(x, y, "#c8e0ff")
        aurora(g, 10, 2, 22, 0.3, ["#7affc8", "#3ce8a0", "#28b088", "#1e6a72"], length=7)
    elif name == "Violet Aurora":
        vgrad(g, [(0, 7, "#120a30"), (8, 15, "#1c1244"), (16, 31, "#261a58")])
        for x, y in stars:
            g.set(x, y, "#e8d8ff")
        aurora(g, 9, 2, 18, 1.4, ["#ffb0f0", "#d07aff", "#9a4ae8", "#4a2a8a"], length=7)
    elif name == "Twin Aurora":
        vgrad(g, [(0, 7, "#0a1030"), (8, 15, "#121a44"), (16, 31, "#18245a")])
        for x, y in stars:
            g.set(x, y, "#c8e0ff")
        aurora(g, 6, 1, 16, 0.0, ["#d07aff", "#9a4ae8", "#4a2a8a"], length=5)
        aurora(g, 12, 2, 24, 2.0, ["#7affc8", "#3ce8a0", "#28b088", "#1e6a72"], length=6)
    elif name == "Starry Night":
        vgrad(g, [(0, 9, "#080c26"), (10, 19, "#0e1636"), (20, 31, "#152048")])
        for i, (x, y) in enumerate(stars + ((8, 6), (16, 3), (22, 10), (1, 11), (26, 1))):
            g.set(x, y, "#ffe8a8" if i % 4 == 0 else "#c8d8ff")
        sparkle(g, 23, 4, "#6a7ab8", "#ffffff")
        sparkle(g, 7, 12, "#4a5a98", "#ffe8a8")
    elif name == "Full Moon":
        vgrad(g, [(0, 9, "#101838"), (10, 19, "#18244c"), (20, 31, "#1e2e5c")])
        for x, y in stars[:6]:
            g.set(x, y, "#c8d8ff")
        for (x, y) in ellipse_mask(23.5, 6.5, 4.6, 4.6):
            g.set(x, y, "#fff6d8")
        for x, y in ((22, 5), (25, 8), (21, 8), (24, 4)):
            g.set(x, y, "#ead8b0")
        for (x, y) in ellipse_mask(23.5, 6.5, 5.6, 5.6) - ellipse_mask(23.5, 6.5, 4.6, 4.6):
            if (x + y) % 2 == 0:
                g.set(x, y, "#3a4a7a")
    elif name == "Pink Dawn":
        vgrad(g, [(0, 4, "#3a2a6a"), (5, 9, "#7a3a8a"), (10, 14, "#d0608a"), (15, 19, "#ff9a8a"), (20, 31, "#ffc8a0")])
        for x, y in ((4, 2), (13, 1), (27, 3)):
            g.set(x, y, "#ffd8f0")
        aurora(g, 7, 1, 20, 0.8, ["#ffd0f0", "#ff9ad8", "#c86ab8"], length=4)
    elif name == "Polar Day":
        vgrad(g, [(0, 9, "#7ac8f0"), (10, 19, "#a2dcf6"), (20, 31, "#cceefc")])
        for (x, y) in ellipse_mask(5.5, 5.5, 3.2, 3.2):
            g.set(x, y, "#fff4b0")
        for x, y in ((5, 0), (5, 11), (0, 5), (11, 5), (1, 1), (9, 9), (9, 1), (1, 9)):
            g.set(x, y, "#fff8d0")
        for x0, y0 in ((18, 4), (24, 9)):
            g.stamp(x0, y0, [".WWW..", "WWWWWW"], {"W": WHITE})
    elif name == "Snowfall":
        vgrad(g, [(0, 9, "#3a4a7a"), (10, 19, "#4a5c8e"), (20, 31, "#5a6ea0")])
        for i in range(40):
            x = (i * 13 + 5) % 32
            y = (i * 7 + i // 5) % 30
            g.set(x, y, WHITE if i % 3 else "#c8d8f0")
    elif name == "Meteor Shower":
        vgrad(g, [(0, 9, "#080a24"), (10, 19, "#100f34"), (20, 31, "#181844")])
        for x, y in stars:
            g.set(x, y, "#c8d0ff")
        for x0, y0, ln in ((4, 1, 5), (18, 3, 4), (26, 0, 4), (10, 8, 3)):
            for k in range(ln):
                g.set(x0 - k, y0 + k // 1, "#ffffff" if k == 0 else "#ffd27a" if k < 2 else "#b46a8a")
        aurora(g, 13, 1, 30, 0.5, ["#3ce8a0", "#28b088", "#1e6a72"], length=4)
    elif name == "Aurora Storm":
        vgrad(g, [(0, 31, "#0a0a2a")])
        aurora(g, 5, 1, 14, 0.0, ["#ffb0f0", "#d07aff", "#9a4ae8"], length=5)
        aurora(g, 10, 2, 20, 1.0, ["#8ae8ff", "#3ab8e8", "#2a6aa8"], length=5)
        aurora(g, 15, 2, 26, 2.2, ["#7affc8", "#3ce8a0", "#28b088"], length=5)
        for x, y in ((3, 1), (28, 2), (14, 0)):
            g.set(x, y, WHITE)
    return g


SKIES = [
    ("Green Aurora", 1800),
    ("Violet Aurora", 1300),
    ("Starry Night", 1200),
    ("Twin Aurora", 1000),
    ("Full Moon", 900),
    ("Pink Dawn", 900),
    ("Snowfall", 800),
    ("Polar Day", 700),
    ("Meteor Shower", 300),
    ("Aurora Storm", 100),
]


# ---------------------------------------------------------------- ground (in front of the sky, behind the seal)
def ground(name):
    g = G()
    if name == "Ice Floe":
        g.rect(0, 26, 31, 31, "#e8f4fc")
        g.hline(0, 31, 26, "#ffffff")
        g.rect(0, 30, 31, 31, "#b8d4ea")
        for x in (3, 9, 22, 28):
            g.set(x, 28, "#c8e0f2")
    elif name == "Snowbank":
        for x in range(N):
            top = 24 + (1 if 6 <= x <= 25 else 0) + (1 if 10 <= x <= 21 else 0) - (1 if x in (1, 2, 29, 30) else 0)
            g.rect(x, top, x, 31, "#f6fbff")
            g.set(x, top, WHITE)
        for x, y in ((4, 28), (5, 28), (26, 29), (27, 29), (15, 30)):
            g.set(x, y, "#d4e4f2")
    elif name == "Open Water":
        g.rect(0, 25, 31, 31, "#2a5a8e")
        for y in (26, 28, 30):
            for x in range((y // 2) % 4, N, 4):
                g.set(x, y, "#4a86b8")
                g.set(x + 1, y, "#4a86b8")
        g.rect(2, 27, 29, 31, "#e8f4fc")
        g.hline(2, 29, 27, WHITE)
        g.rect(2, 31, 29, 31, "#b8d4ea")
    elif name == "Cracked Ice":
        g.rect(0, 26, 31, 31, "#cfe6f6")
        g.hline(0, 31, 26, "#eef8ff")
        for x, y in ((2, 27), (3, 28), (4, 28), (5, 29), (26, 27), (27, 28), (28, 28), (29, 29), (30, 30), (6, 30), (14, 31), (15, 30)):
            g.set(x, y, "#5a8ab8")
    elif name == "Blanket Fort":
        g.rect(0, 26, 31, 31, "#e86a7a")
        for y in range(26, 32):
            for x in range(N):
                if (x // 3 + y // 3) % 2 == 0:
                    g.set(x, y, "#ffd8de")
        g.hline(0, 31, 26, "#ff9aa8")
    elif name == "Glowing Ice":
        g.rect(0, 26, 31, 31, "#b8fff4")
        g.hline(0, 31, 26, WHITE)
        for x in range(0, N, 3):
            g.set(x, 28 + x % 2, "#6ae8d8")
            g.set(x + 1, 30, "#e0fffa")
    return g


GROUNDS = [
    ("Ice Floe", 3200),
    ("Snowbank", 2500),
    ("Open Water", 1800),
    ("Cracked Ice", 1500),
    ("Blanket Fort", 700),
    ("Glowing Ice", 300),
]


# ---------------------------------------------------------------- eyes
EL, ER = 9, 19  # left edge of the left / right eye stamp (4 wide), rows 17..19


def pair(g, rows, cm, x0=EL, y0=17, mirror_right=False):
    g.stamp(x0, y0, rows, cm)
    if mirror_right:
        g.stamp(x0, y0, rows, cm, mirror=True)
    else:
        g.stamp(ER, y0, rows, cm)


def eyes(name):
    g = G()
    k = INK
    if name == "Sleepy":
        pair(g, ["k..k", ".kk."], {"k": k}, y0=18)
    elif name == "Dozing":
        pair(g, ["kkkk", ".kk."], {"k": k}, y0=18)
    elif name == "Wide Awake":
        pair(g, [".kk.", "khkk", "kkkk", ".kk."], {"k": k, "h": WHITE}, y0=16)
    elif name == "Sparkly":
        pair(g, [".kk.", "khkk", "kkhk", ".kk."], {"k": k, "h": WHITE}, y0=16)
    elif name == "Wink":
        g.stamp(EL, 16, [".kk.", "khkk", "kkkk", ".kk."], {"k": k, "h": WHITE})
        g.stamp(ER, 18, ["kkkk", ".kk."], {"k": k})
        g.set(ER + 3, 17, k)
    elif name == "Teary":
        pair(g, [".kk.", "khkk", "kkkk", ".kT."], {"k": k, "h": WHITE, "T": "#6ad0ff"}, y0=16)
        g.set(EL + 2, 20, "#6ad0ff")
        g.set(ER + 2, 20, "#6ad0ff")
    elif name == "Hearts":
        pair(g, ["RR.RR", "RhRRR", ".RRR.", "..R.."], {"R": "#ff4d7a", "h": "#ffc0d0"}, x0=8, y0=16, mirror_right=True)
    elif name == "Starry":
        pair(g, [".Y..", "YYY.", ".Y.."], {"Y": "#ffd23a"}, y0=17)
        for x0 in (EL, ER):
            g.set(x0 + 1, 18, WHITE)
    elif name == "Sleep Mask":
        g.rect(5, 16, 26, 19, "#9a7ad8")
        g.hline(5, 26, 16, "#b89aff")
        for x0 in (EL, ER):
            g.stamp(x0, 17, ["W..W", ".WW."], {"W": "#ffe8ff"})
        g.hline(3, 4, 17, "#9a7ad8")
        g.hline(27, 28, 17, "#9a7ad8")
    elif name == "Aurora Glow":
        pair(g, [".gg.", "gwgg", "gggg", ".gg."], {"g": "#3cffb0", "w": "#e8fff8"}, y0=16)
    return g


EYE_WEIGHTS = [
    ("Sleepy", 2600),
    ("Dozing", 1500),
    ("Wide Awake", 1500),
    ("Sparkly", 1100),
    ("Wink", 900),
    ("Teary", 700),
    ("Hearts", 600),
    ("Sleep Mask", 500),
    ("Starry", 400),
    ("Aurora Glow", 150),
]


# ---------------------------------------------------------------- snout (nose, mouth, whiskers)
def snout(name):
    g = G()
    k = INK
    nose = [(15, 20), (16, 20), (15, 21), (16, 21)]
    whisk = "#8a90a8"
    for x, y in nose:
        g.set(x, y, k)
    g.set(15, 20, "#4a4470")
    if name != "Frosty Whiskers":
        for x, y in ((12, 21), (13, 22), (19, 22), (18, 21)):
            g.set(x, y, whisk)
    if name == "Classic":
        g.stamp(14, 22, ["k..k", ".kk."], {"k": k})
    elif name == "Smile":
        g.stamp(13, 22, ["k....k", ".kkkk."], {"k": k})
    elif name == "Yawn":
        g.stamp(14, 22, [".kk.", "kPPk", "kPPk", ".kk."], {"k": k, "P": "#ff7a9a"})
    elif name == "Blep":
        g.stamp(14, 22, ["kkkk", ".PP.", ".PP."], {"k": k, "P": "#ff7a9a"})
    elif name == "Snore Bubble":
        g.stamp(14, 22, ["k..k", ".kk."], {"k": k})
        t = G()
        for (x, y) in ellipse_mask(20.5, 21.0, 2.6, 2.6):
            t.set(x, y, "#c8f0ff")
        t.set(19, 20, WHITE)
        t.set(20, 19, WHITE)
        for (x, y) in ellipse_mask(20.5, 21.0, 3.4, 3.4) - ellipse_mask(20.5, 21.0, 2.6, 2.6):
            t.set(x, y, "#6ab8e0")
        g.over(t)
    elif name == "Fish Snack":
        g.stamp(14, 22, ["kkkk"], {"k": k})
        t = G()
        t.stamp(16, 22, [".FFF.F", "FEFFFF", ".FFF.F"], {"F": "#ff9a3c", "E": k})
        outline(t, k, diag=False)
        g.over(t)
    elif name == "Frosty Whiskers":
        g.stamp(14, 22, ["k..k", ".kk."], {"k": k})
        for x, y in ((12, 21), (11, 21), (10, 20), (12, 22), (11, 23), (10, 23)):
            g.setm(x, y, "#e0f8ff")
        g.setm(9, 20, WHITE)
    return g


SNOUTS = [
    ("Classic", 2800),
    ("Smile", 1800),
    ("Yawn", 1100),
    ("Blep", 1100),
    ("Snore Bubble", 1000),
    ("Fish Snack", 600),
    ("Frosty Whiskers", 300),
]


# ---------------------------------------------------------------- headwear (top of the head, y 3..13)
def headwear(name):
    g = G()
    if name == "None":
        return g
    t = G()
    if name == "Nightcap":
        t.stamp(9, 7, ["..........WW..", "......BBBBWW..", "....BBBbBBB...", "...BBBBBBBBB..", "..BbBBBBBBbBB.", ".WWWWWWWWWWWW.", ".WcWcWcWcWcWc."],
                {"B": "#4a6ad8", "b": "#ffe27a", "W": WHITE, "c": "#c8dcf0"})
    elif name == "Bobble Hat":
        t.stamp(10, 7, ["....WW....", "...WWWW...", "..GGGGGG..", ".GGgGGgGG.", "GGGGGGGGGG", "GgGGgGGgGG", "WcWcWcWcWc"],
                {"W": WHITE, "c": "#c8dcf0", "G": "#3ab87a", "g": "#a8f0c8"})
    elif name == "Earmuffs":
        for x in range(8, 24):
            y = 12 if 10 <= x <= 21 else 13
            t.set(x, y, "#5a5f88")
        for x0 in (4, 24):
            t.stamp(x0, 13, [".PP.", "PPPP", "PpPP", ".PP."], {"P": "#ff8ac0", "p": "#ffd0e8"})
    elif name == "Snow Drift":
        t.stamp(10, 10, ["...WW.....", "..WWWW.WW.", ".WWWWWWWWw", "WWWWWWWwww"], {"W": WHITE, "w": "#c8dcf0"})
    elif name == "Sailor Cap":
        t.stamp(10, 10, ["..WWWWWW..", ".WWWWWWWW.", "WWWWYYWWWW", "BBBBBBBBBB"], {"W": WHITE, "B": "#2a4ab8", "Y": "#ffcf3a"})
    elif name == "Icicle Tiara":
        t.stamp(10, 11, ["C...C...C.", "CC.CcC.CC.", "CCCCCCCCCC"], {"C": "#8ae8ff", "c": WHITE})
    elif name == "Sleep Cloud":
        c = G()
        c.stamp(16, 2, [".WWW.WW..", "WWWWWWWW.", ".WWWWWWW."], {"W": WHITE})
        outline(c, "#8a9ac8", diag=False)
        c.stamp(18, 3, ["Z.z"], {"Z": "#4a5a98", "z": "#4a5a98"})
        c.set(25, 0, "#c8d8f0")
        c.set(27, 1, "#c8d8f0")
        g.over(c)
        return g
    elif name == "Flower Crown":
        t.hline(10, 21, 13, "#3ab87a")
        for i, x in enumerate(range(9, 23, 3)):
            col = ("#ff8ac0", "#ffd23a", "#8ae8ff", "#b48aff", "#ff8ac0")[i]
            t.stamp(x, 11, [".C.", "CYC", ".C."], {"C": col, "Y": "#fff4b8" if col != "#ffd23a" else "#ff9a3c"})
    elif name == "Star Halo":
        h = G()
        for x in range(10, 22):
            y = 8 if 12 <= x <= 19 else 9
            h.set(x, y, "#fff4c0")
            h.set(x, y - 1, "#ffd23a" if x % 3 else WHITE)
        g.over(h)
        return g
    outline(t, INK)
    g.over(t)
    return g


HEADWEAR = [
    ("None", 2800),
    ("Nightcap", 1500),
    ("Bobble Hat", 1100),
    ("Earmuffs", 1000),
    ("Snow Drift", 900),
    ("Sailor Cap", 700),
    ("Flower Crown", 600),
    ("Sleep Cloud", 500),
    ("Icicle Tiara", 250),
    ("Star Halo", 100),
]


# ---------------------------------------------------------------- cozy (held in front of the belly)
def cozy(name):
    g = G()
    if name == "None":
        return g
    t = G()
    if name == "Hot Cocoa":
        t.stamp(13, 24, [".SS.S.", "MMMMM.", "MCCMMM", "MMMMMM"[:5] + "M", "MMMMM.", ".mmm.."],
                {"S": "#e8f0ff", "M": "#ff6a5a", "C": WHITE, "m": "#c04a40"})
    elif name == "Plush Fish":
        t.stamp(11, 25, ["..FFFF..F", ".FFFFFFFF", "FEFFFFF.F", ".FFFFFF.."], {"F": "#ffa86a", "E": INK})
        t.set(13, 26, "#ffd0a8")
    elif name == "Scarf":
        for x in range(5, 27):
            y = 24 if 9 <= x <= 22 else 23
            t.set(x, y, "#e8363a")
            t.set(x, y + 1, "#e8363a" if 6 <= x <= 25 else None)
        for x in range(6, 26, 3):
            t.set(x, 24 if 9 <= x <= 22 else 23, WHITE)
        t.rect(20, 26, 22, 28, "#e8363a")
        t.hline(20, 22, 29, WHITE)
        t.set(21, 27, WHITE)
    elif name == "Knit Blanket":
        for (x, y) in body_mask():
            if y >= 25:
                t.set(x, y, "#5a7ae8" if (x // 2 + y // 2) % 2 else "#8aa8ff")
        for x in range(3, 29):
            if t.get(x, 25):
                t.set(x, 25, "#ffe27a")
    elif name == "Snowball":
        t.stamp(13, 25, [".WWW.", "WWWWw", "WWWww", ".www."], {"W": WHITE, "w": "#c8dcf0"})
        t.set(14, 26, "#f0f8ff")
    elif name == "Lantern":
        t.stamp(14, 24, [".KK.", "KYYK", "KYyK", "KYYK", "KKKK"], {"K": "#5a4a3a", "Y": "#ffe27a", "y": "#ff9a3c"})
        g.set(13, 26, "#fff4b8")
        g.set(18, 26, "#fff4b8")
    elif name == "Starfish Pal":
        t.stamp(13, 25, ["..S..", "SSSSS", ".SsS.", ".S.S."], {"S": "#ff8a5a", "s": "#ffd0a0"})
        t.set(14, 26, INK)
        t.set(16, 26, INK)
    elif name == "Hot Water Bottle":
        t.stamp(13, 24, ["..KK..", ".PPPP.", "PPpPPP", "PPPPpP", "PpPPPP", ".PPPP."], {"K": "#5a4a6a", "P": "#ff7ab0", "p": "#ffc8e0"})
    elif name == "Crystal Orb":
        for (x, y) in ellipse_mask(15.5, 27.0, 2.6, 2.6):
            t.set(x, y, "#b48aff")
        t.set(15, 26, WHITE)
        t.set(14, 27, "#e8d8ff")
        t.set(16, 28, "#7affc8")
    outline(t, INK)
    g.over(t)
    return g


COZY = [
    ("None", 2600),
    ("Hot Cocoa", 1300),
    ("Plush Fish", 1100),
    ("Scarf", 1100),
    ("Snowball", 900),
    ("Knit Blanket", 800),
    ("Starfish Pal", 700),
    ("Hot Water Bottle", 600),
    ("Lantern", 400),
    ("Crystal Orb", 120),
]


def build():
    return {
        "name": NAME,
        "symbol": SYMBOL,
        "description": DESCRIPTION,
        "categories": [
            ("Sky", [(n, w, sky(n)) for n, w in SKIES]),
            ("Ground", [(n, w, ground(n)) for n, w in GROUNDS]),
            ("Fur", [(n, w, fur(n, *c)) for n, w, *c in FURS]),
            ("Eyes", [(n, w, eyes(n)) for n, w in EYE_WEIGHTS]),
            ("Snout", [(n, w, snout(n)) for n, w in SNOUTS]),
            ("Headwear", [(n, w, headwear(n)) for n, w in HEADWEAR]),
            ("Cozy", [(n, w, cozy(n)) for n, w in COZY]),
        ],
    }
