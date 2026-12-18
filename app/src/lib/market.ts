/**
 * Read side of the marketplace: collections, tokens, traits, images, listings and
 * activity, all read straight from the chain. Immutable data (sealed trait sets,
 * token traits and images) is cached in memory; everything else is read fresh.
 */
import { BaseError, ContractFunctionRevertedError, getAbiItem, parseEventLogs, toEventSelector, toFunctionSelector, type AbiEvent, type Address, type Hex, type Log } from "viem";
import { collectionAbi, factoryAbi, vaultAbi } from "../abi.generated";
import { logsUpToHead, type Reader } from "./chain";
import { assertCollection, isOfficial, markCollections } from "./gate";
import { ownerCacheFresh, scanStart } from "./resilience";
import { scanLogs, type Counter, type EventStore } from "./logscan";
import { nowSec } from "./stages";
import { isCancelledGenesis } from "./genesisCancel";

/** Runs `fn` over `items` with at most `n` calls in flight. */
export async function pool<T, R>(items: readonly T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

/**
 * How many contract reads `pool` lets run at once. Reads made together are folded into one
 * multicall (and requests into one JSON-RPC batch, see chain.ts), so a small limit only
 * turned a list of reads into a chain of round trips. Still bounded for very long lists.
 */
export const READS_AT_ONCE = 256;

const memo = new Map<string, Promise<unknown>>();
function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  let p = memo.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fn();
    memo.set(key, p);
    p.catch(() => memo.delete(key));
  }
  return p;
}

const lc = (a: string) => a.toLowerCase();

// --------------------------------------------------------------- collections

export interface Collection {
  address: Address;
  name: string;
  symbol: string;
  description: string;
  price: bigint;
  maxSupply: bigint;
  totalMinted: bigint;
  maxPerWallet: bigint;
  royaltyBps: number;
  creatorAccountId: bigint;
  creator: Address;
  startTime: bigint;
  endTime: bigint;
  onchainTraits: boolean;
  sealed: boolean;
  /** Created by the factory admin (house collection). Fixed at creation. */
  official: boolean;
  /**
   * Wallet that receives mint proceeds (minus the primary fee) and royalties, sent directly
   * in each mint and sale (QwaddleVault.collectionPayout). Null on older deployments.
   */
  payout: Address | null;
  /** Team reserve (free, minted by the creator's cosigner) out of maxSupply; 0 on older deployments. */
  reserve: bigint;
  reserveMinted: bigint;
  /**
   * Merkle root of the guaranteed (GTD) mint list (claimMint; claimReserve on older
   * deployments), 0x00…0 when there is none or the deployment predates claims.
   */
  claimRoot: Hex;
  /**
   * GTD (claim) window [claimStart, claimEnd), unix seconds; 0n when none is set. null on
   * collections whose contract has no window (testnet v6 and older, partner drops): claims there
   * follow the public sale window, and the reserve is never released to the public.
   */
  claimStart: bigint | null;
  claimEnd: bigint | null;
}

/** The collection has a GTD window on chain (claimEnd set; the contract supports it). */
export const hasWindow = (c: Pick<Collection, "claimEnd" | "reserve">) => c.reserve > 0n && c.claimEnd !== null && c.claimEnd > 0n;

/**
 * True once the GTD window has ended: the contract then releases every unminted reserve
 * token to the public mint (publicCap() = maxSupply) and reserveMint / claims stop for good.
 */
export const released = (c: Pick<Collection, "claimEnd">, now: number = nowSec()) => c.claimEnd !== null && c.claimEnd > 0n && BigInt(now) >= c.claimEnd;

/**
 * Supply the public mint sells (GTD mints included): maxSupply minus the reserve, and once the GTD window
 * has ended, maxSupply minus the reserve actually minted (the rest was released to the public).
 */
export const publicSupply = (c: Collection, now: number = nowSec()) => {
  const held = released(c, now) ? c.reserveMinted : c.reserve;
  return c.maxSupply > held ? c.maxSupply - held : 0n;
};

/** Tokens sold from the public supply (GTD and public mints; team reserve mints left out). */
export const publicMinted = (c: Collection) => (c.totalMinted > c.reserveMinted ? c.totalMinted - c.reserveMinted : 0n);

/**
 * Tokens the public can still mint, as the contract's publicCap() counts them: the unminted
 * reserve is held back until the GTD window ends, then it is for sale too.
 */
export const publicLeft = (c: Collection, now: number = nowSec()) => {
  const cap = released(c, now) ? c.maxSupply : c.maxSupply - (c.reserve - c.reserveMinted);
  return cap > c.totalMinted ? cap - c.totalMinted : 0n;
};

const fmtN = (n: bigint) => Number(n).toLocaleString("en-US");

/**
 * "3,333 total · 150 team reserve · 3,183 public" for a collection with a team reserve
 * (null without one), so a public count like "0 / 3,183" is not read as the whole supply.
 * With `reserveMinted`, the reserve part also says how much of it is minted.
 */
export function supplyText(c: Collection, opts: { reserveMinted?: boolean; now?: number } = {}): string | null {
  if (c.reserve === 0n) return null;
  const now = opts.now ?? nowSec();
  if (hasWindow(c)) {
    // The reserve is the team's only (the GTD phase mints from the public supply); whatever
    // of it is unminted when the GTD window ends joins the public supply on chain.
    if (released(c, now)) return `${fmtN(c.maxSupply)} total · ${fmtN(c.reserveMinted)} team · ${fmtN(publicSupply(c, now))} GTD & public`;
    return `${fmtN(c.maxSupply)} total · ${fmtN(c.reserve)} team${opts.reserveMinted ? ` (${fmtN(c.reserveMinted)} minted)` : ""} · ${fmtN(publicSupply(c, now))} GTD & public + unminted team reserve`;
  }
  const res = opts.reserveMinted ? ` (${fmtN(c.reserveMinted)} minted)` : "";
  return `${fmtN(c.maxSupply)} total · ${fmtN(c.reserve)} team reserve${res} · ${fmtN(publicSupply(c))} public`;
}

type ColFn =
  | "name"
  | "symbol"
  | "description"
  | "price"
  | "maxSupply"
  | "totalMinted"
  | "maxPerWallet"
  | "royaltyBps"
  | "creatorAccountId"
  | "creator"
  | "startTime"
  | "endTime"
  | "onchainTraits"
  | "sealed_"
  | "reserve"
  | "reserveMinted"
  | "claimRoot"
  | "claimStart"
  | "claimEnd";

/**
 * Reads a collection. Checks that the factory created it (cached), so a crafted link to
 * some other contract shows a warning instead of that contract's own answers. The check
 * and the reads go out together (one multicall, one round trip); nothing read is returned
 * unless the check passed.
 */
export async function readCollection(r: Reader, address: Address): Promise<Collection> {
  const check = assertCollection(r, address);
  const read = <T>(functionName: ColFn) =>
    r.publicClient.readContract({ address, abi: collectionAbi, functionName } as never) as Promise<T>;
  const reads = Promise.all([
      read<string>("name"),
      read<string>("symbol"),
      read<string>("description"),
      read<bigint>("price"),
      read<bigint>("maxSupply"),
      read<bigint>("totalMinted"),
      read<bigint>("maxPerWallet"),
      read<number>("royaltyBps"),
      read<bigint>("creatorAccountId"),
      read<Address>("creator"),
      read<bigint>("startTime"),
      read<bigint>("endTime"),
      read<boolean>("onchainTraits"),
      read<boolean>("sealed_"),
      isOfficial(r, address).catch(() => false),
      (r.publicClient.readContract({ address: r.deployment.vault, abi: vaultAbi, functionName: "collectionPayout", args: [address] }) as Promise<Address>).catch(
        () => null,
      ),
      read<bigint>("reserve").catch(() => 0n),
      read<bigint>("reserveMinted").catch(() => 0n),
      read<Hex>("claimRoot").catch(() => ZERO32),
      // Missing on contracts without a GTD window (testnet v6, partner drops): null.
      read<bigint>("claimStart").then(BigInt, () => null),
      read<bigint>("claimEnd").then(BigInt, () => null),
    ]);
  // A failed read of a non-collection must not hide the "not a collection" verdict.
  reads.catch(() => {});
  await check;
  const [name, symbol, description, price, maxSupply, totalMinted, maxPerWallet, royaltyBps, creatorAccountId, creator, startTime, endTime, onchainTraits, sealed, official, payout, reserve, reserveMinted, claimRoot, claimStart, claimEnd] =
    await reads;
  return {
    address,
    name,
    symbol,
    description,
    price,
    maxSupply,
    totalMinted,
    maxPerWallet,
    royaltyBps,
    creatorAccountId,
    creator,
    startTime,
    endTime,
    onchainTraits,
    sealed,
    official,
    payout,
    reserve,
    reserveMinted,
    claimRoot,
    claimStart,
    claimEnd: claimStart === null ? null : claimEnd,
  };
}

const ZERO32 = "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex;

export async function listCollections(r: Reader): Promise<Collection[]> {
  const count = await r.publicClient.readContract({ address: r.deployment.factory, abi: factoryAbi, functionName: "collectionCount" });
  const addrs: Address[] = [];
  for (let off = 0n; off < count; off += 100n) {
    const page = await r.publicClient.readContract({
      address: r.deployment.factory,
      abi: factoryAbi,
      functionName: "collections",
      args: [off, 100n],
    });
    addrs.push(...page);
  }
  markCollections(r, addrs);
  return pool(addrs, READS_AT_ONCE, (a) => readCollection(r, a));
}

export function mintState(c: Collection, now = BigInt(nowSec())) {
  if (!c.sealed) return "setup" as const;
  // Cancelled Genesis mint (lib/launch GENESIS_MINT_CANCELLED): closed, whatever the on-chain schedule says.
  if (isCancelledGenesis(c)) return "ended" as const;
  if (publicLeft(c, Number(now)) === 0n) return "soldout" as const;
  if (now < c.startTime) return "soon" as const;
  if (c.endTime !== 0n && now > c.endTime) return "ended" as const;
  return "live" as const;
}

// --------------------------------------------------------------- traits

export interface TraitDef {
  name: string;
  weight: number;
}
export interface CategoryDef {
  name: string;
  totalWeight: number;
  traits: TraitDef[];
}

async function readSchema(r: Reader, address: Address): Promise<CategoryDef[]> {
  const n = await r.publicClient.readContract({ address, abi: collectionAbi, functionName: "categoryCount" });
  // All at once, not through a small pool: reads made together are folded into one multicall,
  // so the whole schema costs three round trips (count, categories, traits) whatever its size.
  return Promise.all(Array.from({ length: Number(n) }, async (_, c) => {
    const [name, count, total] = await r.publicClient.readContract({
      address,
      abi: collectionAbi,
      functionName: "category",
      args: [BigInt(c)],
    });
    const traits = await Promise.all(
      Array.from({ length: Number(count) }, async (_, t) => {
        const [tn, w] = await r.publicClient.readContract({
          address,
          abi: collectionAbi,
          functionName: "trait",
          args: [BigInt(c), BigInt(t)],
        });
        return { name: tn, weight: Number(w) };
      }),
    );
    return { name, totalWeight: Number(total), traits };
  }));
}

/** Trait categories of a collection; cached once sealed (it can never change again). */
export function traitSchema(r: Reader, col: Collection): Promise<CategoryDef[]> {
  if (!col.onchainTraits) return Promise.resolve([]);
  if (!col.sealed) return readSchema(r, col.address);
  return once(`schema:${r.chainId}:${lc(col.address)}`, () => readSchema(r, col.address));
}

/**
 * Traits come from the hash of the L2 block after the mint (commit-reveal). seedOf /
 * traitsOf / imageOf / tokenURI revert with NotRevealed until that batch is settled: its
 * seed is stored by any later mint, transfer, listing or sale, or by reveal(), which anyone
 * may call, within 256 L2 blocks of the mint; if nothing stores it in that window, the
 * tokens get the fallback traits (the most common trait of each category, seed 0). Either
 * way the first value these readers return is final. Readers turn NotRevealed into
 * NotRevealedError so the UI can show a "revealing" state, not an error.
 */
export class NotRevealedError extends Error {
  constructor() {
    super("Traits are not revealed yet. They appear once the reveal is stored on chain.");
    this.name = "NotRevealedError";
  }
}

const NOT_REVEALED_SELECTOR = toFunctionSelector("NotRevealed()").slice(2);

export function isNotRevealed(e: unknown): boolean {
  if (e instanceof NotRevealedError) return true;
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError && r.data?.errorName === "NotRevealed") return true;
  }
  const msg = String((e as Error)?.message ?? e);
  return /NotRevealed/.test(msg) || msg.toLowerCase().includes(NOT_REVEALED_SELECTOR);
}

async function revealed<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    throw isNotRevealed(e) ? new NotRevealedError() : e;
  }
}

/** Trait index per category. Rejects with NotRevealedError until the mint's seed is stored. */
export function tokenTraits(r: Reader, col: Address, id: bigint): Promise<number[]> {
  return once(`traits:${r.chainId}:${lc(col)}:${id}`, async () => {
    const idx = await revealed(r.publicClient.readContract({ address: col, abi: collectionAbi, functionName: "traitsOf", args: [id] }));
    return idx.map(Number);
  });
}

/** True if the token's batch missed its reveal window and has the fallback traits (seed 0). */
export function tokenUsesFallback(r: Reader, col: Address, id: bigint): Promise<boolean> {
  return once(`fallback:${r.chainId}:${lc(col)}:${id}`, async () => {
    const seed = await revealed(r.publicClient.readContract({ address: col, abi: collectionAbi, functionName: "seedOf", args: [id] }));
    return BigInt(seed) === 0n;
  });
}

// --------------------------------------------------------------- images

const utf8ToB64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const svgUri = (svg: string) => `data:image/svg+xml;base64,${utf8ToB64(svg)}`;

/** Only images that cannot run code or leak the viewer's IP to arbitrary hosts. */
function safeImage(src: unknown): string | null {
  if (typeof src !== "string") return null;
  if (/^data:image\/(png|gif|webp|svg\+xml)[;,]/.test(src)) return src;
  if (src.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${src.slice(7).replace(/^ipfs\//, "")}`;
  if (src.startsWith("https://")) return src;
  return null;
}

function decodeDataJson(uri: string): Record<string, unknown> | null {
  const b64 = "data:application/json;base64,";
  if (uri.startsWith(b64)) {
    const bytes = Uint8Array.from(atob(uri.slice(b64.length)), (ch) => ch.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  return null;
}

/** Token image as a URL usable in <img>; null when it cannot be shown safely. Rejects with NotRevealedError while revealing. */
export function tokenImage(r: Reader, col: Collection, id: bigint): Promise<string | null> {
  return once(`img:${r.chainId}:${lc(col.address)}:${id}`, async () => {
    if (col.onchainTraits) {
      const svg = await revealed(r.publicClient.readContract({ address: col.address, abi: collectionAbi, functionName: "imageOf", args: [id] }));
      return svgUri(svg);
    }
    const uri = await r.publicClient.readContract({ address: col.address, abi: collectionAbi, functionName: "tokenURI", args: [id] });
    const inline = decodeDataJson(uri);
    if (inline) return safeImage(inline.image);
    const url = safeImage(uri);
    if (!url) return null;
    try {
      const res = await fetch(url);
      const json = (await res.json()) as Record<string, unknown>;
      return safeImage(json.image);
    } catch {
      return null;
    }
  });
}

/** Collection avatar: the on-chain preview, or token #1 for hosted collections. */
export function collectionImage(r: Reader, col: Collection): Promise<string | null> {
  const key = `cimg:${r.chainId}:${lc(col.address)}`;
  const load = async () => {
    if (col.onchainTraits) {
      const uri = await r.publicClient.readContract({ address: col.address, abi: collectionAbi, functionName: "contractURI" });
      const json = uri ? decodeDataJson(uri) : null;
      return json ? safeImage(json.image) : null;
    }
    return col.totalMinted > 0n ? tokenImage(r, col, 1n) : null;
  };
  return col.sealed ? once(key, load) : load();
}

// --------------------------------------------------------------- vault events

export type Activity =
  | { kind: "mint"; block: bigint; tx: string; account: bigint; collection: Address; first: bigint; quantity: bigint }
  | { kind: "list"; block: bigint; tx: string; listingId: bigint; account: bigint; collection: Address; tokenId: bigint; price: bigint }
  /** `account` is the buyer account; `buyer` is the wallet that sent the purchase (anyone can buy into any account). */
  | { kind: "sale"; block: bigint; tx: string; listingId: bigint; account: bigint; buyer: Address; seller: bigint; collection: Address; tokenId: bigint; price: bigint }
  | { kind: "transfer"; block: bigint; tx: string; from: bigint; account: bigint; collection: Address; tokenId: bigint }
  | { kind: "unvault"; block: bigint; tx: string; account: bigint; collection: Address; tokenId: bigint; to: Address }
  /** A listing closed by its seller (OP_CANCEL). Closures caused by a sale, send or unvault are folded into those rows. */
  | { kind: "cancel"; block: bigint; tx: string; listingId: bigint; account: bigint; collection: Address; tokenId: bigint; price: bigint }
  /** An NFT moved from a wallet back into a vault account (depositNFT). */
  | { kind: "deposit"; block: bigint; tx: string; account: bigint; collection: Address; tokenId: bigint }
  /** A launch-pass (Genesis) NFT burned from `account` for a launch credit (OP_BURN_NFT). `credits` is the account's new count. */
  | { kind: "burn"; block: bigint; tx: string; account: bigint; collection: Address; tokenId: bigint; credits: bigint };

const stores = new Map<string, EventStore>();
const locks = new Map<string, Promise<Log[]>>();
const CHUNK = 20_000n;

/** All vault logs since deployment, fetched incrementally and kept in memory. */
export function vaultLogs(r: Reader): Promise<Log[]> {
  // Serialised per vault so concurrent callers never append the same range twice.
  const key = `${r.chainId}:${lc(r.deployment.vault)}`;
  const next = (locks.get(key) ?? Promise.resolve([] as Log[])).catch(() => [] as Log[]).then(() => fetchLogs(r, key));
  locks.set(key, next);
  return next;
}

const LISTED = toEventSelector(getAbiItem({ abi: vaultAbi, name: "Listed" }) as AbiEvent);
const ACCOUNT_OPENED = toEventSelector(getAbiItem({ abi: vaultAbi, name: "AccountOpened" }) as AbiEvent);

/** Vault counters with one event per increment: they tell when a node hid part of the history. */
function vaultCounters(vault: Address): Counter[] {
  return [
    { topic: LISTED, read: (c, blockNumber) => c.readContract({ address: vault, abi: vaultAbi, functionName: "listingCount", blockNumber }) },
    { topic: ACCOUNT_OPENED, read: (c, blockNumber) => c.readContract({ address: vault, abi: vaultAbi, functionName: "accountCount", blockNumber }) },
  ];
}

function fetchLogs(r: Reader, key: string): Promise<Log[]> {
  return scanLogs(r, key, r.deployment.vault, stores, vaultCounters(r.deployment.vault));
}

const owners = new Map<string, { at: number; sig: string; owner: Promise<Address> }>();

/**
 * ownerOf for a token that left the vault, reused for a few minutes (OWNER_TTL_MS) while
 * its latest vault event (`sig`) stays the same. Lets pages that refresh every minute skip
 * re-reading every withdrawn token; transfers between wallets show within that window.
 */
export function ownerOfCached(r: Reader, collection: Address, tokenId: bigint, sig: string): Promise<Address> {
  const key = `${r.chainId}:${lc(collection)}:${tokenId}`;
  const hit = owners.get(key);
  if (hit && ownerCacheFresh(hit, sig, Date.now())) return hit.owner;
  const owner = r.publicClient.readContract({ address: collection, abi: collectionAbi, functionName: "ownerOf", args: [tokenId] });
  const entry = { at: Date.now(), sig, owner };
  owners.set(key, entry);
  owner.catch(() => owners.get(key) === entry && owners.delete(key));
  return owner;
}

/** Vault activity, newest first. Pass `raw` (from vaultLogs) to reuse logs already fetched. */
export async function activity(r: Reader, raw?: Log[]): Promise<Activity[]> {
  const logs = parseEventLogs({ abi: vaultAbi, logs: raw ?? (await vaultLogs(r)) });
  const listings = new Map<bigint, { collection: Address; tokenId: bigint; seller: bigint; price: bigint }>();
  const out: Activity[] = [];
  for (const l of logs) {
    const base = { block: l.blockNumber ?? 0n, tx: l.transactionHash ?? "" };
    switch (l.eventName) {
      case "NftMinted":
        out.push({ kind: "mint", ...base, account: l.args.accountId, collection: l.args.collection, first: l.args.firstTokenId, quantity: l.args.quantity });
        break;
      case "Listed":
        listings.set(l.args.listingId, { collection: l.args.collection, tokenId: l.args.tokenId, seller: l.args.seller, price: l.args.price });
        out.push({ kind: "list", ...base, listingId: l.args.listingId, account: l.args.seller, collection: l.args.collection, tokenId: l.args.tokenId, price: l.args.price });
        break;
      case "Sold": {
        const li = listings.get(l.args.listingId);
        if (li) {
          out.push({ kind: "sale", ...base, listingId: l.args.listingId, account: l.args.buyerAccount, buyer: l.args.buyer, seller: li.seller, collection: li.collection, tokenId: li.tokenId, price: l.args.price });
        }
        break;
      }
      case "NftMoved":
        out.push({ kind: "transfer", ...base, from: l.args.fromAccount, account: l.args.toAccount, collection: l.args.collection, tokenId: l.args.tokenId });
        break;
      case "NftUnvaulted":
        out.push({ kind: "unvault", ...base, account: l.args.accountId, collection: l.args.collection, tokenId: l.args.tokenId, to: l.args.to });
        break;
      case "ListingClosed": {
        const li = listings.get(l.args.listingId);
        if (li) {
          out.push({ kind: "cancel", ...base, listingId: l.args.listingId, account: li.seller, collection: li.collection, tokenId: li.tokenId, price: li.price });
        }
        break;
      }
      case "NftDeposited":
        out.push({ kind: "deposit", ...base, account: l.args.accountId, collection: l.args.collection, tokenId: l.args.tokenId });
        break;
      case "LaunchCreditEarned":
        out.push({ kind: "burn", ...base, account: l.args.accountId, collection: l.args.collection, tokenId: l.args.tokenId, credits: l.args.credits });
        break;
    }
  }
  // A sale also moves the NFT between accounts; show it once, as the sale.
  const saleTx = new Set(out.filter((a) => a.kind === "sale").map((a) => a.tx));
  // A sale, send, unvault or burn closes the token's listing in the same transaction; that
  // closure is part of the row already shown, so only seller cancels stay as rows.
  const tokenKey = (a: { tx: string; collection: Address; tokenId: bigint }) => `${a.tx}:${lc(a.collection)}:${a.tokenId}`;
  const closedBy = new Set(out.filter((a) => a.kind === "sale" || a.kind === "transfer" || a.kind === "unvault" || a.kind === "burn").map(tokenKey));
  return out
    .filter((a) => !(a.kind === "transfer" && saleTx.has(a.tx)) && !(a.kind === "cancel" && closedBy.has(tokenKey(a))))
    .reverse();
}

export interface Listing {
  id: bigint;
  collection: Address;
  tokenId: bigint;
  seller: bigint;
  price: bigint;
}

/** Listings that can be bought right now (closed, stale and superseded ones removed). */
export async function activeListings(r: Reader, acts?: Activity[]): Promise<Listing[]> {
  const all = (acts ?? (await activity(r))).filter((a): a is Extract<Activity, { kind: "list" }> => a.kind === "list");
  const latest = new Map<string, (typeof all)[number]>();
  for (const a of all) {
    const k = `${lc(a.collection)}:${a.tokenId}`;
    if (!latest.has(k)) latest.set(k, a); // activity is newest first
  }
  const candidates = [...latest.values()];
  const valid = await pool(candidates, READS_AT_ONCE, (a) =>
    r.publicClient.readContract({ address: r.deployment.vault, abi: vaultAbi, functionName: "isListingValid", args: [a.listingId] }),
  );
  return candidates
    .filter((_, i) => valid[i])
    .map((a) => ({ id: a.listingId, collection: a.collection, tokenId: a.tokenId, seller: a.account, price: a.price }));
}

export interface Stats {
  floor: bigint | null;
  volume: bigint;
  sales: number;
  listed: number;
}

export function statsFor(address: Address, acts: Activity[], listings: Listing[]): Stats {
  const mine = listings.filter((l) => lc(l.collection) === lc(address));
  // A sale where the buyer account is the seller account moves no value, so it is left
  // out of volume and the sale count. Trades between accounts of one person cannot be told apart.
  const sales = (acts.filter((a) => a.kind === "sale" && lc(a.collection) === lc(address)) as Extract<Activity, { kind: "sale" }>[]).filter(
    (a) => a.account !== a.seller,
  );
  return {
    floor: mine.length ? mine.reduce((m, l) => (l.price < m ? l.price : m), mine[0]!.price) : null,
    volume: sales.reduce((s, a) => s + a.price, 0n),
    sales: sales.length,
    listed: mine.length,
  };
}

// --------------------------------------------------------------- wallet-held tokens

export interface WalletItem {
  collection: Address;
  tokenId: bigint;
}

const TRANSFER_EVENT = collectionAbi.find((x) => x.type === "event" && x.name === "Transfer")!;

interface TransferStore {
  to: bigint;
  seen: Map<string, WalletItem>;
}
const transferStores = new Map<string, TransferStore>();
const transferLocks = new Map<string, Promise<WalletItem[]>>();

/**
 * Every Qwaddle token that ever arrived at `wallet` (Transfer to it, or an unvault to it),
 * from the deploy block. Scanned in chunks and kept in memory, so later calls only read new blocks.
 * The result is a candidate list: tokens may have moved on since, so check ownerOf.
 */
function walletCandidates(r: Reader, wallet: Address, cols: readonly Address[]): Promise<WalletItem[]> {
  // The collection set is part of the key: a new collection restarts the scan for it.
  const key = `${r.chainId}:${lc(wallet)}:${cols.map(lc).sort().join(",")}`;
  const next = (transferLocks.get(key) ?? Promise.resolve([] as WalletItem[]))
    .catch(() => [] as WalletItem[])
    .then(async () => {
      const store = transferStores.get(key) ?? { to: BigInt(r.deployment.deployBlock) - 1n, seen: new Map<string, WalletItem>() };
      const add = (collection: Address, tokenId: bigint) => store.seen.set(`${lc(collection)}:${tokenId}`, { collection, tokenId });
      // Unvaults to this wallet come from the vault log cache the rest of the app shares.
      const vlogs = parseEventLogs({ abi: vaultAbi, eventName: "NftUnvaulted", logs: await vaultLogs(r) });
      for (const l of vlogs) if (lc(l.args.to) === lc(wallet)) add(l.args.collection, l.args.tokenId);
      if (cols.length) {
        const head = await r.publicClient.getBlockNumber({ cacheTime: 0 });
        // Re-read the newest blocks each pass (see fetchLogs); `seen` already drops duplicates.
        for (let from = scanStart(store.to, BigInt(r.deployment.deployBlock)); from <= head; from += CHUNK) {
          const to = from + CHUNK - 1n > head ? head : from + CHUNK - 1n;
          const logs = await logsUpToHead(() =>
            r.publicClient.getLogs({ address: [...cols], event: TRANSFER_EVENT, args: { to: wallet }, fromBlock: from, toBlock: to }),
          );
          for (const l of logs) if (l.args.tokenId !== undefined) add(l.address, l.args.tokenId);
          if (to > store.to) store.to = to;
        }
      }
      transferStores.set(key, store);
      return [...store.seen.values()];
    });
  transferLocks.set(key, next);
  return next;
}

/**
 * Qwaddle tokens the wallet itself holds right now, outside the vault. Candidates come from
 * chain events (Transfer / NftUnvaulted to the wallet); each is confirmed with ownerOf.
 */
export async function walletItems(r: Reader, wallet: Address, cols: readonly Collection[]): Promise<WalletItem[]> {
  const known = new Map(cols.map((c) => [lc(c.address), c.address]));
  const cands = (await walletCandidates(r, wallet, [...known.values()])).filter((c) => known.has(lc(c.collection)));
  const owners = await pool(cands, READS_AT_ONCE, (c) =>
    r.publicClient
      .readContract({ address: c.collection, abi: collectionAbi, functionName: "ownerOf", args: [c.tokenId] })
      .catch(() => null),
  );
  return cands
    .filter((_, i) => owners[i] && lc(owners[i]!) === lc(wallet))
    .sort((a, b) => (lc(a.collection) === lc(b.collection) ? (a.tokenId < b.tokenId ? -1 : 1) : lc(a.collection) < lc(b.collection) ? -1 : 1));
}

// --------------------------------------------------------------- tokens

export interface TokenState {
  ownerAccount: bigint; // 0 when outside the vault
  ownerAddress: Address | null;
  everLeft: boolean;
  listing: Listing | null;
}

export async function tokenState(r: Reader, col: Address, id: bigint): Promise<TokenState> {
  const v = { address: r.deployment.vault, abi: vaultAbi } as const;
  const [ownerAccount, listingId, ownerAddress, everLeft] = await Promise.all([
    r.publicClient.readContract({ ...v, functionName: "ownerAccount", args: [col, id] }),
    r.publicClient.readContract({ ...v, functionName: "activeListing", args: [col, id] }),
    r.publicClient.readContract({ address: col, abi: collectionAbi, functionName: "ownerOf", args: [id] }),
    r.publicClient.readContract({ address: col, abi: collectionAbi, functionName: "everLeft", args: [id] }),
  ]);
  let listing: Listing | null = null;
  if (listingId !== 0n) {
    const ok = await r.publicClient.readContract({ ...v, functionName: "isListingValid", args: [listingId] });
    if (ok) {
      const l = await r.publicClient.readContract({ ...v, functionName: "getListing", args: [listingId] });
      listing = { id: listingId, collection: l.collection, tokenId: l.tokenId, seller: l.seller, price: l.price };
    }
  }
  return {
    ownerAccount,
    ownerAddress: lc(ownerAddress) === lc(r.deployment.vault) ? null : ownerAddress,
    everLeft,
    listing,
  };
}

/** Chance of a trait per the creator's weights, in percent. */
export function chance(cat: CategoryDef, t: number) {
  return cat.totalWeight ? (cat.traits[t]!.weight / cat.totalWeight) * 100 : 0;
}

export function fmtPct(p: number) {
  return p >= 10 ? `${p.toFixed(0)}%` : p >= 1 ? `${p.toFixed(1)}%` : `${p.toFixed(2)}%`;
}
