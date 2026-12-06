import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  KeyPurpose,
  OpType,
  QWADDLE_LEAVES,
  QWADDLE_SIG_LENGTH,
  buildTree,
  deriveTreeSecrets,
  keyHash,
  keyPopDigest,
  openPopDigest,
  opDigest,
  signOp,
  verifyOp,
  type OpContext,
} from "../src/index.js";

const master = new Uint8Array(32).map((_, i) => (i * 37 + 11) & 0xff);
const VAULT = "0x00000000000000000000000000000000000000aa";

describe("Qwaddle key derivation", () => {
  it("derives independent trees per purpose, chain, vault and epoch", () => {
    const a = deriveTreeSecrets(master, KeyPurpose.Main, 46630n, VAULT, 0n);
    const b = deriveTreeSecrets(master, KeyPurpose.Recovery, 46630n, VAULT, 0n);
    const c = deriveTreeSecrets(master, KeyPurpose.Main, 4663n, VAULT, 0n);
    const d = deriveTreeSecrets(master, KeyPurpose.Main, 46630n, VAULT, 1n);
    const e = deriveTreeSecrets(master, KeyPurpose.Main, 46630n, "0x00000000000000000000000000000000000000ab", 0n);
    const seeds = [a, b, c, d, e].map((x) => Buffer.from(x.seed).toString("hex"));
    const ids = [a, b, c, d, e].map((x) => Buffer.from(x.I).toString("hex"));
    assert.equal(new Set(seeds).size, 5);
    assert.equal(new Set(ids).size, 5);
    assert.equal(a.I.length, 16);
  });

  it("rejects a master secret of the wrong length", () => {
    assert.throws(() => deriveTreeSecrets(new Uint8Array(31), KeyPurpose.Main, 1n, VAULT, 0n));
  });

  it("rejects an all-zero master secret", () => {
    assert.throws(() => deriveTreeSecrets(new Uint8Array(32), KeyPurpose.Main, 1n, VAULT, 0n), /all zero/);
  });
});

describe("Qwaddle operation signatures (H10/W4)", () => {
  const key = buildTree(master, KeyPurpose.Main, 31337n, VAULT, 0n);
  const pub = key.publicKey();
  const base: OpContext = {
    chainId: 31337n,
    vault: VAULT,
    accountId: 1n,
    keyEpoch: 0n,
    leaf: 0,
    opType: OpType.WithdrawEth,
    deadline: 1_900_000_000n,
    opData: new Uint8Array([1, 2, 3]),
  };

  it("has 1024 leaves and 2508-byte signatures", () => {
    assert.equal(key.leafCount, QWADDLE_LEAVES);
    assert.equal(signOp(key, base).length, QWADDLE_SIG_LENGTH);
    assert.equal(QWADDLE_SIG_LENGTH, 2508);
  });

  it("verifies at the first, a middle and the last leaf", () => {
    for (const leaf of [0, 1, 511, 1023]) {
      const ctx = { ...base, leaf };
      assert.equal(verifyOp(pub, ctx, signOp(key, ctx)), true);
    }
  });

  it("binds every context field", () => {
    const ctx = { ...base, leaf: 5 };
    const sig = signOp(key, ctx);
    const variants: OpContext[] = [
      { ...ctx, chainId: 1n },
      { ...ctx, vault: "0x00000000000000000000000000000000000000ab" },
      { ...ctx, accountId: 2n },
      { ...ctx, keyEpoch: 1n },
      { ...ctx, leaf: 6 },
      { ...ctx, opType: OpType.UnvaultNft },
      { ...ctx, deadline: ctx.deadline + 1n },
      { ...ctx, opData: new Uint8Array([1, 2, 4]) },
    ];
    for (const v of variants) {
      assert.notDeepEqual(opDigest(v), opDigest(ctx));
      assert.equal(verifyOp(pub, v, sig), false);
    }
  });

  it("is deterministic for the same leaf and message", () => {
    const ctx = { ...base, leaf: 9 };
    assert.deepEqual(signOp(key, ctx), signOp(key, ctx));
  });
});

describe("Qwaddle proofs of possession", () => {
  const main = buildTree(master, KeyPurpose.Main, 31337n, VAULT, 0n).publicKey();
  const rec = buildTree(master, KeyPurpose.Recovery, 31337n, VAULT, 0n).publicKey();
  const cosigner = "0x00000000000000000000000000000000000000c0";

  it("binds the open proof to both keys and the cosigner", () => {
    const base = { chainId: 31337n, vault: VAULT, mainPub: main, recoveryPub: rec, cosigner };
    const d = Buffer.from(openPopDigest(base)).toString("hex");
    const other = new Uint8Array(rec);
    other[30] ^= 1;
    for (const v of [
      { ...base, recoveryPub: other },
      { ...base, mainPub: other },
      { ...base, cosigner: "0x00000000000000000000000000000000000000c1" },
      { ...base, vault: "0x00000000000000000000000000000000000000ab" },
    ]) {
      assert.notEqual(Buffer.from(openPopDigest(v)).toString("hex"), d);
    }
  });

  it("separates key proofs by account and purpose", () => {
    const base = { chainId: 31337n, vault: VAULT, accountId: 7n, opType: OpType.RotateKey, pub: main };
    const all = [
      keyPopDigest(base),
      keyPopDigest({ ...base, accountId: 8n }),
      keyPopDigest({ ...base, opType: OpType.StartRecovery }),
      keyPopDigest({ ...base, opType: OpType.RotateRecovery }),
      openPopDigest({ chainId: 31337n, vault: VAULT, mainPub: main, recoveryPub: rec, cosigner }),
    ].map((x) => Buffer.from(x).toString("hex"));
    assert.equal(new Set(all).size, all.length);
  });

  it("hashes a key by its I and T", () => {
    assert.equal(keyHash(main).length, 32);
    assert.notDeepEqual(keyHash(main), keyHash(rec));
  });
});
