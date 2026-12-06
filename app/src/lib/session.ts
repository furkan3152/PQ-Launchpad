import { encodeAbiParameters, parseEventLogs, toHex as hex, type Address, type Hex } from "viem";
import { collectionAbi, factoryAbi, vaultAbi } from "../abi.generated";
import type { Chain } from "./chain";
import { fromHex, nextSafeLeaf, toHex } from "./keystore";
import { KeyPurpose, OpType } from "./digest";
import { loadKey, signOp, signPop, type PqKey } from "./pq";

export const LEAVES = 1024;
export const LEAF_WARNING = 1000;

export type OnchainAccount = Awaited<ReturnType<typeof readAccount>>;

export function readAccount(c: Chain, id: bigint) {
  return c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "getAccount", args: [id] });
}

export async function accountsOfWallet(c: Chain): Promise<bigint[]> {
  const ids = await c.publicClient.readContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "accountsOf",
    args: [c.account],
  });
  const out: bigint[] = [];
  for (const id of [...new Set(ids)]) {
    const a = await readAccount(c, id);
    if (a.cosigner.toLowerCase() === c.account.toLowerCase()) out.push(id);
  }
  return out;
}

/** Builds the main key for the account's current epoch and checks it matches on-chain. */
export async function unlockMainKey(c: Chain, master: Uint8Array, accountId: bigint): Promise<PqKey> {
  const a = await readAccount(c, accountId);
  const key = await loadKey("main", master, KeyPurpose.Main, c.chainId, a.keyEpoch);
  if (`0x${key.keyId}` !== a.main.I.toLowerCase()) {
    throw new Error("This key does not control the account (it was rotated or recovered with another key).");
  }
  return key;
}

async function wait(c: Chain, hash: Hex) {
  const receipt = await c.publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("Transaction reverted");
  return receipt;
}

/**
 * Opens a PQ account. `master` is the main secret (kept, encrypted); `recoverySecret`
 * is shown to the user once and then dropped.
 */
export async function openAccount(c: Chain, master: Uint8Array, recoverySecret: Uint8Array, onStep: (s: string) => void) {
  onStep("Building main LMS tree (1,024 one-time keys)…");
  const main = await loadKey("main", master, KeyPurpose.Main, c.chainId, 0);
  onStep("Building recovery LMS tree…");
  const rec = await loadKey("recovery-open", recoverySecret, KeyPurpose.Recovery, c.chainId, 0);
  onStep("Signing proofs of possession…");
  const mainPop = await signPop(main, c.chainId, c.deployment.vault, c.account);
  const recPop = await signPop(rec, c.chainId, c.deployment.vault, c.account);
  onStep("Confirm in your wallet…");
  const receipt = await wait(c, await c.walletClient.writeContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "openAccount",
    args: [hex(main.pub), hex(rec.pub), hex(mainPop), hex(recPop)],
    account: c.account,
    chain: c.walletClient.chain,
  }));
  const [opened] = parseEventLogs({ abi: vaultAbi, eventName: "AccountOpened", logs: receipt.logs });
  if (!opened) throw new Error("Account not found after opening");
  const id = opened.args.accountId;
  return { accountId: id, main, receipt };
}

/** Signs `opType(opData)` with the next safe leaf and sends execute() from the cosigner. */
export async function execute(c: Chain, key: PqKey, accountId: bigint, opType: OpType, opData: Hex, onStep: (s: string) => void) {
  const a = await readAccount(c, accountId);
  if (a.cosigner.toLowerCase() !== c.account.toLowerCase()) throw new Error("Connected wallet is not this account's cosigner");
  const leaf = nextSafeLeaf(key.keyId, a.nextLeaf);
  if (leaf >= LEAVES) throw new Error("All 1,024 one-time keys are used. Use account recovery.");
  onStep(`Signing with one-time key #${leaf}…`);
  const sig = await signOp(key, {
    chainId: c.chainId,
    vault: c.deployment.vault,
    accountId,
    keyEpoch: a.keyEpoch,
    leaf,
    opType,
    opData: fromHex(opData),
  });
  onStep("Confirm in your wallet…");
  return wait(c, await c.walletClient.writeContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "execute",
    args: [accountId, opType, opData, hex(sig)],
    account: c.account,
    chain: c.walletClient.chain,
  }));
}

/** Rotates to the next tree derived from the same master secret. */
export async function rotateKey(c: Chain, key: PqKey, master: Uint8Array, accountId: bigint, onStep: (s: string) => void) {
  const a = await readAccount(c, accountId);
  onStep("Building the next LMS tree…");
  const next = await loadKey("main-next", master, KeyPurpose.Main, c.chainId, a.keyEpoch + 1);
  const pop = await signPop(next, c.chainId, c.deployment.vault, c.account);
  const data = encodeAbiParameters([{ type: "bytes" }, { type: "bytes" }], [hex(next.pub), hex(pop)]);
  await execute(c, key, accountId, OpType.RotateKey, data, onStep);
  return loadKey("main", master, KeyPurpose.Main, c.chainId, a.keyEpoch + 1);
}

/**
 * Starts recovery with the offline recovery code. The connected wallet becomes the new
 * cosigner and `newMaster` the new main secret (derived for epoch keyEpoch + 1).
 */
export async function startRecovery(
  c: Chain,
  accountId: bigint,
  recoverySecret: Uint8Array,
  newMaster: Uint8Array,
  onStep: (s: string) => void,
) {
  const a = await readAccount(c, accountId);
  onStep("Building recovery LMS tree…");
  const rec = await loadKey("recovery", recoverySecret, KeyPurpose.Recovery, c.chainId, 0);
  if (`0x${rec.keyId}` !== a.recovery.I.toLowerCase()) throw new Error("This recovery code does not belong to the account");
  onStep("Building the new main LMS tree…");
  const next = await loadKey("main-next", newMaster, KeyPurpose.Main, c.chainId, a.keyEpoch + 1);
  const pop = await signPop(next, c.chainId, c.deployment.vault, c.account);
  const leaf = nextSafeLeaf(rec.keyId, a.recoveryNextLeaf);
  if (leaf >= LEAVES) throw new Error("Recovery key exhausted");
  const data = encodeAbiParameters([{ type: "address" }, { type: "bytes" }], [c.account, hex(next.pub)]);
  onStep(`Signing with recovery one-time key #${leaf}…`);
  const sig = await signOp(rec, {
    chainId: c.chainId,
    vault: c.deployment.vault,
    accountId,
    keyEpoch: a.keyEpoch,
    leaf,
    opType: OpType.StartRecovery,
    opData: fromHex(data),
  });
  onStep("Confirm in your wallet…");
  return wait(c, await c.walletClient.writeContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "startRecovery",
    args: [accountId, c.account, hex(next.pub), hex(pop), hex(sig)],
    account: c.account,
    chain: c.walletClient.chain,
  }));
}

export async function finalizeRecovery(c: Chain, accountId: bigint) {
  return wait(c, await c.walletClient.writeContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "finalizeRecovery",
    args: [accountId],
    account: c.account,
    chain: c.walletClient.chain,
  }));
}

export async function depositETH(c: Chain, accountId: bigint, value: bigint) {
  return wait(c, await c.walletClient.writeContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "depositETH",
    args: [accountId],
    value,
    account: c.account,
    chain: c.walletClient.chain,
  }));
}

export async function buy(c: Chain, listingId: bigint, toAccountId: bigint, price: bigint) {
  return wait(c, await c.walletClient.writeContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "buy",
    args: [listingId, toAccountId],
    value: price,
    account: c.account,
    chain: c.walletClient.chain,
  }));
}

export async function mint(c: Chain, collection: Address, quantity: bigint, toAccountId: bigint, value: bigint) {
  return wait(c, await c.walletClient.writeContract({
    address: collection,
    abi: collectionAbi,
    functionName: "mint",
    args: [quantity, toAccountId],
    value,
    account: c.account,
    chain: c.walletClient.chain,
  }));
}

export interface CollectionConfig {
  name: string;
  symbol: string;
  baseURI: string;
  maxSupply: bigint;
  price: bigint;
  maxPerWallet: bigint;
  startTime: bigint;
  endTime: bigint;
  royaltyBps: number;
  creatorAccountId: bigint;
}

export async function createCollection(c: Chain, cfg: CollectionConfig) {
  return wait(c, await c.walletClient.writeContract({
    address: c.deployment.factory,
    abi: factoryAbi,
    functionName: "createCollection",
    args: [cfg],
    account: c.account,
    chain: c.walletClient.chain,
  }));
}

export interface CollectionInfo {
  address: Address;
  name: string;
  symbol: string;
  price: bigint;
  maxSupply: bigint;
  totalMinted: bigint;
  maxPerWallet: bigint;
  royaltyBps: number;
  creatorAccountId: bigint;
  startTime: bigint;
  endTime: bigint;
}

export async function listCollections(c: Chain): Promise<CollectionInfo[]> {
  const count = await c.publicClient.readContract({ address: c.deployment.factory, abi: factoryAbi, functionName: "collectionCount" });
  const start = count > 50n ? count - 50n : 0n;
  const addrs = await c.publicClient.readContract({
    address: c.deployment.factory,
    abi: factoryAbi,
    functionName: "collections",
    args: [start, 50n],
  });
  return Promise.all(
    [...addrs].reverse().map(async (address) => {
      const r = <F extends "name" | "symbol" | "price" | "maxSupply" | "totalMinted" | "maxPerWallet" | "royaltyBps" | "creatorAccountId" | "startTime" | "endTime">(
        functionName: F,
      ) => c.publicClient.readContract({ address, abi: collectionAbi, functionName } as never) as Promise<never>;
      const [name, symbol, price, maxSupply, totalMinted, maxPerWallet, royaltyBps, creatorAccountId, startTime, endTime] =
        await Promise.all([
          r("name"),
          r("symbol"),
          r("price"),
          r("maxSupply"),
          r("totalMinted"),
          r("maxPerWallet"),
          r("royaltyBps"),
          r("creatorAccountId"),
          r("startTime"),
          r("endTime"),
        ]);
      return { address, name, symbol, price, maxSupply, totalMinted, maxPerWallet, royaltyBps, creatorAccountId, startTime, endTime };
    }),
  );
}

export interface ListingInfo {
  id: bigint;
  collection: Address;
  tokenId: bigint;
  seller: bigint;
  price: bigint;
}

export async function listListings(c: Chain): Promise<ListingInfo[]> {
  const count = await c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "listingCount" });
  const out: ListingInfo[] = [];
  for (let id = count; id > 0n && id > count - 100n; id--) {
    const valid = await c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "isListingValid", args: [id] });
    if (!valid) continue;
    const l = await c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "getListing", args: [id] });
    out.push({ id, collection: l.collection, tokenId: l.tokenId, seller: l.seller, price: l.price });
  }
  return out;
}

export async function holdings(c: Chain, accountId: bigint) {
  return c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "holdingsOf", args: [accountId] });
}

export async function pendingRecovery(c: Chain, accountId: bigint) {
  return c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "getRecovery", args: [accountId] });
}

export { toHex };
