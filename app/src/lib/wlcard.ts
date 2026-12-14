/**
 * Personal Genesis WL card ("the vault window"): a landscape 1600x900 (16:9)
 * pixel-art image made in the browser. Centred, mirror-symmetric layout; see the layout notes below.
 *
 * The card shows the holder's own Genesis penguin, rolled deterministically from the wallet:
 * keccak256(wallet lowercase + "|qwaddle-wl") gives 32 bytes; each trait category reads its own
 * two bytes and picks a trait with the collection's weights (public/wl/genesis-traits.json, the
 * same data the contract stores: RLE pairs [count, value] over a 32x32 grid, value 0 = empty,
 * else palette[value - 1], categories drawn in order, Background first; see brand/genesis).
 * Other bytes pick the card code and the sky details; the colourway follows the X handle.
 *
 * The scene is drawn on a 400x225 grid and scaled x4 with nearest neighbour, so every pixel is a
 * 4x4 block; the penguin is drawn at 3 grid px per art pixel (x12 = 384 px). Text is drawn at full
 * resolution in the app's pixel fonts (Pixelify Sans, Silkscreen) after document.fonts.load.
 *
 * Copy rule: no counts, no scarcity, no price or value. The ribbon says "FREE MINT" (the mint is
 * free apart from a small platform fee, which the WL page states).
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
  {
    name: "Sunrise",
    sky: ["#140b02", "#2a1704", "#4a2a06", "#7a4a0a", "#b8780f"],
    aurora: ["#ffd24a", "#fff1a8"],
    mtnBack: "#5a3508",
    mtnFront: "#7a4a12",
    cap: "#ffe08a",
    snow: ["#fffaf0", "#f6e6c4", "#d1aa6a"],
    accent: "#ffd24a",
    accentLo: "#b8780f",
    title: "#fff1a8",
    lattice: "#9a6414",
  },
];

export interface WlCardInfo {
  hash: `0x${string}`;
  traits: { category: string; trait: string }[];
  colourway: Colourway;
  code: string;
}

/**
 * The wallet's penguin and card code, and the card's colourway (no drawing). The colourway follows
 * the X handle (any case) when one is given, so it changes live as the handle is typed; without a
 * handle it falls back to the wallet.
 */
export async function wlCardInfo(wallet: string, handle?: string): Promise<WlCardInfo> {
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
    colourway: COLOURWAYS[(handle ? hexToBytes(keccak256(toBytes(handle.toLowerCase() + "|qwaddle-wl-colour")))[0] : b[20]) % COLOURWAYS.length],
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

// ------------------------------------------------------------------ layout (grid px, 1 grid px = 4 real px)
//
// "The vault window": one centred, mirror-symmetric composition on an 8 px (2 grid px) rhythm.
// The holder's penguin hangs in the middle like a museum piece, framed by a Merkle hash tree
// (leaf pairs hashed into parent nodes = the post-quantum, hash-based seal), with a quantum lock
// and two orbiting qubits at the top of the frame and a gold FREE MINT ribbon across its foot.
// The hero word is split around the frame: W on the left, L on the right, each centred in its
// field. Everything else is small, centred on the axis, or mirrored left/right.

const CX = GW / 2; // 200: the mirror axis (between grid columns 199 and 200)
const ART_K = 3; // grid px per art px (penguin 96 grid = 384 real)
const PS = ART * ART_K; // 96
const PCY = 90; // penguin centre (grid y), also the frame's centre line
const PX0 = CX - PS / 2; // 152
const PY0 = PCY - PS / 2; // 42
const RING = 8; // leaf ring sits 8 grid px outside the art
const LX = PX0 - RING; // 144: left leaf line (right one is its mirror, 255)
const TY = PY0 - RING; // 34: top leaf line (bottom one is its mirror, 145)
const BY = 2 * PCY - 1 - TY; // 145
const OUT = 6; // parent ring, 6 grid px outside the leaf ring
const CLASP = 27; // half-width of the clear clasp under the lock on the top edge
const QX = 24; // qubits sit on the top leaf line, CX ± 24
const LOCK_R = 11;
const MARGIN = 16; // 64 real: outer margin for footer text
const SNOW_LIP = 200; // grid y where the snow ground starts

type Rect = [number, number, number, number]; // grid x0, y0, x1, y1 (inclusive)

/** Fills a grid rect and its mirror image about the vertical axis. */
function mx(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string) {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
  g.fillRect(2 * CX - x - w, y, w, h);
}
/** As mx, plus the mirror about the frame's horizontal centre line. */
function mq(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string) {
  mx(g, x, y, w, h, c);
  mx(g, x, 2 * PCY - y - h, w, h, c);
}

function drawScene(g: CanvasRenderingContext2D, cw: Colourway, rand: () => number, clear: (x: number, y: number) => boolean, heroFields: Rect[]) {
  const px = (x: number, y: number, c: string, w = 1, h = 1) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  const inRect = (x: number, y: number, rs: Rect[]) => rs.some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);
  // sky: flat bands with a checker dither at each seam
  const horizon = 150;
  px(0, 0, cw.sky[cw.sky.length - 1], GW, GH); // base fill: no transparent gaps below the horizon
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
  // stars
  for (let i = 0; i < 90; i++) {
    const x = Math.floor(rand() * GW);
    const y = Math.floor(rand() * 130);
    const blue = rand() < 0.2;
    if (!clear(x, y)) continue;
    px(x, y, blue ? cw.aurora[1] : "#cfe9fb");
  }
  // a few sparkles, never near the type or the frame
  for (let i = 0; i < 9; i++) {
    const x = 6 + Math.floor(rand() * (GW - 12));
    const y = 6 + Math.floor(rand() * 90);
    if (!clear(x, y) || inRect(x, y, heroFields)) continue;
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
        const on = lvl === 3 ? (x + y) % 2 === 0 : lvl === 2 ? x % 2 === 0 && y % 2 === 0 : (x % 4 === 0 && y % 2 === 0) || (x % 4 === 2 && y % 2 === 1 && (x + y) % 8 === 3);
        if (on) {
          g.globalAlpha = lvl === 3 ? 0.55 : lvl === 2 ? 0.45 : 0.35;
          px(x, y, r.col);
        }
      }
      if (x % 3 === 0 && Math.sin(x * 0.4 + ph) > 0.3) {
        g.globalAlpha = 0.12;
        px(x, Math.floor(c + t * 0.6), r.col, 1, Math.floor(3 + 6 * Math.abs(Math.sin(x * 0.13))));
      }
    }
  }
  g.globalAlpha = 1;
  // mountains: stepped pixel ridges, back then front, lit from the left, with snow caps. Peaks
  // near the frame keep no cap, so the focal point stays calm.
  const capOk = (peakX: number) => Math.abs(peakX - CX) > 100;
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
      if (capEnd > top && best[1] > capDepth + 4 && capOk(best[0])) px(x, top, cap, 1, capEnd - top);
    }
  };
  const peaksBack: [number, number][] = [];
  for (let i = 0; i < 6; i++) peaksBack.push([Math.floor(i * 75 + rand() * 40), 30 + Math.floor(rand() * 24)]);
  ridge(178, peaksBack, cw.mtnBack, cw.sky[3], cw.cap, 7);
  const peaksFront: [number, number][] = [];
  for (let i = 0; i < 5; i++) peaksFront.push([Math.floor(i * 95 + 30 + rand() * 40), 16 + Math.floor(rand() * 16)]);
  ridge(196, peaksFront, cw.mtnFront, cw.mtnBack, cw.snow[1], 5);
  // ground: snow with a shadow lip and a few drifts
  px(0, SNOW_LIP, cw.snow[1], GW, GH - SNOW_LIP);
  px(0, SNOW_LIP, cw.snow[0], GW, 2);
  for (let x = 0; x < GW; x++) if ((x * 13) % 7 < 2) px(x, SNOW_LIP + 2, cw.snow[0]);
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(rand() * GW);
    const y = 206 + Math.floor(rand() * 16);
    const w = 6 + Math.floor(rand() * 16);
    if (y > 205 && y < 220) continue; // keep the footer row clean
    px(x, y, cw.snow[2], w, 1);
    px(x + 2, y - 1, cw.snow[0], Math.max(1, w - 4), 1);
  }
  // falling snow
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(rand() * GW);
    const y = Math.floor(rand() * SNOW_LIP);
    const a = 0.35 + rand() * 0.4;
    const big = rand() < 0.15;
    if (!clear(x, y) || !clear(x + 1, y + 1)) continue;
    g.globalAlpha = a;
    px(x, y, "#f5fbff", big ? 2 : 1, big ? 2 : 1);
  }
  g.globalAlpha = 1;
}

/** Very soft accent glow around the frame: ordered dither that fades out, mirror-symmetric. */
function focalHalo(g: CanvasRenderingContext2D, cw: Colourway) {
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const hx = CX - (LX - OUT); // 62: half width of the frame's outer ring
  const hy = PCY - (TY - OUT); // 62
  const reach = 30;
  g.fillStyle = cw.accent;
  for (let y = 0; y < SNOW_LIP; y++)
    for (let x = 0; x < GW; x++) {
      const ax = Math.abs(x + 0.5 - CX);
      const dx = Math.max(0, ax - hx);
      const dy = Math.max(0, Math.abs(y + 0.5 - PCY) - hy);
      const d = Math.hypot(dx, dy);
      if (d <= 0 || d >= reach) continue;
      const t = 1 - d / reach;
      const bx = Math.floor(ax) & 3; // mirrored dither index
      if (t * t * 0.75 > BAYER[(y & 3) * 4 + bx] / 16) {
        g.globalAlpha = 0.08 + 0.12 * t;
        g.fillRect(x, y, 1, 1);
      }
    }
  g.globalAlpha = 1;
}

/** 1-px frame with notched corners (grid px). */
function frame(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string, t = 1) {
  g.fillStyle = c;
  g.fillRect(x + t, y, w - 2 * t, t);
  g.fillRect(x + t, y + h - t, w - 2 * t, t);
  g.fillRect(x, y + t, t, h - 2 * t);
  g.fillRect(x + w - t, y + t, t, h - 2 * t);
}

/**
 * The Merkle frame around the art. The leaf ring is a dotted line 8 grid px outside the art;
 * leaves come in pairs, each pair joined by a small bracket to its parent node on the outer ring
 * (a hash of the two), and the outer ring links the parents to the four gold corner roots.
 * Mirror-symmetric about both axes; the top centre is left clear for the lock.
 */
function merkleFrame(g: CanvasRenderingContext2D, cw: Colourway) {
  // leaf ring: dotted link line
  for (let x = LX; x < CX; x += 2) {
    mx(g, x, TY, 1, 1, cw.accentLo);
    mx(g, x, BY, 1, 1, cw.accentLo);
  }
  for (let y = TY; y < PCY; y += 2) mq(g, LX, y, 1, 1, cw.accentLo);
  // parent ring: fainter dotted line one tree level out, open under the lock
  g.globalAlpha = 0.6;
  for (let x = LX - OUT; x < CX; x += 2) {
    if (x <= CX - CLASP) mx(g, x, TY - OUT, 1, 1, cw.lattice);
    mx(g, x, BY + OUT, 1, 1, cw.lattice);
  }
  for (let y = TY - OUT; y < PCY; y += 2) mq(g, LX - OUT, y, 1, 1, cw.lattice);
  g.globalAlpha = 1;
  // horizontal pair (top edge, mirrored to the bottom), centred on grid boundary c
  const pairH = (c: number) => {
    mq(g, c - 3, TY - 3, 1, 2, cw.lattice); // stems
    mq(g, c + 2, TY - 3, 1, 2, cw.lattice);
    mq(g, c - 3, TY - 4, 6, 1, cw.lattice); // bar
    mq(g, c - 1, TY - 6, 2, 2, cw.accent); // parent
    mq(g, c - 4, TY - 1, 2, 2, "#f5fbff"); // leaves
    mq(g, c + 2, TY - 1, 2, 2, "#f5fbff");
  };
  // vertical pair (left edge, mirrored right and bottom), centred on grid boundary c
  const pairV = (c: number) => {
    mq(g, LX - 3, c - 3, 2, 1, cw.lattice);
    mq(g, LX - 3, c + 2, 2, 1, cw.lattice);
    mq(g, LX - 4, c - 3, 1, 6, cw.lattice);
    mq(g, LX - 6, c - 1, 2, 2, cw.accent);
    mq(g, LX - 1, c - 4, 2, 2, "#f5fbff");
    mq(g, LX - 1, c + 2, 2, 2, "#f5fbff");
  };
  pairH(LX + 16); // one pair either side of the lock clasp
  pairV(TY + 14); // two pairs per half side: 48 and 76 (mirrored to 104 and 132)
  pairV(TY + 42);
  // corner roots: gold nodes with an ink core
  mq(g, LX - 3, TY - 3, 6, 6, cw.title);
  mq(g, LX - 1, TY - 1, 2, 2, INK);
  // inner mat + gold hairline hugging the art
  frame(g, PX0 - 3, PY0 - 3, PS + 6, PS + 6, cw.title);
  g.fillStyle = INK;
  g.fillRect(PX0 - 2, PY0 - 2, PS + 4, PS + 4);
}

/** Quantum lock: a round ink seal with a pixel padlock, sitting on the top leaf line. */
function quantumLock(g: CanvasRenderingContext2D, cw: Colourway, cx: number, cy: number) {
  const R = LOCK_R;
  for (let y = -R; y < R; y++)
    for (let x = -R; x < R; x++) {
      const d = Math.hypot(x + 0.5, y + 0.5);
      if (d >= R) continue;
      g.fillStyle = d > R - 1.5 ? cw.accent : d > R - 2.6 ? INK : Math.abs(d - (R - 3.4)) < 0.5 ? cw.accentLo : INK;
      g.fillRect(cx + x, cy + y, 1, 1);
    }
  // padlock (mirror-symmetric about the axis): shackle, body, keyhole
  const L = cw.title;
  mx(g, cx - 3, cy - 7, 3, 1, L);
  mx(g, cx - 4, cy - 6, 2, 4, L);
  mx(g, cx - 5, cy - 2, 5, 8, L);
  mx(g, cx - 5, cy - 2, 5, 1, "#ffffff");
  mx(g, cx - 1, cy, 1, 3, INK);
}

/** The qubit orbit: a dotted ellipse over the lock with two lit qubits on its horizontal axis. */
function qubitOrbit(g: CanvasRenderingContext2D, cw: Colourway, cx: number, cy: number) {
  const rx = QX;
  const ry = 13;
  const seen = new Set<string>();
  for (let k = 0; k <= 40; k++) {
    const a = (k / 40) * (Math.PI / 2);
    const x = Math.floor(cx - rx * Math.cos(a));
    const y = Math.round(cy - ry * Math.sin(a));
    if (cx - x < LOCK_R + 1 && cy - y < LOCK_R + 1) continue;
    if (cx - x > rx - 3 && cy - y < 3) continue; // leave room around the qubit
    const key = `${x},${y}`;
    if (seen.has(key) || (x + y) % 2) continue;
    seen.add(key);
    g.globalAlpha = 0.85;
    mx(g, x, y, 1, 1, cw.accent);
  }
  g.globalAlpha = 1;
  // qubits: glow, ink rim, lit core
  const qx = cx - QX - 2;
  const qy = cy - 2;
  g.globalAlpha = 0.35;
  mx(g, qx - 2, qy + 1, 8, 2, cw.accent);
  mx(g, qx + 1, qy - 2, 2, 8, cw.accent);
  g.globalAlpha = 1;
  mx(g, qx - 1, qy - 1, 6, 6, INK);
  mx(g, qx, qy, 4, 4, cw.accent);
  mx(g, qx + 1, qy + 1, 1, 1, "#ffffff");
}

/** Gold ribbon across the foot of the frame, folded tails behind (grid px). */
function ribbon(g: CanvasRenderingContext2D, cy: number, w: number, h: number) {
  const x0 = CX - w / 2;
  const y0 = cy - h / 2;
  // tails: lower, darker, V-notched outer ends (shadows fall straight down: strict symmetry)
  const tw = 14;
  const ty = y0 + 4;
  for (let r = 0; r < h; r++) {
    const notch = Math.floor(Math.abs(r - (h - 1) / 2) / 1.3);
    const edge = Math.max(0, 5 - notch);
    mx(g, x0 - tw + edge, ty + r + 2, tw - edge, 1, "#02040c");
  }
  for (let r = 0; r < h; r++) {
    const notch = Math.floor(Math.abs(r - (h - 1) / 2) / 1.3);
    const edge = Math.max(0, 5 - notch);
    mx(g, x0 - tw + edge, ty + r, tw - edge, 1, r < 1 ? "#e0a92e" : "#b8891e");
  }
  // fold shadows where the band meets the tails
  mx(g, x0 - 2, ty + h - 4, 2, 4, "#6e4f12");
  // band
  g.fillStyle = "#02040c";
  g.fillRect(x0, y0 + 2, w, h);
  g.fillStyle = GOLD;
  g.fillRect(x0, y0, w, h);
  g.fillStyle = "#ffe596";
  g.fillRect(x0, y0, w, 2);
  g.fillStyle = "#b8891e";
  g.fillRect(x0, y0 + h - 2, w, 2);
  // stitched inner lines
  for (let x = x0 + 3; x < CX; x += 2) {
    mx(g, x, y0 + 3, 1, 1, "#b8891e");
    mx(g, x, y0 + h - 4, 1, 1, "#e0a92e");
  }
}

/**
 * Dark halo behind the frame: the frame's own outline (outer ring rect + every drawn pixel of the
 * frame layer) grown by 2 grid px, so there is no pasted rectangle around the lock or ribbon.
 */
function backing(g: CanvasRenderingContext2D, fg: HTMLCanvasElement) {
  const src = fg.getContext("2d")!.getImageData(0, 0, GW, GH).data;
  const solid = new Uint8Array(GW * GH);
  for (let i = 0; i < solid.length; i++) solid[i] = src[i * 4 + 3] > 0 ? 1 : 0;
  for (let y = TY - OUT; y <= BY + OUT; y++) for (let x = LX - OUT; x <= 2 * CX - 1 - (LX - OUT); x++) solid[y * GW + x] = 1;
  g.fillStyle = "#02040c";
  g.globalAlpha = 0.82;
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < GW; x++) {
      let hit = false;
      for (let dy = -2; dy <= 2 && !hit; dy++)
        for (let dx = -2; dx <= 2 && !hit; dx++) {
          if (dx * dx + dy * dy > 5) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < GW && yy < GH && solid[yy * GW + xx]) hit = true;
        }
      if (hit) g.fillRect(x, y, 1, 1);
    }
  g.globalAlpha = 1;
}

// ------------------------------------------------------------------ text (real px)

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, family: string, max: number, maxWidth: number, min = 18, step = 2) {
  let size = max;
  for (; size > min; size -= step) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
  }
  ctx.font = `${weight} ${size}px ${family}`;
  return size;
}

/** Width of tracked text (letter spacing drawn by hand; canvas letterSpacing is not everywhere yet). */
function spacedWidth(ctx: CanvasRenderingContext2D, text: string, track: number) {
  const chars = [...text];
  return chars.reduce((s, c) => s + ctx.measureText(c).width, 0) + track * (chars.length - 1);
}

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, track: number, align: "center" | "left" | "right" = "center") {
  const chars = [...text];
  const total = spacedWidth(ctx, text, track);
  let cx = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
  const prev = ctx.textAlign;
  ctx.textAlign = "left";
  for (const c of chars) {
    ctx.fillText(c, cx, y);
    cx += ctx.measureText(c).width + track;
  }
  ctx.textAlign = prev;
  return total;
}

/** Exact ink bounds of a glyph (font metrics are a few px off for pixel fonts), as TextMetrics fields. */
function inkBox(font: string, ch: string) {
  const S = 640;
  const o = 160;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.font = font;
  x.textBaseline = "alphabetic";
  x.fillStyle = "#000";
  x.fillText(ch, o, S - o);
  const d = x.getImageData(0, 0, S, S).data;
  let x0 = S, x1 = -1, y0 = S, y1 = -1;
  for (let y = 0; y < S; y++)
    for (let i = 0; i < S; i++)
      if (d[(y * S + i) * 4 + 3] > 127) {
        if (i < x0) x0 = i;
        if (i > x1) x1 = i;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return { actualBoundingBoxLeft: o - x0, actualBoundingBoxRight: x1 + 1 - o, actualBoundingBoxAscent: S - o - y0, actualBoundingBoxDescent: y1 + 1 - (S - o) };
}

const GOLD = "#ffd24a"; // the FREE MINT ribbon gold; FIRST uses the same hex in every colourway
const r4 = (v: number) => Math.round(v / 4) * 4;
const toGrid = (x0: number, y0: number, x1: number, y1: number, pad = 2): Rect => [Math.floor(x0 / U) - pad, Math.floor(y0 / U) - pad, Math.ceil(x1 / U) + pad, Math.ceil(y1 / U) + pad];

// ------------------------------------------------------------------ public API

export interface WlCardInput {
  wallet: string;
  handle: string;
}

/** Draws the card for a wallet and X handle (handle without "@"). */
export async function renderWlCard({ wallet, handle }: WlCardInput): Promise<HTMLCanvasElement> {
  const [data, info] = await Promise.all([loadTraits(), wlCardInfo(wallet, handle), loadFonts()]);
  const cw = info.colourway;
  const seedBytes = hexToBytes(info.hash);
  const rand = rng((seedBytes[28] << 24) | (seedBytes[29] << 16) | (seedBytes[30] << 8) | seedBytes[31]);

  const out = document.createElement("canvas");
  out.width = CARD_W;
  out.height = CARD_H;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.textBaseline = "alphabetic";
  const C = CX * U; // 800

  // ---- measure the type first: it defines the areas the snow and sparkles keep clear of
  const keepClear: Rect[] = [];

  // kicker
  const KICK_Y = 64;
  ctx.font = `400 28px ${SMALL}`;
  const kw = spacedWidth(ctx, "QWADDLE GENESIS", 6);
  keepClear.push(toGrid(C - kw / 2 - 96, KICK_Y - 28, C + kw / 2 + 96, KICK_Y + 6));

  // hero W | frame | L: each glyph (with its outward extrusion) centred in its field, between the
  // card's inner hairline and the frame's outer ring, and centred on the frame's centre line.
  ctx.font = `700 320px ${PIXEL}`;
  const SH = 12; // extrusion depth (two steps of 6)
  const mW = inkBox(ctx.font, "W");
  const mL = inkBox(ctx.font, "L");
  const asc = Math.max(mW.actualBoundingBoxAscent, mL.actualBoundingBoxAscent);
  const desc = Math.max(mW.actualBoundingBoxDescent, mL.actualBoundingBoxDescent);
  const heroY = Math.round(PCY * U + (asc - desc) / 2);
  const fieldL = 7 * U; // inner edge of the card hairline (grid 6)
  const fieldR = (LX - OUT) * U; // outer ring of the frame
  const fieldC = (fieldL + fieldR) / 2;
  const wx = Math.round(fieldC - (mW.actualBoundingBoxRight - mW.actualBoundingBoxLeft - SH) / 2);
  const lx = Math.round(CARD_W - fieldC - (mL.actualBoundingBoxRight - mL.actualBoundingBoxLeft + SH) / 2);
  const wBox = [wx - mW.actualBoundingBoxLeft - SH, heroY - asc, wx + mW.actualBoundingBoxRight, heroY + desc + SH];
  const lBox = [lx - mL.actualBoundingBoxLeft, heroY - asc, lx + mL.actualBoundingBoxRight + SH, heroY + desc + SH];
  keepClear.push(toGrid(wBox[0], wBox[1], wBox[2], wBox[3]), toGrid(lBox[0], lBox[1], lBox[2], lBox[3]));
  const heroFields: Rect[] = [
    [8, 30, LX - OUT - 8, 140],
    [2 * CX - (LX - OUT) + 8, 30, GW - 8, 140],
  ];

  // the frame block: outer ring, lock, orbit and ribbon tails
  keepClear.push([LX - OUT - 6, TY - 18, 2 * CX - 1 - (LX - OUT) + 6, BY + 14]);

  // @handle: as large as the cap allows, shrunk to fit between the inner edges of W and L
  const HANDLE_Y = 712; // on the 8 px grid
  const h = noLig(`@${handle}`);
  const handleMax = lBox[0] - wBox[2] - 64;
  const handleSize = fitFont(ctx, h, 700, PIXEL, 72, Math.min(handleMax, 720), 28, 4);
  const mH = ctx.measureText(h);
  const hx0 = C - mH.width / 2;
  keepClear.push(toGrid(hx0 - mH.actualBoundingBoxLeft, HANDLE_Y - mH.actualBoundingBoxAscent, hx0 + mH.actualBoundingBoxRight + 4, HANDLE_Y + mH.actualBoundingBoxDescent + 4));

  // the FIRST seal line
  const LEAD = "FIRST";
  const REST = "POST-QUANTUM NFT MARKETPLACE ON ROBINHOOD CHAIN";
  const FIRST_Y = 768;
  const markSpan = 0; // no end marks: the plain line reads best
  const firstSize = fitFont(ctx, `${LEAD} ${REST}`, 400, SMALL, 32, CARD_W - 2 * (MARGIN * U + 32) - 2 * markSpan, 20, 4);
  const wLead = ctx.measureText(`${LEAD} `).width;
  const wAll = ctx.measureText(`${LEAD} ${REST}`).width;
  const capF = ctx.measureText("F").actualBoundingBoxAscent;
  const fx = r4(C - wAll / 2);
  keepClear.push(toGrid(fx - markSpan - 8, FIRST_Y - capF - 8, fx + wAll + markSpan + 8, FIRST_Y + 8));

  const clear = (x: number, y: number) => !keepClear.some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);

  // ---- grid layer (400x225)
  const low = document.createElement("canvas");
  low.width = GW;
  low.height = GH;
  const g = low.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  drawScene(g, cw, rand, clear, heroFields);
  focalHalo(g, cw);

  // outer frame: ink + accent hairline, 6 grid px in on every side
  frame(g, 5, 5, GW - 10, GH - 10, INK, 1);
  frame(g, 6, 6, GW - 12, GH - 12, cw.accent, 1);

  // the vault window, drawn on its own layer so its dark halo can follow its outline
  const fg = document.createElement("canvas");
  fg.width = GW;
  fg.height = GH;
  const f = fg.getContext("2d")!;
  merkleFrame(f, cw);
  const sel = Object.fromEntries(info.traits.map((t) => [t.category, t.trait]));
  const pal = data.palette;
  const comp = new Uint8Array(ART * ART);
  for (const c of data.categories) {
    const tr = c.traits.find((t) => t.name === sel[c.name]) ?? c.traits[0];
    const layer = decodeRle(tr.rle);
    for (let i = 0; i < layer.length; i++) if (layer[i]) comp[i] = layer[i];
  }
  for (let i = 0; i < comp.length; i++) {
    const v = comp[i];
    if (!v) continue;
    f.fillStyle = pal[v - 1] ?? "#000";
    f.fillRect(PX0 + (i % ART) * ART_K, PY0 + Math.floor(i / ART) * ART_K, ART_K, ART_K);
  }
  const RIB_Y = PY0 + PS + RING; // 146: the ribbon sits on the bottom leaf line
  const RIB_W = 96;
  const RIB_H = 16;
  ribbon(f, RIB_Y, RIB_W, RIB_H);
  quantumLock(f, cw, CX, TY);
  backing(g, fg);
  g.drawImage(fg, 0, 0);
  qubitOrbit(g, cw, CX, TY);

  // ---- scale up
  ctx.drawImage(low, 0, 0, CARD_W, CARD_H);
  ctx.textAlign = "center";

  // 1 · kicker: QWADDLE GENESIS, tracked, with mirrored rules
  ctx.font = `400 28px ${SMALL}`;
  ctx.fillStyle = cw.accent;
  spaced(ctx, "QWADDLE GENESIS", C, KICK_Y, 6);
  for (const s of [-1, 1]) ctx.fillRect(s < 0 ? C - kw / 2 - 24 - 64 : C + kw / 2 + 24, KICK_Y - 12, 64, 4);

  // 2 · hero W and L, extruded outward (away from the frame) so the pair mirrors exactly
  ctx.font = `700 320px ${PIXEL}`;
  ctx.textAlign = "left";
  for (const [ch, x, s] of [
    ["W", wx, -1],
    ["L", lx, 1],
  ] as const) {
    ctx.fillStyle = INK;
    ctx.fillText(ch, x + s * SH, heroY + SH);
    ctx.fillStyle = cw.accentLo;
    ctx.fillText(ch, x + (s * SH) / 2, heroY + SH / 2);
    ctx.fillStyle = cw.title;
    ctx.fillText(ch, x, heroY);
  }
  ctx.textAlign = "center";

  // 3 · FREE MINT on the ribbon
  ctx.font = `700 44px ${PIXEL}`;
  ctx.fillStyle = "#b8891e";
  spaced(ctx, "FREE MINT", C, RIB_Y * U + 16 + 4, 4);
  ctx.fillStyle = INK;
  spaced(ctx, "FREE MINT", C, RIB_Y * U + 16, 4);

  // 4 · @handle
  ctx.font = `700 ${handleSize}px ${PIXEL}`;
  ctx.fillStyle = INK;
  ctx.fillText(h, C + 4, HANDLE_Y + 4);
  ctx.fillStyle = "#f5fbff";
  ctx.fillText(h, C, HANDLE_Y);

  // 5 · the FIRST line: gold FIRST, pale rest
  ctx.font = `400 ${firstSize}px ${SMALL}`;
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  for (const [dx, dy] of [
    [-4, 0],
    [4, 0],
    [0, -4],
    [0, 4],
    [4, 4],
    [-4, 4],
  ])
    ctx.fillText(`${LEAD} ${REST}`, fx + dx, FIRST_Y + dy);
  ctx.fillStyle = GOLD;
  ctx.fillText(LEAD, fx, FIRST_Y);
  ctx.fillStyle = cw.snow[0];
  ctx.fillText(REST, fx + wLead, FIRST_Y);

  // 6 · footer on the snow, mirrored: date left, site right, card code on the axis, one baseline
  const FOOT_Y = 856;
  ctx.font = `700 32px ${PIXEL}`;
  ctx.fillStyle = INK;
  ctx.textAlign = "left";
  ctx.fillText(noLig("Fri Dec 18"), MARGIN * U, FOOT_Y);
  ctx.textAlign = "right";
  ctx.fillText("qwaddle.app", CARD_W - MARGIN * U, FOOT_Y);
  ctx.textAlign = "center";
  ctx.font = `400 16px ${SMALL}`;
  ctx.fillStyle = cw.accentLo;
  spaced(ctx, info.code, C, FOOT_Y, 4);
  ctx.textAlign = "left";
  return out;
}

export function toPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Could not make the PNG."))), "image/png"));
}

/** File name for the downloaded card. */
export const cardFileName = (handle: string) => `qwaddle-wl-card-${handle.toLowerCase()}.png`;
