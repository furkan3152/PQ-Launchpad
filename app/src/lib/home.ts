/**
 * Home page data: per-collection market numbers derived from vault events and a few
 * chain reads. Nothing here is estimated: every figure is either read from a contract
 * or computed from the vault's event log.
 */
import { parseEventLogs, type Address } from "viem";
import { collectionAbi, vaultAbi } from "../abi.generated";
import type { Reader } from "./chain";
import { activeListings, activity, listCollections, ownerOfCached, pool, vaultLogs, type Activity, type Collection, type Listing } from "./market";

const lc = (a: string) => a.toLowerCase();

// --------------------------------------------------------------- block times

const times = new Map<string, Promise<number>>();

/** Unix timestamp (seconds) of a block; cached for good since blocks never change. */
export function blockTime(r: Reader, block: bigint): Promise<number> {
  const key = `${r.chainId}:${block}`;
  let p = times.get(key);
  if (!p) {
    p = r.publicClient.getBlock({ blockNumber: block }).then((b) => Number(b.timestamp));
    times.set(key, p);
    p.catch(() => times.delete(key));
  }
  return p;
}

// --------------------------------------------------------------- holders

/**
 * Distinct holders per collection. Tokens inside the vault belong to a vault account
 * (tracked from NftMinted / NftMoved / NftDeposited / NftUnvaulted / LaunchCreditEarned); tokens that were
 * withdrawn are looked up with ownerOf, since their later transfers happen outside the vault.
 */
async function holders(r: Reader): Promise<Map<string, number>> {
  const logs = parseEventLogs({ abi: vaultAbi, logs: await vaultLogs(r) });
  // collection -> tokenId -> holder key ("a:<account>" inside the vault, "out" outside)
  const where = new Map<string, Map<bigint, string>>();
  const at = (c: Address) => {
    let m = where.get(lc(c));
    if (!m) where.set(lc(c), (m = new Map()));
    return m;
  };
  for (const l of logs) {
    switch (l.eventName) {
      case "NftMinted":
        for (let i = 0n; i < l.args.quantity; i++) at(l.args.collection).set(l.args.firstTokenId + i, `a:${l.args.accountId}`);
        break;
      case "NftMoved":
        at(l.args.collection).set(l.args.tokenId, `a:${l.args.toAccount}`);
        break;
      case "NftDeposited":
        at(l.args.collection).set(l.args.tokenId, `a:${l.args.accountId}`);
        break;
      case "NftUnvaulted":
        at(l.args.collection).set(l.args.tokenId, `out:${l.transactionHash}:${l.logIndex}`);
        break;
      case "LaunchCreditEarned": // burned for a launch credit: no holder any more
        at(l.args.collection).delete(l.args.tokenId);
        break;
    }
  }
  const outside: { col: string; id: bigint; sig: string }[] = [];
  for (const [col, m] of where) for (const [id, h] of m) if (h.startsWith("out:")) outside.push({ col, id, sig: h });
  // Withdrawn tokens: ownerOf is reused for a few minutes, so the minute refresh stays light.
  const owners = await pool(outside, 8, ({ col, id, sig }) =>
    ownerOfCached(r, col as Address, id, sig)
      .then((o) => `w:${lc(o)}`)
      .catch(() => null),
  );
  outside.forEach((t, i) => {
    const o = owners[i];
    if (o) where.get(t.col)!.set(t.id, o);
    else where.get(t.col)!.delete(t.id); // burned or unreadable: not counted
  });
  const out = new Map<string, number>();
  for (const [col, m] of where) out.set(col, new Set(m.values()).size);
  return out;
}

// --------------------------------------------------------------- market rows

export interface Sale {
  collection: Address;
  tokenId: bigint;
  price: bigint;
  /** Unix seconds. */
  time: number;
}

export interface MarketRow {
  col: Collection;
  floor: bigint | null;
  listed: number;
  owners: number;
  /** All sales of this collection, newest first, with block times. */
  sales: Sale[];
  volumeAll: bigint;
}

export interface HomeData {
  cols: Collection[];
  acts: Activity[];
  listings: Listing[];
  rows: MarketRow[];
  /** Latest sale price per `${collection}:${tokenId}`. */
  lastSale: Map<string, bigint>;
  /** Chain time of the latest block we read (seconds), used for "starts in" labels. */
  now: number;
}

export async function loadHome(r: Reader): Promise<HomeData> {
  const [cols, acts] = await Promise.all([listCollections(r), activity(r)]);
  const [listings, owners, head] = await Promise.all([
    activeListings(r, acts),
    holders(r),
    r.publicClient.getBlock({ blockTag: "latest" }),
  ]);
  const saleActs = acts.filter((a): a is Extract<Activity, { kind: "sale" }> => a.kind === "sale");
  const saleTimes = await pool(saleActs, 6, (a) => blockTime(r, a.block));
  const lastSale = new Map<string, bigint>();
  const salesBy = new Map<string, Sale[]>();
  saleActs.forEach((a, i) => {
    const key = `${lc(a.collection)}:${a.tokenId}`;
    if (!lastSale.has(key)) lastSale.set(key, a.price); // newest first
    const list = salesBy.get(lc(a.collection)) ?? [];
    list.push({ collection: a.collection, tokenId: a.tokenId, price: a.price, time: saleTimes[i]! });
    salesBy.set(lc(a.collection), list);
  });
  const rows = cols.map((col): MarketRow => {
    const mine = listings.filter((l) => lc(l.collection) === lc(col.address));
    const sales = salesBy.get(lc(col.address)) ?? [];
    return {
      col,
      floor: mine.length ? mine.reduce((m, l) => (l.price < m ? l.price : m), mine[0]!.price) : null,
      listed: mine.length,
      owners: owners.get(lc(col.address)) ?? 0,
      sales,
      volumeAll: sales.reduce((s, a) => s + a.price, 0n),
    };
  });
  return { cols, acts, listings, rows, lastSale, now: Number(head.timestamp) };
}

/** Sale volume and count since `since` (unix seconds; 0 for all time). */
export function windowVolume(row: MarketRow, since: number): { volume: bigint; count: number } {
  let volume = 0n;
  let count = 0;
  for (const s of row.sales) {
    if (s.time < since) continue;
    volume += s.price;
    count++;
  }
  return { volume, count };
}

/** Daily sale volume (ETH, as numbers) for the last `days` days ending at `now`, oldest first. */
export function dailyVolume(row: MarketRow, now: number, days = 7): number[] {
  const out = new Array<number>(days).fill(0);
  for (const s of row.sales) {
    const age = now - s.time;
    if (age < 0 || age >= days * 86400) continue;
    const bucket = days - 1 - Math.floor(age / 86400);
    out[bucket]! += Number(s.price) / 1e18;
  }
  return out;
}

/** Newest minted token ids of a collection from vault mint events, newest first. */
export function recentMints(acts: Activity[], collection: Address, n: number): bigint[] {
  const out: bigint[] = [];
  for (const a of acts) {
    if (a.kind !== "mint" || lc(a.collection) !== lc(collection)) continue;
    for (let i = a.quantity - 1n; i >= 0n && out.length < n; i--) out.push(a.first + i);
    if (out.length >= n) break;
  }
  return out;
}

/** How many tokens a wallet has minted from a collection (the contract's per-wallet counter). */
export function mintedBy(r: Reader, collection: Address, wallet: Address): Promise<bigint> {
  return r.publicClient.readContract({ address: collection, abi: collectionAbi, functionName: "mintedBy", args: [wallet] });
}
