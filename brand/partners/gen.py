"""Two independent partner collections for the Qwaddle testnet.

  Frostbite Crabs (FCRAB)  little ice crabs from the polar shallows
  Aurora Seals    (ASEAL)  round sleepy seals under aurora skies

They are made by other (fictional) creators and launched like any other
collection, in on-chain trait mode, so the output uses exactly the format of
brand/genesis/traits.json (what contracts/scripts/deploy.ts and the contracts
read):

  {name, symbol, description, width: 32, height: 32,
   palette: ["#rrggbb", ...],                       palette[i] is colour index i + 1
   categories: [{name, traits: [{name, weight, rle}]}]}

Each rle is a hex string of (count 1..255, colour index) byte pairs covering
exactly 1024 pixels row-major; index 0 is transparent. Categories are listed
bottom layer first and the first one (background) is fully opaque.

Running this file writes, next to itself:

  frostbite-crabs.json  aurora-seals.json             on-chain trait data
  frostbite-crabs-draft.json  aurora-seals-draft.json Studio drafts ("Import draft")
  frostbite-crabs-preview.png  aurora-seals-preview.png   16 random tokens at 8x

and then checks everything against the contract limits (non-zero exit on any
problem). Output is deterministic.
"""
import json
import os
import random
import re
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
N = 32
CX = 15.5  # vertical axis of symmetry

# Contract limits (QwaddleCollection / PixelLayers / studio.ts LIMITS)
MAX_CATEGORIES = 16
MAX_TRAITS = 64
MAX_NAME = 32
MAX_WEIGHT = 10_000
MAX_PALETTE = 255
MAX_COL_NAME = 64
MAX_SYMBOL = 16
MAX_DESCRIPTION = 1000


# ================================================================= grid helpers
class G:
    """32x32 grid of '#rrggbb' strings or None (transparent)."""

    def __init__(self):
        self.p = [[None] * N for _ in range(N)]

    def get(self, x, y):
        return self.p[y][x] if 0 <= x < N and 0 <= y < N else None

    def set(self, x, y, c):
        if c and 0 <= x < N and 0 <= y < N:
            self.p[y][x] = c

    def setm(self, x, y, c):
        """Set (x, y) and its mirror across the vertical axis."""
        self.set(x, y, c)
        self.set(N - 1 - x, y, c)

    def rect(self, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.set(x, y, c)

    def hline(self, x0, x1, y, c):
        self.rect(x0, y, x1, y, c)

    def stamp(self, x0, y0, rows, cmap, mirror=False):
        """rows of keys; '.' or keys missing from cmap are transparent."""
        for dy, row in enumerate(rows):
            for dx, k in enumerate(row):
                c = cmap.get(k)
                if c:
                    x = x0 + dx
                    self.set((N - 1 - x) if mirror else x, y0 + dy, c)

    def stamp_sym(self, x0, y0, rows, cmap):
        self.stamp(x0, y0, rows, cmap)
        self.stamp(x0, y0, rows, cmap, mirror=True)

    def over(self, other):
        for y in range(N):
            for x in range(N):
                if other.p[y][x]:
                    self.p[y][x] = other.p[y][x]
        return self

    def mask(self):
        return {(x, y) for y in range(N) for x in range(N) if self.p[y][x]}


def outline(g, ink, diag=True, keep=None):
    """Adds `ink` on every empty pixel touching the shape (8- or 4-neighbour)."""
    m = g.mask()
    nb = [(1, 0), (-1, 0), (0, 1), (0, -1)]
    if diag:
        nb += [(1, 1), (1, -1), (-1, 1), (-1, -1)]
    add = set()
    for (x, y) in m:
        for dx, dy in nb:
            q = (x + dx, y + dy)
            if q not in m and 0 <= q[0] < N and 0 <= q[1] < N:
                add.add(q)
    for (x, y) in add:
        if keep is None or (x, y) not in keep:
            g.set(x, y, ink)
    return g


def ellipse_mask(cx, cy, rx, ry, p=2.0):
    out = set()
    for y in range(N):
        for x in range(N):
            if (abs(x - cx) / rx) ** p + (abs(y - cy) / ry) ** p <= 1.0:
                out.add((x, y))
    return out


def shade(mask, hi, mid, lo, g=None, hi_rows=1):
    """Paints mask with top-left light: highlight on upper edge, shadow lower edge."""
    g = g or G()
    for (x, y) in mask:
        c = mid
        if (x, y + 1) not in mask or (x + 1, y + 1) not in mask and (x, y + 2) not in mask:
            c = lo
        elif any((x, y - k) not in mask for k in range(1, hi_rows + 1)) and (x - 1, y) in mask:
            c = hi
        g.set(x, y, c)
    return g


# ================================================================= encoding
def rle(indices):
    out = bytearray()
    i = 0
    while i < len(indices):
        v = indices[i]
        n = 1
        while i + n < len(indices) and indices[i + n] == v and n < 255:
            n += 1
        out += bytes((n, v))
        i += n
    return out.hex()


def encode(col):
    """col: dict(name, symbol, description, categories=[(cat, [(trait, weight, G)])])."""
    palette = []
    index = {}
    for _, traits in col["categories"]:
        for _, _, g in traits:
            for row in g.p:
                for c in row:
                    if c and c not in index:
                        palette.append(c)
                        index[c] = len(palette)
    cats = []
    for cname, traits in col["categories"]:
        cats.append({
            "name": cname,
            "traits": [
                {"name": t, "weight": w, "rle": rle([index[c] if c else 0 for row in g.p for c in row])}
                for t, w, g in traits
            ],
        })
    return {
        "name": col["name"],
        "symbol": col["symbol"],
        "description": col["description"],
        "width": N,
        "height": N,
        "palette": palette,
        "categories": cats,
    }


def decode(hexstr):
    raw = bytes.fromhex(hexstr)
    out = []
    for i in range(0, len(raw), 2):
        out.extend([raw[i + 1]] * raw[i])
    return out


def studio_draft(data, cfg):
    """The Studio's own draft format (app/src/lib/studio.ts saveDraft/fromJson)."""
    pal = [int(h[1:], 16) for h in data["palette"]]

    def runs(hexstr):
        out = []
        raw = bytes.fromhex(hexstr)
        for i in range(0, len(raw), 2):
            v = raw[i + 1]
            px = pal[v - 1] if v else -1
            if out and out[-1][1] == px:
                out[-1][0] += raw[i]
            else:
                out.append([raw[i], px])
        return out

    slug = data["symbol"].lower()
    return {
        "details": {
            "name": data["name"],
            "symbol": data["symbol"],
            "description": data["description"],
            "mode": "onchain",
            "baseURI": "",
            "maxSupply": str(cfg["maxSupply"]),
            "price": str(cfg["price"]),
            "maxPerWallet": str(cfg["maxPerWallet"]),
            "royalty": str(cfg["royaltyPercent"]),
            "start": "",
            "end": "",
        },
        "categories": [
            {
                "id": "%s-c%d" % (slug, ci),
                "name": c["name"],
                "traits": [
                    {"id": "%s-c%d-t%d" % (slug, ci, ti), "name": t["name"], "weight": t["weight"], "pixels": runs(t["rle"])}
                    for ti, t in enumerate(c["traits"])
                ],
            }
            for ci, c in enumerate(data["categories"])
        ],
    }


# ================================================================= render / preview
def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def pick(data, rng):
    sel = []
    for c in data["categories"]:
        ts = c["traits"]
        r = rng.randrange(sum(t["weight"] for t in ts))
        i = 0
        while r >= ts[i]["weight"]:
            r -= ts[i]["weight"]
            i += 1
        sel.append(i)
    return sel


def render(data, sel):
    pal = [rgb(h) for h in data["palette"]]
    canvas = [0] * (N * N)
    for c, i in zip(data["categories"], sel):
        for k, v in enumerate(decode(c["traits"][i]["rle"])):
            if v:
                canvas[k] = v
    im = Image.new("RGB", (N, N))
    im.putdata([pal[v - 1] if v else (0, 0, 0) for v in canvas])
    return im


def preview(data, path, seed, n=16, cols=4, k=8, gap=8):
    rng = random.Random(seed)
    rows = (n + cols - 1) // cols
    tile = N * k
    sheet = Image.new("RGB", (cols * tile + (cols + 1) * gap, rows * tile + (rows + 1) * gap), (7, 10, 28))
    for i in range(n):
        im = render(data, pick(data, rng)).resize((tile, tile), Image.NEAREST)
        sheet.paste(im, (gap + (i % cols) * (tile + gap), gap + (i // cols) * (tile + gap)))
    sheet.save(path, optimize=True)


# ================================================================= checks
TEXT = re.compile(r"^[\x20-\x7e]*$")


def text_ok(s, lo, hi):
    return lo <= len(s) <= hi and TEXT.match(s) and '"' not in s and "\\" not in s


def check(data, cfg):
    errs = []
    pal = data["palette"]
    if not 1 <= len(pal) <= MAX_PALETTE:
        errs.append("palette size %d" % len(pal))
    if len(set(pal)) != len(pal) or not all(re.fullmatch(r"#[0-9a-f]{6}", h) for h in pal):
        errs.append("bad palette")
    if not text_ok(data["name"], 1, MAX_COL_NAME):
        errs.append("name")
    if not text_ok(data["symbol"], 1, MAX_SYMBOL):
        errs.append("symbol")
    if not text_ok(data["description"], 0, MAX_DESCRIPTION):
        errs.append("description")
    cats = data["categories"]
    if not 1 <= len(cats) <= MAX_CATEGORIES:
        errs.append("category count %d" % len(cats))
    if len({c["name"] for c in cats}) != len(cats):
        errs.append("duplicate category names")
    for ci, c in enumerate(cats):
        if not text_ok(c["name"], 1, MAX_NAME):
            errs.append("category name %r" % c["name"])
        ts = c["traits"]
        if not 1 <= len(ts) <= MAX_TRAITS:
            errs.append("%s: %d traits" % (c["name"], len(ts)))
        if len({t["name"] for t in ts}) != len(ts):
            errs.append("%s: duplicate trait names" % c["name"])
        for t in ts:
            where = "%s / %s" % (c["name"], t["name"])
            if not text_ok(t["name"], 1, MAX_NAME):
                errs.append("trait name %r" % t["name"])
            if not (isinstance(t["weight"], int) and 1 <= t["weight"] <= MAX_WEIGHT):
                errs.append("%s weight" % where)
            raw = bytes.fromhex(t["rle"])
            if not raw or len(raw) % 2:
                errs.append("%s rle length" % where)
                continue
            total = 0
            for i in range(0, len(raw), 2):
                if raw[i] == 0 or raw[i + 1] > len(pal):
                    errs.append("%s bad run" % where)
                total += raw[i]
            if total != N * N:
                errs.append("%s covers %d px" % (where, total))
            if ci == 0 and 0 in decode(t["rle"]):
                errs.append("%s: background has transparent pixels" % where)
            if ci > 0 and 0 not in decode(t["rle"]):
                errs.append("%s: layer is fully opaque" % where)
    if not (isinstance(cfg["maxSupply"], int) and cfg["maxSupply"] >= 1):
        errs.append("config maxSupply")
    if not (isinstance(cfg["maxPerWallet"], int) and 1 <= cfg["maxPerWallet"] <= cfg["maxSupply"]):
        errs.append("config maxPerWallet")
    if not 0 <= cfg["royaltyPercent"] <= 10 or cfg["royaltyBps"] != cfg["royaltyPercent"] * 100:
        errs.append("config royalty")
    if cfg["price"] != "0":
        errs.append("config price: these are free mints")
    return errs


# ================================================================= shared bits
def sparkle(g, x, y, c, core=None):
    g.set(x, y, core or c)
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        g.set(x + dx, y + dy, c)


def vgrad(g, bands):
    """bands: list of (y0, y1, colour); a 1-in-2 checker blends each seam."""
    for i, (y0, y1, c) in enumerate(bands):
        g.rect(0, y0, N - 1, y1, c)
        if i:
            prev = bands[i - 1][2]
            for x in range(0, N, 2):
                g.set(x + (y0 % 2), y0, prev)
    return g


def main():
    # The art lives in crabs.py and seals.py; they import their helpers from here.
    sys.path.insert(0, HERE)
    sys.modules.setdefault("gen", sys.modules[__name__])
    from crabs import build as build_crabs
    from seals import build as build_seals

    with open(os.path.join(HERE, "config.json")) as f:
        config = json.load(f)
    problems = []
    for slug, build, seed in (("frostbite-crabs", build_crabs, 555), ("aurora-seals", build_seals, 444)):
        cfg = config[slug]
        data = encode(build())
        errs = check(data, cfg)
        if data["name"] != cfg["name"] or data["symbol"] != cfg["symbol"]:
            errs.append("config.json name/symbol differ from the art")
        problems += ["%s: %s" % (slug, e) for e in errs]
        with open(os.path.join(HERE, slug + ".json"), "w") as f:
            json.dump(data, f, indent=1)
            f.write("\n")
        with open(os.path.join(HERE, slug + "-draft.json"), "w") as f:
            json.dump(studio_draft(data, cfg), f, separators=(",", ":"))
            f.write("\n")
        preview(data, os.path.join(HERE, slug + "-preview.png"), seed)
        n_traits = sum(len(c["traits"]) for c in data["categories"])
        combos = 1
        for c in data["categories"]:
            combos *= len(c["traits"])
        print("%-16s %d colours, %d categories, %d traits, %d combinations, %d rle bytes" % (
            data["name"], len(data["palette"]), len(data["categories"]), n_traits, combos,
            sum(len(t["rle"]) // 2 for c in data["categories"] for t in c["traits"])))
        for c in data["categories"]:
            tot = sum(t["weight"] for t in c["traits"])
            rare = min(c["traits"], key=lambda t: t["weight"])
            print("  %-10s %2d traits  rarest %s %.1f%%" % (c["name"], len(c["traits"]), rare["name"], 100 * rare["weight"] / tot))
    if problems:
        for p in problems:
            print("FAIL", p)
        sys.exit(1)
    print("OK: both collections fit the contract limits")


if __name__ == "__main__":
    main()
