/**
 * Creator studio: a collection draft (details + pixel trait layers), the encoding the
 * contracts expect, and a launch sequence that can resume after any interruption by
 * reading what is already on-chain.
 *
 * On-chain format (QwaddleCollection / PixelLayers): 32x32 canvas, palette of up to
 * 255 RGB colours, each layer RLE pairs (count 1..255, colour index; 0 = transparent).
 */
import { parseEther, parseEventLogs, toHex, type Address, type Hex } from "viem";
import { collectionAbi, factoryAbi, vaultAbi } from "../abi.generated";

/** Factory ABI plus the vault's errors, so a launch refused by the vault (NotEnoughCredits) reads as such. */
const launchAbi = [...factoryAbi, ...vaultAbi.filter((x) => x.type === "error")] as const;
import type { Chain } from "./chain";

export const SIZE = 32;
export const PIXELS = SIZE * SIZE;
export const LIMITS = { categories: 16, traits: 64, name: 32, weight: 10_000, colours: 255, colName: 64, symbol: 16, description: 1000 };

/** -1 = transparent, otherwise 0xRRGGBB. */
export type Pixels = Int32Array;
export const blank = () => new Int32Array(PIXELS).fill(-1);

export interface TraitDraft {
  id: string;
  name: string;
  weight: number;
  pixels: Pixels;
}
export interface CategoryDraft {
  id: string;
  name: string;
  traits: TraitDraft[];
}
export interface Details {
  name: string;
  symbol: string;
  description: string;
  mode: "onchain" | "uri";
  baseURI: string;
  maxSupply: string;
  price: string;
  maxPerWallet: string;
  royalty: string;
  start: string; // datetime-local, empty = now
  end: string; // empty = open-ended
}
export interface Draft {
  details: Details;
  categories: CategoryDraft[];
  /** Set once createCollection succeeded, so a relaunch resumes instead of duplicating. */
  collection?: Address;
}

export const uid = () => Math.random().toString(36).slice(2, 10);

export function newDraft(): Draft {
  return {
    details: {
      name: "",
      symbol: "",
      description: "",
      mode: "onchain",
      baseURI: "",
      maxSupply: "1000",
      price: "0.01",
      maxPerWallet: "10",
      royalty: "5",
      start: "",
      end: "",
    },
    categories: [
      { id: uid(), name: "Background", traits: [] },
      { id: uid(), name: "Body", traits: [] },
    ],
  };
}

// ------------------------------------------------------------- validation

const PRINTABLE = /^[\x20-\x7e]*$/;
export function textError(s: string, min: number, max: number, what: string): string | null {
  if (s.length < min) return `${what} is required`;
  if (s.length > max) return `${what} is longer than ${max} characters`;
  if (!PRINTABLE.test(s) || s.includes('"') || s.includes("\\")) return `${what}: plain ASCII only, no quotes or backslashes`;
  return null;
}

export function palette(d: Draft): number[] {
  const set = new Set<number>();
  for (const c of d.categories) for (const t of c.traits) for (const p of t.pixels) if (p >= 0) set.add(p);
  return [...set].sort((a, b) => a - b);
}

export function problems(d: Draft): string[] {
  const out: string[] = [];
  const f = d.details;
  for (const e of [
    textError(f.name, 1, LIMITS.colName, "Name"),
    textError(f.symbol, 1, LIMITS.symbol, "Symbol"),
    textError(f.description, 0, LIMITS.description, "Description"),
  ])
    if (e) out.push(e);
  if (!(Number(f.maxSupply) > 0)) out.push("Supply must be at least 1");
  if (!(Number(f.maxPerWallet) > 0)) out.push("Max per wallet must be at least 1");
  if (!(Number(f.royalty) >= 0 && Number(f.royalty) <= 10)) out.push("Royalty must be between 0 and 10%");
  try {
    parseEther(f.price || "0");
  } catch {
    out.push("Price is not a number");
  }
  if (f.end && toUnix(f.end) <= toUnix(f.start)) out.push("Mint end must be after the start");
  if (f.mode === "uri") {
    if (!/^(ipfs|ar|https):\/\/\S+\/$/.test(f.baseURI)) out.push("Base URI must look like ipfs://CID/ and end with /");
    return out;
  }
  if (d.categories.length === 0) out.push("Add at least one trait category");
  if (d.categories.length > LIMITS.categories) out.push(`At most ${LIMITS.categories} categories`);
  const names = new Set<string>();
  for (const c of d.categories) {
    const e = textError(c.name, 1, LIMITS.name, `Category "${c.name}"`);
    if (e) out.push(e);
    if (names.has(c.name)) out.push(`Two categories are called "${c.name}"`);
    names.add(c.name);
    if (c.traits.length === 0) out.push(`"${c.name}" has no traits`);
    if (c.traits.length > LIMITS.traits) out.push(`"${c.name}" has more than ${LIMITS.traits} traits`);
    for (const t of c.traits) {
      const te = textError(t.name, 1, LIMITS.name, `Trait "${t.name}" in ${c.name}`);
      if (te) out.push(te);
      if (!(Number.isInteger(t.weight) && t.weight >= 1 && t.weight <= LIMITS.weight)) out.push(`Weight of "${t.name}" must be 1..${LIMITS.weight}`);
    }
  }
  const colours = palette(d).length;
  if (colours > LIMITS.colours) out.push(`${colours} colours used; the limit is ${LIMITS.colours}. Use "Reduce colours".`);
  if (colours === 0 && d.categories.some((c) => c.traits.length)) out.push("Every layer is empty: draw or import some pixels");
  return out;
}

export const toUnix = (local: string) => (local ? Math.floor(new Date(local).getTime() / 1000) : 0);

// ------------------------------------------------------------- encoding

export function rle(pixels: Pixels, index: Map<number, number>): Hex {
  const out: number[] = [];
  let i = 0;
  while (i < PIXELS) {
    const v = pixels[i]!;
    let n = 1;
    while (i + n < PIXELS && pixels[i + n] === v && n < 255) n++;
    out.push(n, v < 0 ? 0 : index.get(v)!);
    i += n;
  }
  return toHex(Uint8Array.from(out));
}

export function encode(d: Draft) {
  const pal = palette(d);
  const index = new Map(pal.map((c, i) => [c, i + 1]));
  const paletteHex = toHex(Uint8Array.from(pal.flatMap((c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255])));
  const categories = d.categories.map((c) => ({
    name: c.name,
    traits: c.traits.map((t) => ({ name: t.name, weight: t.weight, layer: rle(t.pixels, index) })),
  }));
  return { palette: paletteHex, categories };
}

/** Merges the two closest colours until at most `max` remain. */
export function reduceColours(d: Draft, max = LIMITS.colours): Draft {
  let pal = palette(d);
  if (pal.length <= max) return d;
  const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255] as const;
  const map = new Map<number, number>(pal.map((c) => [c, c]));
  while (pal.length > max) {
    let best = [0, 1, Infinity] as [number, number, number];
    for (let i = 0; i < pal.length; i++) {
      const a = rgb(pal[i]!);
      for (let j = i + 1; j < pal.length; j++) {
        const b = rgb(pal[j]!);
        const dist = (a[0] - b[0]) ** 2 * 2 + (a[1] - b[1]) ** 2 * 4 + (a[2] - b[2]) ** 2 * 3;
        if (dist < best[2]) best = [i, j, dist];
      }
    }
    const [keep, drop] = [pal[best[0]]!, pal[best[1]]!];
    for (const [k, v] of map) if (v === drop) map.set(k, keep);
    pal = pal.filter((c) => c !== drop);
  }
  return {
    ...d,
    categories: d.categories.map((c) => ({
      ...c,
      traits: c.traits.map((t) => ({ ...t, pixels: t.pixels.map((p) => (p < 0 ? p : map.get(p)!)) as Pixels })),
    })),
  };
}

// ------------------------------------------------------------- images

/** Imports a PNG/GIF/WebP as a 32x32 layer: one sample per cell, alpha < 128 is transparent. */
export async function importImage(file: Blob): Promise<Pixels> {
  const bmp = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  const { data } = ctx.getImageData(0, 0, bmp.width, bmp.height);
  const out = blank();
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const sx = Math.min(bmp.width - 1, Math.floor(((x + 0.5) * bmp.width) / SIZE));
      const sy = Math.min(bmp.height - 1, Math.floor(((y + 0.5) * bmp.height) / SIZE));
      const o = (sy * bmp.width + sx) * 4;
      if (data[o + 3]! >= 128) out[y * SIZE + x] = (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
    }
  }
  bmp.close();
  return out;
}

export function compose(layers: Pixels[]): Pixels {
  const out = blank();
  for (const l of layers) for (let i = 0; i < PIXELS; i++) if (l[i]! >= 0) out[i] = l[i]!;
  return out;
}

export const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

/** Weighted random pick of one trait per category (same rule as the contract). */
export function roll(d: Draft, rand = Math.random): number[] {
  return d.categories.map((c) => {
    const total = c.traits.reduce((s, t) => s + t.weight, 0);
    let r = Math.floor(rand() * total);
    let i = 0;
    while (i < c.traits.length - 1 && r >= c.traits[i]!.weight) r -= c.traits[i++]!.weight;
    return i;
  });
}

export function layersFor(d: Draft, pick: number[]): Pixels[] {
  return d.categories.map((c, i) => c.traits[pick[i]!]?.pixels).filter((p): p is Pixels => !!p);
}

// ------------------------------------------------------------- persistence

const KEY = "qwaddle/studio-draft/v1";

function packPixels(p: Pixels): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < PIXELS; ) {
    let n = 1;
    while (i + n < PIXELS && p[i + n] === p[i]) n++;
    out.push([n, p[i]!]);
    i += n;
  }
  return out;
}
function unpackPixels(runs: [number, number][]): Pixels {
  const out = blank();
  let i = 0;
  for (const [n, v] of runs) for (let k = 0; k < n && i < PIXELS; k++) out[i++] = v;
  return out;
}

export function saveDraft(d: Draft) {
  const plain = {
    ...d,
    categories: d.categories.map((c) => ({ ...c, traits: c.traits.map((t) => ({ ...t, pixels: packPixels(t.pixels) })) })),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(plain));
  } catch {
    // Storage full: the draft stays in memory; the studio warns about exporting it.
  }
}

export function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return fromJson(raw);
  } catch {
    return null;
  }
}

export function fromJson(raw: string): Draft {
  const plain = JSON.parse(raw);
  return {
    ...plain,
    categories: (plain.categories as { id: string; name: string; traits: { id: string; name: string; weight: number; pixels: [number, number][] }[] }[]).map(
      (c): CategoryDraft => ({
        ...c,
        traits: c.traits.map((t) => ({ ...t, pixels: unpackPixels(t.pixels) })),
      }),
    ),
  };
}

export function exportDraft(d: Draft) {
  saveDraft(d);
  const raw = localStorage.getItem(KEY) ?? "{}";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([raw], { type: "application/json" }));
  a.download = `${d.details.symbol || "collection"}-draft.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function clearDraft() {
  localStorage.removeItem(KEY);
}

// ------------------------------------------------------------- launch

export interface LaunchStep {
  label: string;
  done: boolean;
}

async function wait(c: Chain, hash: Hex) {
  const r = await c.publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error("Transaction reverted");
  return r;
}

/**
 * Creates the collection, uploads palette and traits, and seals. Safe to call again
 * after a failure: it reads the collection's on-chain state and continues from there.
 */
export async function launch(
  c: Chain,
  d: Draft,
  creatorAccountId: bigint,
  onProgress: (label: string, done: number, total: number) => void,
  onCreated: (address: Address) => void,
): Promise<Address> {
  const f = d.details;
  const enc = f.mode === "onchain" ? encode(d) : null;
  const batches: { cat: number; from: number; to: number }[] = [];
  if (enc) {
    enc.categories.forEach((cat, ci) => {
      let from = 0;
      let bytes = 0;
      cat.traits.forEach((t, ti) => {
        const size = (t.layer.length - 2) / 2;
        if (ti > from && (ti - from >= 8 || bytes + size > 6000)) {
          batches.push({ cat: ci, from, to: ti });
          from = ti;
          bytes = 0;
        }
        bytes += size;
      });
      batches.push({ cat: ci, from, to: cat.traits.length });
    });
  }
  const total = 1 + (enc ? 1 + enc.categories.length + batches.length + 1 : 0);
  let done = 0;
  const tick = (label: string) => onProgress(label, done, total);
  const send = async (label: string, write: () => Promise<Hex>) => {
    tick(`${label}: confirm in your wallet`);
    await wait(c, await write());
    done++;
    tick(label);
  };
  const tx = { account: c.account, chain: c.walletClient.chain } as const;

  let address = d.collection;
  if (!address) {
    tick("Create collection: confirm in your wallet");
    const receipt = await wait(
      c,
      await c.walletClient.writeContract({
        address: c.deployment.factory,
        abi: launchAbi,
        functionName: "createCollection",
        args: [
          {
            name: f.name,
            symbol: f.symbol,
            description: f.description,
            baseURI: f.mode === "uri" ? f.baseURI : "",
            maxSupply: BigInt(f.maxSupply),
            price: parseEther(f.price || "0"),
            maxPerWallet: BigInt(f.maxPerWallet),
            startTime: BigInt(toUnix(f.start)),
            endTime: BigInt(toUnix(f.end)),
            royaltyBps: Math.round(Number(f.royalty) * 100),
            creatorAccountId,
          },
        ],
        ...tx,
      }),
    );
    const [ev] = parseEventLogs({ abi: factoryAbi, eventName: "CollectionCreated", logs: receipt.logs });
    if (!ev) throw new Error("Collection address not found in the receipt");
    address = ev.args.collection;
    onCreated(address);
  }
  done = 1;
  if (!enc) return address;

  const col = { address, abi: collectionAbi } as const;
  const read = <T>(functionName: string, args: unknown[] = []) =>
    c.publicClient.readContract({ ...col, functionName, args } as never) as Promise<T>;
  if (await read<boolean>("sealed_")) {
    onProgress("Sealed", total, total);
    return address;
  }

  const onchainPalette = await read<Hex>("palette");
  if (onchainPalette === "0x") {
    await send("Upload palette", () => c.walletClient.writeContract({ ...col, functionName: "setPalette", args: [enc.palette], ...tx }));
  } else if (onchainPalette.toLowerCase() !== enc.palette.toLowerCase()) {
    throw new Error("The palette on-chain differs from this draft. Restore the draft that started this collection.");
  } else done++;

  let catCount = Number(await read<bigint>("categoryCount"));
  for (let ci = 0; ci < enc.categories.length; ci++) {
    if (ci < catCount) {
      done++;
      continue;
    }
    await send(`Add category ${enc.categories[ci]!.name}`, () =>
      c.walletClient.writeContract({ ...col, functionName: "addCategory", args: [enc.categories[ci]!.name], ...tx }),
    );
    catCount++;
  }

  const have = await Promise.all(
    enc.categories.map(async (_, ci) => Number((await read<[string, bigint, bigint]>("category", [BigInt(ci)]))[1])),
  );
  for (const b of batches) {
    const cat = enc.categories[b.cat]!;
    if (have[b.cat]! >= b.to) {
      done++;
      continue;
    }
    if (have[b.cat]! > b.from) throw new Error(`Traits of ${cat.name} are partly uploaded in a different order; restore the original draft.`);
    const slice = cat.traits.slice(b.from, b.to);
    await send(`Upload ${cat.name} traits ${b.from + 1}-${b.to}`, () =>
      c.walletClient.writeContract({
        ...col,
        functionName: "addTraits",
        args: [BigInt(b.cat), slice.map((t) => t.name), slice.map((t) => t.weight), slice.map((t) => t.layer)],
        ...tx,
      }),
    );
    have[b.cat] = b.to;
  }
  await send("Seal traits and open the mint", () => c.walletClient.writeContract({ ...col, functionName: "seal", args: [], ...tx }));
  return address;
}
