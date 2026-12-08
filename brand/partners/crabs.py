"""Frostbite Crabs: little ice crabs from the polar shallows (art for gen.py).

Layers, bottom first: Background, Shell, Markings, Mouth, Eyes, Claws, Topper.
Every crab shares one skeleton (shell, eye stalks, raised pincers, six legs),
so every trait fits every shell.
"""
from gen import N, G, outline, ellipse_mask, shade, vgrad, sparkle

INK = "#1a1030"  # outline: deep plum-black
WHITE = "#ffffff"
SNOW = "#eaf6ff"

NAME = "Frostbite Crabs"
SYMBOL = "FCRAB"
DESCRIPTION = (
    "555 tiny ice crabs scuttling out of the polar shallows. Hand-placed 32x32 pixel art, "
    "every layer stored on-chain. A free partner drop on the Qwaddle testnet by the Frostbite crew. "
    "Pinch responsibly."
)


# ---------------------------------------------------------------- skeleton
def shell_mask():
    return ellipse_mask(15.5, 19.5, 11.5, 6.0, p=2.3)


def mirror(pts):
    return set(pts) | {(31 - x, y) for x, y in pts}


CLAW = [  # left pincer, x 1..5, y 4..10 ; the notch at x 3 splits the prongs
    "MM.MM",
    "MM.MM",
    "MM.MM",
    "MMMMM",
    "MMMMM",
    ".MMM.",
    "..M..",
]
CLAW_X, CLAW_Y = 1, 4
NOTCH_X = CLAW_X + 2


def claw_pts():
    pts = set()
    for dy, row in enumerate(CLAW):
        for dx, k in enumerate(row):
            if k != ".":
                pts.add((CLAW_X + dx, CLAW_Y + dy))
    return pts


ARM = [(3, 11), (4, 11), (4, 12), (5, 12), (5, 13), (6, 13), (6, 14), (7, 14)]
STALK = [(x, y) for x in (10, 11) for y in range(11, 15)]
LEGS = [
    [(4, 20), (3, 21), (2, 22), (2, 23)],
    [(5, 23), (4, 24), (4, 25), (3, 26)],
    [(8, 25), (7, 26), (7, 27), (6, 28)],
]


def shifted(g, dy):
    out = G()
    for y in range(N):
        for x in range(N):
            if g.p[y][x]:
                out.set(x, y + dy, g.p[y][x])
    return out


def body(hi, mid, lo, under=None):
    """The whole crab in one colour family, outlined."""
    shell = shell_mask()
    limbs = mirror(claw_pts() | set(ARM) | set(STALK) | {p for leg in LEGS for p in leg})
    g = G()
    for (x, y) in limbs:
        g.set(x, y, mid)
    # claw shading: highlight top-left of each prong, shadow on the lower right
    for x, y in claw_pts():
        if y == CLAW_Y or (x == CLAW_X and y < CLAW_Y + 4):
            g.setm(x, y, hi)
        elif y >= CLAW_Y + 5 or x == CLAW_X + 4 and y > CLAW_Y + 2:
            g.setm(x, y, lo)
    for leg in LEGS:
        x, y = leg[-1]
        g.setm(x, y, lo)
    shade(shell, hi, mid, lo, g, hi_rows=1)
    if under:  # lighter underside band
        for (x, y) in shell:
            if y in (24, 25) and g.get(x, y) == mid:
                g.set(x, y, under)
    outline(g, INK)
    # the notch between the prongs and the line where arm meets claw
    for y in range(CLAW_Y, CLAW_Y + 3):
        g.setm(NOTCH_X, y, INK)
    return g


SHELLS = [
    # name, weight, hi, mid, lo, underside
    ("Coral Red", 1500, "#ff9a8a", "#ec4a3f", "#a8263a", "#ffc2b0"),
    ("Frost Blue", 1400, "#c4ecff", "#62b9f0", "#2f6fb8", "#e2f6ff"),
    ("Snow White", 1200, "#ffffff", "#e3eef8", "#a6bad3", "#ffffff"),
    ("Kelp Green", 1100, "#b4f2a0", "#55c46a", "#257a4c", "#d8f8c8"),
    ("Ube", 1000, "#dcb4ff", "#9d62e3", "#5c329f", "#ecd6ff"),
    ("Sandy", 1000, "#ffe8b0", "#eab45c", "#a8732e", "#fff3d6"),
    ("Midnight", 700, "#6a70a8", "#383d74", "#20224a", "#8d93c8"),
    ("Bubblegum", 600, "#ffd0e8", "#ff86bf", "#c24a8a", "#ffe6f2"),
    ("Glacier Glass", 300, "#f0ffff", "#a6f2ff", "#48bde0", "#ffffff"),
    ("Magma", 150, "#ffe08a", "#ff6b2b", "#b3261e", "#ffb35c"),
    ("Golden", 50, "#fff4b0", "#f6c542", "#b5842a", "#fff9d8"),
]


def shell_trait(name, hi, mid, lo, under):
    g = body(hi, mid, lo, under)
    if name == "Glacier Glass":  # facets and glints
        for x, y in ((9, 16), (10, 17), (21, 16), (22, 17), (15, 15), (16, 15), (13, 22), (19, 21)):
            g.set(x, y, WHITE)
        for x, y in ((12, 18), (18, 18), (11, 22), (20, 23)):
            g.set(x, y, "#48bde0")
    if name == "Magma":  # glowing cracks
        for x, y in ((8, 17), (9, 18), (9, 19), (10, 20), (22, 16), (22, 17), (23, 18), (14, 23), (15, 22), (16, 23), (17, 23)):
            g.set(x, y, "#ffe08a")
    if name == "Golden":
        for x, y in ((9, 16), (22, 17), (15, 15)):
            sparkle(g, x, y, "#fff4b0", WHITE)
    return g


# ---------------------------------------------------------------- background
def bg(name):
    g = G()
    if name == "Polar Shallows":
        vgrad(g, [(0, 7, "#7fd6e8"), (8, 15, "#4fb3d1"), (16, 23, "#2f8fb5"), (24, 31, "#22709a")])
        floor(g, "#e8f4ff", "#bcd6ec")
        bubbles(g, ((3, 6), (27, 9), (5, 16), (28, 18)), "#c4f2ff")
        rays(g, "#a8e8f4", ((4, 0), (13, 0), (22, 0)))
    elif name == "Midnight Trench":
        vgrad(g, [(0, 9, "#0a1430"), (10, 19, "#0e1c42"), (20, 31, "#132452")])
        floor(g, "#2b3a6e", "#1c2852")
        bubbles(g, ((4, 7), (26, 5), (2, 15), (29, 16)), "#3a5a9a")
        for x, y in ((8, 3), (23, 2), (15, 1), (29, 11), (1, 11)):
            g.set(x, y, "#5ad8ff")
    elif name == "Aurora Tide":
        vgrad(g, [(0, 4, "#0d1a3a"), (5, 9, "#11264a")])
        for x in range(32):
            h = 3 + (x * 7 // 5) % 3
            g.set(x, h, "#3cffb0")
            g.set(x, h - 1, "#2fd0c8")
            if x % 3 == 0:
                g.set(x, h - 2, "#8a6bff")
        vgrad_from(g, 10, [(10, 19, "#1b5a7a"), (20, 31, "#164866")])
        g.hline(0, 31, 10, "#3cffb0")
        for x in range(0, 32, 4):
            g.set(x + 1, 11, "#2fd0c8")
        floor(g, "#cfe4f4", "#9fbcd8")
    elif name == "Ice Shelf":
        vgrad(g, [(0, 9, "#e6f6ff"), (10, 17, "#c6e6f8"), (18, 31, "#a2d0ec")])
        for x, top in ((0, 4), (1, 3), (2, 3), (3, 5), (28, 5), (29, 3), (30, 2), (31, 4)):
            g.rect(x, top, x, 31, "#f6fcff")
        g.rect(0, 26, 31, 31, "#ffffff")
        g.hline(0, 31, 26, "#d6ecfa")
        for x in range(2, 32, 6):
            g.set(x, 28, "#cfe6f6")
            g.set(x + 1, 28, "#cfe6f6")
    elif name == "Kelp Garden":
        vgrad(g, [(0, 9, "#2a8a7a"), (10, 20, "#1f6f68"), (21, 31, "#185a58")])
        floor(g, "#d8e8c8", "#a8c49a")
        for x0, top in ((0, 3), (3, 9), (12, 1), (18, 2), (27, 7), (30, 2)):
            for y in range(top, 27):
                g.set(x0 + ((y // 3) % 2), y, "#3fbf6a" if y % 4 else "#7fe08a")
        rays(g, "#3a9c8a", ((6, 0), (22, 0)))
        bubbles(g, ((15, 4), (8, 1)), "#8fe8d8")
    elif name == "Sunset Floe":
        vgrad(g, [(0, 3, "#3a2a6a"), (4, 7, "#8a3f8a"), (8, 11, "#e0607a"), (12, 15, "#ffa66a")])
        for (x, y) in ellipse_mask(15.5, 15.5, 5.0, 5.0):
            if y <= 15:
                g.set(x, y, "#ffd27a")
        for x, y in ((3, 2), (27, 1), (22, 5), (8, 4)):
            g.set(x, y, "#ffd6f0")
        vgrad_from(g, 16, [(16, 22, "#3a5a9a"), (23, 31, "#2a4478")])
        for x in range(1, 31, 3):
            g.set(x, 17 + (x % 2), "#ffa66a")
        g.rect(0, 27, 31, 31, "#f0f6ff")
        g.hline(0, 31, 27, "#ffd6c2")
    elif name == "Pink Coral Reef":
        vgrad(g, [(0, 9, "#6ac6e0"), (10, 19, "#46a2cc"), (20, 31, "#3684b4")])
        floor(g, "#fff0e0", "#f0cdb8")
        for x0 in (1, 27):
            for dx, dy in ((1, 0), (0, 1), (2, 1), (1, 2), (1, 3), (0, 4), (2, 4), (1, 5), (1, 6)):
                g.set(x0 + dx, 19 + dy, "#ff8ab8")
        bubbles(g, ((5, 6), (25, 4), (29, 12)), "#c8f4ff")
    elif name == "Hydrothermal Vent":
        vgrad(g, [(0, 9, "#1a0e2a"), (10, 19, "#2a1236"), (20, 31, "#3a1630")])
        floor(g, "#4a2a3a", "#2e1826")
        for x0 in (2, 27):
            g.rect(x0, 18, x0 + 2, 27, "#5a3440")
            g.set(x0 + 1, 18, "#ff9a3c")
            for y in range(4, 18, 2):
                g.set(x0 + 1 + (y // 2) % 2 - (1 if y % 4 else 0), y, "#ff6b2b" if y > 10 else "#c8506a")
        for x, y in ((14, 2), (17, 4)):
            g.set(x, y, "#ffd27a")
    elif name == "Abyssal Glow":
        vgrad(g, [(0, 31, "#050a1a")])
        floor(g, "#0e1a36", "#0a1228")
        for x, y in ((3, 4), (8, 9), (27, 3), (24, 10), (2, 17), (29, 19), (14, 1), (19, 2), (6, 23), (26, 24)):
            g.set(x, y, "#3cffd8")
        for x, y in ((5, 12), (28, 14), (11, 4), (21, 6)):
            g.set(x, y, "#ff7ad8")
    return g


def vgrad_from(g, y_start, bands):
    for i, (y0, y1, c) in enumerate(bands):
        g.rect(0, y0, 31, y1, c)
        if i:
            for x in range(0, 32, 2):
                g.set(x + (y0 % 2), y0, bands[i - 1][2])


def floor(g, top, dark):
    """Sand/ice floor with a soft bumpy top line."""
    for x in range(32):
        y0 = 27 + (1 if x % 7 in (2, 3) else 0) - (1 if x % 9 == 5 else 0)
        g.rect(x, y0, x, 31, top)
    for x in range(1, 32, 5):
        g.set(x, 30, dark)
        g.set(x + 1, 30, dark)
    for x in range(3, 32, 7):
        g.set(x, 28 + (x % 2), dark)


def bubbles(g, pts, c):
    for i, (x, y) in enumerate(pts):
        if i % 2:
            g.set(x, y, c)
        else:
            for dx, dy in ((0, -1), (-1, 0), (1, 0), (0, 1)):
                g.set(x + dx, y + dy, c)


def rays(g, c, starts):
    for x0, _ in starts:
        for y in range(0, 14, 1):
            if y % 2 == 0:
                g.set(x0 + y // 3, y, c)


BACKGROUNDS = [
    ("Polar Shallows", 1600),
    ("Ice Shelf", 1400),
    ("Kelp Garden", 1200),
    ("Midnight Trench", 1100),
    ("Pink Coral Reef", 1000),
    ("Sunset Floe", 900),
    ("Aurora Tide", 700),
    ("Hydrothermal Vent", 300),
    ("Abyssal Glow", 150),
]


# ---------------------------------------------------------------- markings (on the shell front)
def markings(name):
    g = G()
    if name == "None":
        return g
    if name == "Rosy Cheeks":
        for x in (9, 10):
            g.setm(x, 19, "#ff8aa8")
    elif name == "Freckles":
        for x, y in ((9, 18), (11, 19), (10, 20)):
            g.setm(x, y, "#a8263a")
    elif name == "Snowflake":
        c = WHITE
        for x, y in ((15, 21), (16, 21), (15, 22), (16, 22), (14, 20), (17, 20), (14, 23), (17, 23)):
            g.set(x, y, c)
    elif name == "Barnacles":
        for x, y in ((8, 16), (9, 15), (23, 21), (22, 22), (21, 15)):
            g.set(x, y, "#f2ecd8")
        for x, y in ((9, 16), (22, 21)):
            g.set(x, y, "#8a7a5a")
    elif name == "Racing Stripe":
        for y in range(13, 25):
            g.set(15, y, WHITE)
            g.set(16, y, "#ff4d6d")
    elif name == "Bandana":
        for x in range(8, 24):
            g.set(x, 21, "#e8363a")
            g.set(x, 22, "#e8363a" if 9 <= x <= 22 else None)
        for x, y in ((14, 23), (15, 23), (16, 23), (17, 23), (15, 24), (16, 24)):
            g.set(x, y, "#e8363a")
        for x, y in ((10, 21), (13, 22), (19, 21), (22, 22), (16, 23)):
            g.set(x, y, WHITE)
    elif name == "Pearl Necklace":
        for x in range(9, 23):
            y = 21 if x in (9, 22) else 22 if x in (10, 11, 20, 21) else 23
            if x % 2:
                g.set(x, y, "#fff6ee")
            else:
                g.set(x, y, "#d8c8e8")
    elif name == "Bow Tie":
        g.stamp(12, 21, ["PP..PP", "PPPPPP", "PP..PP"], {"P": "#3a6bd8"})
        g.set(14, 22, "#6aa0ff")
        g.set(17, 22, "#6aa0ff")
    elif name == "Icicles":
        for x, ln in ((9, 1), (11, 2), (13, 1), (15, 3), (17, 1), (19, 2), (21, 1)):
            for k in range(ln):
                g.set(x, 25 + k, "#c8f0ff" if k < ln - 1 else WHITE)
    elif name == "Anchor Tattoo":  # on the right shoulder
        g.stamp(19, 14, ["..N..", ".NNN.", "..N..", "N.N.N", ".NNN."], {"N": "#2a3a8a"})
    return g


MARKINGS = [
    ("None", 2600),
    ("Rosy Cheeks", 1500),
    ("Freckles", 1100),
    ("Barnacles", 900),
    ("Bandana", 800),
    ("Bow Tie", 700),
    ("Snowflake", 600),
    ("Racing Stripe", 500),
    ("Pearl Necklace", 400),
    ("Icicles", 300),
    ("Anchor Tattoo", 100),
]


# ---------------------------------------------------------------- mouth
def mouth(name):
    g = G()
    k = INK
    if name == "Smile":
        g.stamp(14, 17, ["k..k", ".kk."], {"k": k})
    elif name == "Big Grin":
        g.stamp(13, 17, ["kkkkkk", ".kTTk.", "..kk.."], {"k": k, "T": "#ff7a8a"})
    elif name == "Little O":
        g.stamp(15, 17, ["kk", "kk"], {"k": k})
    elif name == "Cat Mouth":
        g.stamp(13, 17, ["k.kk.k", ".k..k."], {"k": k})
    elif name == "Tongue Out":
        g.stamp(14, 17, ["kkkk", ".TT.", ".TT."], {"k": k, "T": "#ff6f8f"})
    elif name == "Fangs":
        g.stamp(13, 17, ["kkkkkk", ".W..W."], {"k": k, "W": WHITE})
    elif name == "Wobbly":
        g.stamp(13, 18, [".k.k.k", "k.k.k."], {"k": k})
    elif name == "Bubbles":
        g.stamp(14, 17, ["k..k", ".kk."], {"k": k})
        for x, y in ((18, 15), (19, 13), (21, 12)):
            g.set(x, y, "#c8f4ff")
    elif name == "Frost Breath":
        g.stamp(15, 17, ["kk", "kk"], {"k": k})
        for x, y, c in ((17, 18, "#e8fbff"), (18, 18, "#b8f0ff"), (19, 17, "#e8fbff"), (20, 18, "#b8f0ff"),
                        (21, 17, "#e8fbff"), (19, 19, "#b8f0ff"), (22, 18, "#e8fbff")):
            g.set(x, y, c)
    return g


MOUTHS = [
    ("Smile", 2600),
    ("Little O", 1500),
    ("Cat Mouth", 1300),
    ("Big Grin", 1200),
    ("Wobbly", 900),
    ("Tongue Out", 900),
    ("Fangs", 600),
    ("Bubbles", 500),
    ("Frost Breath", 200),
]


# ---------------------------------------------------------------- eyes (on the stalks)
EYE_X, EYE_Y = 8, 5  # 6x6 stamp incl. outline for the left eye; the right one is mirrored

EYES = {
    # o outline, W white, P pupil, h highlight, L lid, plus trait colours
    "Beady": [".oooo.", "ohhPPo", "ohPPPo", "oPPPPo", "oPPPho", ".oooo."],
    "Round": [".oooo.", "oWWWWo", "oWPPWo", "oWPPWo", "oWWWWo", ".oooo."],
    "Sleepy": [".oooo.", "oooooo", "oLLLLo", "oWPPWo", "oWWWWo", ".oooo."],
    "Happy": [".oooo.", "oWWWWo", "oWPPWo", "oPWWPo", "oWWWWo", ".oooo."],
    "Wink": [".oooo.", "oWWWWo", "oWPPWo", "oWPPWo", "oWWWWo", ".oooo."],
    "Teary": [".oooo.", "oWWWWo", "oWPPWo", "oWPPWo", "oTWWWo", ".oTTo."],
    "Hearts": [".oooo.", "oRWRWo", "oRRRWo", "oWRWWo", "oWWWWo", ".oooo."],
    "Starry": [".oooo.", "oWYWWo", "oYYYWo", "oWYWWo", "oWWWWo", ".oooo."],
    "Frost Glow": [".oooo.", "occCCo", "ocCCCo", "oCCCCo", "oCCCDo", ".oooo."],
    "Shades": ["......", "oooooo", "oSSSSo", "oShSSo", "oSSSSo", ".oooo."],
}


def eyes(name):
    g = G()
    cm = {"o": INK, "W": WHITE, "P": INK, "h": WHITE, "L": "#8a94b8", "R": "#ff4d6d",
          "Y": "#ffcf3a", "C": "#3ff0ff", "c": "#e0ffff", "D": "#1fb8d8", "S": "#2e2858", "T": "#6ad0ff"}
    if name == "Beady":
        cm["h"] = "#c8d4f0"
        cm["P"] = "#2e2858"
    rows = EYES[name]
    g.stamp(EYE_X, EYE_Y, rows, cm)
    if name == "Wink":  # the right eye is shut: a happy arc
        g.stamp(31 - EYE_X - 5, EYE_Y, EYES["Happy"], cm)
    else:
        g.stamp(EYE_X, EYE_Y, rows, cm, mirror=True)
    if name in ("Beady", "Round", "Teary", "Hearts", "Starry", "Shades"):  # same light on both eyes
        g.stamp(31 - EYE_X - 5, EYE_Y, rows, cm)
    if name == "Shades":  # bridge
        g.hline(14, 17, EYE_Y + 2, INK)
    return g


EYE_WEIGHTS = [
    ("Beady", 2400),
    ("Round", 1800),
    ("Sleepy", 1200),
    ("Happy", 1100),
    ("Wink", 1000),
    ("Teary", 900),
    ("Hearts", 600),
    ("Shades", 500),
    ("Starry", 350),
    ("Frost Glow", 150),
]


# ---------------------------------------------------------------- claws (cover the pincers)
def mirrored(t):
    m = G()
    for y in range(32):
        for x in range(32):
            if t.p[y][x]:
                m.set(31 - x, y, t.p[y][x])
    return m


GLOVES = {
    # rows cover the pincer box x 1..5, y 4..10 ; mitten thumbs point inward
    "Knit Mittens": ([".HH..", "HMMM.", "MMMM.", "MMMMM", "mMMMm", "CcCcC", ".cCc."],
                     {"H": "#9ad8ff", "M": "#3a8ad8", "m": "#1f5a9e", "C": WHITE, "c": "#c8dcf0"}),
    "Boxing Gloves": ([".HHH.", "HMMMM", "MMMMM", "MMMMM", "mMMMm", "CCCCC", ".CCC."],
                      {"H": "#ff9a9a", "M": "#e0302f", "m": "#9a1a24", "C": WHITE}),
    "Ice Gauntlets": (["HH.HH", "HM.MM", "MM.MM", "MMMMM", "MMMMm", ".mMm.", "..m.."],
                      {"H": WHITE, "M": "#b8f4ff", "m": "#58c8e8"}),
    "Golden Pincers": (["HH.HH", "HM.MM", "MM.MM", "MMMMM", "MMMMm", ".mMm.", "..m.."],
                       {"H": "#fff4b0", "M": "#f6c542", "m": "#b5842a"}),
}

# held items sit in the open notch of the right pincer (x 28, prongs from y 4)
HELD = {
    "Snowball": (27, 1, [".W.", "WWW", "Www", ".w."], {"W": WHITE, "w": "#c6dcf0"}),
    "Tiny Fish": (22, 1, ["F...FF..", "FF.FFFF.", ".FFFFFEF", "FF.FFFF.", "F...FF.."], {"F": "#ff9a3c", "E": INK}),
    "Popsicle": (27, 0, [".PP", ".PP", ".pp", "..S", "..S"], {"P": "#ff7ab8", "p": "#d84a8a", "S": "#e8c890"}),
    "Pearl": (27, 2, ["PP", "Ph"], {"P": "#fff6fb", "h": "#d8c0e0"}),
    "Ice Crystal": (27, 0, [".C.", "CcC", "CCC", ".C."], {"C": "#7fe8ff", "c": WHITE}),
}


def claws(name):
    g = G()
    if name == "Bare":
        return g
    if name in GLOVES:
        rows, cm = GLOVES[name]
        t = G()
        t.stamp(CLAW_X, CLAW_Y, rows, cm)
        outline(t, INK)
        if rows[0][2] == ".":  # keep the pincer notch
            for y in range(CLAW_Y, CLAW_Y + 3):
                t.set(NOTCH_X, y, INK)
        if name == "Knit Mittens":
            for x, y in ((2, 7), (3, 6)):
                t.set(x, y, "#9ad8ff")
        g.over(t).over(mirrored(t))
        return g
    x, y, rows, cm = HELD[name]
    t = G()
    t.stamp(x, y, rows, cm)
    outline(t, INK)
    g.over(t)
    return g


CLAWS = [
    ("Bare", 3600),
    ("Snowball", 1200),
    ("Tiny Fish", 1000),
    ("Knit Mittens", 900),
    ("Boxing Gloves", 800),
    ("Popsicle", 700),
    ("Pearl", 600),
    ("Ice Gauntlets", 400),
    ("Ice Crystal", 300),
    ("Golden Pincers", 100),
]


# ---------------------------------------------------------------- topper (perched on the left eye)
# Toppers are at most 8 wide (x 7..14) and their last row sits on the eye's top edge (y 5).
TOPS = {
    "Snow Pile": (8, ["..WW..", ".WWWw.", "WWWWww"], {"W": WHITE, "w": "#c6dcf0"}),
    "Beanie": (8, ["..WW..", ".RRRR.", "RrRrRr", "WWWWWW"], {"R": "#e8363a", "r": "#ff7a7a", "W": WHITE}),
    "Top Hat": (8, [".KKKK.", ".KKKK.", ".RRRR.", "KKKKKK"], {"K": "#2e2848", "R": "#e8363a"}),
    "Party Cone": (8, ["...Y..", "..PP..", "..BP..", ".PPBP.", ".BPPPB"], {"P": "#ff6fb0", "B": "#3ff0ff", "Y": "#ffcf3a"}),
    "Sprout": (8, ["GG..GG", ".GggG.", "..gg..", "..gg.."], {"G": "#6ae07a", "g": "#2f9a4a"}),
    "Starfish": (8, ["..SS..", "SSSSSS", ".SsSS.", ".S..S."], {"S": "#ff9a5a", "s": "#ffd0a0"}),
    "Propeller Cap": (8, ["RRYBB.", "..Y...", ".BBRR.", "BBBRRR"], {"R": "#ff4d6d", "B": "#3a8ad8", "Y": "#ffcf3a"}),
    "Pirate Hat": (7, [".KKKKKK.", "KKKWKKKK", "KKKKKKKK", ".YYYYYY."], {"K": "#2e2848", "W": WHITE, "Y": "#ffcf3a"}),
    "Ice Crown": (8, ["C.CC.C", "CcCCcC", "CCCCCC"], {"C": "#7fe8ff", "c": WHITE}),
}


def topper(name):
    g = G()
    if name == "None":
        return g
    if name == "Halo":  # floats over the left eye, no outline
        g.stamp(8, 1, [".YYYY.", "Y....Y", ".YYYY."], {"Y": "#ffe27a"})
        return g
    x0, rows, cm = TOPS[name]
    t = G()
    t.stamp(x0, EYE_Y + 1 - len(rows), rows, cm)
    eye = {(x, y) for x in range(N) for y in range(EYE_Y + 1, N)}
    outline(t, INK, keep=eye)
    g.over(t)
    return g


TOPPERS = [
    ("None", 3000),
    ("Snow Pile", 1300),
    ("Beanie", 1100),
    ("Sprout", 900),
    ("Starfish", 800),
    ("Top Hat", 700),
    ("Party Cone", 600),
    ("Propeller Cap", 500),
    ("Pirate Hat", 400),
    ("Ice Crown", 150),
    ("Halo", 80),
]


def build():
    return {
        "name": NAME,
        "symbol": SYMBOL,
        "description": DESCRIPTION,
        "categories": [
            ("Background", [(n, w, bg(n)) for n, w in BACKGROUNDS]),
            ("Shell", [(n, w, shell_trait(n, hi, mid, lo, un)) for n, w, hi, mid, lo, un in SHELLS]),
            ("Markings", [(n, w, shifted(markings(n), 1)) for n, w in MARKINGS]),
            ("Mouth", [(n, w, shifted(mouth(n), 1)) for n, w in MOUTHS]),
            ("Eyes", [(n, w, eyes(n)) for n, w in EYE_WEIGHTS]),
            ("Claws", [(n, w, claws(n)) for n, w in CLAWS]),
            ("Topper", [(n, w, topper(n)) for n, w in TOPPERS]),
        ],
    }
