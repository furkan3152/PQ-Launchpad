/**
 * Qwaddle-specific key derivation and message binding on top of LMS.
 *
 * Parameter set: LMS_SHA256_M32_H10 + LMOTS_SHA256_N32_W4
 * (1024 one-time leaves per tree, 2508-byte signatures).
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import {
  LMOTS_SHA256_N32_W4,
  LMS_SHA256_M32_H10,
  LmsPrivateKey,
  concat,
  lmsSigLength,
  lmsVerify,
} from "./lms.js";

export const QWADDLE_LMS = LMS_SHA256_M32_H10;
export const QWADDLE_LMOTS = LMOTS_SHA256_N32_W4;
export const QWADDLE_SIG_LENGTH = lmsSigLength(QWADDLE_LMS, QWADDLE_LMOTS); // 2508
export const QWADDLE_LEAVES = 2 ** QWADDLE_LMS.h; // 1024

/** Which tree a key belongs to. */
export enum KeyPurpose {
  Main = 1,
  Recovery = 2,
}

/** Operation codes; must match QwaddleVault.sol. */
export enum OpType {
  Open = 1,
  WithdrawEth = 2,
  UnvaultNft = 3,
  TransferNft = 4,
  List = 5,
  Cancel = 6,
  RotateKey = 7,
  SetCosigner = 8,
  CancelRecovery = 9,
  StartRecovery = 10,
  RotateRecovery = 11,
  BurnNft = 12,
  ArmLaunch = 13,
}

const enc = new TextEncoder();

function u256(x: bigint): Uint8Array {
  if (x < 0n || x >= 1n << 256n) throw new Error("uint256 out of range");
  const out = new Uint8Array(32);
  let v = x;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function addressWord(addr: string): Uint8Array {
  const hex = addr.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{40}$/.test(hex)) throw new Error("bad address");
  const out = new Uint8Array(32);
  for (let i = 0; i < 20; i++) out[12 + i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/**
 * Derive the LMS SEED and identifier I for one tree from a 32-byte master
 * secret. Every (purpose, chainId, vault, keyEpoch) tuple yields an independent
 * tree, so keys are never shared across chains, vault deployments, roles or
 * rotations. Binding the vault address matters for keys that are handed to more
 * than one deployment (the treasury): each vault starts its leaf counter at zero,
 * so a shared tree could sign two messages with one leaf.
 */
export function deriveTreeSecrets(
  master: Uint8Array,
  purpose: KeyPurpose,
  chainId: bigint,
  vault: string,
  keyEpoch: bigint,
): { seed: Uint8Array; I: Uint8Array } {
  if (master.length !== 32) throw new Error("master secret must be 32 bytes");
  if (master.every((b) => b === 0)) throw new Error("master secret is all zero");
  const ctx = concat(new Uint8Array([purpose]), u256(chainId), addressWord(vault), u256(keyEpoch), master);
  const seed = sha256(concat(enc.encode("qwaddle/lms/seed/v2"), ctx));
  const I = sha256(concat(enc.encode("qwaddle/lms/id/v2"), ctx)).slice(0, 16);
  return { seed, I };
}

/** Build the in-memory LMS key for one tree (about 1M SHA-256 calls). */
export function buildTree(
  master: Uint8Array,
  purpose: KeyPurpose,
  chainId: bigint,
  vault: string,
  keyEpoch: bigint,
): LmsPrivateKey {
  const { seed, I } = deriveTreeSecrets(master, purpose, chainId, vault, keyEpoch);
  return new LmsPrivateKey(QWADDLE_LMS, QWADDLE_LMOTS, I, seed);
}

export const DOMAIN_TAG = keccak_256(enc.encode("QWADDLE_V2"));

export interface OpContext {
  chainId: bigint;
  vault: string;
  accountId: bigint;
  keyEpoch: bigint;
  leaf: number;
  opType: OpType;
  /** Unix time after which the vault rejects the signature (0 for proofs of possession). */
  deadline: bigint;
  opData: Uint8Array;
}

/**
 * The 32-byte message that the LMS key signs. Mirrors
 * keccak256(abi.encode(DOMAIN_TAG, chainid, vault, accountId, keyEpoch, q, opType, deadline, keccak256(opData)))
 * in QwaddleVault.sol.
 */
export function opDigest(ctx: OpContext): Uint8Array {
  return keccak_256(
    concat(
      DOMAIN_TAG,
      u256(ctx.chainId),
      addressWord(ctx.vault),
      u256(ctx.accountId),
      u256(ctx.keyEpoch),
      u256(BigInt(ctx.leaf)),
      u256(BigInt(ctx.opType)),
      u256(ctx.deadline),
      keccak_256(ctx.opData),
    ),
  );
}

/** Sign an operation with leaf `ctx.leaf` of `key`. */
export function signOp(key: LmsPrivateKey, ctx: OpContext): Uint8Array {
  return key.sign(ctx.leaf, opDigest(ctx));
}

export function verifyOp(pub: Uint8Array, ctx: OpContext, sig: Uint8Array): boolean {
  return lmsVerify(pub, opDigest(ctx), sig);
}

function addressBytes(addr: string): Uint8Array {
  return addressWord(addr).subarray(12);
}

/**
 * Message both new keys sign with leaf 0 when an account is opened. It names the main
 * key, the recovery key and the cosigner together, so neither key can be registered
 * next to a key or wallet its owner did not choose. Mirrors QwaddleVault.openPopDigest.
 */
export function openPopDigest(p: {
  chainId: bigint;
  vault: string;
  mainPub: Uint8Array;
  recoveryPub: Uint8Array;
  cosigner: string;
}): Uint8Array {
  return opDigest({
    chainId: p.chainId,
    vault: p.vault,
    accountId: 0n,
    keyEpoch: 0n,
    leaf: 0,
    opType: OpType.Open,
    deadline: 0n,
    opData: concat(p.mainPub, p.recoveryPub, addressBytes(p.cosigner)),
  });
}

/**
 * Message a key added to an existing account signs with leaf 0: the new main key of a
 * rotation (OpType.RotateKey) or of a recovery (OpType.StartRecovery), or a new
 * recovery key (OpType.RotateRecovery). It names the account and the purpose but not
 * the cosigner or the epoch, so a retry produces the very same message and leaf 0 never
 * signs two different ones. Mirrors QwaddleVault.keyPopDigest.
 */
export function keyPopDigest(p: { chainId: bigint; vault: string; accountId: bigint; opType: OpType; pub: Uint8Array }): Uint8Array {
  return opDigest({
    chainId: p.chainId,
    vault: p.vault,
    accountId: p.accountId,
    keyEpoch: 0n,
    leaf: 0,
    opType: p.opType,
    deadline: 0n,
    opData: p.pub,
  });
}

/** keccak256(I || T): the identifier under which the vault registers a public key. */
export function keyHash(pub: Uint8Array): Uint8Array {
  if (pub.length !== 56) throw new Error("public key must be 56 bytes");
  return keccak_256(pub.subarray(8, 56));
}

// ------------------------------------------------------------ treasury hand-off
//
// The treasury account (id 1) is created by the vault constructor with the deployer as
// cosigner, because only the cosigner of account 1 can create the Genesis collection.
// To hand the account to the owner's wallet without the deployer ever holding the
// treasury key, the owner signs ONE operation in their browser when the keys are made:
// SetCosigner(ownerWallet) for account 1, key epoch 0, leaf 0, with a deadline. The
// deployer submits it after Genesis is sealed; the owner then calls acceptCosigner(1).
// The signature is public: it only lets the current cosigner propose that exact wallet,
// once, before the deadline.

/** The treasury is always account 1 (created in the vault constructor). */
export const TREASURY_ACCOUNT_ID = 1n;

export interface TreasuryHandoff {
  chainId: bigint;
  vault: string;
  /** Wallet proposed as the new cosigner of account 1. */
  cosigner: string;
  /** Unix time after which the vault rejects the signature. */
  deadline: bigint;
}

/** opData of SetCosigner: abi.encode(address). */
export function setCosignerOpData(cosigner: string): Uint8Array {
  return addressWord(cosigner);
}

/** The exact operation the hand-off signs: account 1, epoch 0, leaf 0, SetCosigner. */
export function treasuryHandoffContext(h: TreasuryHandoff): OpContext {
  return {
    chainId: h.chainId,
    vault: h.vault,
    accountId: TREASURY_ACCOUNT_ID,
    keyEpoch: 0n,
    leaf: 0,
    opType: OpType.SetCosigner,
    deadline: h.deadline,
    opData: setCosignerOpData(h.cosigner),
  };
}

/** QwaddleVault.opDigest(1, 0, 0, OP_SET_COSIGNER, deadline, abi.encode(cosigner)). */
export function treasuryHandoffDigest(h: TreasuryHandoff): Uint8Array {
  return opDigest(treasuryHandoffContext(h));
}

/** One-time leaf index q carried in the first 4 bytes of an LMS signature. */
export function sigLeaf(sig: Uint8Array): number {
  if (sig.length < 4) throw new Error("signature too short");
  return ((sig[0]! << 24) | (sig[1]! << 16) | (sig[2]! << 8) | sig[3]!) >>> 0;
}

/** True when `sig` is a leaf-0 signature of the hand-off by `mainPub`. */
export function verifyTreasuryHandoff(mainPub: Uint8Array, h: TreasuryHandoff, sig: Uint8Array): boolean {
  if (sig.length !== QWADDLE_SIG_LENGTH || sigLeaf(sig) !== 0) return false;
  return verifyOp(mainPub, treasuryHandoffContext(h), sig);
}
