"""Preview sheets for Qwaddle Genesis, rendered from traits.json."""
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "src"))
import qpix  # noqa: E402
import genesis  # noqa: E402

OUT = os.path.join(HERE, "previews")
INK = (245, 251, 255)
DIM = (138, 147, 184)
PANEL = (14, 20, 56)
GUTTER = (7, 10, 28)

BASE = {
    "Background": "Aurora Night",
    "Body": "Emperor",
    "Belly": "Plain",
    "Feet": "Orange",
    "Charm": "None",
    "Neck": "None",
    "Eyes": "Bright",
    "Beak": "Classic",
    "Headwear": "None",
    "Held Item": "None",
}

SHOWCASE = [
    # 1: Qelvin himself, as a Genesis token
    dict(genesis.QELVIN),
    dict(Background="Polar Dawn", Body="Rockhopper", Belly="Krill Stain", Feet="Pink",
         Charm="Ice Bell", Neck="Candy Scarf", Eyes="Determined", Beak="Laughing",
         Headwear="Snow Pile", **{"Held Item": "Fish"}),
    dict(Background="Station Lights", Body="Chinstrap", Belly="Stitched Patch", Feet="Snow Boots",
         Charm="Station Pass", Neck="Fur Collar", Eyes="Sleepy", Beak="Classic",
         Headwear="Headlamp", **{"Held Item": "Hot Cocoa"}),
    dict(Background="Inside the Vault", Body="Obsidian", Belly="Merkle Tattoo", Feet="Golden",
         Charm="None", Neck="Bow Tie", Eyes="Monocle", Beak="Golden",
         Headwear="None", **{"Held Item": "Mini Vault"}),
    dict(Background="Absolute Zero", Body="Aurora", Belly="Plain", Feet="Ice Floe",
         Charm="Qubit Amulet", Neck="Hash Chain", Eyes="Qubit Glow", Beak="Classic",
         Headwear="Frost Crown", **{"Held Item": "Merkle Kite"}),
    dict(Background="Under the Ice", Body="Gentoo", Belly="Freckles", Feet="Swim Fins",
         Charm="Compass", Neck="Ice Scarf", Eyes="Starry", Beak="Bubblegum",
         Headwear="Snow Goggles", **{"Held Item": "Snowball"}),
]


def grid64(seed0=1000):
    k, gut, n = 8, 2, 8
    side = n * 32 * k + (n + 1) * gut
    sheet = Image.new("RGB", (side, side), GUTTER)
    for i in range(n * n):
        _, im = genesis.random_token(seed0 + i)
        x = gut + (i % n) * (32 * k + gut)
        y = gut + (i // n) * (32 * k + gut)
        sheet.paste(genesis.scale(im, k).convert("RGB"), (x, y))
    qpix.save_png(sheet, os.path.join(OUT, "grid-64.png"))
    return sheet


def rarity_sheet():
    data = genesis.load()
    tile, col_w, label_w, row_h = 64, 104, 86, 98
    maxn = max(len(c["traits"]) for c in data["categories"])
    W = label_w + maxn * col_w + 8
    H = 22 + len(data["categories"]) * row_h + 6
    sheet = Image.new("RGB", (W, H), GUTTER)
    qpix.draw_text(sheet, 8, 7, "QWADDLE GENESIS  TRAITS AND ODDS", INK)
    for r, cat in enumerate(data["categories"]):
        y = 22 + r * row_h
        qpix.draw_text(sheet, 8, y + 28, cat["name"], INK)
        qpix.draw_text(sheet, 8, y + 40, "%d TRAITS" % len(cat["traits"]), DIM)
        for i, t in enumerate(cat["traits"]):
            sel = dict(BASE)
            sel[cat["name"]] = t["name"]
            if cat["name"] == "Background":
                im = genesis.render_token(sel)
            else:
                im = Image.new("RGBA", (32, 32), PANEL + (255,))
                im.alpha_composite(genesis.render_character(sel))
            x = label_w + i * col_w
            sheet.paste(genesis.scale(im, 2).convert("RGB"), (x, y))
            qpix.draw_text(sheet, x, y + tile + 4, t["name"][:16], INK)
            pct = 100.0 * genesis.rarity(cat["name"], t["name"])
            qpix.draw_text(sheet, x, y + tile + 14, ("%.1f%%" % pct) if pct >= 1 else ("%.2f%%" % pct), DIM)
    sheet = genesis.scale(sheet, 2)
    qpix.save_png(sheet, os.path.join(OUT, "rarity-sheet.png"))
    return sheet


def showcase():
    for i, sel in enumerate(SHOWCASE, 1):
        im = genesis.render_token(sel).convert("RGB")
        qpix.save_png(genesis.scale(im, 16), os.path.join(OUT, "showcase-%d.png" % i))


def make_all():
    genesis._DATA = None
    genesis._CACHE.clear()
    grid64()
    rarity_sheet()
    showcase()


if __name__ == "__main__":
    make_all()
