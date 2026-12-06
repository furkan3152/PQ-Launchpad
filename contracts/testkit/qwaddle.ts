import { network } from "hardhat";
import { encodeAbiParameters, getContractAddress, toHex, type Hex } from "viem";
import { KeyPurpose, buildTree, opDigest, OpType, type LmsPrivateKey } from "@qwaddle/pq-signer";

export const CHAIN_ID = 31337n;
export const DAY = 86_400n;

let masterCounter = 0;
const cache = new Map<string, LmsPrivateKey>();

/** A fresh LMS tree for tests (keys are cached per label to keep the suite fast). */
export function key(label: string, purpose = KeyPurpose.Main, epoch = 0n): LmsPrivateKey {
  const id = `${label}/${purpose}/${epoch}`;
  let k = cache.get(id);
  if (!k) {
    const master = new Uint8Array(32);
    new TextEncoder().encodeInto(`${label}#${++masterCounter}`, master);
    k = buildTree(master, purpose, CHAIN_ID, epoch);
    cache.set(id, k);
  }
  return k;
}

export const pubHex = (k: LmsPrivateKey): Hex => toHex(k.publicKey());

export function signOp(
  k: LmsPrivateKey,
  vault: Hex,
  accountId: bigint,
  keyEpoch: bigint,
  leaf: number,
  opType: OpType,
  opData: Hex,
): Hex {
  const digest = opDigest({
    chainId: CHAIN_ID,
    vault,
    accountId,
    keyEpoch,
    leaf,
    opType,
    opData: Buffer.from(opData.slice(2), "hex"),
  });
  return toHex(k.sign(leaf, digest));
}

/** Leaf-0 proof of possession for `k`, bound to `cosigner`. */
export function pop(k: LmsPrivateKey, vault: Hex, cosigner: Hex): Hex {
  const data = (toHex(k.publicKey()) + cosigner.slice(2).toLowerCase()) as Hex;
  return signOp(k, vault, 0n, 0n, 0, OpType.Open, data);
}

export const enc = {
  withdraw: (to: Hex, amount: bigint) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [to, amount]),
  nft: (collection: Hex, tokenId: bigint, to: Hex) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "address" }], [collection, tokenId, to]),
  transfer: (collection: Hex, tokenId: bigint, toAccount: bigint) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [collection, tokenId, toAccount]),
  list: (collection: Hex, tokenId: bigint, price: bigint) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [collection, tokenId, price]),
  uint: (x: bigint) => encodeAbiParameters([{ type: "uint256" }], [x]),
  address: (a: Hex) => encodeAbiParameters([{ type: "address" }], [a]),
  rotate: (newPub: Hex, popSig: Hex) => encodeAbiParameters([{ type: "bytes" }, { type: "bytes" }], [newPub, popSig]),
  recovery: (newCosigner: Hex, newPub: Hex) =>
    encodeAbiParameters([{ type: "address" }, { type: "bytes" }], [newCosigner, newPub]),
};

export const MARKET_FEE_BPS = 100n;
export const PRIMARY_FEE_BPS = 250n;
export const ACCOUNT_CAP = 10n ** 18n * 50n;
export const TVL_CAP = 10n ** 18n * 1000n;

/** Deploys the stack. Launching is opened by default so tests can use any creator. */
export async function deploy(opts: { launchesOpen?: boolean } = {}) {
  const conn = await network.create();
  const { viem } = conn;
  const publicClient = await viem.getPublicClient();
  const wallets = await viem.getWalletClients();
  const deployer = wallets[0]!;
  const nonce = await publicClient.getTransactionCount({ address: deployer.account.address });
  const predicted = getContractAddress({ from: deployer.account.address, nonce: BigInt(nonce + 2) });
  const renderer = await viem.deployContract("QwaddleRenderer");
  const factory = await viem.deployContract("QwaddleFactory", [predicted, renderer.address]);
  const vault = await viem.deployContract("QwaddleVault", [
    factory.address,
    MARKET_FEE_BPS,
    PRIMARY_FEE_BPS,
    ACCOUNT_CAP,
    TVL_CAP,
    DAY,
    deployer.account.address,
    pubHex(key("treasury")),
    pubHex(key("treasury", KeyPurpose.Recovery)),
  ]);
  if (vault.address.toLowerCase() !== predicted.toLowerCase()) throw new Error("vault address mismatch");
  if (opts.launchesOpen ?? true) await factory.write.openLaunches();
  return { ...conn, viem, publicClient, wallets, factory, vault, renderer };
}
