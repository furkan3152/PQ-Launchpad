/**
 * Public treasury ledger: everything on the Treasury page, read from the chain only.
 *
 * - Revenue (Genesis mint proceeds, primary fee, market fee, royalties) is not kept in the
 *   vault: each share is sent straight to a payout wallet, and the contract logs one payout
 *   event per transfer (amount, kind, to). Totals here are sums of those events.
 * - The house vault account (PQ #1) earns nothing. It holds NFTs bought into it, minted into it
 *   or moved into it. Anyone can buy into any account, so a Sold event with buyerAccount == 1
 *   counts as a house floor buy only when the paying wallet (Sold.buyer) was account 1's
 *   cosigner at that moment or a protocol payout wallet; other purchases into PQ #1 are listed
 *   separately. Withdrawals are Withdrawn events.
 *
 * The protocol payout address lives in the factory and changes only through a public
 * timelock (proposeProtocolPayout, then executeProtocolPayout after PAYOUT_DELAY).
 *
 * Log reads reuse the per-session, chunked stores of the vault and factory (market.ts,
 * gate.ts), so the page scans each block range at most once per session. Contract reads
 * made together are folded into one multicall by the read client.
 */
import { BaseError, ContractFunctionRevertedError, ContractFunctionZeroDataError, parseAbi, parseEventLogs, zeroAddress, type Address } from "viem";
import { vaultAbi } from "../abi.generated";
import type { Reader } from "./chain";
import { factoryLogs, isOfficial } from "./gate";
import { activity, pool, readCollection, vaultLogs, type Collection } from "./market";
import { holdings } from "./session";

/** The house vault account; created first, in the vault's constructor. */
export const HOUSE_ACCOUNT = 1n;

const lc = (a: string) => a.toLowerCase();

// --------------------------------------------------------------- payout ABI

/**
 * Payout event (QwaddleVault) and the protocol payout setting (QwaddleFactory), as small
 * fragments: older deployments do not have them, and those reads fail or match no logs,
 * which the page shows as "not available on this deployment".
 */
const payoutEvents = parseAbi([
  "event Payout(address indexed collection, uint8 indexed kind, address indexed to, uint256 amount)",
  "event PayoutFailed(address indexed collection, uint8 indexed kind, address indexed to, uint256 amount)",
]);
const factoryPayoutAbi = parseAbi([
  "function protocolPayout() view returns (address)",
  "function pendingProtocolPayout() view returns (address)",
  "function protocolPayoutReadyAt() view returns (uint64)",
  "function PAYOUT_DELAY() view returns (uint256)",
  "event ProtocolPayoutProposed(address indexed to, uint64 readyAt)",
  "event ProtocolPayoutCancelled(address indexed to)",
  "event ProtocolPayoutChanged(address indexed from, address indexed to)",
  "event CollectionCreated(address indexed collection, uint256 indexed creatorAccountId, string name, string symbol)",
]);
const vaultPayoutAbi = parseAbi(["function collectionPayout(address collection) view returns (address)"]);

/** QwaddleVault PAY_* constants. */
export const PAY_MINT = 1;
export const PAY_PRIMARY_FEE = 2;
export const PAY_MARKET_FEE = 3;
export const PAY_ROYALTY = 4;

// --------------------------------------------------------------- payout address

export interface PayoutChange {
  block: bigint;
  tx: string;
  kind: "proposed" | "cancelled" | "changed";
  to: Address;
  readyAt?: number;
}

export interface PayoutConfig {
  /** False on deployments from before direct payouts. */
  supported: boolean;
  /** Wallet that receives the primary fee, the market fee and Genesis revenue. */
  address: Address | null;
  /** Proposed new address behind the timelock, and when it can be executed (unix seconds). */
  pending: { address: Address; readyAt: number } | null;
  /** Timelock length in seconds. */
  delay: number | null;
  /** Every set, proposal and cancel, newest first. */
  history: PayoutChange[];
  /** Official (Genesis) collections and the wallet their mint proceeds and royalties go to. */
  house: { collection: Address; name: string; payout: Address | null }[];
}

export async function readPayoutConfig(r: Reader): Promise<PayoutConfig> {
  const f = { address: r.deployment.factory, abi: factoryPayoutAbi } as const;
  let address: Address;
  try {
    address = await r.publicClient.readContract({ ...f, functionName: "protocolPayout" });
  } catch (e) {
    // Only a contract without the function counts as "no direct payouts"; network errors are shown.
    const missing =
      e instanceof BaseError && !!e.walk((x) => x instanceof ContractFunctionZeroDataError || x instanceof ContractFunctionRevertedError);
    if (!missing) throw e;
    return { supported: false, address: null, pending: null, delay: null, history: [], house: [] };
  }
  const [pending, readyAt, delay, logs] = await Promise.all([
    r.publicClient.readContract({ ...f, functionName: "pendingProtocolPayout" }),
    r.publicClient.readContract({ ...f, functionName: "protocolPayoutReadyAt" }),
    r.publicClient.readContract({ ...f, functionName: "PAYOUT_DELAY" }).catch(() => null),
    factoryLogs(r),
  ]);
  const history: PayoutChange[] = [];
  const created: { collection: Address; name: string }[] = [];
  for (const l of parseEventLogs({ abi: factoryPayoutAbi, logs })) {
    if (l.eventName === "CollectionCreated") {
      if (l.args.creatorAccountId === HOUSE_ACCOUNT) created.push({ collection: l.args.collection, name: l.args.name });
      continue;
    }
    const base = { block: l.blockNumber ?? 0n, tx: l.transactionHash ?? "" };
    if (l.eventName === "ProtocolPayoutProposed") history.push({ ...base, kind: "proposed", to: l.args.to, readyAt: Number(l.args.readyAt) });
    else if (l.eventName === "ProtocolPayoutCancelled") history.push({ ...base, kind: "cancelled", to: l.args.to });
    else if (l.eventName === "ProtocolPayoutChanged") history.push({ ...base, kind: "changed", to: l.args.to });
  }
  const house = (
    await pool(created, 6, async (c) => {
      if (!(await isOfficial(r, c.collection).catch(() => false))) return null;
      const payout = await r.publicClient
        .readContract({ address: r.deployment.vault, abi: vaultPayoutAbi, functionName: "collectionPayout", args: [c.collection] })
        .catch(() => null);
      return { ...c, payout };
    })
  ).filter((x): x is NonNullable<typeof x> => x !== null);
  return {
    supported: true,
    house,
    address,
    pending: pending !== zeroAddress ? { address: pending, readyAt: Number(readyAt) } : null,
    delay: delay === null ? null : Number(delay),
    history: history.reverse(),
  };
}

// --------------------------------------------------------------- payouts

export interface Payout {
  block: bigint;
  tx: string;
  kind: number;
  label: string;
  to: Address;
  amount: bigint;
  collection: Address;
}

export interface PayoutSummary {
  /** Protocol revenue: primary and market fees, plus mint proceeds and royalties of official (house) collections. Newest first. */
  rows: Payout[];
  /** Totals per label (kind, and the collection for house mint proceeds and royalties). */
  byKind: { kind: number; label: string; total: bigint; count: number }[];
  /** Totals per receiving wallet: the rows can go to more than one address. */
  byRecipient: { to: Address; total: bigint; count: number }[];
  total: bigint;
  /** Mint proceeds and royalties paid to other creators' wallets (not protocol revenue). */
  creators: { total: bigint; count: number };
  /** Payouts the recipient refused (the amount went to the creator payout or the seller instead). */
  failed: number;
}

function label(kind: number, name: string | undefined): string {
  const col = name ?? "House collection";
  if (kind === PAY_PRIMARY_FEE) return "Primary fee";
  if (kind === PAY_MARKET_FEE) return "Market fee";
  if (kind === PAY_MINT) return `${col} mint proceeds`;
  if (kind === PAY_ROYALTY) return `${col} royalties`;
  return `Kind ${kind}`;
}

/** Every Payout event since deployment, split into protocol revenue and creator payouts. */
export async function readPayouts(r: Reader): Promise<PayoutSummary> {
  const [vlogs, flogs] = await Promise.all([vaultLogs(r), factoryLogs(r)]);
  const logs = parseEventLogs({ abi: payoutEvents, logs: vlogs });
  const names = new Map<string, string>();
  for (const l of parseEventLogs({ abi: factoryPayoutAbi, eventName: "CollectionCreated", logs: flogs })) names.set(lc(l.args.collection), l.args.name);
  const cols = [...new Set(logs.map((l) => lc(l.args.collection)))] as Address[];
  const flags = await pool(cols, 6, (c) => isOfficial(r, c).catch(() => false));
  const official = new Map<string, boolean>(cols.map((c, i) => [c, flags[i]!]));
  const rows: Payout[] = [];
  const creators = { total: 0n, count: 0 };
  let failed = 0;
  for (const l of logs) {
    if (l.eventName === "PayoutFailed") {
      failed++;
      continue;
    }
    const kind = Number(l.args.kind);
    const fee = kind === PAY_PRIMARY_FEE || kind === PAY_MARKET_FEE;
    if (!fee && !official.get(lc(l.args.collection))) {
      creators.total += l.args.amount;
      creators.count++;
      continue;
    }
    rows.push({
      block: l.blockNumber ?? 0n,
      tx: l.transactionHash ?? "",
      kind,
      label: label(kind, fee ? undefined : names.get(lc(l.args.collection))),
      to: l.args.to,
      amount: l.args.amount,
      collection: l.args.collection,
    });
  }
  rows.reverse();
  const by = new Map<string, { kind: number; label: string; total: bigint; count: number }>();
  const to = new Map<string, { to: Address; total: bigint; count: number }>();
  for (const p of rows) {
    const e = by.get(p.label) ?? { kind: p.kind, label: p.label, total: 0n, count: 0 };
    e.total += p.amount;
    e.count++;
    by.set(p.label, e);
    const t = to.get(lc(p.to)) ?? { to: p.to, total: 0n, count: 0 };
    t.total += p.amount;
    t.count++;
    to.set(lc(p.to), t);
  }
  return {
    rows,
    byKind: [...by.values()].sort((x, y) => x.kind - y.kind || x.label.localeCompare(y.label)),
    byRecipient: [...to.values()].sort((x, y) => (y.total > x.total ? 1 : y.total < x.total ? -1 : 0)),
    total: rows.reduce((t, p) => t + p.amount, 0n),
    creators,
    failed,
  };
}

// --------------------------------------------------------------- house account

export interface Withdrawal {
  block: bigint;
  tx: string;
  to: Address;
  amount: bigint;
}

export interface FloorBuy {
  block: bigint;
  tx: string;
  collection: Address;
  tokenId: bigint;
  price: bigint;
  seller: bigint;
  /** Wallet that paid. */
  buyer: Address;
}

export interface HouseAccount {
  cosigner: Address;
  /** ETH held inside the vault for PQ #1 (normally 0: revenue is paid out, not credited). */
  balance: bigint;
  withdrawals: Withdrawal[];
  /** Purchases into PQ #1 paid by its cosigner at the time or by a protocol payout wallet. */
  floorBuys: FloorBuy[];
  /** Purchases into PQ #1 paid by any other wallet (anyone can buy into any account). */
  fromOthers: FloorBuy[];
  /** Sum of floor-buy prices (house purchases only). */
  spent: bigint;
  withdrawn: bigint;
  /** NFTs PQ #1 holds now, newest first. */
  held: { collection: Address; tokenId: bigint }[];
  /** Collections of the held and bought NFTs, by lowercase address. */
  collections: Map<string, Collection>;
}

export async function readHouse(r: Reader): Promise<HouseAccount> {
  const [acct, logs, flogs, acts, held] = await Promise.all([
    r.publicClient.readContract({ address: r.deployment.vault, abi: vaultAbi, functionName: "getAccount", args: [HOUSE_ACCOUNT] }),
    vaultLogs(r),
    factoryLogs(r),
    activity(r),
    holdings(r, HOUSE_ACCOUNT),
  ]);
  // Every wallet that has been the protocol payout (older deployments: none).
  const payoutWallets = new Set<string>();
  for (const l of parseEventLogs({ abi: factoryPayoutAbi, eventName: "ProtocolPayoutChanged", logs: flogs })) payoutWallets.add(lc(l.args.to));
  // One pass in log order: account 1's cosigner at each purchase, and withdrawals.
  const withdrawals: Withdrawal[] = [];
  const byHouse = new Set<string>();
  let cosigner = "";
  for (const l of parseEventLogs({ abi: vaultAbi, logs })) {
    if (l.eventName === "AccountOpened" && l.args.accountId === HOUSE_ACCOUNT) cosigner = lc(l.args.cosigner);
    else if (l.eventName === "CosignerChanged" && l.args.accountId === HOUSE_ACCOUNT) cosigner = lc(l.args.cosigner);
    else if (l.eventName === "Sold" && l.args.buyerAccount === HOUSE_ACCOUNT) {
      const b = lc(l.args.buyer);
      if (b === cosigner || payoutWallets.has(b)) byHouse.add(`${l.transactionHash}:${l.args.listingId}`);
    } else if (l.eventName === "Withdrawn" && l.args.accountId === HOUSE_ACCOUNT) {
      withdrawals.push({ block: l.blockNumber ?? 0n, tx: l.transactionHash ?? "", to: l.args.to, amount: l.args.amount });
    }
  }
  withdrawals.reverse();
  // activity() is newest first; a "sale" row's account is the buyer account.
  const floorBuys: FloorBuy[] = [];
  const fromOthers: FloorBuy[] = [];
  for (const a of acts) {
    if (a.kind !== "sale" || a.account !== HOUSE_ACCOUNT || a.seller === HOUSE_ACCOUNT) continue;
    const b = { block: a.block, tx: a.tx, collection: a.collection, tokenId: a.tokenId, price: a.price, seller: a.seller, buyer: a.buyer };
    (byHouse.has(`${a.tx}:${a.listingId}`) ? floorBuys : fromOthers).push(b);
  }
  const items = held.map((h) => ({ collection: h.collection, tokenId: h.tokenId })).reverse();
  const addrs = [...new Set([...items, ...floorBuys, ...fromOthers].map((x) => lc(x.collection)))] as Address[];
  const cols = await pool(addrs, 6, (a) => readCollection(r, a));
  return {
    cosigner: acct.cosigner,
    balance: acct.balance,
    withdrawals,
    floorBuys,
    fromOthers,
    spent: floorBuys.reduce((t, b) => t + b.price, 0n),
    withdrawn: withdrawals.reduce((t, w) => t + w.amount, 0n),
    held: items,
    collections: new Map(cols.map((c) => [lc(c.address), c])),
  };
}
