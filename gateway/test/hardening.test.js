import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeUpstream, startTest, rpc } from "./helpers.js";
import { clientIp } from "../src/gateway.js";
import { loadConfig } from "../src/config.js";

const ok = (r) => {
  if (r.method === "eth_blockNumber") return { result: "0x1000" };
  if (r.method === "eth_getLogs") return { result: [] };
  return { result: "0x01" };
};
const sent = (up) => up.calls.flatMap((c) => (Array.isArray(c.payload) ? c.payload : [c.payload]));

test("method tricks are never forwarded (case, spaces, non-strings, prototype names)", async (t) => {
  const up = fakeUpstream(ok);
  const s = await startTest({ RATE_LIMIT_RPS: "0" }, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const bad = ["ETH_CALL", "eth_call ", " eth_call", "eth_sendRawTransaction", "constructor", "__proto__", "toString", "eth_call\u0000", "debug_traceCall"];
  const batch = [...bad.map((m, i) => rpc(i, m, [])), { jsonrpc: "2.0", id: 90, method: ["eth_call"] }, { jsonrpc: "2.0", id: 91, method: { toString: 1 } }, { jsonrpc: "2.0", id: 92, method: 5 }];
  const out = await (await s.post(batch)).json();
  assert.equal(out.length, batch.length);
  for (const o of out) assert.ok(o.error && (o.error.code === -32601 || o.error.code === -32600), JSON.stringify(o));
  assert.equal(up.calls.length, 0);
});

test("upstream receives the canonical params the cache key is built from", async (t) => {
  const up = fakeUpstream(ok);
  const s = await startTest({ RATE_LIMIT_RPS: "0" }, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  await s.post(rpc(1, "eth_getBalance", ["0xABCDEF", "0x00ff"]));
  const out = await (await s.post(rpc(2, "eth_getBalance", ["0xabcdef", "0xff"]))).json();
  assert.equal(out.id, 2);
  assert.equal(up.calls.length, 1);
  assert.deepEqual(sent(up)[0].params, ["0xabcdef", "0xff"]);
});

test("different ids, params and blocks never share an answer", async (t) => {
  const up = fakeUpstream((r) => ({ result: r.params[1] }));
  const s = await startTest({ RATE_LIMIT_RPS: "0" }, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const a = await (await s.post(rpc("a", "eth_getBalance", ["0x1", "0x10"]))).json();
  const b = await (await s.post(rpc("b", "eth_getBalance", ["0x1", "0x11"]))).json();
  const c = await (await s.post(rpc("c", "eth_getBalance", ["0x1", "0x10"]))).json();
  assert.deepEqual([a.result, b.result, c.result], ["0x10", "0x11", "0x10"]);
  assert.deepEqual([a.id, b.id, c.id], ["a", "b", "c"]);
});

test("getLogs goes upstream on its own, so cheap reads never wait on it", async (t) => {
  const up = fakeUpstream(async (r) => {
    if (r.method === "eth_getLogs") await new Promise((res) => setTimeout(res, 400));
    return ok(r);
  });
  const s = await startTest({ RATE_LIMIT_RPS: "0" }, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const slow = s.post([rpc(1, "eth_getLogs", [{ address: "0x1", fromBlock: "0x0", toBlock: "0x100" }]), rpc(2, "eth_chainId")]);
  await new Promise((r) => setTimeout(r, 30));
  const t0 = performance.now();
  const fast = await (await s.post(rpc(3, "eth_chainId"))).json();
  assert.equal(fast.result, "0x01");
  assert.ok(performance.now() - t0 < 200, "the cheap read did not wait for the log scan");
  await slow;
});

test("upstream answers past UPSTREAM_MAX_BYTES and client answers past RESPONSE_MAX_BYTES are refused", async (t) => {
  const big = "0x" + "ab".repeat(20_000);
  const up = fakeUpstream((r) => ({ result: r.method === "eth_getCode" ? big : "0x1" }));
  const s = await startTest({ RATE_LIMIT_RPS: "0", UPSTREAM_MAX_BYTES: "10000", RESPONSE_MAX_BYTES: "1024" }, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const one = await (await s.post(rpc(1, "eth_getCode", ["0x1"]))).json();
  assert.equal(one.error.code, -32005);
  assert.equal(up.calls.length, 1, "no failover or retry for an oversized answer");
  assert.equal(s.gateway.pool.status().upstreams[0].consecutiveFailures, 0);
  const many = await (await s.post(Array.from({ length: 50 }, (_, i) => rpc(i, "eth_getBalance", ["0x" + "ab".repeat(20), "0x" + (i + 1).toString(16)])))).json();
  assert.equal(many.length, 50);
  assert.ok(many.some((o) => o.error?.code === -32005) && many[0].result === "0x1");
});

test("401/403 from a keyed upstream fails over to the next one", async (t) => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    if (url.includes("keyed")) return new Response('{"error":"bad key"}', { status: 401 });
    const p = JSON.parse(init.body);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: p.id, result: "0x7" }));
  };
  const s = await startTest({ UPSTREAM_URLS: "https://keyed.example/v2/SECRETKEY,https://public.example" }, { fetchImpl });
  t.after(s.close);
  assert.equal((await (await s.post(rpc(1, "eth_chainId"))).json()).result, "0x7");
  const health = await (await fetch(s.url + "/health")).text();
  assert.ok(!health.includes("SECRETKEY"));
});

test("user:pass@ upstream credentials become an Authorization header and never show", async (t) => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, auth: init.headers.authorization };
    const p = JSON.parse(init.body);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: p.id, result: "0x7" }));
  };
  const s = await startTest({ UPSTREAM_URLS: "https://user:s3cret@rpc.example/path" }, { fetchImpl });
  t.after(s.close);
  await s.post(rpc(1, "eth_chainId"));
  assert.equal(seen.url, "https://rpc.example/path");
  assert.equal(seen.auth, "Basic " + Buffer.from("user:s3cret").toString("base64"));
  assert.ok(!(await (await fetch(s.url + "/health")).text()).includes("s3cret"));
  assert.throws(() => loadConfig({ UPSTREAM_URLS: "not a url SECRET" }), (e) => !String(e.message).includes("SECRET"));
});

test("a rate-limit JSON-RPC error serves the recent stale answer and a refused batch is not fanned out", async (t) => {
  let clock = 1_000_000;
  let limited = false;
  const calls = [];
  const fetchImpl = async (url, init) => {
    const p = JSON.parse(init.body);
    calls.push(p);
    if (limited) return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32005, message: "rate limit exceeded" } }));
    const one = (r) => ({ jsonrpc: "2.0", id: r.id, result: "0x5" });
    return new Response(JSON.stringify(Array.isArray(p) ? p.map(one) : one(p)));
  };
  const s = await startTest({ RATE_LIMIT_RPS: "0", SWR_MS: "0" }, { fetchImpl, now: () => clock });
  t.after(s.close);
  const batch = [rpc(1, "eth_getBalance", ["0x1"]), rpc(2, "eth_getBalance", ["0x2"])];
  await s.post(batch);
  limited = true;
  clock += 5000;
  const n = calls.length;
  const out = await (await s.post(batch)).json();
  assert.deepEqual(out.map((o) => o.result), ["0x5", "0x5"], "stale answers served");
  assert.ok(calls.length - n <= 3, `no fan-out to single requests (${calls.length - n} calls)`);
});

test("malformed bodies are rate limited too", async (t) => {
  const up = fakeUpstream(ok);
  const s = await startTest({ RATE_LIMIT_RPS: "1", RATE_LIMIT_BURST: "3" }, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await s.post("{bad", { "x-forwarded-for": "5.5.5.5" })).status);
  assert.deepEqual(codes, [200, 200, 200, 429, 429]);
});

test("clientIp auto prefers CF-Connecting-IP, else the first X-Forwarded-For hop", () => {
  const sock = { remoteAddress: "9.9.9.9" };
  assert.equal(clientIp({ headers: { "cf-connecting-ip": "3.3.3.3", "x-forwarded-for": "1.1.1.1" }, socket: sock }, "auto"), "3.3.3.3");
  assert.equal(clientIp({ headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" }, socket: sock }, "auto"), "1.1.1.1");
  assert.equal(clientIp({ headers: {}, socket: sock }, "auto"), "9.9.9.9");
});

test("deeply nested params and odd ids are handled without crashing", async (t) => {
  const up = fakeUpstream(ok);
  const s = await startTest({ RATE_LIMIT_RPS: "0" }, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const deep = "[".repeat(50_000) + "]".repeat(50_000);
  const r = await s.post(`{"jsonrpc":"2.0","id":1,"method":"eth_call","params":${deep}}`);
  assert.equal(r.status, 200);
  assert.ok((await r.json()).error);
  const ids = await (await s.post([rpc({ a: 1 }, "eth_chainId"), rpc(null, "eth_chainId"), rpc(0, "eth_chainId")])).json();
  assert.deepEqual(ids.map((o) => o.id), [{ a: 1 }, null, 0]);
});
