import { test } from "node:test";
import assert from "node:assert/strict";
import { cacheKey, ttlFor, ALLOWED_METHODS, blockRef } from "../src/rpc.js";

const HOUR = 3600_000;

test("cache key ignores key order, hex case and an omitted latest tag", () => {
  const a = cacheKey("eth_call", [{ to: "0xABCdef", data: "0xDEADbeef" }]);
  const b = cacheKey("eth_call", [{ data: "0xdeadbeef", to: "0xabcdef" }, "latest"]);
  assert.equal(a, b);
  assert.notEqual(a, cacheKey("eth_call", [{ to: "0xabcdef", data: "0xdeadbeef" }, "pending"]));
  assert.notEqual(a, cacheKey("eth_getBalance", [{ to: "0xabcdef", data: "0xdeadbeef" }, "latest"]));
});

test("cache key canonicalises block numbers", () => {
  assert.equal(cacheKey("eth_getBalance", ["0xAA", "0x00ff"]), cacheKey("eth_getBalance", ["0xaa", "0xFF"]));
  assert.equal(
    cacheKey("eth_getLogs", [{ address: "0xAb", fromBlock: "0x010", toBlock: "0x20" }]),
    cacheKey("eth_getLogs", [{ toBlock: "0x20", address: "0xab", fromBlock: "0x10" }]),
  );
  assert.equal(cacheKey("eth_getBlockByNumber", ["0x0a", false]), cacheKey("eth_getBlockByNumber", ["0xa", false]));
});

test("cache key keeps non-hex strings as they are", () => {
  assert.notEqual(cacheKey("eth_getLogs", [{ address: "0xab", topics: ["0xAA"] }]), cacheKey("eth_getLogs", [{ address: "0xab", topics: [null] }]));
});

test("allowlist is read-only", () => {
  for (const m of ["eth_sendRawTransaction", "eth_sendTransaction", "eth_sign", "eth_signTypedData_v4", "personal_sign", "debug_traceTransaction", "admin_peers", "eth_newFilter", "eth_subscribe"])
    assert.equal(ALLOWED_METHODS.has(m), false, m);
  for (const m of ["eth_call", "eth_getLogs", "eth_blockNumber", "eth_estimateGas", "eth_getTransactionReceipt"]) assert.ok(ALLOWED_METHODS.has(m), m);
});

test("block references", () => {
  assert.deepEqual(blockRef("0x10"), { kind: "number", n: 16n });
  assert.deepEqual(blockRef("latest"), { kind: "moving" });
  assert.deepEqual(blockRef("earliest"), { kind: "number", n: 0n });
  assert.deepEqual(blockRef({ blockHash: "0xab" }), { kind: "hash" });
  assert.deepEqual(blockRef({ blockNumber: "0x5" }), { kind: "number", n: 5n });
});

test("TTL rules", () => {
  const head = 1000n;
  const r = (x) => ({ result: x });
  assert.equal(ttlFor("eth_chainId", [], r("0x1237"), head), HOUR);
  assert.equal(ttlFor("net_version", [], r("4663"), head), HOUR);
  assert.equal(ttlFor("eth_getCode", ["0xab"], r("0x"), head), 60_000);
  assert.equal(ttlFor("eth_blockNumber", [], r("0x1"), head), 1000);
  assert.equal(ttlFor("eth_call", [{ to: "0xab" }], r("0x"), head), 2000);
  assert.equal(ttlFor("eth_call", [{ to: "0xab" }, "latest"], r("0x"), head), 2000);
  assert.equal(ttlFor("eth_call", [{ to: "0xab" }, "pending"], r("0x"), head), 2000);
  assert.equal(ttlFor("eth_call", [{ to: "0xab" }, "0x10"], r("0x"), head), HOUR);
  assert.equal(ttlFor("eth_call", [{ to: "0xab" }, { blockHash: "0xff" }], r("0x"), head), HOUR);
  assert.equal(ttlFor("eth_call", [{ to: "0xab" }, "0x5000"], r("0x"), head), 1000, "a block ahead of our head may not exist yet");
  assert.equal(ttlFor("eth_getBalance", ["0xab", "0x10"], r("0x0"), head), HOUR);
  assert.equal(ttlFor("eth_getStorageAt", ["0xab", "0x0", "latest"], r("0x0"), head), 2000);
  assert.equal(ttlFor("eth_getTransactionCount", ["0xab", "0x20"], r("0x0"), head), HOUR);
  // getLogs: final only when toBlock is a number at least 64 below the head
  assert.equal(ttlFor("eth_getLogs", [{ address: "0xab", fromBlock: "0x1", toBlock: "0x" + (1000 - 64).toString(16) }], r([]), head), HOUR);
  assert.equal(ttlFor("eth_getLogs", [{ address: "0xab", fromBlock: "0x1", toBlock: "0x" + (1000 - 63).toString(16) }], r([]), head), 2000);
  assert.equal(ttlFor("eth_getLogs", [{ address: "0xab", fromBlock: "0x1", toBlock: "latest" }], r([]), head), 2000);
  assert.equal(ttlFor("eth_getLogs", [{ address: "0xab", fromBlock: "0x1" }], r([]), head), 2000);
  assert.equal(ttlFor("eth_getLogs", [{ address: "0xab", fromBlock: "0x1", toBlock: "0x2" }], r([]), null), 2000, "unknown head");
  assert.equal(ttlFor("eth_getLogs", [{ address: "0xab", blockHash: "0xff" }], r([]), head), HOUR);
  // receipts and transactions
  assert.equal(ttlFor("eth_getTransactionReceipt", ["0xaa"], r(null), head), 1000);
  assert.equal(ttlFor("eth_getTransactionReceipt", ["0xaa"], r({ status: "0x1" }), head), HOUR);
  assert.equal(ttlFor("eth_getTransactionByHash", ["0xaa"], r({ blockNumber: null }), head), 1000);
  assert.equal(ttlFor("eth_getTransactionByHash", ["0xaa"], r({ blockNumber: "0x5" }), head), HOUR);
  // blocks
  assert.equal(ttlFor("eth_getBlockByNumber", ["0x10", false], r({ number: "0x10" }), head), HOUR);
  assert.equal(ttlFor("eth_getBlockByNumber", ["latest", false], r({ number: "0x10" }), head), 1000);
  assert.equal(ttlFor("eth_getBlockByNumber", ["0x10", false], r(null), head), 1000);
  assert.equal(ttlFor("eth_getBlockByHash", ["0xff", false], r({}), head), HOUR);
  // fees, estimates
  assert.equal(ttlFor("eth_gasPrice", [], r("0x1"), head), 3000);
  assert.equal(ttlFor("eth_maxPriorityFeePerGas", [], r("0x1"), head), 3000);
  assert.equal(ttlFor("eth_feeHistory", ["0x4", "latest", []], r({}), head), 3000);
  assert.equal(ttlFor("eth_estimateGas", [{}], r("0x5208"), head), 0);
});

test("errors are cached at most 1 s, transient ones not at all", () => {
  assert.equal(ttlFor("eth_call", [{}], { error: { code: 3, message: "execution reverted" } }, 1n), 1000);
  assert.equal(ttlFor("eth_call", [{}], { error: { code: -32000, message: "execution reverted: nope" } }, 1n), 1000);
  assert.equal(ttlFor("eth_chainId", [], { error: { code: -32601, message: "no such method" } }, 1n), 1000);
  assert.equal(ttlFor("eth_getLogs", [{}], { error: { code: -32602, message: "block range extends beyond current head block" } }, 1n), 0);
  assert.equal(ttlFor("eth_call", [{}], { error: { code: -32005, message: "rate limit" } }, 1n), 0);
  assert.equal(ttlFor("eth_call", [{}], { error: { code: -32603, message: "internal" } }, 1n), 0);
  assert.equal(ttlFor("eth_getLogs", [{}], { error: { code: -32000, message: "block range beyond current head" } }, 1n), 0);
});
