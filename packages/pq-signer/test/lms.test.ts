import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sha256 } from "@noble/hashes/sha2.js";

import {
  LMOTS_SHA256_N32_W4,
  LMOTS_SHA256_N32_W8,
  LMS_PUBLIC_KEY_LENGTH,
  LMS_SHA256_M32_H10,
  LMS_SHA256_M32_H5,
  LmsPrivateKey,
  hssVerify,
  lmsSigLength,
  lmsVerify,
} from "../src/index.js";
import { testCase, testCase2Private } from "./rfc8554.js";

const tc1 = testCase(1);
const tc2 = testCase(2);

/** Split an HSS (L=2) signature into its parts. */
function splitHss(sig: Uint8Array, top: number, bottom: number) {
  const sig0 = sig.subarray(4, 4 + top);
  const pub1 = sig.subarray(4 + top, 4 + top + LMS_PUBLIC_KEY_LENGTH);
  const sig1 = sig.subarray(4 + top + LMS_PUBLIC_KEY_LENGTH);
  assert.equal(sig1.length, bottom);
  return { sig0, pub1, sig1 };
}

describe("RFC 8554 Appendix F", () => {
  it("parses vectors with the expected sizes", () => {
    assert.equal(tc1.publicKey.length, 4 + LMS_PUBLIC_KEY_LENGTH);
    assert.equal(tc2.publicKey.length, 4 + LMS_PUBLIC_KEY_LENGTH);
    assert.equal(
      tc1.signature.length,
      4 + 2 * lmsSigLength(LMS_SHA256_M32_H5, LMOTS_SHA256_N32_W8) + LMS_PUBLIC_KEY_LENGTH,
    );
    assert.equal(
      tc2.signature.length,
      4 +
        lmsSigLength(LMS_SHA256_M32_H10, LMOTS_SHA256_N32_W4) +
        LMS_PUBLIC_KEY_LENGTH +
        lmsSigLength(LMS_SHA256_M32_H5, LMOTS_SHA256_N32_W8),
    );
  });

  it("verifies Test Case 1 (H5/W8, two levels)", () => {
    assert.equal(hssVerify(tc1.publicKey, tc1.message, tc1.signature), true);
  });

  it("verifies Test Case 2 (top level H10/W4 = Qwaddle parameters)", () => {
    assert.equal(hssVerify(tc2.publicKey, tc2.message, tc2.signature), true);
  });

  it("rejects Test Case 2 with the message altered", () => {
    const msg = Uint8Array.from(tc2.message);
    msg[0] ^= 1;
    assert.equal(hssVerify(tc2.publicKey, msg, tc2.signature), false);
  });

  it("regenerates the Test Case 2 public key and signatures from the private seeds", () => {
    const [top, second] = testCase2Private();
    const topKey = new LmsPrivateKey(LMS_SHA256_M32_H10, LMOTS_SHA256_N32_W4, top!.I, top!.seed);
    assert.deepEqual(topKey.publicKey(), tc2.publicKey.subarray(4));

    const parts = splitHss(
      tc2.signature,
      lmsSigLength(LMS_SHA256_M32_H10, LMOTS_SHA256_N32_W4),
      lmsSigLength(LMS_SHA256_M32_H5, LMOTS_SHA256_N32_W8),
    );
    const bottomKey = new LmsPrivateKey(LMS_SHA256_M32_H5, LMOTS_SHA256_N32_W8, second!.I, second!.seed);
    assert.deepEqual(bottomKey.publicKey(), parts.pub1);

    // The RFC randomizers C are arbitrary, so reuse them to reproduce y[] and the paths exactly.
    const q0 = new DataView(parts.sig0.buffer, parts.sig0.byteOffset).getUint32(0);
    const C0 = parts.sig0.subarray(8, 40);
    assert.deepEqual(topKey.sign(q0, parts.pub1, C0), Uint8Array.from(parts.sig0));

    const q1 = new DataView(parts.sig1.buffer, parts.sig1.byteOffset).getUint32(0);
    const C1 = parts.sig1.subarray(8, 40);
    assert.deepEqual(bottomKey.sign(q1, tc2.message, C1), Uint8Array.from(parts.sig1));
  });

  it("rejects every single-byte corruption of the H10/W4 signature", () => {
    const parts = splitHss(
      tc2.signature,
      lmsSigLength(LMS_SHA256_M32_H10, LMOTS_SHA256_N32_W4),
      lmsSigLength(LMS_SHA256_M32_H5, LMOTS_SHA256_N32_W8),
    );
    const pub = tc2.publicKey.subarray(4);
    assert.equal(lmsVerify(pub, parts.pub1, parts.sig0), true);
    const sig = Uint8Array.from(parts.sig0);
    for (let i = 0; i < sig.length; i++) {
      sig[i] ^= 0x01;
      assert.equal(lmsVerify(pub, parts.pub1, sig), false, `byte ${i} corruption accepted`);
      sig[i] ^= 0x01;
    }
  });

  it("rejects truncated, extended and wrong-type inputs", () => {
    const parts = splitHss(
      tc2.signature,
      lmsSigLength(LMS_SHA256_M32_H10, LMOTS_SHA256_N32_W4),
      lmsSigLength(LMS_SHA256_M32_H5, LMOTS_SHA256_N32_W8),
    );
    const pub = tc2.publicKey.subarray(4);
    assert.equal(lmsVerify(pub, parts.pub1, parts.sig0.subarray(0, parts.sig0.length - 1)), false);
    const longer = new Uint8Array(parts.sig0.length + 1);
    longer.set(parts.sig0);
    assert.equal(lmsVerify(pub, parts.pub1, longer), false);
    const badPub = Uint8Array.from(pub);
    badPub[3] = 0x63; // unknown LMS type
    assert.equal(lmsVerify(badPub, parts.pub1, parts.sig0), false);
    assert.equal(lmsVerify(pub.subarray(1), parts.pub1, parts.sig0), false);
  });
});

describe("LMS sign/verify round trip", () => {
  const key = new LmsPrivateKey(
    LMS_SHA256_M32_H5,
    LMOTS_SHA256_N32_W4,
    sha256(new TextEncoder().encode("I")).slice(0, 16),
    sha256(new TextEncoder().encode("seed")),
  );
  const pub = key.publicKey();

  it("signs and verifies with every leaf", () => {
    for (let q = 0; q < key.leafCount; q++) {
      const msg = sha256(new Uint8Array([q]));
      const sig = key.sign(q, msg);
      assert.equal(lmsVerify(pub, msg, sig), true);
      const other = Uint8Array.from(msg);
      other[31] ^= 0x80;
      assert.equal(lmsVerify(pub, other, sig), false);
    }
  });

  it("rejects a signature presented with a different leaf index", () => {
    const msg = sha256(new Uint8Array([7]));
    const sig = key.sign(3, msg);
    sig[3] = 4; // claim leaf 4
    assert.equal(lmsVerify(pub, msg, sig), false);
  });

  it("rejects out-of-range leaves when signing", () => {
    assert.throws(() => key.sign(key.leafCount, new Uint8Array(32)));
    assert.throws(() => key.sign(-1, new Uint8Array(32)));
  });
});
