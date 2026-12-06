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
 * secret. Every (purpose, chainId, keyEpoch) triple yields an independent
 * tree, so keys are never shared across chains, roles or rotations.
 */
export function deriveTreeSecrets(
  master: Uint8Array,
  purpose: KeyPurpose,
  chainId: bigint,
  keyEpoch: bigint,
): { seed: Uint8Array; I: Uint8Array } {
  if (master.length !== 32) throw new Error("master secret must be 32 bytes");
  const ctx = concat(new Uint8Array([purpose]), u256(chainId), u256(keyEpoch), master);
  const seed = sha256(concat(enc.encode("qwaddle/lms/seed/v1"), ctx));
  const I = sha256(concat(enc.encode("qwaddle/lms/id/v1"), ctx)).slice(0, 16);
  return { seed, I };
}

/** Build the in-memory LMS key for one tree (about 1M SHA-256 calls). */
export function buildTree(master: Uint8Array, purpose: KeyPurpose, chainId: bigint, keyEpoch: bigint): LmsPrivateKey {
  const { seed, I } = deriveTreeSecrets(master, purpose, chainId, keyEpoch);
  return new LmsPrivateKey(QWADDLE_LMS, QWADDLE_LMOTS, I, seed);
}

export const DOMAIN_TAG = keccak_256(enc.encode("QWADDLE_V1"));

export interface OpContext {
  chainId: bigint;
  vault: string;
  accountId: bigint;
  keyEpoch: bigint;
  leaf: number;
  opType: OpType;
  opData: Uint8Array;
}

/**
 * The 32-byte message that the LMS key signs. Mirrors
 * keccak256(abi.encode(DOMAIN_TAG, chainid, vault, accountId, keyEpoch, q, opType, keccak256(opData)))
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
