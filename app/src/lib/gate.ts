/**
 * Launch gate of the factory: who may create collections, which collections are
 * official, and the admin actions (allowlist, open launches, admin handover).
 * Reads come from contract state plus the factory's own event log; nothing is cached
 * that can change, except `isOfficial`, which is fixed when a collection is created.
 */
import { isAddress, parseEventLogs, zeroAddress, type Address, type Hex, type Log } from "viem";
import { factoryAbi } from "../abi.generated";
import { logsUpToHead, type Chain, type Reader } from "./chain";

const lc = (a: string) => a.toLowerCase();

export interface AllowedCreator {
  address: Address;
  /** Block and tx of the CreatorAllowed(address, true) event that added it. */
  block: bigint;
  tx: Hex;
}

export interface GateState {
  admin: Address;
  /** Proposed admin waiting to accept, or null. */
  pendingAdmin: Address | null;
  /** Block of the AdminTransferStarted event for the current proposal. */
  pendingSince: bigint | null;
  launchesOpen: boolean;
  /** Block of the LaunchesOpened event, when open. */
  openedAt: bigint | null;
  /** Whether `account` (if given) may create a collection right now. */
  canLaunch: boolean;
  isAdmin: boolean;
  isPendingAdmin: boolean;
  /** Creators currently allowlisted (latest CreatorAllowed event per address is `true`). */
  allowlist: AllowedCreator[];
}

// --------------------------------------------------------------- factory events

interface EventStore {
  to: bigint;
  logs: Log[];
}
const stores = new Map<string, EventStore>();
const locks = new Map<string, Promise<Log[]>>();
const CHUNK = 20_000n;

/** All factory logs since deployment, fetched incrementally and kept in memory. */
export function factoryLogs(r: Reader): Promise<Log[]> {
  const key = `${r.chainId}:${lc(r.deployment.factory)}`;
  const next = (locks.get(key) ?? Promise.resolve([] as Log[])).catch(() => [] as Log[]).then(() => fetchLogs(r, key));
  locks.set(key, next);
  return next;
}

async function fetchLogs(r: Reader, key: string): Promise<Log[]> {
  const store = stores.get(key) ?? { to: BigInt(r.deployment.deployBlock) - 1n, logs: [] };
  const head = await r.publicClient.getBlockNumber({ cacheTime: 0 });
  for (let from = store.to + 1n; from <= head; from += CHUNK) {
    const to = from + CHUNK - 1n > head ? head : from + CHUNK - 1n;
    const logs = await logsUpToHead(() => r.publicClient.getLogs({ address: r.deployment.factory, fromBlock: from, toBlock: to }));
    store.logs.push(...logs);
    store.to = to;
  }
  stores.set(key, store);
  return store.logs;
}

// --------------------------------------------------------------- reads

/** Reads the gate. With `account`, also answers canLaunch / isAdmin / isPendingAdmin for it. */
export async function readGate(r: Reader, account?: Address | null): Promise<GateState> {
  const f = { address: r.deployment.factory, abi: factoryAbi } as const;
  const [admin, pending, launchesOpen, canLaunch, logs] = await Promise.all([
    r.publicClient.readContract({ ...f, functionName: "admin" }),
    r.publicClient.readContract({ ...f, functionName: "pendingAdmin" }),
    r.publicClient.readContract({ ...f, functionName: "launchesOpen" }),
    account ? r.publicClient.readContract({ ...f, functionName: "canLaunch", args: [account] }) : Promise.resolve(false),
    factoryLogs(r),
  ]);

  const latest = new Map<string, { allowed: boolean; block: bigint; tx: Hex; address: Address }>();
  let pendingSince: bigint | null = null;
  let openedAt: bigint | null = null;
  for (const l of parseEventLogs({ abi: factoryAbi, logs })) {
    const block = l.blockNumber ?? 0n;
    switch (l.eventName) {
      case "CreatorAllowed":
        latest.set(lc(l.args.creator), { allowed: l.args.allowed, block, tx: l.transactionHash ?? "0x", address: l.args.creator });
        break;
      case "AdminTransferStarted":
        pendingSince = l.args.to === zeroAddress ? null : block;
        break;
      case "AdminTransferred":
        pendingSince = null;
        break;
      case "LaunchesOpened":
        openedAt = block;
        break;
    }
  }
  const allowlist = [...latest.values()]
    .filter((e) => e.allowed)
    .map(({ address, block, tx }) => ({ address, block, tx }))
    .sort((a, b) => (a.block < b.block ? 1 : a.block > b.block ? -1 : 0));

  const pendingAdmin = pending === zeroAddress ? null : pending;
  const me = account ? lc(account) : null;
  return {
    admin,
    pendingAdmin,
    pendingSince: pendingAdmin ? pendingSince : null,
    launchesOpen,
    openedAt,
    canLaunch,
    isAdmin: !!me && me === lc(admin),
    isPendingAdmin: !!me && !!pendingAdmin && me === lc(pendingAdmin),
    allowlist,
  };
}

const official = new Map<string, Promise<boolean>>();

/**
 * True for house collections: created by the admin for the house account (#1, the
 * treasury), so their primary revenue goes to the treasury. Cached: it never changes.
 */
export function isOfficial(r: Reader, collection: Address): Promise<boolean> {
  const key = `${r.chainId}:${lc(collection)}`;
  let p = official.get(key);
  if (!p) {
    p = r.publicClient.readContract({ address: r.deployment.factory, abi: factoryAbi, functionName: "isOfficial", args: [collection] });
    official.set(key, p);
    p.catch(() => official.delete(key));
  }
  return p;
}

/** Message of the error thrown when an address is not a collection made by the factory. */
export const NOT_COLLECTION = "This address is not a Qwaddle collection.";

/** True when `msg` (an error message) comes from `assertCollection`. */
export function isNotCollection(msg: string | null | undefined): boolean {
  return msg === NOT_COLLECTION;
}

const knownCollections = new Map<string, Promise<boolean>>();

/**
 * True when the factory created `collection` (factory.isCollection). Addresses from a
 * link or the URL must pass this before any of their own reads are shown or any
 * transaction is sent to them: any contract can answer the same view calls.
 * A true answer is cached for good (it never changes); a false one is asked again next time.
 */
export function isCollection(r: Reader, collection: Address): Promise<boolean> {
  const key = `${r.chainId}:${r.deployment.factory.toLowerCase()}:${lc(collection)}`;
  let p = knownCollections.get(key);
  if (!p) {
    p = r.publicClient.readContract({ address: r.deployment.factory, abi: factoryAbi, functionName: "isCollection", args: [collection] });
    knownCollections.set(key, p);
    p.then((ok) => { if (!ok) knownCollections.delete(key); }, () => knownCollections.delete(key));
  }
  return p;
}

/** Records addresses the factory itself listed, so they need no extra read. */
export function markCollections(r: Reader, collections: readonly Address[]) {
  for (const a of collections) knownCollections.set(`${r.chainId}:${r.deployment.factory.toLowerCase()}:${lc(a)}`, Promise.resolve(true));
}

/** Throws NOT_COLLECTION unless the factory created `collection`. */
export async function assertCollection(r: Reader, collection: Address): Promise<void> {
  if (!(await isCollection(r, collection))) throw new Error(NOT_COLLECTION);
}

// --------------------------------------------------------------- admin txs

async function send(c: Chain, functionName: "setCreatorAllowed" | "openLaunches" | "transferAdmin" | "acceptAdmin", args: readonly unknown[], onStep?: (s: string) => void) {
  onStep?.("Confirm in your wallet…");
  const hash = await c.walletClient.writeContract({
    address: c.deployment.factory,
    abi: factoryAbi,
    functionName,
    args,
    account: c.account,
    chain: c.walletClient.chain,
  } as never);
  onStep?.("Waiting for confirmation…");
  const receipt = await c.publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("Transaction reverted");
  return receipt;
}

function checkAddress(a: string): Address {
  if (!isAddress(a)) throw new Error("That is not a valid address.");
  return a;
}

/** Admin only, while launches are closed. */
export function setCreatorAllowed(c: Chain, creator: Address, allowed: boolean, onStep?: (s: string) => void) {
  return send(c, "setCreatorAllowed", [checkAddress(creator), allowed], onStep);
}

/** Admin only. Opens launching to every wallet. Irreversible. */
export function openLaunches(c: Chain, onStep?: (s: string) => void) {
  return send(c, "openLaunches", [], onStep);
}

/** Admin only. Proposes `to` as the next admin; the zero address cancels a pending proposal. */
export function transferAdmin(c: Chain, to: Address, onStep?: (s: string) => void) {
  return send(c, "transferAdmin", [checkAddress(to)], onStep);
}

/** Pending admin only. */
export function acceptAdmin(c: Chain, onStep?: (s: string) => void) {
  return send(c, "acceptAdmin", [], onStep);
}
