import { network } from "hardhat";
import { decodeErrorResult, encodeAbiParameters, getContractAddress, parseEventLogs, toHex, type Abi, type Hex } from "viem";
import {
  KeyPurpose,
  buildTree,
  keyPopDigest,
  openPopDigest,
  opDigest,
  OpType,
  type LmsPrivateKey,
} from "@qwaddle/pq-signer";

export const CHAIN_ID = 31337n;
export const DAY = 86_400n;
/** Deadline used by tests that do not exercise expiry (year 2100). */
export const DL = 4_102_444_800n;
/** Vault address mixed into the derivation of test keys that are not tied to a deployment. */
export const TEST_SCOPE = "0x00000000000000000000000000000000000071e5";

let masterCounter = 0;
const cache = new Map<string, LmsPrivateKey>();

function masterFor(label: string): Uint8Array {
  const master = new Uint8Array(32);
  new TextEncoder().encodeInto(`${label}#${++masterCounter}`, master);
  return master;
}

/** A fresh LMS tree for tests (keys are cached per label to keep the suite fast). */
export function key(label: string, purpose = KeyPurpose.Main, epoch = 0n): LmsPrivateKey {
  const id = `${label}/${purpose}/${epoch}`;
  let k = cache.get(id);
  if (!k) {
    k = buildTree(masterFor(label), purpose, CHAIN_ID, TEST_SCOPE, epoch);
    cache.set(id, k);
  }
  return k;
}

/** Treasury key derived the way scripts/deploy.ts does it: from one secret, per vault address. */
export function treasuryKey(vault: string, purpose = KeyPurpose.Main): LmsPrivateKey {
  const id = `treasury@${vault.toLowerCase()}/${purpose}`;
  let k = cache.get(id);
  if (!k) {
    const master = new Uint8Array(32);
    new TextEncoder().encodeInto("test treasury secret", master);
    k = buildTree(master, purpose, CHAIN_ID, vault, 0n);
    cache.set(id, k);
  }
  return k;
}

export const pubHex = (k: LmsPrivateKey): Hex => toHex(k.publicKey());
const bytes = (h: Hex) => Buffer.from(h.slice(2), "hex");

export function signOp(
  k: LmsPrivateKey,
  vault: Hex,
  accountId: bigint,
  keyEpoch: bigint,
  leaf: number,
  opType: OpType,
  opData: Hex,
  deadline: bigint = DL,
): Hex {
  const digest = opDigest({ chainId: CHAIN_ID, vault, accountId, keyEpoch, leaf, opType, deadline, opData: bytes(opData) });
  return toHex(k.sign(leaf, digest));
}

/** Leaf-0 proof that `signer` (the main or the recovery key) opens an account with `main`, `rec` and `cosigner`. */
export function openPop(signer: LmsPrivateKey, main: LmsPrivateKey, rec: LmsPrivateKey, vault: Hex, cosigner: Hex): Hex {
  const digest = openPopDigest({ chainId: CHAIN_ID, vault, mainPub: main.publicKey(), recoveryPub: rec.publicKey(), cosigner });
  return toHex(signer.sign(0, digest));
}

/** Both open proofs, in openAccount argument order. */
export function openPops(main: LmsPrivateKey, rec: LmsPrivateKey, vault: Hex, cosigner: Hex): [Hex, Hex] {
  return [openPop(main, main, rec, vault, cosigner), openPop(rec, main, rec, vault, cosigner)];
}

/** Leaf-0 proof for a key added to `accountId` (RotateKey, StartRecovery or RotateRecovery). */
export function keyPop(k: LmsPrivateKey, vault: Hex, accountId: bigint, opType: OpType): Hex {
  return toHex(k.sign(0, keyPopDigest({ chainId: CHAIN_ID, vault, accountId, opType, pub: k.publicKey() })));
}

export const enc = {
  withdraw: (to: Hex, amount: bigint) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [to, amount]),
  nft: (collection: Hex, tokenId: bigint, to: Hex) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "address" }], [collection, tokenId, to]),
  transfer: (collection: Hex, tokenId: bigint, toAccount: bigint) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [collection, tokenId, toAccount]),
  list: (collection: Hex, tokenId: bigint, price: bigint) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [collection, tokenId, price]),
  /** OP_BURN_NFT: burn a launch-pass token for one launch credit. */
  burn: (collection: Hex, tokenId: bigint) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [collection, tokenId]),
  uint: (x: bigint) => encodeAbiParameters([{ type: "uint256" }], [x]),
  address: (a: Hex) => encodeAbiParameters([{ type: "address" }], [a]),
  rotate: (newPub: Hex, popSig: Hex) => encodeAbiParameters([{ type: "bytes" }, { type: "bytes" }], [newPub, popSig]),
  recovery: (newCosigner: Hex, newPub: Hex) =>
    encodeAbiParameters([{ type: "address" }, { type: "bytes" }], [newCosigner, newPub]),
};

/**
 * Name of the custom error an execute() op body reverted with, read from the OpFailed
 * event of `receipt`; null when the op ran.
 */
export function opError(abi: Abi, receipt: { logs: readonly unknown[] }): string | null {
  const logs = parseEventLogs({ abi, eventName: "OpFailed", logs: receipt.logs as never }) as unknown as {
    args: { reason: Hex };
  }[];
  if (logs.length === 0) return null;
  const reason = logs[0]!.args.reason;
  if (reason === "0x") return "(empty)";
  try {
    return decodeErrorResult({ abi, data: reason }).errorName;
  } catch {
    return reason;
  }
}

export const MARKET_FEE_BPS = 100n;
export const PRIMARY_FEE_BPS = 250n;
export const ACCOUNT_CAP = 10n ** 18n * 50n;
export const TVL_CAP = 10n ** 18n * 1000n;

/** Protocol payout wallet used by test deployments: an address with no code and no gas use, so balances are exact. */
export const PROTOCOL_PAYOUT = "0x000000000000000000000000000000000000Fee5" as const;

export const ARB_SYS = "0x0000000000000000000000000000000000000064";

/**
 * Puts MockArbSys's runtime code at the ArbSys precompile address, so collections deployed
 * afterwards run their Robinhood Chain (Orbit) path: L2 block numbers and hashes from ArbSys.
 */
export async function installArbSys(conn: Awaited<ReturnType<typeof network.create>>) {
  const mock = await conn.viem.deployContract("MockArbSys");
  const code = await (await conn.viem.getPublicClient()).getCode({ address: mock.address });
  await conn.networkHelpers.setCode(ARB_SYS, code!);
  return conn.viem.getContractAt("MockArbSys", ARB_SYS);
}

/** Production default of QwaddleVault.launchBurnCost. */
export const LAUNCH_BURN_COST = 10n;

/**
 * Deploys the stack. Launching is opened by default so tests can use any creator. The mock
 * ArbSys is installed unless `arbSys: false` (then collections use the dev-chain fallback).
 * Burn-to-launch is off by default (launchBurnCost 0) so tests about other things can launch
 * from any account; pass `launchBurnCost` (e.g. LAUNCH_BURN_COST) to keep it on.
 */
export async function deploy(
  opts: {
    launchesOpen?: boolean;
    accountCap?: bigint;
    tvlCap?: bigint;
    arbSys?: boolean;
    protocolPayout?: Hex;
    launchBurnCost?: bigint;
  } = {},
) {
  const conn = await network.create();
  const { viem } = conn;
  const publicClient = await viem.getPublicClient();
  const wallets = await viem.getWalletClients();
  const deployer = wallets[0]!;
  const arbSys = (opts.arbSys ?? true) ? await installArbSys(conn) : undefined;
  const stack = await deployStack(conn, opts);
  if (opts.launchesOpen ?? true) await stack.factory.write.openLaunches();
  const cost = opts.launchBurnCost ?? 0n;
  if (cost !== LAUNCH_BURN_COST) await stack.vault.write.setLaunchBurnCost([cost]);
  return { ...conn, viem, publicClient, wallets, ...stack, treasury: treasuryKey(stack.vault.address), deployer, arbSys };
}

/** Deploys renderer, factory and vault on an existing connection (the treasury key is derived per vault). */
export async function deployStack(
  conn: Awaited<ReturnType<typeof network.create>>,
  opts: { accountCap?: bigint; tvlCap?: bigint; recoveryDelay?: bigint; protocolPayout?: Hex } = {},
) {
  const { viem } = conn;
  const publicClient = await viem.getPublicClient();
  const deployer = (await viem.getWalletClients())[0]!;
  const nonce = await publicClient.getTransactionCount({ address: deployer.account.address });
  const predicted = getContractAddress({ from: deployer.account.address, nonce: BigInt(nonce + 2) });
  const renderer = await viem.deployContract("QwaddleRenderer");
  const factory = await viem.deployContract("QwaddleFactory", [predicted, renderer.address, opts.protocolPayout ?? PROTOCOL_PAYOUT]);
  const vault = await viem.deployContract("QwaddleVault", [
    factory.address,
    MARKET_FEE_BPS,
    PRIMARY_FEE_BPS,
    opts.accountCap ?? ACCOUNT_CAP,
    opts.tvlCap ?? TVL_CAP,
    opts.recoveryDelay ?? DAY,
    deployer.account.address,
    pubHex(treasuryKey(predicted)),
    pubHex(treasuryKey(predicted, KeyPurpose.Recovery)),
  ]);
  if (vault.address.toLowerCase() !== predicted.toLowerCase()) throw new Error("vault address mismatch");
  return { factory, vault, renderer };
}

export { OpType, KeyPurpose };
