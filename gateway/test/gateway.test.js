import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeUpstream, startTest, rpc } from "./helpers.js";
import { originAllowed, clientIp } from "../src/gateway.js";

const echo = (r) => {
  if (r.method === "eth_blockNumber") return { result: "0x1000" };
  if (r.method === "eth_chainId") return { result: "0x1237" };
  if (r.method === "eth_call") return { result: "0x" + (r.params?.[0]?.data ?? "").slice(2) };
  if (r.method === "eth_getLogs") return { result: [] };
  if (r.method === "eth_estimateGas") return { result: "0x5208" };
  return { result: null };
};

test("single and batch requests keep ids and order; forbidden methods are not forwarded", async (t) => {
  const up = fakeUpstream(echo);
  const s = await startTest({}, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const single = await (await s.post(rpc(7, "eth_chainId"))).json();
  assert.deepEqual(single, { jsonrpc: "2.0", id: 7, result: "0x1237" });

  const batch = [rpc("x", "eth_blockNumber"), rpc(2, "eth_sendRawTransaction", ["0x00"]), rpc(3, "eth_call", [{ to: "0x1", data: "0xab" }]), { foo: 1 }, rpc(5, "debug_traceTransaction", ["0x1"])];
  const res = await s.post(batch);
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.deepEqual(out.map((o) => o.id), ["x", 2, 3, null, 5]);
  assert.equal(out[0].result, "0x1000");
  assert.equal(out[1].error.code, -32601);
  assert.equal(out[2].result, "0xab");
  assert.equal(out[3].error.code, -32600);
  assert.equal(out[4].error.code, -32601);
  const forwarded = up.calls.flatMap((c) => (Array.isArray(c.payload) ? c.payload : [c.payload])).map((p) => p.method);
  assert.ok(!forwarded.includes("eth_sendRawTransaction") && !forwarded.includes("debug_traceTransaction"));
  // the two cache misses of the batch went upstream as one batch
  assert.ok(up.calls.some((c) => Array.isArray(c.payload) && c.payload.length === 2));
});

test("batch limits, parse errors and body limit", async (t) => {
  const up = fakeUpstream(echo);
  const s = await startTest({}, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  assert.equal((await (await s.post([])).json()).error.code, -32600);
  const big = Array.from({ length: 51 }, (_, i) => rpc(i, "eth_chainId"));
  assert.equal((await (await s.post(big)).json()).error.code, -32600);
  assert.equal((await (await s.post("{nope")).json()).error.code, -32700);
  const huge = await s.post(JSON.stringify(rpc(1, "eth_call", [{ data: "0x" + "a".repeat(300 * 1024) }])));
  assert.equal(huge.status, 413);
  const fifty = Array.from({ length: 50 }, (_, i) => rpc(i, "eth_chainId"));
  const ok = await (await s.post(fifty)).json();
  assert.equal(ok.length, 50);
  assert.ok(ok.every((o, i) => o.id === i && o.result === "0x1237"));
});

test("cache hits and request coalescing: many identical requests, one upstream call", async (t) => {
  const up = fakeUpstream(echo, { delayMs: 100 });
  const s = await startTest({ RATE_LIMIT_RPS: "0" }, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const body = [rpc(1, "eth_blockNumber"), rpc(2, "eth_call", [{ to: "0xcA11", data: "0x1234" }, "latest"])];
  const results = await Promise.all(Array.from({ length: 200 }, (_, i) => s.post(body, { "x-forwarded-for": `10.0.${i >> 8}.${i & 255}` }).then((r) => r.json())));
  assert.ok(results.every((r) => r[0].result === "0x1000" && r[1].result === "0x1234"));
  assert.equal(up.calls.length, 1, "200 concurrent identical batches -> 1 upstream call");
  // now cached: still one call
  await s.post([rpc(9, "eth_call", [{ data: "0x1234", to: "0xca11" }])]);
  assert.equal(up.calls.length, 1);
  const h = s.gateway.health();
  assert.ok(h.totals.coalesced >= 398);
  assert.ok(h.totals.hits >= 1);
});

test("duplicate items inside one batch are sent once", async (t) => {
  const up = fakeUpstream(echo);
  const s = await startTest({}, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const out = await (await s.post([rpc(1, "eth_call", [{ data: "0x01" }]), rpc(2, "eth_call", [{ data: "0x01" }])])).json();
  assert.equal(out[0].result, "0x01");
  assert.equal(out[1].result, "0x01");
  assert.equal(up.calls.length, 1);
  assert.equal(Array.isArray(up.calls[0].payload), false);
});

test("eth_estimateGas is not cached but identical in-flight calls are coalesced", async (t) => {
  const up = fakeUpstream(echo, { delayMs: 50 });
  const s = await startTest({}, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const req = rpc(1, "eth_estimateGas", [{ to: "0x1" }]);
  await Promise.all([s.post(req), s.post(req), s.post(req)]);
  assert.equal(up.calls.length, 1);
  await s.post(req);
  assert.equal(up.calls.length, 2, "not served from cache afterwards");
});

test("transport errors are not cached; stale answers cover an upstream outage", async (t) => {
  let fail = false;
  let n = 0;
  const up = fakeUpstream((r) => ({ result: "0x" + (++n).toString(16) }));
  const fetchImpl = async (url, init) => {
    if (fail) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    return up.fetchImpl(url, init);
  };
  let clock = 1_000_000;
  const s = await startTest({ BREAKER_COOLDOWN_MS: "0" }, { fetchImpl, now: () => clock });
  t.after(s.close);
  const req = rpc(1, "eth_gasPrice");
  assert.equal((await (await s.post(req)).json()).result, "0x1");
  clock += 5000; // past the 3 s TTL, inside the 30 s stale window
  fail = true;
  assert.equal((await (await s.post(req)).json()).result, "0x1", "stale answer while the upstream is down");
  const other = await (await s.post(rpc(2, "eth_getBalance", ["0xab"]))).json();
  assert.equal(other.error.code, -32603);
  fail = false;
  assert.equal((await (await s.post(rpc(2, "eth_getBalance", ["0xab"]))).json()).result, "0x2", "the error was not cached");
});

test("failover to the second upstream and circuit breaker", async (t) => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push(new URL(url).host);
    const p = JSON.parse(init.body);
    if (url.includes("a.example")) return new Response("busy", { status: 503 });
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: p.id, result: "0x1" }), { status: 200 });
  };
  const s = await startTest({ UPSTREAM_URLS: "https://a.example/v2/SECRETKEY,https://b.example", BREAKER_THRESHOLD: "2", BREAKER_COOLDOWN_MS: "60000" }, { fetchImpl });
  t.after(s.close);
  for (let i = 0; i < 4; i++) assert.equal((await (await s.post(rpc(1, "eth_getBalance", ["0x" + i]))).json()).result, "0x1");
  assert.deepEqual(seen, ["a.example", "b.example", "a.example", "b.example", "b.example", "b.example"]);
  const health = await (await fetch(s.url + "/health")).text();
  assert.ok(!health.includes("SECRETKEY"), "health never shows upstream paths or keys");
  const h = JSON.parse(health);
  assert.equal(h.upstreams[0].host, "a.example");
  assert.equal(h.upstreams[0].healthy, false);
  assert.equal(h.upstreams[0].lastError, "HTTP 503");
});

test("an upstream that refuses batches gets single requests", async (t) => {
  let n = 0;
  const fetchImpl = async (url, init) => {
    n++;
    const p = JSON.parse(init.body);
    if (Array.isArray(p)) return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "batch too large" } }));
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: p.id, result: p.params[0] }));
  };
  const s = await startTest({}, { fetchImpl });
  t.after(s.close);
  const out = await (await s.post([rpc(1, "eth_getBalance", ["0x1"]), rpc(2, "eth_getBalance", ["0x2"])])).json();
  assert.deepEqual(out.map((o) => o.result), ["0x1", "0x2"]);
  assert.equal(n, 3);
});

test("getLogs needs an address; final ranges are cached for an hour", async (t) => {
  const up = fakeUpstream(echo);
  let clock = 1_000_000;
  const s = await startTest({}, { fetchImpl: up.fetchImpl, now: () => clock });
  t.after(s.close);
  const noAddr = await (await s.post(rpc(1, "eth_getLogs", [{ fromBlock: "0x0", toBlock: "latest" }]))).json();
  assert.equal(noAddr.error.code, -32602);
  await s.post(rpc(1, "eth_blockNumber")); // head = 0x1000
  const old = rpc(2, "eth_getLogs", [{ address: "0xab", fromBlock: "0x0", toBlock: "0x100" }]);
  const recent = rpc(3, "eth_getLogs", [{ address: "0xab", fromBlock: "0x0", toBlock: "0x1000" }]);
  const logCalls = () => up.calls.flatMap((c) => (Array.isArray(c.payload) ? c.payload : [c.payload])).filter((p) => p.method === "eth_getLogs").length;
  await s.post([old, recent]);
  assert.equal(logCalls(), 2);
  clock += 10 * 60_000;
  await s.post(old);
  assert.equal(logCalls(), 2, "final range still cached after 10 min");
  await s.post(recent);
  assert.equal(logCalls(), 3, "range at the head expired");
});

test("CORS: allowed origins reflected, others 403, no-origin allowed, preflight", async (t) => {
  const up = fakeUpstream(echo);
  const s = await startTest({}, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const ok = await s.post(rpc(1, "eth_chainId"), { origin: "https://www.qwaddle.app" });
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://www.qwaddle.app");
  assert.match(ok.headers.get("vary"), /Origin/);
  const local = await s.post(rpc(1, "eth_chainId"), { origin: "http://localhost:5173" });
  assert.equal(local.headers.get("access-control-allow-origin"), "http://localhost:5173");
  const bad = await s.post(rpc(1, "eth_chainId"), { origin: "https://qwaddle.app.evil.com" });
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get("access-control-allow-origin"), null);
  const tool = await fetch(s.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(rpc(1, "eth_chainId")) });
  assert.equal(tool.status, 200);
  assert.equal(tool.headers.get("access-control-allow-origin"), null);
  const pre = await fetch(s.url, { method: "OPTIONS", headers: { origin: "https://qwaddle.app", "access-control-request-method": "POST", "access-control-request-headers": "content-type" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://qwaddle.app");
  assert.match(pre.headers.get("access-control-allow-headers"), /content-type/);
  const health = await fetch(s.url + "/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
});

test("originAllowed and clientIp helpers", () => {
  const list = ["https://qwaddle.app", "http://localhost:*"];
  assert.ok(originAllowed("https://qwaddle.app", list));
  assert.ok(originAllowed("http://localhost:3000", list));
  assert.ok(!originAllowed("http://localhost:3000.evil.com", list));
  assert.ok(!originAllowed("http://localhost.evil.com", list));
  assert.ok(!originAllowed("null", list));
  const req = { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2", "cf-connecting-ip": "3.3.3.3" }, socket: { remoteAddress: "9.9.9.9" } };
  assert.equal(clientIp(req, "xff-first"), "1.1.1.1");
  assert.equal(clientIp(req, "xff-last"), "2.2.2.2");
  assert.equal(clientIp(req, "socket"), "9.9.9.9");
  assert.equal(clientIp(req, "header:cf-connecting-ip"), "3.3.3.3");
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: "9.9.9.9" } }, "xff-first"), "9.9.9.9");
});

test("rate limit per client IP counts batch items and answers 429 with Retry-After", async (t) => {
  const up = fakeUpstream(echo);
  const s = await startTest({ RATE_LIMIT_RPS: "1", RATE_LIMIT_BURST: "10" }, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const batch = Array.from({ length: 8 }, (_, i) => rpc(i, "eth_chainId"));
  assert.equal((await s.post(batch, { "x-forwarded-for": "5.5.5.5" })).status, 200);
  const limited = await s.post(batch, { "x-forwarded-for": "5.5.5.5, 10.0.0.1" });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  assert.equal(limited.headers.get("access-control-allow-origin"), "https://qwaddle.app", "browser can read the 429");
  assert.equal((await s.post(batch, { "x-forwarded-for": "6.6.6.6" })).status, 200, "another client is not affected");
  assert.equal(s.gateway.health().totals.rateLimited, 1);
});

test("global upstream concurrency cap queues requests", async (t) => {
  let active = 0;
  let peak = 0;
  const fetchImpl = async (url, init) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 20));
    active--;
    const p = JSON.parse(init.body);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: p.id, result: "0x0" }));
  };
  const s = await startTest({ UPSTREAM_CONCURRENCY: "4", RATE_LIMIT_RPS: "0" }, { fetchImpl });
  t.after(s.close);
  const res = await Promise.all(Array.from({ length: 40 }, (_, i) => s.post(rpc(i, "eth_getBalance", ["0x" + i.toString(16)])).then((r) => r.json())));
  assert.ok(res.every((r) => r.result === "0x0"));
  assert.equal(peak, 4);
});

test("stale-while-revalidate: just-expired answers are served at once and refreshed once", async (t) => {
  let n = 0;
  const up = fakeUpstream((r) => ({ result: r.method === "eth_getTransactionReceipt" ? null : "0x" + (++n).toString(16) }), { delayMs: 50 });
  let clock = 1_000_000;
  const s = await startTest({ SWR_MS: "2000" }, { fetchImpl: up.fetchImpl, now: () => clock });
  t.after(s.close);
  const req = rpc(1, "eth_blockNumber");
  assert.equal((await (await s.post(req)).json()).result, "0x1");
  clock += 1500; // TTL 1 s passed, inside the 2 s SWR window
  const t0 = performance.now();
  const [a, b] = await Promise.all([s.post(req).then((r) => r.json()), s.post(req).then((r) => r.json())]);
  assert.ok(performance.now() - t0 < 45, "did not wait for the upstream");
  assert.equal(a.result, "0x1");
  assert.equal(b.result, "0x1");
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(up.calls.length, 2, "one background refresh");
  assert.equal((await (await s.post(req)).json()).result, "0x2");
  // receipts never use SWR
  clock += 10_000;
  await s.post(rpc(2, "eth_getTransactionReceipt", ["0xaa"]));
  clock += 1500;
  const before = up.calls.length;
  await s.post(rpc(2, "eth_getTransactionReceipt", ["0xaa"]));
  assert.equal(up.calls.length, before + 1);
});

test("a single upstream answering 429 once is retried after a short back-off", async (t) => {
  let n = 0;
  const fetchImpl = async (url, init) => {
    if (n++ === 0) return new Response("slow down", { status: 429 });
    const p = JSON.parse(init.body);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: p.id, result: "0x7" }));
  };
  const s = await startTest({}, { fetchImpl });
  t.after(s.close);
  assert.equal((await (await s.post(rpc(1, "eth_gasPrice"))).json()).result, "0x7");
  assert.equal(n, 2);
});

test("a node behind the head gets one retry instead of failing every waiting client", async (t) => {
  let n = 0;
  const up = fakeUpstream((r) => (n++ === 0 ? { error: { code: -32602, message: "block range extends beyond current head block" } } : { result: [] }));
  const s = await startTest({}, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const req = rpc(1, "eth_getLogs", [{ address: "0xab", fromBlock: "0x1", toBlock: "0x2" }]);
  const out = await Promise.all([s.post(req), s.post(req)].map((p) => p.then((r) => r.json())));
  assert.deepEqual(out.map((o) => o.result), [[], []]);
  assert.equal(s.gateway.health().totals.lagRetries, 1);
});
