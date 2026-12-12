/**
 * Personal Genesis WL card: a landscape 1600x900 (16:9) pixel-art image made in the browser.
 *
 * The card shows the holder's own Genesis penguin, rolled deterministically from the wallet:
 * keccak256(wallet lowercase + "|qwaddle-wl") gives 32 bytes; each trait category reads its own
 * two bytes and picks a trait with the collection's weights (public/wl/genesis-traits.json, the
 * same data the contract stores: RLE pairs [count, value] over a 32x32 grid, value 0 = empty,
 * else palette[value - 1], categories drawn in order, Background first; see brand/genesis).
 * Other bytes pick one of five colourways, the card code and the sky details.
 *
 * The scene is drawn on a 400x225 grid and scaled x4 with nearest neighbour, so every pixel is a
 * 4x4 block; the penguin is drawn at 4 grid px per art pixel (x16 = 512 px). Text is drawn at full
 * resolution in the app's pixel fonts (Pixelify Sans, Silkscreen) after document.fonts.load.
 *
 * Copy rule: no counts, no scarcity, no price or value. "WL holders free mint Genesis".
 */
import { hexToBytes, keccak256, toBytes } from "viem";

export const CARD_W = 1600;
export const CARD_H = 900;
const U = 4; // real px per grid px
const GW = CARD_W / U; // 400
const GH = CARD_H / U; // 225
const ART = 32;

// ------------------------------------------------------------------ genesis traits

interface TraitData {
  palette: string[];
  categories: { name: string; traits: { name: string; weight: number; rle: string }[] }[];
}

let traitsP: Promise<TraitData> | null = null;
function loadTraits(): Promise<TraitData> {
  if (!traitsP) {
    traitsP = fetch("/wl/genesis-traits.json").then((r) => {
      if (!r.ok) throw new Error(`Genesis traits: HTTP ${r.status}`);
      return r.json() as Promise<TraitData>;
    });
    traitsP.catch(() => (traitsP = null));
  }
  return traitsP;
}

const layerCache = new Map<string, Uint8Array>();
function decodeRle(hex: string): Uint8Array {
  const cached = layerCache.get(hex);
  if (cached) return cached;
  const out = new Uint8Array(ART * ART);
  let p = 0;
  for (let i = 0; i + 3 < hex.length + 1 && p < out.length; i += 4) {
    const n = parseInt(hex.slice(i, i + 2), 16);
    const v = parseInt(hex.slice(i + 2, i + 4), 16);
    out.fill(v, p, Math.min(out.length, p + n));
    p += n;
  }
  layerCache.set(hex, out);
  return out;
}

// ------------------------------------------------------------------ deterministic roll

export interface Colourway {
  name: string;
  sky: string[]; // top to horizon, 5 bands
  aurora: [string, string];
  mtnBack: string;
  mtnFront: string;
  cap: string;
  snow: [string, string, string]; // light, mid, shadow
  accent: string; // frame, kicker
  accentLo: string;
  title: string; // "WL CARD"
  lattice: string;
}

export const COLOURWAYS: Colourway[] = [
  {
    name: "Aurora",
    sky: ["#070a1c", "#0a0e24", "#0e1438", "#13204a", "#1c2b5e"],
    aurora: ["#2bffb0", "#29c7ff"],
    mtnBack: "#1c2b5e",
    mtnFront: "#24397a",
    cap: "#6cb4ec",
    snow: ["#f5fbff", "#cfe9fb", "#8fb8e0"],
    accent: "#2bffb0",
    accentLo: "#1b7a5c",
    title: "#ffd24a",
    lattice: "#2d5aa8",
  },
  {
    name: "Glacier",
    sky: ["#061424", "#0b2a45", "#0f3656", "#12506e", "#1d6584"],
    aurora: ["#b8fdff", "#6cb4ec"],
    mtnBack: "#12506e",
    mtnFront: "#2a8fae",
    cap: "#cfe9fb",
    snow: ["#f5fbff", "#cfe9fb", "#a9dcef"],
    accent: "#3ff0ff",
    accentLo: "#12506e",
    title: "#f5fbff",
    lattice: "#2a8fae",
  },
  {
    name: "Midnight",
    sky: ["#03040c", "#070a1c", "#0e1438", "#1a1650", "#2a1d6b"],
    aurora: ["#9b5cff", "#3ff0ff"],
    mtnBack: "#1a1650",
    mtnFront: "#2a1d6b",
    cap: "#b06bff",
    snow: ["#f5fbff", "#cfe9fb", "#8a93b8"],
    accent: "#3ff0ff",
    accentLo: "#5b2fc0",
    title: "#b8fdff",
    lattice: "#5b2fc0",
  },
  {
    name: "Ember",
    sky: ["#0a0716", "#170d24", "#26112c", "#3c1a2c", "#5a2a26"],
    aurora: ["#ff9a3c", "#ffd24a"],
    mtnBack: "#3c1a2c",
    mtnFront: "#4a2c1c",
    cap: "#ffb48c",
    snow: ["#fff8ee", "#f2dcc8", "#c98f6a"],
    accent: "#ff9a3c",
    accentLo: "#d4601a",
    title: "#ffd24a",
    lattice: "#8a5634",
  },
  {
    name: "Krill",
    sky: ["#0b0614", "#170a26", "#2a1238", "#3f1846", "#6a2f7a"],
    aurora: ["#ff7f9e", "#ff9ccf"],
    mtnBack: "#3f1846",
    mtnFront: "#6a2f7a",
    cap: "#ff9ccf",
    snow: ["#fff5fa", "#f4dceb", "#c77fa8"],
    accent: "#ff7f9e",
    accentLo: "#a8264a",
    title: "#ffd6e6",
    lattice: "#b4508f",
  },
];

export interface WlCardInfo {
  hash: `0x${string}`;
  traits: { category: string; trait: string }[];
  colourway: Colourway;
  code: string;
}

/** The wallet's penguin, colourway and card code (no drawing). */
export async function wlCardInfo(wallet: string): Promise<WlCardInfo> {
  const data = await loadTraits();
  const hash = keccak256(toBytes(wallet.toLowerCase() + "|qwaddle-wl"));
  const b = hexToBytes(hash);
  const traits = data.categories.map((c, i) => {
    const u16 = (b[(2 * i) % 32] << 8) | b[(2 * i + 1) % 32];
    const total = c.traits.reduce((s, t) => s + t.weight, 0);
    let r = Math.floor((u16 * total) / 65536);
    let pick = c.traits[c.traits.length - 1];
    for (const t of c.traits) {
      if (r < t.weight) {
        pick = t;
        break;
      }
      r -= t.weight;
    }
    return { category: c.name, trait: pick.name };
  });
  const hex = (i: number) => b[i].toString(16).padStart(2, "0").toUpperCase();
  return {
    hash,
    traits,
    colourway: COLOURWAYS[b[20] % COLOURWAYS.length],
    code: `QW-${hex(24)}${hex(25)}-${hex(26)}${hex(27)}`,
  };
}

/** Up to four trait lines worth showing: the body, then the first notable extras. */
export function featuredTraits(info: WlCardInfo): { category: string; trait: string }[] {
  const by = Object.fromEntries(info.traits.map((t) => [t.category, t.trait]));
  const out = [{ category: "Body", trait: by.Body }];
  for (const c of ["Headwear", "Held Item", "Eyes", "Charm", "Neck", "Background"]) {
    if (out.length >= 4) break;
    const t = by[c];
    if (!t || t === "None" || (c === "Eyes" && t === "Bright")) continue;
    out.push({ category: c, trait: t });
  }
  for (const c of ["Background", "Feet", "Beak"]) {
    if (out.length >= 4) break;
    if (!out.some((o) => o.category === c) && by[c]) out.push({ category: c, trait: by[c] });
  }
  return out;
}

export const shortWallet = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;

// ------------------------------------------------------------------ helpers

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const imgCache = new Map<string, Promise<HTMLImageElement | null>>();
function loadImage(src: string): Promise<HTMLImageElement | null> {
  let p = imgCache.get(src);
  if (!p) {
    p = new Promise((res) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
    imgCache.set(src, p);
  }
  return p;
}

let fontsP: Promise<void> | null = null;
function loadFonts(): Promise<void> {
  if (!fontsP) {
    const f = typeof document !== "undefined" ? document.fonts : undefined;
    fontsP = f
      ? Promise.all([f.load('700 64px "Pixelify Sans"'), f.load('600 64px "Pixelify Sans"'), f.load('400 24px "Silkscreen"'), f.load('500 24px "JetBrains Mono"')]).then(
          () => undefined,
          () => undefined,
        )
      : Promise.resolve();
  }
  return fontsP;
}

const PIXEL = '"Pixelify Sans", ui-monospace, monospace';
const SMALL = '"Silkscreen", ui-monospace, monospace';
const MONO = '"JetBrains Mono", ui-monospace, monospace';
const INK = "#0a0e24";

/** Pixelify Sans joins "fi" / "fl" into one glyph; a zero-width non-joiner keeps them apart. */
const noLig = (s: string) => s.replace(/f(?=[il])/g, "f‌");

// ------------------------------------------------------------------ scene (grid px)

/** Grid area behind the title, handle and wallet: no sparkles or snowflakes there. */
const inText = (x: number, y: number) => x > 170 && x < 392 && y > 30 && y < 112;

function drawScene(g: CanvasRenderingContext2D, cw: Colourway, rand: () => number) {
  const px = (x: number, y: number, c: string, w = 1, h = 1) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  // sky: flat bands with a checker dither at each seam
  const horizon = 150;
  const band = Math.ceil(horizon / cw.sky.length);
  for (let i = 0; i < cw.sky.length; i++) px(0, i * band, cw.sky[i], GW, band);
  for (let i = 1; i < cw.sky.length; i++) {
    const y0 = i * band;
    for (let y = y0 - 3; y < y0 + 3; y++)
      for (let x = 0; x < GW; x++) {
        const above = y < y0;
        const keep = above ? (x + y) % 2 === 0 && y >= y0 - 2 : (x + y) % 2 === 0 && y < y0 + 2;
        if (keep) px(x, y, above ? cw.sky[i] : cw.sky[i - 1]);
      }
  }
  // lattice: a quiet grid of points and links (the post-quantum nod), right half only
  g.globalAlpha = 0.28;
  for (let j = 0; j < 14; j++)
    for (let i = 0; i < 26; i++) {
      const x = 190 + i * 8 + (j % 2) * 4;
      const y = 8 + j * 8;
      if (x >= GW - 8) continue;
      px(x, y, cw.lattice);
      if ((i * 7 + j * 3) % 5 === 0) for (let k = 1; k < 4; k++) px(x + k, y + k, cw.lattice);
    }
  g.globalAlpha = 1;
  // stars
  for (let i = 0; i < 90; i++) {
    const x = Math.floor(rand() * GW);
    const y = Math.floor(rand() * 130);
    px(x, y, rand() < 0.2 ? cw.aurora[1] : "#cfe9fb");
  }
  for (let i = 0; i < 9; i++) {
    const x = 6 + Math.floor(rand() * (GW - 12));
    const y = 6 + Math.floor(rand() * 90);
    if (inText(x, y)) continue;
    px(x, y - 2, "#f5fbff", 1, 5);
    px(x - 2, y, "#f5fbff", 5, 1);
    g.globalAlpha = 0.5;
    px(x - 1, y - 1, "#f5fbff", 3, 3);
    g.globalAlpha = 1;
  }
  // aurora ribbons: dithered curtains
  const ribbons: { base: number; amp: number; col: string; thick: number }[] = [
    { base: 30 + rand() * 10, amp: 10, col: cw.aurora[0], thick: 14 },
    { base: 52 + rand() * 10, amp: 8, col: cw.aurora[1], thick: 10 },
  ];
  const ph = rand() * 6.28;
  for (const r of ribbons) {
    for (let x = 0; x < GW; x++) {
      const c = r.base + Math.sin(x * 0.021 + ph) * r.amp + Math.sin(x * 0.057 + ph * 2) * (r.amp / 3);
      const t = r.thick * (0.65 + 0.35 * Math.sin(x * 0.033 + ph * 3));
      for (let y = Math.floor(c - t); y < c + t * 0.6; y++) {
        const d = Math.abs(y - c) / t; // 0 at the core
        const lvl = d < 0.25 ? 3 : d < 0.55 ? 2 : 1;
        const on = lvl === 3 ? (x + y) % 2 === 0 : lvl === 2 ? (x % 2 === 0 && y % 2 === 0) : (x % 4 === 0 && y % 2 === 0) || (x % 4 === 2 && y % 2 === 1 && (x + y) % 8 === 3);
        if (on) {
          g.globalAlpha = lvl === 3 ? 0.55 : lvl === 2 ? 0.45 : 0.35;
          px(x, y, r.col);
        }
      }
      // curtain drips below the ribbon
      if (x % 3 === 0 && Math.sin(x * 0.4 + ph) > 0.3) {
        g.globalAlpha = 0.12;
        px(x, Math.floor(c + t * 0.6), r.col, 1, Math.floor(3 + 6 * Math.abs(Math.sin(x * 0.13))));
      }
    }
  }
  g.globalAlpha = 1;
  // mountains: stepped pixel ridges, back then front, lit from the left, with snow caps
  const ridge = (baseY: number, peaks: [number, number][], body: string, shade: string, cap: string, capDepth: number) => {
    for (let x = 0; x < GW; x++) {
      let top = GH;
      let best: [number, number] = peaks[0];
      for (const p of peaks) {
        const t = baseY - p[1] + Math.floor(Math.abs(x - p[0]) * 0.7);
        if (t < top) {
          top = t;
          best = p;
        }
      }
      if (top >= baseY) top = baseY;
      px(x, top, x > best[0] ? shade : body, 1, GH - top);
      const capEnd = baseY - best[1] + capDepth + ((x * 7) % 3);
      if (capEnd > top && best[1] > capDepth + 4) px(x, top, cap, 1, capEnd - top);
    }
  };
  const peaksBack: [number, number][] = [];
  for (let i = 0; i < 6; i++) peaksBack.push([Math.floor(i * 75 + rand() * 40), 30 + Math.floor(rand() * 24)]);
  ridge(178, peaksBack, cw.mtnBack, cw.sky[3], cw.cap, 7);
  const peaksFront: [number, number][] = [];
  for (let i = 0; i < 5; i++) peaksFront.push([Math.floor(i * 95 + 30 + rand() * 40), 16 + Math.floor(rand() * 16)]);
  ridge(196, peaksFront, cw.mtnFront, cw.mtnBack, cw.snow[1], 5);
  // ground: snow with a shadow lip and a few drifts
  px(0, 200, cw.snow[1], GW, GH - 200);
  px(0, 200, cw.snow[0], GW, 2);
  for (let x = 0; x < GW; x++) if ((x * 13) % 7 < 2) px(x, 202, cw.snow[0]);
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(rand() * GW);
    const y = 206 + Math.floor(rand() * 16);
    const w = 6 + Math.floor(rand() * 16);
    px(x, y, cw.snow[2], w, 1);
    px(x + 2, y - 1, cw.snow[0], Math.max(1, w - 4), 1);
  }
  // falling snow
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(rand() * GW);
    const y = Math.floor(rand() * 200);
    if (inText(x, y)) continue;
    g.globalAlpha = 0.35 + rand() * 0.4;
    px(x, y, "#f5fbff", rand() < 0.15 ? 2 : 1, rand() < 0.15 ? 2 : 1);
  }
  g.globalAlpha = 1;
}

/** 2-px pixel frame with notched corners (grid px). */
function frame(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string, t = 1) {
  g.fillStyle = c;
  g.fillRect(x + t, y, w - 2 * t, t);
  g.fillRect(x + t, y + h - t, w - 2 * t, t);
  g.fillRect(x, y + t, t, h - 2 * t);
  g.fillRect(x + w - t, y + t, t, h - 2 * t);
}

/** Panel: ink shadow, fill, notched frame (grid px). */
function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, edge: string, alpha = 1) {
  g.fillStyle = "#02040c";
  g.fillRect(x + 1, y + 2, w, h);
  g.globalAlpha = alpha;
  g.fillStyle = fill;
  g.fillRect(x + 1, y + 1, w - 2, h - 2);
  g.globalAlpha = 1;
  frame(g, x, y, w, h, edge);
}

// ------------------------------------------------------------------ text (real px)

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, family: string, max: number, maxWidth: number, min = 18) {
  let size = max;
  for (; size > min; size -= 2) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
  }
  ctx.font = `${weight} ${size}px ${family}`;
  return size;
}

function shadowText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, shadow: string, off: number) {
  ctx.fillStyle = shadow;
  ctx.fillText(text, x + off, y + off);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

// ------------------------------------------------------------------ public API

export interface WlCardInput {
  wallet: string;
  handle: string;
}

/** Draws the card for a wallet and X handle (handle without "@"). */
export async function renderWlCard({ wallet, handle }: WlCardInput): Promise<HTMLCanvasElement> {
  const [data, info, mark, qelvin] = await Promise.all([loadTraits(), wlCardInfo(wallet), loadImage("/qwaddle-mark.png"), loadImage("/ui/qelvin/wave.png"), loadFonts()]);
  const cw = info.colourway;
  const seedBytes = hexToBytes(info.hash);
  const rand = rng((seedBytes[28] << 24) | (seedBytes[29] << 16) | (seedBytes[30] << 8) | seedBytes[31]);

  // ---- grid layer (400x225)
  const low = document.createElement("canvas");
  low.width = GW;
  low.height = GH;
  const g = low.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  drawScene(g, cw, rand);

  // outer card frame
  frame(g, 3, 3, GW - 6, GH - 6, INK, 2);
  frame(g, 5, 5, GW - 10, GH - 10, cw.accent, 1);
  // corner gems
  for (const [cx, cy] of [
    [7, 7],
    [GW - 10, 7],
    [7, GH - 10],
    [GW - 10, GH - 10],
  ]) {
    g.fillStyle = cw.title;
    g.fillRect(cx + 1, cy, 1, 3);
    g.fillRect(cx, cy + 1, 3, 1);
  }

  // portrait: framed, penguin 128x128 grid px (x16 real)
  const PX = 22;
  const PY = 34;
  const PS = 128;
  panel(g, PX - 6, PY - 6, PS + 12, PS + 12, INK, cw.accent);
  frame(g, PX - 3, PY - 3, PS + 6, PS + 6, cw.title);
  g.fillStyle = INK;
  g.fillRect(PX - 2, PY - 2, PS + 4, PS + 4);
  const sel = Object.fromEntries(info.traits.map((t) => [t.category, t.trait]));
  const pal = data.palette;
  const comp = new Uint8Array(ART * ART);
  for (const c of data.categories) {
    const tr = c.traits.find((t) => t.name === sel[c.name]) ?? c.traits[0];
    const layer = decodeRle(tr.rle);
    for (let i = 0; i < layer.length; i++) if (layer[i]) comp[i] = layer[i];
  }
  const k = PS / ART;
  for (let i = 0; i < comp.length; i++) {
    const v = comp[i];
    if (!v) continue;
    g.fillStyle = pal[v - 1] ?? "#000";
    g.fillRect(PX + (i % ART) * k, PY + Math.floor(i / ART) * k, k, k);
  }
  // nameplate under the portrait
  panel(g, PX - 6, PY + PS + 10, PS + 12, 18, INK, cw.accentLo);

  // right column panels
  const RX = 176;
  // trait chips (2x2)
  const feats = featuredTraits(info);
  const chipW = 100;
  const chipH = 22;
  const chipY = 118;
  feats.forEach((_, i) => {
    const x = RX + (i % 2) * (chipW + 6);
    const y = chipY + Math.floor(i / 2) * (chipH + 5);
    panel(g, x, y, chipW, chipH, INK, cw.accentLo, 0.82);
  });
  // gold ribbon with pointed pixel ends
  const RBY = 176;
  const RBW = 164;
  const RBH = 20;
  const ribbonRow = (y: number, inset: number, c: string, dx = 0, dy = 0) => {
    g.fillStyle = c;
    g.fillRect(RX + inset + dx, y + dy, RBW - 2 * inset, 1);
  };
  for (let r = 0; r < RBH; r++) {
    const inset = Math.floor(Math.abs(r - (RBH - 1) / 2) / 2);
    ribbonRow(RBY + r, inset, "#02040c", 1, 2);
  }
  for (let r = 0; r < RBH; r++) {
    const inset = Math.floor(Math.abs(r - (RBH - 1) / 2) / 2);
    ribbonRow(RBY + r, inset, r < 2 ? "#ffe596" : r >= RBH - 2 ? "#b8891e" : "#ffd24a");
  }

  // Qelvin cameo, waving from the snow (sprite frame 40x40, x1 grid = x4 real)
  if (qelvin) g.drawImage(qelvin, 0, 0, 40, 40, RX + RBW + 8, GH - 54, 40, 40);

  // ---- scale up
  const out = document.createElement("canvas");
  out.width = CARD_W;
  out.height = CARD_H;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(low, 0, 0, CARD_W, CARD_H);
  ctx.textBaseline = "alphabetic";

  const R = RX * U; // 704
  const RW = (RBW + 6) * U; // right column width
  // header: mark + QWADDLE GENESIS, code at right
  if (mark) ctx.drawImage(mark, PX * U - 20, 50, 64, 64);
  ctx.font = `400 36px ${SMALL}`;
  shadowText(ctx, "QWADDLE GENESIS", PX * U + 58, 98, cw.accent, INK, 4);
  ctx.textAlign = "right";
  ctx.font = `400 26px ${SMALL}`;
  const codeW = ctx.measureText(info.code).width;
  ctx.fillStyle = "rgba(2,4,12,0.72)";
  ctx.fillRect(CARD_W - 64 - codeW - 24, 62, codeW + 24, 44);
  ctx.fillStyle = cw.accent;
  ctx.fillRect(CARD_W - 64 - codeW - 24, 102, codeW + 24, 4);
  ctx.fillStyle = "#f5fbff";
  ctx.fillText(info.code, CARD_W - 76, 94);
  ctx.textAlign = "left";

  // WL CARD
  ctx.font = `700 168px ${PIXEL}`;
  ctx.fillStyle = INK;
  ctx.fillText("WL CARD", R + 10, 286 + 10);
  ctx.fillStyle = cw.accentLo;
  ctx.fillText("WL CARD", R + 5, 286 + 5);
  ctx.fillStyle = cw.title;
  ctx.fillText("WL CARD", R, 286);

  // @handle
  const h = noLig(`@${handle}`);
  fitFont(ctx, h, 700, PIXEL, 84, RW - 10, 36);
  shadowText(ctx, h, R, 378, "#f5fbff", INK, 5);
  // wallet
  ctx.font = `500 32px ${MONO}`;
  shadowText(ctx, shortWallet(wallet), R + 2, 432, "#cfe9fb", INK, 3);
  const ww = ctx.measureText(shortWallet(wallet)).width;
  ctx.font = `400 20px ${SMALL}`;
  ctx.fillStyle = cw.accent;
  ctx.fillText(cw.name.toUpperCase() + " EDITION", R + ww + 26, 430);

  // traits
  feats.forEach((f, i) => {
    const x = (RX + (i % 2) * (chipW + 6)) * U + 22;
    const y = (chipY + Math.floor(i / 2) * (chipH + 5)) * U;
    ctx.font = `400 18px ${SMALL}`;
    ctx.fillStyle = cw.accent;
    ctx.fillText(f.category.toUpperCase(), x, y + 34);
    const t = noLig(f.trait);
    fitFont(ctx, t, 600, PIXEL, 34, chipW * U - 44, 20);
    ctx.fillStyle = "#f5fbff";
    ctx.fillText(t, x, y + 72);
  });

  // ribbon text
  const rib = "WL HOLDERS FREE MINT GENESIS";
  fitFont(ctx, rib, 700, PIXEL, 42, RBW * U - 72, 24);
  ctx.textAlign = "center";
  ctx.fillStyle = "#b8891e";
  ctx.fillText(rib, (RX + RBW / 2) * U + 2, RBY * U + 58 + 3);
  ctx.fillStyle = INK;
  ctx.fillText(rib, (RX + RBW / 2) * U, RBY * U + 58);
  ctx.textAlign = "left";

  // under the portrait: nameplate tag
  const tag = "POST-QUANTUM VAULT · LMS + ECDSA";
  ctx.textAlign = "center";
  fitFont(ctx, tag, 400, SMALL, 22, (PS + 4) * U, 12);
  ctx.fillStyle = "#cfe9fb";
  ctx.fillText(tag, (PX + PS / 2) * U, (PY + PS + 10) * U + 46);
  ctx.textAlign = "left";

  // footer chips on the snow
  const chip = (text: string, x: number, align: "left" | "right", fill: string, color: string) => {
    ctx.font = `700 32px ${PIXEL}`;
    const w = ctx.measureText(text).width + 36;
    const x0 = align === "left" ? x : x - w;
    ctx.fillStyle = "#02040c";
    ctx.fillRect(x0 + 4, 818 + 6, w, 52);
    ctx.fillStyle = fill;
    ctx.fillRect(x0, 818, w, 52);
    ctx.fillStyle = color;
    ctx.textAlign = "left";
    ctx.fillText(text, x0 + 18, 856);
  };
  chip("Mainnet · Fri Dec 18", PX * U - 24, "left", INK, "#f5fbff");
  chip("qwaddle.app", (RX + RBW) * U, "right", INK, cw.title);
  return out;
}

export function toPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Could not make the PNG."))), "image/png"));
}

/** File name for the downloaded card. */
export const cardFileName = (handle: string) => `qwaddle-wl-card-${handle.toLowerCase()}.png`;
