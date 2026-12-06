import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { toHex, keccak256 } from "viem";

import {
  KeyPurpose,
  LMOTS_SHA256_N32_W4,
  LMOTS_SHA256_N32_W8,
  LMS_PUBLIC_KEY_LENGTH,
  LMS_SHA256_M32_H10,
  LMS_SHA256_M32_H5,
  buildTree,
  lmsSigLength,
} from "@qwaddle/pq-signer";
import { testCase } from "../../packages/pq-signer/test/rfc8554.js";

function splitHss(sig: Uint8Array, top: number) {
  return {
    sig0: sig.subarray(4, 4 + top),
    pub1: sig.subarray(4 + top, 4 + top + LMS_PUBLIC_KEY_LENGTH),
    sig1: sig.subarray(4 + top + LMS_PUBLIC_KEY_LENGTH),
  };
}

describe("LMSVerifier (Solidity)", async () => {
  const { viem } = await network.create();
  const lms = await viem.deployContract("LMSHarness");
  const publicClient = await viem.getPublicClient();

  it("verifies RFC 8554 Test Case 1 (both H5/W8 levels)", async () => {
    const tc = testCase(1);
    const { sig0, pub1, sig1 } = splitHss(tc.signature, lmsSigLength(LMS_SHA256_M32_H5, LMOTS_SHA256_N32_W8));
    assert.equal(await lms.read.verify([toHex(tc.publicKey.subarray(4)), toHex(pub1), toHex(sig0)]), true);
    assert.equal(await lms.read.verify([toHex(pub1), toHex(tc.message), toHex(sig1)]), true);
  });

  it("verifies RFC 8554 Test Case 2 (top level is H10/W4)", async () => {
    const tc = testCase(2);
    const { sig0, pub1, sig1 } = splitHss(tc.signature, lmsSigLength(LMS_SHA256_M32_H10, LMOTS_SHA256_N32_W4));
    assert.equal(await lms.read.verify([toHex(tc.publicKey.subarray(4)), toHex(pub1), toHex(sig0)]), true);
    assert.equal(await lms.read.verify([toHex(pub1), toHex(tc.message), toHex(sig1)]), true);
    const msg = Uint8Array.from(tc.message);
    msg[10] ^= 4;
    assert.equal(await lms.read.verify([toHex(pub1), toHex(msg), toHex(sig1)]), false);
  });

  it("rejects corrupted RFC Test Case 2 signatures (headers, C, y, path)", async () => {
    const tc = testCase(2);
    const { sig0, pub1 } = splitHss(tc.signature, lmsSigLength(LMS_SHA256_M32_H10, LMOTS_SHA256_N32_W4));
    const pub = toHex(tc.publicKey.subarray(4));
    const positions = new Set<number>();
    for (let i = 0; i < 48; i++) positions.add(i); // q, type, C, start of y
    for (let i = 0; i < 160; i++) positions.add(Math.floor(Math.random() * sig0.length));
    for (let i = sig0.length - 330; i < sig0.length - 316; i++) positions.add(i); // LMS type, path start
    positions.add(sig0.length - 1);
    for (const pos of positions) {
      const bad = Uint8Array.from(sig0);
      bad[pos] ^= 0x10;
      assert.equal(await lms.read.verify([pub, toHex(pub1), toHex(bad)]), false, `byte ${pos}`);
    }
  });

  it("matches the TypeScript signer on H10/W4 signatures (differential)", async () => {
    const master = new Uint8Array(32).fill(7);
    const key = buildTree(master, KeyPurpose.Main, 31337n, "0x00000000000000000000000000000000000071e5", 0n);
    const pub = toHex(key.publicKey());
    for (const leaf of [0, 1, 2, 100, 511, 512, 777, 1022, 1023]) {
      const msg = keccak256(toHex(`message-${leaf}-${Math.random()}`));
      const sig = key.sign(leaf, Buffer.from(msg.slice(2), "hex"));
      assert.equal(await lms.read.verifyQwaddle([pub, msg, toHex(sig)]), true, `leaf ${leaf}`);
      const other = keccak256(msg);
      assert.equal(await lms.read.verifyQwaddle([pub, other, toHex(sig)]), false);
    }
  });

  it("verifyQwaddle refuses other parameter sets and malformed lengths", async () => {
    const tc = testCase(1); // H5/W8: valid LMS, but not the Qwaddle parameter set
    const { sig0, pub1 } = splitHss(tc.signature, lmsSigLength(LMS_SHA256_M32_H5, LMOTS_SHA256_N32_W8));
    const pubH5 = toHex(tc.publicKey.subarray(4));
    assert.equal(await lms.read.verify([pubH5, toHex(pub1), toHex(sig0)]), true);
    assert.equal(await lms.read.verifyQwaddle([pubH5, keccak256("0x"), toHex(sig0)]), false);

    const key = buildTree(new Uint8Array(32).fill(9), KeyPurpose.Main, 31337n, "0x00000000000000000000000000000000000071e5", 0n);
    const msg = keccak256("0x01");
    const sig = key.sign(3, Buffer.from(msg.slice(2), "hex"));
    const pub = key.publicKey();
    assert.equal(await lms.read.verifyQwaddle([toHex(pub), msg, toHex(sig)]), true);
    assert.equal(await lms.read.verifyQwaddle([toHex(pub), msg, toHex(sig.subarray(0, 2507))]), false);
    assert.equal(await lms.read.verifyQwaddle([toHex(pub), msg, toHex(new Uint8Array([...sig, 0]))]), false);
    assert.equal(await lms.read.verifyQwaddle([toHex(pub.subarray(0, 55)), msg, toHex(sig)]), false);
    assert.equal(await lms.read.verifyQwaddle([toHex(pub), msg, "0x"]), false);
    // q >= 1024 must be refused, not wrap around.
    const highQ = Uint8Array.from(sig);
    highQ[2] = 0x04; // q = 1024 + 3
    assert.equal(await lms.read.verifyQwaddle([toHex(pub), msg, toHex(highQ)]), false);
  });

  it("costs a bounded amount of gas", async () => {
    const key = buildTree(new Uint8Array(32).fill(11), KeyPurpose.Main, 31337n, "0x00000000000000000000000000000000000071e5", 0n);
    const msg = keccak256("0x02");
    const sig = key.sign(5, Buffer.from(msg.slice(2), "hex"));
    const gas = await publicClient.estimateContractGas({
      address: lms.address,
      abi: lms.abi,
      functionName: "verifyQwaddle",
      args: [toHex(key.publicKey()), msg, toHex(sig)],
    });
    console.log(`      verifyQwaddle gas (incl. calldata): ${gas}`);
    assert.ok(gas < 1_500_000n);
  });
});
