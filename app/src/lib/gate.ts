/**
 * Launch gate of the factory: who may create collections, which collections are
 * official, and the admin actions (allowlist, open launches, admin handover).
 * Reads come from contract state plus the factory's own event log; nothing is cached
 * that can change, except `isOfficial`, which is fixed when a collection is created.
 */
import {
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  getAbiItem,
  isAddress,
  parseEventLogs,
  toEventSelector,
  zeroAddress,
  type AbiEvent,
  type Address,
  type Hex,
  type Log,
} from "viem";
import { factoryAbi, vaultAbi } from "../abi.generated";
import type { Chain, Reader } from "./chain";
import { scanLogs, type EventStore } from "./logscan";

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

const stores = new Map<string, EventStore>();
const locks = new Map<string, Promise<Log[]>>();

/** All factory logs since deployment, fetched incrementally and kept in memory. */
export function factoryLogs(r: Reader): Promise<Log[]> {
  const key = `${r.chainId}:${lc(r.deployment.factory)}`;
  const next = (locks.get(key) ?? Promise.resolve([] as Log[])).catch(() => [] as Log[]).then(() => fetchLogs(r, key));
  locks.set(key, next);
  return next;
}

const COLLECTION_CREATED = toEventSelector(getAbiItem({ abi: factoryAbi, name: "CollectionCreated" }) as AbiEvent);

function fetchLogs(r: Reader, key: string): Promise<Log[]> {
  const factory = r.deployment.factory;
  // collectionCount() goes up once per CollectionCreated: a shortfall means a node hid history.
  return scanLogs(r, key, factory, stores, [
    { topic: COLLECTION_CREATED, read: (c, blockNumber) => c.readContract({ address: factory, abi: factoryAbi, functionName: "collectionCount", blockNumber }) },
  ]);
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
 * True for house collections: created by the admin for the house account (#1). Their
 * revenue is not kept in the vault; it goes straight to the collection's payout wallet
 * (the owner's wallet for Genesis). Cached: it never changes.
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

type AdminFn =
  | "setCreatorAllowed"
  | "openLaunches"
  | "transferAdmin"
  | "acceptAdmin"
  | "proposeProtocolPayout"
  | "cancelProtocolPayout"
  | "executeProtocolPayout";

async function send(c: Chain, functionName: AdminFn, args: readonly unknown[], onStep?: (s: string) => void) {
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

// --------------------------------------------------------------- protocol payout

export interface ProtocolPayout {
  /** Wallet that receives the primary fee and the market fee, sent directly in each mint and sale. */
  address: Address;
  /** Change waiting out the timelock (readyAt in unix seconds), or null. */
  pending: { address: Address; readyAt: number } | null;
  /** Timelock length in seconds. */
  delay: number;
}

/** Null on deployments from before direct payouts (the reads revert). */
export async function readProtocolPayout(r: Reader): Promise<ProtocolPayout | null> {
  const f = { address: r.deployment.factory, abi: factoryAbi } as const;
  try {
    const [address, pending, readyAt, delay] = await Promise.all([
      r.publicClient.readContract({ ...f, functionName: "protocolPayout" }),
      r.publicClient.readContract({ ...f, functionName: "pendingProtocolPayout" }),
      r.publicClient.readContract({ ...f, functionName: "protocolPayoutReadyAt" }),
      r.publicClient.readContract({ ...f, functionName: "PAYOUT_DELAY" }),
    ]);
    return {
      address,
      pending: pending === zeroAddress ? null : { address: pending, readyAt: Number(readyAt) },
      delay: Number(delay),
    };
  } catch {
    return null;
  }
}

/** Admin only. Starts the timelock; a new proposal replaces a pending one and restarts it. */
export function proposeProtocolPayout(c: Chain, to: Address, onStep?: (s: string) => void) {
  return send(c, "proposeProtocolPayout", [checkAddress(to)], onStep);
}

/** Admin only. */
export function cancelProtocolPayout(c: Chain, onStep?: (s: string) => void) {
  return send(c, "cancelProtocolPayout", [], onStep);
}

/** Admin only, once the timelock has passed. */
export function executeProtocolPayout(c: Chain, onStep?: (s: string) => void) {
  return send(c, "executeProtocolPayout", [], onStep);
}

// --------------------------------------------------------------- burn-to-launch

export interface LaunchPass {
  /** Collection creators burn for launch credits (Genesis), or null when burning is off. */
  collection: Address | null;
  /** Credits a launch costs (the admin is exempt). */
  cost: number;
  /** Upper bound the admin can set. */
  maxCost: number;
}

/** True when a read failed because the contract has no such function (an older deployment). */
function missingFn(e: unknown): boolean {
  return e instanceof BaseError && !!e.walk((x) => x instanceof ContractFunctionZeroDataError || x instanceof ContractFunctionRevertedError);
}

/**
 * Burn-to-launch settings (they live in the vault). Null on deployments from before
 * burn-to-launch (the reads revert): launching there needs no credits. Network errors are
 * thrown, so callers show an error instead of wrong numbers.
 */
export async function readLaunchPass(r: Reader): Promise<LaunchPass | null> {
  const v = { address: r.deployment.vault, abi: vaultAbi } as const;
  try {
    const [collection, cost, maxCost] = await Promise.all([
      r.publicClient.readContract({ ...v, functionName: "launchPass" }),
      r.publicClient.readContract({ ...v, functionName: "launchBurnCost" }),
      r.publicClient.readContract({ ...v, functionName: "MAX_LAUNCH_BURN_COST" }),
    ]);
    return { collection: collection === zeroAddress ? null : collection, cost: Number(cost), maxCost: Number(maxCost) };
  } catch (e) {
    if (missingFn(e)) return null;
    throw e;
  }
}

export interface LaunchCredits {
  /** All credits of the account: unarmed plus armed. */
  total: number;
  /** Credits armed for the next launch with OP_ARM_LAUNCH; null on deployments without arming. */
  armed: number | null;
}

/**
 * Launch credits of a PQ account (0 on deployments without burn-to-launch). Network errors
 * are thrown.
 */
export async function readLaunchCredits(r: Reader, accountId: bigint): Promise<LaunchCredits> {
  const v = { address: r.deployment.vault, abi: vaultAbi, args: [accountId] } as const;
  const [free, armed] = await Promise.all([
    r.publicClient.readContract({ ...v, functionName: "launchCredits" }).catch((e) => {
      if (missingFn(e)) return 0n;
      throw e;
    }),
    r.publicClient.readContract({ ...v, functionName: "launchArmed" }).catch((e) => {
      if (missingFn(e)) return null;
      throw e;
    }),
  ]);
  return { total: Number(free) + Number(armed ?? 0n), armed: armed === null ? null : Number(armed) };
}

/** Pass and credits together (one load for the burn dialog, the Studio and the vault header). */
export async function readLaunchInfo(r: Reader, accountId: bigint) {
  const [pass, credits] = await Promise.all([readLaunchPass(r), readLaunchCredits(r, accountId)]);
  return { pass, credits };
}

async function sendVault(c: Chain, functionName: "setLaunchBurnCost" | "setLaunchPass", args: readonly unknown[], onStep?: (s: string) => void) {
  onStep?.("Confirm in your wallet…");
  const hash = await c.walletClient.writeContract({
    address: c.deployment.vault,
    abi: vaultAbi,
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

/** Admin only. Credits a launch costs, 0 .. MAX_LAUNCH_BURN_COST. */
export function setLaunchBurnCost(c: Chain, cost: number, onStep?: (s: string) => void) {
  if (!Number.isInteger(cost) || cost < 0 || cost > 100) throw new Error("The burn cost must be a whole number from 0 to 100.");
  return sendVault(c, "setLaunchBurnCost", [BigInt(cost)], onStep);
}

/** Admin only. An official collection, or the zero address to turn burning off. */
export function setLaunchPass(c: Chain, collection: Address, onStep?: (s: string) => void) {
  if (!isAddress(collection)) throw new Error("That is not a valid address.");
  return sendVault(c, "setLaunchPass", [collection], onStep);
}
