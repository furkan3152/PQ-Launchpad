/**
 * Leighton-Micali Signatures (LMS) and LM-OTS, as specified in RFC 8554
 * and approved by NIST SP 800-208.
 *
 * Only the SHA-256 / n = m = 32 parameter sets are implemented.
 * Qwaddle uses LMS_SHA256_M32_H10 with LMOTS_SHA256_N32_W4; the other
 * parameter sets exist so the implementation can be checked against the
 * official RFC 8554 test vectors.
 *
 * LMS is a stateful scheme: every leaf (q) MUST be used for at most one
 * signature. This module never tracks state; callers are responsible for
 * choosing a fresh leaf (Qwaddle enforces it on-chain with `nextLeaf`).
 */
import { sha256 } from "@noble/hashes/sha2.js";

export const N = 32;

export const D_PBLC = 0x8080;
export const D_MESG = 0x8181;
export const D_LEAF = 0x8282;
export const D_INTR = 0x8383;

export interface LmotsParams {
  readonly type: number;
  readonly w: number;
  readonly p: number;
  readonly ls: number;
}

export interface LmsParams {
  readonly type: number;
  readonly h: number;
}

export const LMOTS_SHA256_N32_W1: LmotsParams = { type: 1, w: 1, p: 265, ls: 7 };
export const LMOTS_SHA256_N32_W2: LmotsParams = { type: 2, w: 2, p: 133, ls: 6 };
export const LMOTS_SHA256_N32_W4: LmotsParams = { type: 3, w: 4, p: 67, ls: 4 };
export const LMOTS_SHA256_N32_W8: LmotsParams = { type: 4, w: 8, p: 34, ls: 0 };

export const LMS_SHA256_M32_H5: LmsParams = { type: 5, h: 5 };
export const LMS_SHA256_M32_H10: LmsParams = { type: 6, h: 10 };
export const LMS_SHA256_M32_H15: LmsParams = { type: 7, h: 15 };
export const LMS_SHA256_M32_H20: LmsParams = { type: 8, h: 20 };
export const LMS_SHA256_M32_H25: LmsParams = { type: 9, h: 25 };

const LMOTS_BY_TYPE = new Map<number, LmotsParams>(
  [LMOTS_SHA256_N32_W1, LMOTS_SHA256_N32_W2, LMOTS_SHA256_N32_W4, LMOTS_SHA256_N32_W8].map((p) => [p.type, p]),
);
const LMS_BY_TYPE = new Map<number, LmsParams>(
  [LMS_SHA256_M32_H5, LMS_SHA256_M32_H10, LMS_SHA256_M32_H15, LMS_SHA256_M32_H20, LMS_SHA256_M32_H25].map((p) => [
    p.type,
    p,
  ]),
);

export function lmotsParams(type: number): LmotsParams {
  const p = LMOTS_BY_TYPE.get(type);
  if (!p) throw new Error(`unsupported LM-OTS type ${type}`);
  return p;
}

export function lmsParams(type: number): LmsParams {
  const p = LMS_BY_TYPE.get(type);
  if (!p) throw new Error(`unsupported LMS type ${type}`);
  return p;
}

/** Length in bytes of an LM-OTS signature. */
export function lmotsSigLength(ots: LmotsParams): number {
  return 4 + N + ots.p * N;
}

/** Length in bytes of an LMS signature. */
export function lmsSigLength(lms: LmsParams, ots: LmotsParams): number {
  return 4 + lmotsSigLength(ots) + 4 + lms.h * N;
}

export const LMS_PUBLIC_KEY_LENGTH = 4 + 4 + 16 + N;

// ---------------------------------------------------------------------------
// Byte helpers
// ---------------------------------------------------------------------------

export function u32str(x: number): Uint8Array {
  if (!Number.isInteger(x) || x < 0 || x > 0xffffffff) throw new Error("u32 out of range");
  return new Uint8Array([(x >>> 24) & 0xff, (x >>> 16) & 0xff, (x >>> 8) & 0xff, x & 0xff]);
}

export function u16str(x: number): Uint8Array {
  if (!Number.isInteger(x) || x < 0 || x > 0xffff) throw new Error("u16 out of range");
  return new Uint8Array([(x >>> 8) & 0xff, x & 0xff]);
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function readU32(b: Uint8Array, off: number): number {
  return ((b[off]! << 24) | (b[off + 1]! << 16) | (b[off + 2]! << 8) | b[off + 3]!) >>> 0;
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

// ---------------------------------------------------------------------------
// LM-OTS primitives
// ---------------------------------------------------------------------------

/** coef(S, i, w) from RFC 8554 section 3.1.3. */
export function coef(S: Uint8Array, i: number, w: number): number {
  const byte = S[Math.floor((i * w) / 8)]!;
  const shift = 8 - (w * (i % (8 / w)) + w);
  return (byte >>> shift) & ((1 << w) - 1);
}

/** Cksm(S) from RFC 8554 section 4.4. */
export function checksum(S: Uint8Array, ots: LmotsParams): number {
  const max = (1 << ots.w) - 1;
  let sum = 0;
  const count = (N * 8) / ots.w;
  for (let i = 0; i < count; i++) sum += max - coef(S, i, ots.w);
  return (sum << ots.ls) & 0xffff;
}

/** Q || Cksm(Q), the string whose coefficients select chain positions. */
function digestWithChecksum(Q: Uint8Array, ots: LmotsParams): Uint8Array {
  return concat(Q, u16str(checksum(Q, ots)));
}

function messageHash(I: Uint8Array, q: number, C: Uint8Array, message: Uint8Array): Uint8Array {
  return sha256(concat(I, u32str(q), u16str(D_MESG), C, message));
}

function chainStep(I: Uint8Array, qBytes: Uint8Array, i: number, j: number, tmp: Uint8Array): Uint8Array {
  const buf = new Uint8Array(16 + 4 + 2 + 1 + N);
  buf.set(I, 0);
  buf.set(qBytes, 16);
  buf[20] = (i >>> 8) & 0xff;
  buf[21] = i & 0xff;
  buf[22] = j & 0xff;
  buf.set(tmp, 23);
  return sha256(buf);
}

/**
 * Algorithm 4b: compute the LM-OTS public key candidate Kc from a signature.
 * Returns null if the signature is malformed.
 */
export function lmotsCandidate(
  I: Uint8Array,
  q: number,
  ots: LmotsParams,
  otsSig: Uint8Array,
  message: Uint8Array,
): Uint8Array | null {
  if (otsSig.length !== lmotsSigLength(ots)) return null;
  if (readU32(otsSig, 0) !== ots.type) return null;
  const C = otsSig.subarray(4, 4 + N);
  const Q = messageHash(I, q, C, message);
  const S = digestWithChecksum(Q, ots);
  const qBytes = u32str(q);
  const max = (1 << ots.w) - 1;
  const z: Uint8Array[] = [];
  for (let i = 0; i < ots.p; i++) {
    const a = coef(S, i, ots.w);
    let tmp: Uint8Array = otsSig.subarray(4 + N + i * N, 4 + N + (i + 1) * N);
    for (let j = a; j < max; j++) tmp = chainStep(I, qBytes, i, j, tmp);
    z.push(tmp);
  }
  return sha256(concat(I, qBytes, u16str(D_PBLC), ...z));
}

// ---------------------------------------------------------------------------
// LMS verification (RFC 8554 section 5.4.2)
// ---------------------------------------------------------------------------

export interface ParsedLmsPublicKey {
  lms: LmsParams;
  ots: LmotsParams;
  I: Uint8Array;
  T1: Uint8Array;
}

export function parseLmsPublicKey(pub: Uint8Array): ParsedLmsPublicKey {
  if (pub.length !== LMS_PUBLIC_KEY_LENGTH) throw new Error("bad LMS public key length");
  const lms = lmsParams(readU32(pub, 0));
  const ots = lmotsParams(readU32(pub, 4));
  return { lms, ots, I: pub.slice(8, 24), T1: pub.slice(24, 24 + N) };
}

/** Verify an LMS signature. Never throws; returns false on any malformed input. */
export function lmsVerify(pub: Uint8Array, message: Uint8Array, sig: Uint8Array): boolean {
  let key: ParsedLmsPublicKey;
  try {
    key = parseLmsPublicKey(pub);
  } catch {
    return false;
  }
  const { lms, ots, I, T1 } = key;
  if (sig.length !== lmsSigLength(lms, ots)) return false;
  const q = readU32(sig, 0);
  if (q >= 2 ** lms.h) return false;
  const otsSig = sig.subarray(4, 4 + lmotsSigLength(ots));
  const typeOff = 4 + lmotsSigLength(ots);
  if (readU32(sig, typeOff) !== lms.type) return false;
  const Kc = lmotsCandidate(I, q, ots, otsSig, message);
  if (!Kc) return false;
  let node = 2 ** lms.h + q;
  let tmp = sha256(concat(I, u32str(node), u16str(D_LEAF), Kc));
  let pathOff = typeOff + 4;
  while (node > 1) {
    const sibling = sig.subarray(pathOff, pathOff + N);
    const parent = Math.floor(node / 2);
    tmp =
      node % 2 === 1
        ? sha256(concat(I, u32str(parent), u16str(D_INTR), sibling, tmp))
        : sha256(concat(I, u32str(parent), u16str(D_INTR), tmp, sibling));
    node = parent;
    pathOff += N;
  }
  return equalBytes(tmp, T1);
}

/**
 * Verify a two-or-more level HSS signature (RFC 8554 section 6.3).
 * Only used to check this implementation against the RFC test vectors.
 */
export function hssVerify(hssPub: Uint8Array, message: Uint8Array, hssSig: Uint8Array): boolean {
  try {
    const L = readU32(hssPub, 0);
    let pub: Uint8Array = hssPub.subarray(4);
    const nspk = readU32(hssSig, 0);
    if (nspk + 1 !== L) return false;
    let off = 4;
    for (let level = 0; level < nspk; level++) {
      const key = parseLmsPublicKey(pub);
      const sigLen = lmsSigLength(key.lms, key.ots);
      const sig = hssSig.subarray(off, off + sigLen);
      off += sigLen;
      const childPub = hssSig.subarray(off, off + LMS_PUBLIC_KEY_LENGTH);
      off += LMS_PUBLIC_KEY_LENGTH;
      if (!lmsVerify(pub, childPub, sig)) return false;
      pub = childPub;
    }
    const last = parseLmsPublicKey(pub);
    const lastSig = hssSig.subarray(off);
    if (lastSig.length !== lmsSigLength(last.lms, last.ots)) return false;
    return lmsVerify(pub, message, lastSig);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Key generation and signing (RFC 8554 sections 4.2, 5.2, Appendix A)
// ---------------------------------------------------------------------------

/** Appendix A: x_q[i] = H(I || u32str(q) || u16str(i) || u8str(0xff) || SEED). */
function otsSecret(I: Uint8Array, seed: Uint8Array, qBytes: Uint8Array, i: number): Uint8Array {
  return sha256(concat(I, qBytes, u16str(i), new Uint8Array([0xff]), seed));
}

/**
 * Deterministic per-leaf randomizer C. The u16 value 0xfffd can never collide
 * with a chain index (i < 265), so C is domain-separated from every x_q[i].
 */
function otsRandomizer(I: Uint8Array, seed: Uint8Array, qBytes: Uint8Array): Uint8Array {
  return sha256(concat(I, qBytes, u16str(0xfffd), new Uint8Array([0xff]), seed));
}

function lmotsPublicKey(I: Uint8Array, seed: Uint8Array, q: number, ots: LmotsParams): Uint8Array {
  const qBytes = u32str(q);
  const max = (1 << ots.w) - 1;
  const ends: Uint8Array[] = [];
  for (let i = 0; i < ots.p; i++) {
    let tmp = otsSecret(I, seed, qBytes, i);
    for (let j = 0; j < max; j++) tmp = chainStep(I, qBytes, i, j, tmp);
    ends.push(tmp);
  }
  return sha256(concat(I, qBytes, u16str(D_PBLC), ...ends));
}

function lmotsSign(
  I: Uint8Array,
  seed: Uint8Array,
  q: number,
  ots: LmotsParams,
  message: Uint8Array,
  C: Uint8Array,
): Uint8Array {
  const qBytes = u32str(q);
  const Q = messageHash(I, q, C, message);
  const S = digestWithChecksum(Q, ots);
  const y: Uint8Array[] = [];
  for (let i = 0; i < ots.p; i++) {
    const a = coef(S, i, ots.w);
    let tmp = otsSecret(I, seed, qBytes, i);
    for (let j = 0; j < a; j++) tmp = chainStep(I, qBytes, i, j, tmp);
    y.push(tmp);
  }
  return concat(u32str(ots.type), C, ...y);
}

/**
 * An LMS private key, held entirely in memory. Building the Merkle tree for
 * H10/W4 takes ~1M SHA-256 calls, so construct it once and reuse it.
 */
export class LmsPrivateKey {
  readonly lms: LmsParams;
  readonly ots: LmotsParams;
  readonly I: Uint8Array;
  private readonly seed: Uint8Array;
  /** tree[r] for r in [1, 2^(h+1)), heap-ordered as in RFC 8554 section 5.3. */
  private readonly tree: Uint8Array[];

  constructor(lms: LmsParams, ots: LmotsParams, I: Uint8Array, seed: Uint8Array) {
    if (I.length !== 16) throw new Error("I must be 16 bytes");
    if (seed.length !== N) throw new Error("SEED must be 32 bytes");
    this.lms = lms;
    this.ots = ots;
    this.I = Uint8Array.from(I);
    this.seed = Uint8Array.from(seed);
    const leaves = 2 ** lms.h;
    this.tree = new Array<Uint8Array>(2 * leaves);
    for (let q = 0; q < leaves; q++) {
      const K = lmotsPublicKey(this.I, this.seed, q, ots);
      const r = leaves + q;
      this.tree[r] = sha256(concat(this.I, u32str(r), u16str(D_LEAF), K));
    }
    for (let r = leaves - 1; r >= 1; r--) {
      this.tree[r] = sha256(concat(this.I, u32str(r), u16str(D_INTR), this.tree[2 * r]!, this.tree[2 * r + 1]!));
    }
  }

  get leafCount(): number {
    return 2 ** this.lms.h;
  }

  publicKey(): Uint8Array {
    return concat(u32str(this.lms.type), u32str(this.ots.type), this.I, this.tree[1]!);
  }

  /** Authentication path for leaf q. */
  path(q: number): Uint8Array[] {
    const out: Uint8Array[] = [];
    let node = this.leafCount + q;
    while (node > 1) {
      out.push(this.tree[node ^ 1]!);
      node = Math.floor(node / 2);
    }
    return out;
  }

  /**
   * Sign `message` with leaf `q`. The caller MUST guarantee that leaf q has
   * never been used before for a different message.
   */
  sign(q: number, message: Uint8Array, C?: Uint8Array): Uint8Array {
    if (!Number.isInteger(q) || q < 0 || q >= this.leafCount) throw new Error("leaf index out of range");
    const qBytes = u32str(q);
    const rand = C ?? otsRandomizer(this.I, this.seed, qBytes);
    if (rand.length !== N) throw new Error("C must be 32 bytes");
    const otsSig = lmotsSign(this.I, this.seed, q, this.ots, message, rand);
    return concat(qBytes, otsSig, u32str(this.lms.type), ...this.path(q));
  }
}
