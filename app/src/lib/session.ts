import {
  BaseError,
  ContractFunctionRevertedError,
  decodeAbiParameters,
  decodeErrorResult,
  encodeAbiParameters,
  encodeFunctionData,
  ExecutionRevertedError,
  parseEventLogs,
  toHex as hex,
  UserRejectedRequestError,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { collectionAbi, factoryAbi, vaultAbi } from "../abi.generated";
import { errorText, explain, logsUpToHead, type Chain, type Reader } from "./chain";
import { assertCollection } from "./gate";
import { fromHex, LEAF_RESERVE, nextSafeLeaf, toHex, withLeafLock } from "./keystore";
import { EXECUTE_GAS, executeGasLimit, START_RECOVERY_GAS } from "./opGas";
import { lmsVerify } from "@qwaddle/pq-signer";
import { KeyPurpose, keyPopMessage, OpType } from "./digest";
import { loadKey, signKeyPop, signOp, signOpenPops, type PqKey } from "./pq";

export const LEAVES = 1024;
export const LEAF_WARNING = 1000;
/**
 * Signed ops expire this long after the latest block (seconds). A transaction that lands
 * after its deadline reverts with Expired, and a reverted transaction still publishes its
 * signature while the one-time key stays unused on chain. So the window must outlast a
 * wallet prompt left open for a while. A long window costs nothing when the user declines:
 * the signature never left the browser (nothing carries it before the wallet confirms).
 */
export const OP_TTL = 60n * 60n;
const ZERO = "0x0000000000000000000000000000000000000000";

export type OnchainAccount = Awaited<ReturnType<typeof readAccount>>;

export function readAccount(c: Reader, id: bigint) {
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

/**
 * If the connected wallet was proposed as this account's cosigner (SetCosigner), accepts
 * the role. The vault only moves the cosigner once the new wallet sends this. Only called
 * from an explicit "Accept cosigner role" action, never as a side effect of another one.
 */
export async function acceptCosignerIfPending(c: Chain, accountId: bigint, onStep?: (s: string) => void) {
  const pendingCos = await c.publicClient.readContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "pendingCosigner",
    args: [accountId],
  });
  if (pendingCos === ZERO || pendingCos.toLowerCase() !== c.account.toLowerCase()) return false;
  onStep?.("Accept the cosigner role in your wallet…");
  await wait(c, await c.walletClient.writeContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "acceptCosigner",
    args: [accountId],
    account: c.account,
    chain: c.walletClient.chain,
  }));
  return true;
}

/** Wallet proposed as the next cosigner of `accountId` (SetCosigner), or null. */
export async function pendingCosignerOf(c: Reader, accountId: bigint): Promise<Address | null> {
  const p = await c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "pendingCosigner", args: [accountId] });
  return p === ZERO ? null : p;
}

/**
 * Treasury hand-off, last step: the owner wallet accepts the cosigner role of account 1
 * that the deploy script proposed with the owner's signed hand-off. Needs no key.
 */
export async function acceptTreasuryControl(c: Chain, onStep?: (s: string) => void) {
  if (!(await acceptCosignerIfPending(c, 1n, onStep))) throw new Error("This wallet is not the proposed treasury cosigner.");
}

/** Thrown by unlockMainKey when the key file no longer (or never) controls the account. */
export class StaleKeyError extends Error {}

/** Whether an on-chain account record is empty (the account number was never opened). */
export const accountMissing = (a: { cosigner: string }) => a.cosigner.toLowerCase() === ZERO;

/**
 * Builds the main key for the account's current epoch and checks it matches on-chain.
 * Sends nothing: a pending cosigner role is accepted separately (acceptCosignerIfPending).
 */
export async function unlockMainKey(c: Chain, master: Uint8Array, accountId: bigint, onStep?: (s: string) => void): Promise<PqKey> {
  const a = await readAccount(c, accountId);
  if (accountMissing(a)) {
    throw new StaleKeyError(`PQ #${accountId} does not exist on this vault. Check that the key file is for this network.`);
  }
  onStep?.("Building LMS tree…");
  const key = await loadKey("main", master, KeyPurpose.Main, c.chainId, c.deployment.vault, a.keyEpoch);
  const onchain = `${a.main.I.slice(2)}${a.main.T.slice(2)}`.toLowerCase();
  if (toHex(key.pub.subarray(8)) !== onchain) {
    // A recovery to this very key may be waiting; otherwise the file is out of date for good.
    const next = await loadKey("main-next", master, KeyPurpose.Main, c.chainId, c.deployment.vault, a.keyEpoch + 1);
    const rec = await pendingRecovery(c, accountId).catch(() => null);
    if (rec && rec.readyAt > 0n && `${rec.newMain.I.slice(2)}${rec.newMain.T.slice(2)}`.toLowerCase() === toHex(next.pub.subarray(8))) {
      throw new Error(
        `A recovery to this key is pending. Finalize it from wallet ${rec.newCosigner} after ${new Date(Number(rec.readyAt) * 1000).toLocaleString("en-US")}, then unlock.`,
      );
    }
    throw new StaleKeyError(
      `This key file no longer controls PQ #${accountId}. A key rotation or a recovery replaced it, or the recovery it was made for was cancelled. Use an earlier key file or import your current backup.`,
    );
  }
  return key;
}

/** A transaction that was mined but reverted. Its calldata, any signature in it included, is public. */
export class MinedRevertError extends Error {
  constructor(readonly receipt: TransactionReceipt) {
    super("Transaction reverted");
  }
}

async function wait(c: Chain, hash: Hex) {
  const receipt = await c.publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new MinedRevertError(receipt);
  return receipt;
}

async function deadline(c: Reader) {
  const b = await c.publicClient.getBlock({ blockTag: "latest" });
  return b.timestamp + OP_TTL;
}

async function isKeyUsed(c: Reader, pub: Uint8Array) {
  return c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "isKeyUsed", args: [hex(pub)] });
}

/**
 * The account a main key opened, found through AccountOpened events of this wallet, or of
 * any wallet with `anyWallet` (mainKeyId is the key's identifier I). Null when none.
 */
export async function accountOpenedWithKey(c: Reader & { account?: Address }, mainPub: Uint8Array, anyWallet = false): Promise<bigint | null> {
  const want = hex(mainPub.subarray(8, 24)).toLowerCase();
  const head = await c.publicClient.getBlockNumber({ cacheTime: 0 });
  const STEP = 20_000n;
  for (let from = BigInt(c.deployment.deployBlock); from <= head; from += STEP) {
    const to = from + STEP - 1n > head ? head : from + STEP - 1n;
    const logs = await logsUpToHead(() =>
      c.publicClient.getContractEvents({
        address: c.deployment.vault,
        abi: vaultAbi,
        eventName: "AccountOpened",
        args: anyWallet || !c.account ? undefined : { cosigner: c.account },
        fromBlock: from,
        toBlock: to,
      }),
    );
    const hit = logs.find((l) => l.args.mainKeyId?.toLowerCase() === want);
    if (hit?.args.accountId !== undefined) return hit.args.accountId;
  }
  return null;
}

/**
 * Opens a PQ account. `master` is the main secret (kept, encrypted); `recoverySecret`
 * is shown to the user once and then dropped.
 *
 * Safe to call again with the same secrets after a failure: when the main key already
 * backs an account opened by this wallet (an earlier attempt landed although the app
 * did not see it), that account is returned and nothing is sent.
 */
export async function openAccount(c: Chain, master: Uint8Array, recoverySecret: Uint8Array, onStep: (s: string) => void) {
  onStep("Building main LMS tree (1,024 one-time keys)…");
  const main = await loadKey("main", master, KeyPurpose.Main, c.chainId, c.deployment.vault, 0);
  if (await isKeyUsed(c, main.pub)) {
    onStep("Looking for the account this key opened…");
    const id = await accountOpenedWithKey(c, main.pub);
    if (id !== null) return { accountId: id, main, receipt: null, alreadyOpen: true };
    throw new Error("This key already backs an account that this wallet did not open. Create new keys.");
  }
  onStep("Building recovery LMS tree…");
  const rec = await loadKey("recovery-open", recoverySecret, KeyPurpose.Recovery, c.chainId, c.deployment.vault, 0);
  if (await isKeyUsed(c, rec.pub)) {
    throw new Error("This recovery key already backs an account. Create new keys.");
  }
  onStep("Signing proofs of possession…");
  const [mainPop, recPop] = await signOpenPops(main, rec, c.chainId, c.deployment.vault, c.account);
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
  return { accountId: id, main, receipt, alreadyOpen: false };
}

/**
 * Transactions of the connected wallet that are sent but not mined yet: pending nonce minus
 * mined nonce, asked of the public RPC and of the wallet's own RPC (which sees its own
 * queue first). The larger answer wins; a source that fails counts as 0.
 */
export async function pendingTxCount(c: Chain): Promise<number> {
  const mined = await c.publicClient.getTransactionCount({ address: c.account, blockTag: "latest" });
  const fromPublic = await c.publicClient.getTransactionCount({ address: c.account, blockTag: "pending" }).catch(() => mined);
  const fromWallet = await (c.walletClient.request as (a: { method: string; params: unknown[] }) => Promise<unknown>)({
    method: "eth_getTransactionCount",
    params: [c.account, "pending"],
  })
    .then((x) => (typeof x === "string" ? Number(BigInt(x)) : mined))
    .catch(() => mined);
  return Math.max(0, Math.max(fromPublic, fromWallet) - mined);
}

/** Readable reason from an OpFailed event's revert data. */
export function opFailure(reason: Hex): string {
  if (reason === "0x") return "the operation reverted";
  for (const abi of [vaultAbi, collectionAbi] as const) {
    try {
      return errorText(decodeErrorResult({ abi, data: reason }).errorName);
    } catch {
      /* try the next ABI */
    }
  }
  return `the operation reverted (${reason.slice(0, 10)})`;
}

/** Thrown when the vault accepted the signature (one-time key used up) but the operation failed. */
export class OpFailedError extends Error {
  constructor(
    readonly reason: string,
    readonly leaf: number,
  ) {
    super(`The vault accepted the signature but the operation failed: ${reason} One-time key #${leaf} is used up; nothing else changed.`);
  }
}

/**
 * Thrown when the wallet declined the execute() transaction after the operation was
 * already signed with a one-time key. No transaction was sent and the signature never left
 * this browser (no request carries it before the wallet confirms), so it cannot be used by
 * anyone. Its one-time key counts as used here; the next attempt takes the next one.
 */
export class SignedButDeclinedError extends Error {
  constructor(
    readonly leaf: number,
    readonly until: bigint,
  ) {
    super(`You declined in your wallet, so nothing was sent. One-time key #${leaf} counts as used on this device; nothing else changed.`);
  }
}

const NOT_CHECKED = "Could not check the operation right now. Nothing was signed; try again in a moment.";

/** Whether `e` is a revert (the call ran and failed), as opposed to RPC or network trouble. */
function isRevert(e: unknown): boolean {
  return e instanceof BaseError && !!e.walk((x) => x instanceof ContractFunctionRevertedError || x instanceof ExecutionRevertedError);
}

/**
 * Runs the operation body as the vault would (eth_call of runOp from the vault address),
 * so a doomed operation is reported before any one-time key is spent on it. Nothing in
 * these calls is signed. Returns the body's gas estimate, for an op body heavier than the
 * fixed table assumes (see opGas.ts).
 *
 * Nothing is signed unless both the simulation and the estimate succeed: an op body that
 * fails, or that runs out of gas in a way the app cannot see (a recipient whose fallback
 * eats all gas or returns a huge blob), reverts execute() as a whole with OutOfGas. That
 * transaction is mined with the signature in it while its leaf stays unused, which is
 * exactly what must not happen. RPC trouble therefore also stops here.
 */
async function preflight(c: Chain, accountId: bigint, opType: OpType, opData: Hex): Promise<bigint> {
  const call = { address: c.deployment.vault, abi: vaultAbi, functionName: "runOp", args: [accountId, opType, opData], account: c.deployment.vault } as const;
  try {
    await c.publicClient.simulateContract(call);
    // Gas price 0: the "sender" here is the vault itself, and a node that charges a default
    // gas price times its gas cap against the sender's balance (Hardhat/EDR does) would
    // spend the vault's own ETH on that check, so an ETH withdrawal from a vault holding
    // little ETH would fail the estimate although the call itself succeeds.
    return await c.publicClient.estimateContractGas({ ...call, gasPrice: 0n });
  } catch (e) {
    if (isRevert(e)) throw new Error(`This would fail: ${explain(e)} Nothing was signed.`);
    throw new Error(NOT_CHECKED);
  }
}

/**
 * Withdrawals (ETH, or an NFT out of the vault) go only to an address without code, or to
 * the connected wallet itself. A contract recipient runs its own code inside execute() and
 * can make it run out of gas on purpose (an OutOfGas revert of the whole call, after the
 * simulation passed, e.g. by acting differently when tx.origin is a real sender). The
 * signature would then be public with its leaf unused. The connected wallet is the user's
 * own (a smart account or a delegated EOA is fine there).
 */
async function checkRecipient(c: Chain, opType: OpType, opData: Hex) {
  let to: Address;
  try {
    if (opType === OpType.WithdrawEth) [to] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], opData);
    else if (opType === OpType.UnvaultNft) [, , to] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "address" }], opData);
    else return;
  } catch {
    return; // malformed data: the body simulation (preflight) refuses it
  }
  if (to.toLowerCase() === c.account.toLowerCase()) return;
  const code = await c.publicClient.getCode({ address: to }).catch(() => {
    throw new Error(NOT_CHECKED);
  });
  if (code && code !== "0x") {
    throw new Error(
      `${to} is a contract. The vault sends only to a regular wallet address or to the connected wallet: a contract recipient can make the transaction fail on chain after it was signed. Send to your connected wallet and forward from there. Nothing was signed.`,
    );
  }
}

/** Robinhood Chain (Arbitrum Orbit): gas there also pays for the L1 data of the transaction. */
const ORBIT_CHAINS = new Set([4663, 46630]);
/** Arbitrum's NodeInterface (a virtual contract answered by the node, reachable with eth_call). */
const NODE_INTERFACE = "0x00000000000000000000000000000000000000C8";
const nodeInterfaceAbi = [
  {
    type: "function",
    name: "gasEstimateL1Component",
    stateMutability: "payable",
    inputs: [
      { name: "to", type: "address" },
      { name: "contractCreation", type: "bool" },
      { name: "data", type: "bytes" },
    ],
    outputs: [
      { name: "gasEstimateForL1", type: "uint64" },
      { name: "baseFee", type: "uint256" },
      { name: "l1BaseFeeEstimate", type: "uint256" },
    ],
  },
] as const;

/**
 * A stand-in for an LMS signature: random bytes of the same length, starting with `leaf`.
 * Used only to price the calldata and to run the checks that come before the signature
 * check (the vault rejects it with BadSignature); the real signature is never sent anywhere
 * but in the transaction.
 */
export function placeholderSig(leaf = 0): Hex {
  const b = crypto.getRandomValues(new Uint8Array(QWADDLE_SIG_BYTES));
  new DataView(b.buffer).setUint32(0, leaf);
  return hex(b);
}
const QWADDLE_SIG_BYTES = 2508;

/**
 * Gas for the L1 data part of a vault call on an Orbit chain, priced with a placeholder
 * signature of the same length (the real one is not made yet). Doubled: the L1 price may
 * move before the transaction is included, and unused gas is not charged. 0 elsewhere.
 * On an Orbit chain a failure throws, before anything is signed: a limit without the L1
 * part could be refused after the signature was sent.
 */
export async function l1DataGas(c: Reader, data: Hex): Promise<bigint> {
  if (!ORBIT_CHAINS.has(c.chainId)) return 0n;
  try {
    const { result } = await c.publicClient.simulateContract({
      address: NODE_INTERFACE,
      abi: nodeInterfaceAbi,
      functionName: "gasEstimateL1Component",
      args: [c.deployment.vault, false, data],
    });
    return BigInt(result[0]) * 2n;
  } catch {
    throw new Error("Could not price the network fee right now. Nothing was signed; try again in a moment.");
  }
}

/**
 * Why no leaf could be picked, for the vault counter `counter`. "All used" only when the
 * chain has no leaf left; otherwise this device may not pick one safely (it would have to
 * draw too close to the counter or into the rotation reserve), and the rotation fixes that.
 */
export function noLeafMessage(counter: number, rotation: boolean): string {
  if (counter >= LEAVES) return "All 1,024 one-time keys of this vault key are used. Use account recovery (Security).";
  if (rotation) {
    return counter === LEAVES - 1
      ? "This device cannot safely pick a one-time key here: the only one left (#1023) may be used only by the device that signed last. Rotate the key from that device, or use account recovery (Security). Nothing was signed."
      : "This device cannot safely pick a one-time key here: its records already cover the rest of this key. Rotate the key from the device that signed last, or use account recovery (Security). Nothing was signed.";
  }
  if (counter >= LEAVES - LEAF_RESERVE) {
    return "This vault key is nearly used up: the one-time keys left are kept for a key rotation. Rotate the key under Security first; nothing was signed.";
  }
  return `This device cannot safely pick a one-time key here; rotate the key (Security) to get a fresh set of 1,024. ${LEAVES - counter} one-time keys are left on chain, but a device that did not sign last keeps a distance from the counter, and the rest are kept for the rotation. Nothing was signed.`;
}

/**
 * Thrown inside sendSigned when execute() was mined but reverted while its leaf stayed
 * unused on chain: the signature is public, yet the vault would still accept another
 * signature for that leaf.
 */
class PublishedUnspentError extends Error {
  constructor(
    readonly leaf: number,
    readonly why: string,
  ) {
    super(`The transaction reverted on chain (${why}).`);
  }
}

/** Op the vault spends a leaf on and changes nothing for: cancelling listing 0, which never exists. */
const RETIRE_OP = OpType.Cancel;
const RETIRE_DATA = encodeAbiParameters([{ type: "uint256" }], [0n]);

/** Readable cause of a mined revert of a signed call. */
async function revertCause(c: Reader, receipt: TransactionReceipt, until: bigint, gas: bigint): Promise<string> {
  const t = await c.publicClient.getBlock({ blockNumber: receipt.blockNumber }).then((b) => b.timestamp, () => 0n);
  if (t > until) return "it was sent after its signed deadline";
  if (receipt.gasUsed * 100n >= gas * 95n) return "it ran out of gas";
  return "the vault refused it";
}

/**
 * Signs `opType(opData)` with the next safe leaf and sends execute() from the cosigner.
 * The vault spends the leaf even when the operation itself fails; that case throws
 * OpFailedError. A transaction that lands after the signed deadline reverts with Expired.
 *
 * If the transaction is mined but reverts before the vault spends the leaf (out of gas,
 * expired, the cosigner changed meanwhile), its signature is public while the leaf is still
 * open on chain. Another device could later sign that leaf for a different message, so the
 * leaf is retired at once: this device signs a no-op (cancel of listing 0, which fails
 * cleanly and spends the leaf) with the next leaf, which moves the counter past it.
 */
export async function execute(c: Chain, key: PqKey, accountId: bigint, opType: OpType, opData: Hex, onStep: (s: string) => void) {
  const a = await readAccount(c, accountId);
  if (a.cosigner.toLowerCase() !== c.account.toLowerCase()) {
    // A proposed cosigner takes over only through the explicit "Accept cosigner role" action.
    const proposed = await pendingCosignerOf(c, accountId).catch(() => null);
    if (proposed && proposed.toLowerCase() === c.account.toLowerCase()) {
      throw new Error(
        `This wallet was proposed as the cosigner of PQ #${accountId} but has not accepted the role yet. Use "Accept cosigner role" first; nothing was signed.`,
      );
    }
    throw new Error("Connected wallet is not this account's cosigner");
  }
  onStep("Checking the operation…");
  await checkRecipient(c, opType, opData);
  const body = await preflight(c, accountId, opType, opData);
  let receipt;
  try {
    receipt = await sendSigned(c, key, accountId, a, opType, opData, executeGasLimit(opType, body), onStep);
  } catch (e) {
    if (!(e instanceof PublishedUnspentError)) throw e;
    return retirePublishedLeaf(c, key, accountId, e, onStep);
  }
  const [failed] = parseEventLogs({ abi: vaultAbi, eventName: "OpFailed", logs: receipt.logs });
  if (failed) throw new OpFailedError(opFailure(failed.args.reason), leafOf(receipt));
  return receipt;
}

/** Leaf spent by an execute() receipt (its LeafUsed event). */
function leafOf(receipt: TransactionReceipt): number {
  const [used] = parseEventLogs({ abi: vaultAbi, eventName: "LeafUsed", logs: receipt.logs });
  return used ? Number(used.args.leaf) : -1;
}

/** After a mined revert left leaf `e.leaf` public but unspent: spends the next leaf on a no-op. Always throws. */
async function retirePublishedLeaf(c: Chain, key: PqKey, accountId: bigint, e: PublishedUnspentError, onStep: (s: string) => void): Promise<never> {
  const leaf = e.leaf;
  const now = await readAccount(c, accountId).catch(() => null);
  if (now && now.nextLeaf > leaf) {
    throw new Error(`${e.message} Nothing changed; one-time key #${leaf} is used up on chain.`);
  }
  const keepHere = `Its signature is public but one-time key #${leaf} is not used up on chain yet. Before you sign with this vault key on any other device, do one more action from this device with the cosigner wallet: that retires #${leaf}. Nothing else changed.`;
  if (!now || now.cosigner.toLowerCase() !== c.account.toLowerCase()) throw new Error(`${e.message} ${keepHere}`);
  onStep(`${e.message} Confirm one more transaction in your wallet: it retires one-time key #${leaf} and changes nothing else…`);
  try {
    // May use the rotation reserve: a leaf left open there must be retired as well.
    await sendSigned(c, key, accountId, now, RETIRE_OP, RETIRE_DATA, BigInt(EXECUTE_GAS[RETIRE_OP]), onStep, true);
  } catch (r) {
    throw new Error(`${e.message} Retiring the key did not finish (${r instanceof PublishedUnspentError ? r.why : explain(r)}). ${keepHere}`);
  }
  throw new Error(`${e.message} Nothing changed. Its one-time key #${leaf} was retired with a follow-up transaction.`);
}

/** Signs with the next safe leaf and sends execute() with gas limit `baseGas` plus the L1 data part. */
async function sendSigned(
  c: Chain,
  key: PqKey,
  accountId: bigint,
  a: OnchainAccount,
  opType: OpType,
  opData: Hex,
  baseGas: bigint,
  onStep: (s: string) => void,
  retiring = false,
) {
  const until = await deadline(c);
  // Fixed gas limit (opGas.ts): no gas estimate with the real signature, so the signature
  // reaches no RPC before the user confirms in the wallet. The wallet gets the limit and
  // does not estimate either. The L1 part is priced before signing, with a placeholder.
  const gas =
    baseGas +
    (await l1DataGas(c, encodeFunctionData({ abi: vaultAbi, functionName: "execute", args: [accountId, opType, opData, until, placeholderSig()] })));
  const { leaf, sig } = await withLeafLock(key.keyId, async () => {
    // Fresh counter right before the pick: another device may have signed meanwhile.
    const fresh = await readAccount(c, accountId);
    const counter = Math.max(a.nextLeaf, fresh.nextLeaf);
    // Only the key rotation (and retiring a published leaf) may use the top leaves kept in reserve for it.
    const rotation = opType === OpType.RotateKey || retiring;
    const leaf = nextSafeLeaf(key.keyId, counter, { useReserve: rotation });
    if (leaf >= LEAVES) throw new Error(noLeafMessage(counter, rotation));
    onStep(`Signing with one-time key #${leaf}…`);
    const sig = await signOp(key, {
      chainId: c.chainId,
      vault: c.deployment.vault,
      accountId,
      keyEpoch: a.keyEpoch,
      leaf,
      opType,
      deadline: until,
      opData: fromHex(opData),
    });
    return { leaf, sig };
  });
  // From here on the signature exists. It goes out only in the transaction below, after the
  // user confirms it in the wallet. No other request (estimate, preflight, logs) carries it.
  const args = [accountId, opType, opData, until, hex(sig)] as const;
  onStep("Confirm in your wallet…");
  try {
    return await wait(c, await c.walletClient.writeContract({
      address: c.deployment.vault,
      abi: vaultAbi,
      functionName: "execute",
      args,
      gas,
      account: c.account,
      chain: c.walletClient.chain,
    }));
  } catch (e) {
    if (e instanceof BaseError && e.walk((x) => x instanceof UserRejectedRequestError)) throw new SignedButDeclinedError(leaf, until);
    const after = await readAccount(c, accountId).then((x) => x.nextLeaf, () => null);
    if (e instanceof MinedRevertError) {
      // The counter moved past our leaf without our transaction: another device signed first.
      if (after !== null && after > leaf) {
        throw new Error(`Another device used this vault key at the same time, so one-time key #${leaf} was used up and nothing changed. Try again.`);
      }
      throw new PublishedUnspentError(leaf, await revertCause(c, e.receipt, until, gas));
    }
    // A transaction mined after the deadline reverts with Expired; say so plainly.
    const now = await c.publicClient.getBlock({ blockTag: "latest" }).then((b) => b.timestamp, () => 0n);
    if (now > until) throw new Error(errorText("Expired"));
    if (e instanceof Error && /reverted/i.test(e.message) && after !== null && after > leaf) {
      throw new Error(`Another device used this vault key at the same time, so one-time key #${leaf} was used up and nothing changed. Try again.`);
    }
    throw e;
  }
}

/**
 * Rotates to the next tree derived from the same master secret. This retires the
 * current tree's leaves; it does not protect against a leaked master secret, for which
 * recovery with a new secret is the remedy.
 */
export async function rotateKey(c: Chain, key: PqKey, master: Uint8Array, accountId: bigint, onStep: (s: string) => void) {
  const a = await readAccount(c, accountId);
  onStep("Building the next LMS tree…");
  const next = await loadKey("main-next", master, KeyPurpose.Main, c.chainId, c.deployment.vault, a.keyEpoch + 1);
  const pop = await signKeyPop(next, accountId, OpType.RotateKey, c.chainId, c.deployment.vault);
  const data = encodeAbiParameters([{ type: "bytes" }, { type: "bytes" }], [hex(next.pub), hex(pop)]);
  await execute(c, key, accountId, OpType.RotateKey, data, onStep);
  return loadKey("main", master, KeyPurpose.Main, c.chainId, c.deployment.vault, a.keyEpoch + 1);
}

/**
 * Starts recovery with the offline recovery code. The connected wallet becomes the new
 * cosigner and `newMaster` the new main secret (derived for epoch keyEpoch + 1). The
 * recovery code is checked against the account before anything is signed.
 */
export async function startRecovery(
  c: Chain,
  accountId: bigint,
  recoverySecret: Uint8Array,
  newMaster: Uint8Array,
  onStep: (s: string) => void,
  /** Runs once the recovery code is confirmed, before anything is signed (save the new key file here). */
  onCodeVerified?: () => Promise<void> | void,
): Promise<{ alreadyPending: boolean }> {
  const a = await readAccount(c, accountId);
  if (a.cosigner === ZERO) throw new Error("That PQ account does not exist.");
  onStep("Checking the recovery code…");
  const rec = await loadKey("recovery", recoverySecret, KeyPurpose.Recovery, c.chainId, c.deployment.vault, 0);
  if (toHex(rec.pub.subarray(8)) !== `${a.recovery.I.slice(2)}${a.recovery.T.slice(2)}`.toLowerCase()) {
    throw new Error("This recovery code does not belong to the account. Nothing was changed.");
  }
  await onCodeVerified?.();
  onStep("Building the new main LMS tree…");
  const next = await loadKey("main-next", newMaster, KeyPurpose.Main, c.chainId, c.deployment.vault, a.keyEpoch + 1);
  // A retry after a recovery that did land: nothing to send.
  const pending = await pendingRecovery(c, accountId);
  if (
    pending.readyAt > 0n &&
    pending.newCosigner.toLowerCase() === c.account.toLowerCase() &&
    `${pending.newMain.I.slice(2)}${pending.newMain.T.slice(2)}`.toLowerCase() === toHex(next.pub.subarray(8))
  ) {
    return { alreadyPending: true };
  }
  // The vault checks the new key before it verifies (and spends) the recovery signature, so a
  // used key would revert the whole call with the signature in it and the leaf unspent.
  if (await isKeyUsed(c, next.pub)) {
    throw new Error(
      pending.readyAt > 0n
        ? "A recovery to this new key is already pending (sent from another wallet). Finalize it from that wallet, or start over with a new key. Nothing was signed."
        : "This new key is already used on this vault. Start over with a new key. Nothing was signed.",
    );
  }
  if (a.recoveryNextLeaf >= LEAVES) throw new Error("All 1,024 one-time keys of the recovery key are used.");
  const pop = await signKeyPop(next, accountId, OpType.StartRecovery, c.chainId, c.deployment.vault);
  const data = encodeAbiParameters([{ type: "address" }, { type: "bytes" }], [c.account, hex(next.pub)]);
  const until = await deadline(c);
  // Every check of startRecovery runs before the recovery signature is verified, so a call
  // with a placeholder signature must fail with BadSignature and nothing else. Anything else
  // would also make the real call revert with its signature public and the leaf unspent.
  // A bad proof of the new key also reverts with BadSignature, so the proof is checked here
  // first, against the same digest the vault uses.
  onStep("Checking the recovery…");
  if (!lmsVerify(next.pub, keyPopMessage(next.pub, accountId, OpType.StartRecovery, c.chainId, c.deployment.vault), pop)) {
    throw new Error("The new key's proof did not verify. Nothing was signed with the recovery key; try again.");
  }
  try {
    await c.publicClient.simulateContract({
      address: c.deployment.vault,
      abi: vaultAbi,
      functionName: "startRecovery",
      args: [accountId, c.account, hex(next.pub), hex(pop), until, placeholderSig(a.recoveryNextLeaf)],
      account: c.account,
    });
    throw new Error(NOT_CHECKED); // a placeholder cannot verify; treat as a broken RPC
  } catch (e) {
    const bad = e instanceof BaseError ? e.walk((x) => x instanceof ContractFunctionRevertedError) : null;
    if (!(bad instanceof ContractFunctionRevertedError) || !bad.data?.errorName) {
      throw e instanceof Error && e.message === NOT_CHECKED ? e : new Error(NOT_CHECKED);
    }
    if (bad.data.errorName !== "BadSignature") throw new Error(`This would fail: ${explain(e)} Nothing was signed.`);
  }
  // Fixed gas limit, L1 part priced with a placeholder: the recovery signature reaches no
  // RPC before the wallet prompt (see execute and opGas.ts).
  const gas =
    BigInt(START_RECOVERY_GAS) +
    (await l1DataGas(
      c,
      encodeFunctionData({ abi: vaultAbi, functionName: "startRecovery", args: [accountId, c.account, hex(next.pub), hex(pop), until, placeholderSig()] }),
    ));
  const { leaf, sig } = await withLeafLock(rec.keyId, async () => {
    // The recovery key has no rotation of its own: its whole tree is usable.
    const counter = (await readAccount(c, accountId)).recoveryNextLeaf;
    const leaf = nextSafeLeaf(rec.keyId, Math.max(a.recoveryNextLeaf, counter), { useReserve: true });
    if (leaf >= LEAVES) {
      throw new Error(
        Math.max(a.recoveryNextLeaf, counter) >= LEAVES
          ? "All 1,024 one-time keys of the recovery key are used."
          : "This device cannot safely pick a one-time key of the recovery key here (another device used it last). Start the recovery from that device. Nothing was signed.",
      );
    }
    onStep(`Signing with recovery one-time key #${leaf}…`);
    const sig = await signOp(rec, {
      chainId: c.chainId,
      vault: c.deployment.vault,
      accountId,
      keyEpoch: a.keyEpoch,
      leaf,
      opType: OpType.StartRecovery,
      deadline: until,
      opData: fromHex(data),
    });
    return { leaf, sig };
  });
  onStep("Confirm in your wallet…");
  try {
    await wait(c, await c.walletClient.writeContract({
      address: c.deployment.vault,
      abi: vaultAbi,
      functionName: "startRecovery",
      args: [accountId, c.account, hex(next.pub), hex(pop), until, hex(sig)],
      gas,
      account: c.account,
      chain: c.walletClient.chain,
    }));
  } catch (e) {
    if (e instanceof MinedRevertError) {
      // Mined but reverted: the recovery signature is public. If its leaf is still open on
      // chain, only this device may sign the next recovery (it continues past that leaf).
      const after = await readAccount(c, accountId).then((x) => x.recoveryNextLeaf, () => null);
      const why = await revertCause(c, e.receipt, until, gas);
      if (after !== null && after > leaf) throw new Error(`The recovery transaction reverted on chain (${why}). Nothing changed. Try again.`);
      throw new Error(
        `The recovery transaction reverted on chain (${why}). Its signature is public but recovery one-time key #${leaf} is not used up yet. Start the recovery again from this device (it continues past #${leaf}), not from another one. Nothing else changed.`,
      );
    }
    const now = await c.publicClient.getBlock({ blockTag: "latest" }).then((b) => b.timestamp, () => 0n);
    if (now > until) throw new Error(errorText("Expired"));
    throw e;
  }
  return { alreadyPending: false };
}

/** Only the wallet named as the new cosigner can finalize, which is its consent. */
export async function finalizeRecovery(c: Chain, accountId: bigint) {
  const r = await pendingRecovery(c, accountId);
  if (r.readyAt === 0n) throw new Error("No recovery is pending for this account");
  if (r.newCosigner.toLowerCase() !== c.account.toLowerCase()) {
    throw new Error(`Connect the new cosigner wallet ${r.newCosigner} to finalize this recovery`);
  }
  return wait(c, await c.walletClient.writeContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "finalizeRecovery",
    args: [accountId],
    account: c.account,
    chain: c.walletClient.chain,
  }));
}

/** Deposits ETH into a vault account. Simulated first, so a deposit over a beta cap fails with a readable reason before the wallet opens. */
export async function depositETH(c: Chain, accountId: bigint, value: bigint) {
  const { request } = await c.publicClient.simulateContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "depositETH",
    args: [accountId],
    value,
    account: c.account,
  });
  return wait(c, await c.walletClient.writeContract({ ...request, account: c.account, chain: c.walletClient.chain }));
}

/** Most ETH account `accountId` can still take before a beta deposit cap (per account or vault-wide). */
export async function depositRoom(c: Reader, accountId: bigint): Promise<bigint> {
  const read = { address: c.deployment.vault, abi: vaultAbi } as const;
  const [acctCap, tvlCap, total, a] = await Promise.all([
    c.publicClient.readContract({ ...read, functionName: "ACCOUNT_BALANCE_CAP" }),
    c.publicClient.readContract({ ...read, functionName: "GLOBAL_TVL_CAP" }),
    c.publicClient.readContract({ ...read, functionName: "totalBalances" }),
    readAccount(c, accountId),
  ]);
  const room = (x: bigint, y: bigint) => (x > y ? x - y : 0n);
  const r1 = room(acctCap, a.balance);
  const r2 = room(tvlCap, total);
  return r1 < r2 ? r1 : r2;
}

/** Whether the vault may pull this token from `owner` (approved for it, or for all of the owner's tokens). */
export async function vaultApproved(c: Reader, owner: Address, collection: Address, tokenId: bigint): Promise<boolean> {
  const vault = c.deployment.vault.toLowerCase();
  const [one, all] = await Promise.all([
    c.publicClient.readContract({ address: collection, abi: collectionAbi, functionName: "getApproved", args: [tokenId] }),
    c.publicClient.readContract({ address: collection, abi: collectionAbi, functionName: "isApprovedForAll", args: [owner, c.deployment.vault] }),
  ]);
  return all || one.toLowerCase() === vault;
}

/** Vault errors plus the collection's (ERC-721) errors, so a failed deposit decodes to readable text. */
const depositAbi = [...vaultAbi, ...collectionAbi.filter((x) => x.type === "error")];

/**
 * Puts a Qwaddle NFT from the connected wallet into vault account `accountId` (depositNFT).
 * No PQ signature: putting an item in is safe; only taking it out needs the vault key.
 * Step 1 approves the vault for this one token (skipped when already approved); step 2 deposits.
 */
export async function depositNft(
  c: Chain,
  collection: Address,
  tokenId: bigint,
  accountId: bigint,
  onStep: (s: string) => void,
  onStage?: (stage: "approve" | "deposit") => void,
) {
  onStep("Checking the item…");
  await assertCollection(c, collection);
  const [owner, acct] = await Promise.all([
    c.publicClient.readContract({ address: collection, abi: collectionAbi, functionName: "ownerOf", args: [tokenId] }),
    readAccount(c, accountId),
  ]);
  if (owner.toLowerCase() !== c.account.toLowerCase()) throw new Error("This item is not in the connected wallet anymore.");
  if (acct.cosigner === ZERO) throw new Error(errorText("NoAccount"));
  if (!(await vaultApproved(c, c.account, collection, tokenId))) {
    onStage?.("approve");
    onStep("Approve the vault for this item in your wallet…");
    await wait(c, await c.walletClient.writeContract({
      address: collection,
      abi: collectionAbi,
      functionName: "approve",
      args: [c.deployment.vault, tokenId],
      account: c.account,
      chain: c.walletClient.chain,
    }));
  }
  onStage?.("deposit");
  onStep("Checking the deposit…");
  const { request } = await c.publicClient.simulateContract({
    address: c.deployment.vault,
    abi: depositAbi,
    functionName: "depositNFT",
    args: [collection, tokenId, accountId],
    account: c.account,
  });
  onStep("Confirm the deposit in your wallet…");
  return wait(c, await c.walletClient.writeContract({ ...request, account: c.account, chain: c.walletClient.chain }));
}

/**
 * Buys a listing. Simulated first: a listing that is already sold or cancelled fails with
 * ListingInactive before the wallet opens, so no network fee is spent on it.
 */
export async function buy(c: Chain, listingId: bigint, toAccountId: bigint, price: bigint) {
  const { request } = await c.publicClient.simulateContract({
    address: c.deployment.vault,
    abi: vaultAbi,
    functionName: "buy",
    args: [listingId, toAccountId],
    value: price,
    account: c.account,
  });
  return wait(c, await c.walletClient.writeContract({ ...request, account: c.account, chain: c.walletClient.chain }));
}


/**
 * Gas for a collection call that can also store pending trait batches (mint, reserveMint,
 * reveal). Another mint landing between the estimate and our transaction can make the call
 * store one more batch (~30k gas each), so an exact estimate can run out of gas. Only the
 * gas actually used is charged, so the headroom costs nothing.
 */
async function collectionGas(c: Chain, req: Parameters<Chain["publicClient"]["estimateContractGas"]>[0]): Promise<bigint> {
  const est = await c.publicClient.estimateContractGas(req);
  return (est * 12n) / 10n + 150_000n;
}

export async function mint(c: Chain, collection: Address, quantity: bigint, toAccountId: bigint, value: bigint) {
  // The payment goes straight to `collection`; never send it to a contract the factory did not make.
  await assertCollection(c, collection);
  try {
    return await wait(c, await c.walletClient.writeContract({
      address: collection,
      abi: collectionAbi,
      functionName: "mint",
      args: [quantity, toAccountId],
      value,
      account: c.account,
      chain: c.walletClient.chain,
      gas: await collectionGas(c, { address: collection, abi: collectionAbi, functionName: "mint", args: [quantity, toAccountId], value, account: c.account } as never),
    }));
  } catch (e) {
    // The wallet limit will not change on a retry: no Retry button for it.
    if (e instanceof BaseError) {
      const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
      if (revert instanceof ContractFunctionRevertedError && revert.data?.errorName === "WalletLimit") Object.assign(e, { noRetry: true });
    }
    throw e;
  }
}

/**
 * Mints `quantity` (1..2 on Genesis) in the guaranteed (GTD) phase for the connected wallet
 * (collection.claimMint) into `toAccountId`, with the wallet's Merkle proof from the list.
 * Paid like a public mint: `value` = price * quantity (on Genesis the price is the small
 * platform fee), with the same primary fee split and payout. It counts toward the wallet's
 * maxPerWallet together with public mints. Simulated first, so a refused mint (not open,
 * wallet limit, bad proof, wrong payment) fails before the wallet opens. The tokens join the
 * same commit-reveal draw as any mint.
 */
export async function claimMint(c: Chain, collection: Address, proof: readonly Hex[], quantity: bigint, toAccountId: bigint, value: bigint) {
  // The payment goes straight to `collection`; never send it to a contract the factory did not make.
  await assertCollection(c, collection);
  const args = [proof, quantity, toAccountId] as const;
  await c.publicClient.simulateContract({ address: collection, abi: collectionAbi, functionName: "claimMint", args, value, account: c.account });
  return wait(c, await c.walletClient.writeContract({
    address: collection,
    abi: collectionAbi,
    functionName: "claimMint",
    args,
    value,
    account: c.account,
    chain: c.walletClient.chain,
    gas: await collectionGas(c, { address: collection, abi: collectionAbi, functionName: "claimMint", args, value, account: c.account } as never),
  }));
}

/**
 * Mints `quantity` free from the collection's team reserve, always into the creator account
 * (PQ #1 for Genesis). Only that account's current cosigner may call it; handing reserve
 * items to anyone else is an LMS-signed transfer from PQ #1. The tokens join the same
 * commit-reveal draw as public mints (call finishReveal afterwards to store it).
 */
export async function reserveMint(c: Chain, collection: Address, quantity: bigint) {
  return wait(c, await c.walletClient.writeContract({
    address: collection,
    abi: collectionAbi,
    functionName: "reserveMint",
    args: [quantity],
    account: c.account,
    chain: c.walletClient.chain,
    gas: await collectionGas(c, { address: collection, abi: collectionAbi, functionName: "reserveMint", args: [quantity], account: c.account } as never),
  }));
}

/**
 * Sets the GTD mint list and its window [start, end) (unix seconds) on a collection with a
 * reserve and a GTD window (setClaims). Only the creator account's current cosigner
 * (the house account for Genesis) may call it, and only before the current window starts;
 * from then on it is final. Simulated first so a refusal costs nothing.
 */
export async function setClaims(c: Chain, collection: Address, root: Hex, start: bigint, end: bigint) {
  await assertCollection(c, collection);
  const { request } = await c.publicClient.simulateContract({ address: collection, abi: collectionAbi, functionName: "setClaims", args: [root, start, end], account: c.account });
  return wait(c, await c.walletClient.writeContract({ ...request, account: c.account, chain: c.walletClient.chain }));
}

/** setClaimRoot(bytes32) of the collections deployed before the GTD window (testnet v6). */
const legacyClaimRootAbi = [
  { inputs: [{ internalType: "bytes32", name: "root", type: "bytes32" }], name: "setClaimRoot", outputs: [], stateMutability: "nonpayable", type: "function" },
] as const;

/**
 * Older collections (no claimStart / claimEnd, e.g. testnet v6): publishes (or replaces, or
 * with 0 turns off) the Merkle root of the free-claim list; claims there follow the public
 * sale window. Only the creator account's current cosigner. Simulated first.
 */
export async function setClaimRootLegacy(c: Chain, collection: Address, root: Hex) {
  await assertCollection(c, collection);
  const { request } = await c.publicClient.simulateContract({ address: collection, abi: legacyClaimRootAbi, functionName: "setClaimRoot", args: [root], account: c.account });
  return wait(c, await c.walletClient.writeContract({ ...request, account: c.account, chain: c.walletClient.chain }));
}

/**
 * Stores the trait seeds of every mint batch pending when it is called (anyone may call
 * reveal; a stored seed never changes). Any mint, transfer, listing or sale in the collection
 * does the same. It must happen within 256 L2 blocks of the mint (about a minute when the
 * chain is busy); a batch that misses that window gets the fallback traits (the most common
 * trait of each category).
 *
 * A reveal mined in a batch's target block (the block right after the mint) stores nothing,
 * yet succeeds. So this waits briefly for the target block, and checks after each receipt
 * that the batches were settled, sending again if not (on a quiet chain no block is made
 * without a transaction, so the first reveal may itself become the target block).
 * Returns true once every batch pending at the call is settled.
 */
export async function finishReveal(c: Chain, collection: Address, onStep?: (s: string) => void): Promise<boolean> {
  await assertCollection(c, collection);
  const read = { address: collection, abi: collectionAbi } as const;
  const goal = await c.publicClient.readContract({ ...read, functionName: "commitCount" });
  let done = await c.publicClient.readContract({ ...read, functionName: "revealedBatches" });
  for (let attempt = 0; attempt < 3 && done < goal; attempt++) {
    const [, target] = await c.publicClient.readContract({ ...read, functionName: "commitOf", args: [goal - 1n] });
    // eth_blockNumber is the L2 block number on Orbit (and block.number on the dev chain).
    onStep?.("Waiting for the next block…");
    for (let i = 0; i < 8 && (await c.publicClient.getBlockNumber({ cacheTime: 0 })) < target; i++) {
      await new Promise((r) => setTimeout(r, 500));
    }
    onStep?.("Confirm the reveal in your wallet…");
    const receipt = await wait(c, await c.walletClient.writeContract({
      address: collection,
      abi: collectionAbi,
      functionName: "reveal",
      args: [goal - done],
      account: c.account,
      chain: c.walletClient.chain,
      gas: await collectionGas(c, { address: collection, abi: collectionAbi, functionName: "reveal", args: [goal - done], account: c.account } as never),
    }));
    done = await c.publicClient.readContract({ ...read, functionName: "revealedBatches", blockNumber: receipt.blockNumber });
  }
  return done >= goal;
}

export interface CollectionConfig {
  name: string;
  symbol: string;
  description: string;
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

const HOLDINGS_PAGE = 200n;

/** Every holding of an account, read page by page (anyone can add to the list). */
export async function holdings(c: Reader, accountId: bigint) {
  const read = { address: c.deployment.vault, abi: vaultAbi } as const;
  const n = await c.publicClient.readContract({ ...read, functionName: "holdingsCount", args: [accountId] });
  const out = [];
  for (let off = 0n; off < n; off += HOLDINGS_PAGE) {
    out.push(...(await c.publicClient.readContract({ ...read, functionName: "holdingsPage", args: [accountId, off, HOLDINGS_PAGE] })));
  }
  return out;
}

export async function pendingRecovery(c: Reader, accountId: bigint) {
  return c.publicClient.readContract({ address: c.deployment.vault, abi: vaultAbi, functionName: "getRecovery", args: [accountId] });
}

export { toHex };
