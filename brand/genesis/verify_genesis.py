"""Checks traits.json against the on-chain layer format and the PNG layers.

- every RLE string is valid hex of (count, index) pairs, count 1..255
- every layer covers exactly 1024 pixels and uses only valid palette indices
- the bottom category (Background) is fully opaque for every trait
- decoding each RLE reproduces layers/<category>/<trait>.png pixel for pixel
- composed tokens from JSON equal tokens composed from the PNG layers
- names, weights and counts respect the contract limits
Exit code is non-zero on any failure.
"""
import os
import re
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import genesis  # noqa: E402

errors = []


def fail(msg):
    errors.append(msg)


def slug(s):
    return s.lower().replace(" ", "-")


def main():
    data = genesis.load()
    pal = data["palette"]
    n_col = len(pal)
    if not 1 <= n_col <= 255:
        fail("palette size %d out of range" % n_col)
    for h in pal:
        if not re.fullmatch(r"#[0-9a-f]{6}", h):
            fail("bad palette entry %r" % h)
    if len(set(pal)) != n_col:
        fail("duplicate palette colours")
    if (data["width"], data["height"]) != (32, 32):
        fail("canvas must be 32x32")
    cats = data["categories"]
    if not 1 <= len(cats) <= 16:
        fail("category count %d" % len(cats))
    rgb = genesis.palette_rgb(data)
    n_layers = 0
    used = set()
    for ci, cat in enumerate(cats):
        if len(cat["name"]) > 32 or not cat["name"].isascii():
            fail("category name %r" % cat["name"])
        ts = cat["traits"]
        if not 1 <= len(ts) <= 64:
            fail("%s has %d traits" % (cat["name"], len(ts)))
        names = [t["name"] for t in ts]
        if len(set(names)) != len(names):
            fail("duplicate trait names in %s" % cat["name"])
        for t in ts:
            where = "%s / %s" % (cat["name"], t["name"])
            if len(t["name"]) > 32 or not t["name"].isascii():
                fail("trait name %r" % t["name"])
            if not (isinstance(t["weight"], int) and 1 <= t["weight"] <= 10000):
                fail("%s weight %r" % (where, t["weight"]))
            raw = bytes.fromhex(t["rle"])
            total = 0
            for i in range(0, len(raw), 2):
                n, v = raw[i], raw[i + 1]
                if not 1 <= n <= 255:
                    fail("%s run length %d" % (where, n))
                if v > n_col:
                    fail("%s colour index %d > palette %d" % (where, v, n_col))
                total += n
            if total != 1024:
                fail("%s covers %d pixels" % (where, total))
                continue
            idx = genesis.rle_decode(t["rle"], n_col)
            used.update(v for v in idx if v)
            if ci == 0 and 0 in idx:
                fail("%s background has transparent pixels" % where)
            png = os.path.join(HERE, "layers", slug(cat["name"]), slug(t["name"]) + ".png")
            if not os.path.exists(png):
                fail("missing %s" % png)
                continue
            im = Image.open(png).convert("RGBA")
            px = im.load()
            for i, v in enumerate(idx):
                p = px[i % 32, i // 32]
                want = (0, 0, 0, 0) if v == 0 else rgb[v - 1] + (255,)
                if (p[3] == 0 and v != 0) or (p[3] != 0 and p != want):
                    fail("%s pixel %d differs from PNG" % (where, i))
                    break
            n_layers += 1
    # composed tokens: JSON path vs PNG path
    for seed in range(200):
        sel = genesis.random_traits(seed, data)
        a = genesis.render_token(sel, data)
        b = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
        for cat in cats:
            lay = Image.open(os.path.join(HERE, "layers", slug(cat["name"]), slug(sel[cat["name"]]) + ".png"))
            b.alpha_composite(lay.convert("RGBA"))
        if a.tobytes() != b.tobytes():
            fail("seed %d composes differently from PNG layers" % seed)
    unused = n_col - len(used)
    print("palette: %d colours (%d unused)" % (n_col, unused))
    print("layers checked: %d in %d categories" % (n_layers, len(cats)))
    print("rle bytes total: %d" % sum(len(t["rle"]) // 2 for c in cats for t in c["traits"]))
    if errors:
        for e in errors[:50]:
            print("FAIL", e)
        print("%d problem(s)" % len(errors))
        sys.exit(1)
    print("OK: all layers round-trip and every RLE sums to 1024 pixels")


if __name__ == "__main__":
    main()
