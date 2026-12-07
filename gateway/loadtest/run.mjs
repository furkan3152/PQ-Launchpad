/**
 * Load test: N virtual users replay a captured page load (captured.json, see capture.mjs)
 * against the gateway, then poll every 20 s. Each user gets its own X-Forwarded-For.
 *   node loadtest/run.mjs [gatewayUrl] [users] [pollSeconds] [durationSeconds] [rampSeconds]
 * Block numbers near the head in the captured bodies are shifted to the head each user sees,
 * so late users ask for later ranges just like the real app.
 */
import { readFileSync } from "node:fs";

const [url = "http://127.0.0.1:18545", usersArg = "500", pollArg = "20", durArg = "120", rampArg = "5"] = process.argv.slice(2);
const USERS = Number(usersArg);
const POLL_MS = Number(pollArg) * 1000;
const DURATION_MS = Number(durArg) * 1000;
const RAMP_MS = Number(rampArg) * 1000;
const captured = JSON.parse(readFileSync(new URL("./captured.json", import.meta.url), "utf8"));

const asList = (b) => (Array.isArray(b) ? b : [b]);
// Page load = everything before the first poll; the poll is the last captured post.
const pageLoad = captured.posts.filter((p) => p.atMs < 20_000).map((p) => p.body);
const poll = [{ jsonrpc: "2.0", id: 1, method: "eth_blockNumber" }, ...asList(captured.posts.at(-1).body)];

// The captured heads: H1 = top of the full scan, H2 = top of the incremental scan.
const logTops = pageLoad.flatMap(asList).filter((r) => r.method === "eth_getLogs").map((r) => BigInt(r.params[0].toBlock));
const H1 = logTops.slice(0, -1).reduce((a, b) => (b > a ? b : a), 0n);
const H2 = logTops.at(-1);
const NEAR = 1000n;

function shift(value, map) {
  if (typeof value === "string" && /^0x[0-9a-f]+$/i.test(value) && value.length <= 12) {
    const n = BigInt(value);
    // shift relative to the closest captured head
    let best = null;
    for (const [cap, mine] of map) {
      const dist = n > cap ? n - cap : cap - n;
      if (dist <= NEAR && (!best || dist < best.dist)) best = { cap, mine, dist };
    }
    return best ? "0x" + (n - best.cap + best.mine).toString(16) : value;
  }
  if (Array.isArray(value)) return value.map((v) => shift(v, map));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === "data" ? v : shift(v, map)]));
  return value;
}

const lat = { pageLoadPost: [], poll: [], firstPaint: [], fullLoad: [] };
const perStep = pageLoad.map(() => []);
let posts = 0;
let items = 0;
let httpErrors = 0;
let rpcErrors = 0;
const errorSamples = new Map();
let maxRss = 0;

async function post(ip, body) {
  const t = performance.now();
  posts++;
  items += asList(body).length;
  let json;
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", origin: "https://qwaddle.app", "x-forwarded-for": ip }, body: JSON.stringify(body) });
    const text = await res.text();
    if (res.status !== 200) {
      httpErrors++;
      errorSamples.set(`HTTP ${res.status}`, (errorSamples.get(`HTTP ${res.status}`) ?? 0) + 1);
    } else json = JSON.parse(text);
  } catch (e) {
    httpErrors++;
    errorSamples.set(String(e.cause?.code ?? e.message), (errorSamples.get(String(e.cause?.code ?? e.message)) ?? 0) + 1);
  }
  for (const r of json ? asList(json) : []) {
    if (r.error) {
      rpcErrors++;
      const k = `${r.error.code} ${String(r.error.message).slice(0, 80)}`;
      errorSamples.set(k, (errorSamples.get(k) ?? 0) + 1);
    }
  }
  return { ms: performance.now() - t, json };
}

function headOf(body, json) {
  if (!json) return null;
  const reqs = asList(body);
  const res = asList(json);
  for (let i = 0; i < reqs.length; i++) if (reqs[i].method === "eth_blockNumber" && res.find((r) => r.id === reqs[i].id)?.result) return BigInt(res.find((r) => r.id === reqs[i].id).result);
  return null;
}

async function user(i) {
  await new Promise((r) => setTimeout(r, Math.random() * RAMP_MS));
  const ip = `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
  const start = performance.now();
  const map = [];
  let sawH2 = false;
  for (let k = 0; k < pageLoad.length; k++) {
    let body = shift(pageLoad[k], map);
    const { ms, json } = await post(ip, body);
    lat.pageLoadPost.push(ms);
    perStep[k].push(ms);
    if (k === 0) lat.firstPaint.push(performance.now() - start);
    const h = headOf(body, json);
    if (h !== null) {
      // first head readings stand for H1, the one after the full scan for H2
      const cap = sawH2 || asList(pageLoad[k]).some((r) => r.method === "eth_getBlockByNumber") ? H2 : H1;
      if (cap === H2) sawH2 = true;
      const at = map.findIndex(([c]) => c === cap);
      if (at >= 0) map[at][1] = h;
      else map.push([cap, h]);
    }
  }
  lat.fullLoad.push(performance.now() - start);
  const end = start + DURATION_MS;
  // first poll lands at a random phase, like real tabs opened at different times
  let next = performance.now() + Math.random() * POLL_MS;
  while (next < end) {
    await new Promise((r) => setTimeout(r, Math.max(0, next - performance.now())));
    lat.poll.push((await post(ip, poll)).ms);
    next += POLL_MS;
  }
}

const health = async () => (await fetch(url.replace(/\/$/, "") + "/health")).json();
const before = await health();
const sampler = setInterval(async () => {
  try {
    maxRss = Math.max(maxRss, (await health()).memory.rssMB);
  } catch {}
}, 2000);
const t0 = performance.now();
await Promise.all(Array.from({ length: USERS }, (_, i) => user(i)));
clearInterval(sampler);
const after = await health();
maxRss = Math.max(maxRss, after.memory.rssMB);

const pct = (a, p) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]) : null;
};
const summary = (a) => ({ n: a.length, p50: pct(a, 50), p95: pct(a, 95), p99: pct(a, 99), max: pct(a, 100) });
const d = (k) => after.totals[k] - before.totals[k];
console.log(
  JSON.stringify(
    {
      users: USERS,
      wallSec: Math.round((performance.now() - t0) / 1000),
      client: { httpPosts: posts, rpcItems: items, httpErrors, rpcErrors, errorSamples: Object.fromEntries(errorSamples) },
      gateway: { requests: d("requests"), items: d("items"), hits: d("hits"), coalesced: d("coalesced"), misses: d("misses"), stale: d("stale"), upstreamCalls: d("upstreamCalls"), upstreamErrors: d("upstreamErrors"), rateLimited: d("rateLimited") },
      pageLoadStepsP50: perStep.map((a, k) => `${asList(pageLoad[k]).map((r) => r.method.replace("eth_", "")).join("+")}: ${pct(a, 50)}/${pct(a, 95)}`),
      latencyMs: { everyPageLoadPost: summary(lat.pageLoadPost), pollPost: summary(lat.poll), firstAnswer: summary(lat.firstPaint), fullPageLoadSequence: summary(lat.fullLoad) },
      memory: { maxRssMB: maxRss, cacheEntries: after.cache.entries, cacheKB: Math.round(after.cache.bytes / 1024) },
    },
    null,
    1,
  ),
);
