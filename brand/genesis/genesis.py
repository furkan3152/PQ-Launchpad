"""Qwaddle Genesis renderer.

Reads traits.json (the exact data the contracts store), decodes the RLE
layers and composes tokens. Other brand scripts can import this:

    import sys; sys.path.insert(0, "brand/genesis")
    import genesis
    im = genesis.render_token({"Body": "Emperor", "Neck": "Quantum Scarf"})
    traits, im = genesis.random_token(seed=7)
    big = genesis.scale(im, 16)

Missing categories fall back to "None" when the category has one,
otherwise to the top trait of the list (e.g. Background).
"""
import json
import os
import random

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SIZE = 32
_DATA = None
_CACHE = {}


def load(path=None):
    global _DATA
    if path is None and _DATA is not None:
        return _DATA
    with open(path or os.path.join(HERE, "traits.json")) as f:
        data = json.load(f)
    if path is None:
        _DATA = data
    return data


def palette_rgb(data=None):
    data = data or load()
    return [tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) for h in data["palette"]]


def rle_decode(hexstr, n_colors=None):
    raw = bytes.fromhex(hexstr)
    if len(raw) % 2:
        raise ValueError("odd RLE byte count")
    out = []
    for i in range(0, len(raw), 2):
        n, v = raw[i], raw[i + 1]
        if n == 0:
            raise ValueError("zero-length run")
        if n_colors is not None and v > n_colors:
            raise ValueError("colour index %d out of palette" % v)
        out.extend([v] * n)
    if len(out) != SIZE * SIZE:
        raise ValueError("RLE covers %d pixels, expected %d" % (len(out), SIZE * SIZE))
    return out


def categories(data=None):
    return [c["name"] for c in (data or load())["categories"]]


def traits(category, data=None):
    for c in (data or load())["categories"]:
        if c["name"] == category:
            return c["traits"]
    raise KeyError(category)


def layer_indices(category, trait, data=None):
    data = data or load()
    key = (id(data), category, trait)
    if key not in _CACHE:
        for t in traits(category, data):
            if t["name"] == trait:
                _CACHE[key] = rle_decode(t["rle"], len(data["palette"]))
                break
        else:
            raise KeyError("%s / %s" % (category, trait))
    return _CACHE[key]


def layer_image(category, trait, data=None):
    data = data or load()
    pal = palette_rgb(data)
    im = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    px = im.load()
    for i, v in enumerate(layer_indices(category, trait, data)):
        if v:
            px[i % SIZE, i // SIZE] = pal[v - 1] + (255,)
    return im


def default_trait(category, data=None):
    names = [t["name"] for t in traits(category, data)]
    return "None" if "None" in names else names[0]


def compose_indices(selection, data=None):
    """selection: {category: trait}. Returns 1024 palette indices (0 = empty)."""
    data = data or load()
    out = [0] * (SIZE * SIZE)
    for cat in categories(data):
        trait = selection.get(cat) or default_trait(cat, data)
        for i, v in enumerate(layer_indices(cat, trait, data)):
            if v:
                out[i] = v
    return out


def render_token(selection, data=None):
    """Compose a token at native 32x32 (RGBA, opaque when a Background is set)."""
    data = data or load()
    pal = palette_rgb(data)
    im = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    px = im.load()
    for i, v in enumerate(compose_indices(selection, data)):
        if v:
            px[i % SIZE, i // SIZE] = pal[v - 1] + (255,)
    return im


def render_character(selection, data=None):
    """Same as render_token but without the Background layer (transparent)."""
    data = data or load()
    bg_cat = categories(data)[0]
    sel = dict(selection)
    out = [0] * (SIZE * SIZE)
    for cat in categories(data):
        if cat == bg_cat:
            continue
        trait = sel.get(cat) or default_trait(cat, data)
        for i, v in enumerate(layer_indices(cat, trait, data)):
            if v:
                out[i] = v
    pal = palette_rgb(data)
    im = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    px = im.load()
    for i, v in enumerate(out):
        if v:
            px[i % SIZE, i // SIZE] = pal[v - 1] + (255,)
    return im


def random_traits(seed, data=None):
    data = data or load()
    rng = random.Random(seed)
    sel = {}
    for c in data["categories"]:
        names = [t["name"] for t in c["traits"]]
        weights = [t["weight"] for t in c["traits"]]
        sel[c["name"]] = rng.choices(names, weights=weights, k=1)[0]
    return sel


def random_token(seed, data=None):
    """Returns (traits dict, 32x32 RGBA image) for a seeded weighted roll."""
    sel = random_traits(seed, data)
    return sel, render_token(sel, data)


def rarity(category, trait, data=None):
    ts = traits(category, data)
    total = sum(t["weight"] for t in ts)
    for t in ts:
        if t["name"] == trait:
            return t["weight"] / total
    raise KeyError(trait)


def scale(im, k):
    return im.resize((im.width * k, im.height * k), Image.NEAREST)


QELVIN = {
    "Background": "Aurora Night",
    "Body": "Emperor",
    "Belly": "Plain",
    "Feet": "Orange",
    "Charm": "Qubit Amulet",
    "Neck": "Quantum Scarf",
    "Eyes": "Bright",
    "Beak": "Classic",
    "Headwear": "Crystal Crest",
    "Held Item": "None",
}
