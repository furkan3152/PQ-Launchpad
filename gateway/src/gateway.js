/**
 * The gateway: HTTP handling, CORS, rate limiting, validation, caching and coalescing.
 *
 * Every answer is stored as raw JSON text (the `result` or the `error` object), so a cache hit
 * is a string concatenation, and identical requests from many clients share one upstream call.
 */
import { ALLOWED_METHODS, SWR_METHODS, canonicalize, normalizeParams, ttlFor, headFrom, laggingNodeError, transientError } from "./rpc.js";
import { LruCache } from "./lru.js";
import { RateLimiter } from "./ratelimit.js";
import { Stats } from "./stats.js";
import { UpstreamPool, UpstreamError } from "./upstream.js";

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };

/** True if `origin` matches one of the patterns ("*", exact, or "scheme://host:*" for any port). */
export function originAllowed(origin, patterns) {
  for (const p of patterns) {
    if (p === "*" || p === origin) return true;
    if (p.endsWith(":*")) {
      const base = p.slice(0, -1); // "http://localhost:"
      if (origin.startsWith(base) && /^\d{1,5}$/.test(origin.slice(base.length))) return true;
    }
  }
  return false;
}

/** Client address for rate limiting; see CLIENT_IP_SOURCE in README.md. */
export function clientIp(req, source) {
  const socketIp = req.socket?.remoteAddress ?? "unknown";
  if (source === "socket") return socketIp;
  if (source === "auto") {
    // Behind Cloudflare (which Render uses at its edge) CF-Connecting-IP is set by the edge and a
    // client cannot forge it; without it, fall back to the first X-Forwarded-For hop.
    const cf = req.headers["cf-connecting-ip"];
    if (typeof cf === "string" && cf.trim()) return cf.trim();
    source = "xff-first";
  }
  if (source.startsWith("header:")) {
    const v = req.headers[source.slice(7)];
    return (Array.isArray(v) ? v[0] : v)?.trim() || socketIp;
  }
  const xff = req.headers["x-forwarded-for"];
  if (!xff) return socketIp;
  const hops = String(xff).split(",").map((s) => s.trim()).filter(Boolean);
  if (!hops.length) return socketIp;
  return source === "xff-last" ? hops[hops.length - 1] : hops[0];
}

function errorObj(code, message) {
  return { code, message };
}

function rpcLine(id, outcome) {
  const idText = JSON.stringify(id ?? null);
  if (outcome.raw !== undefined) return `{"jsonrpc":"2.0","id":${idText},"result":${outcome.raw}}`;
  return `{"jsonrpc":"2.0","id":${idText},"error":${outcome.errRaw ?? JSON.stringify(outcome.error)}}`;
}

export function createGateway(cfg, { fetchImpl, now = Date.now, log = (line) => console.log(line), pebbles = null } = {}) {
  const stats = new Stats();
  const cache = new LruCache({ maxEntries: cfg.cacheMaxEntries, maxBytes: cfg.cacheMaxBytes });
  const inflight = new Map();
  const limiter = new RateLimiter({ rate: cfg.rateRps, burst: cfg.rateBurst });
  const pool = new UpstreamPool(cfg, {
    fetchImpl,
    now,
    onCall: () => stats.inc("upstreamCalls"),
    onError: () => stats.inc("upstreamErrors"),
  });
  const started = now();
  let head = null;
  let headAt = 0;

  function noteHead(method, result) {
    const n = headFrom(method, result);
    if (n !== null && (head === null || n > head)) {
      head = n;
      headAt = now();
    }
  }

  /** Stores an answer and returns the outcome handed to waiting clients. */
  function settle(item, answer) {
    const t = now();
    if (answer && answer.error !== undefined) {
      const errRaw = JSON.stringify(answer.error);
      const ttl = ttlFor(item.method, item.params, { error: answer.error }, head);
      if (ttl > 0) cache.set(item.key, "E" + errRaw, ttl, 0, t);
      return { errRaw };
    }
    const result = answer ? answer.result : undefined;
    if (result === undefined) return { error: errorObj(-32603, "upstream returned no result") };
    noteHead(item.method, result);
    const raw = JSON.stringify(result);
    const ttl = ttlFor(item.method, item.params, { result }, head);
    if (ttl > 0) cache.set(item.key, "R" + raw, ttl, cfg.staleIfErrorMs, t, SWR_METHODS.has(item.method) ? cfg.swrMs : 0);
    return { raw };
  }

  /** Upstream failed: serve a recent stale answer if there is one, else an error. */
  function fail(miss, err) {
    if (miss.stale) {
      stats.inc("stale");
      return { raw: miss.stale };
    }
    return { error: errorObj(err instanceof UpstreamError ? err.code : -32603, err instanceof UpstreamError ? err.message : "upstream unavailable") };
  }

  const LAG_RETRY_MS = 600;

  /**
   * Settles one miss, except when a node behind the head answered "no such block yet": then
   * the item is sent once more after a short pause (the next node or the same one caught up).
   */
  function deliver(m, answer, retries) {
    if (answer && answer.error !== undefined && !m.retried && laggingNodeError(answer.error)) {
      m.retried = true;
      retries.push(m);
      return;
    }
    if (answer && answer.error !== undefined && m.stale && transientError(answer.error)) {
      stats.inc("stale");
      m.resolve({ raw: m.stale });
      return;
    }
    m.resolve(settle(m.item, answer));
  }

  function retryLater(retries) {
    if (!retries.length) return;
    stats.inc("lagRetries", retries.length);
    setTimeout(() => {
      for (let i = 0; i < retries.length; i += cfg.upstreamBatchMax) void sendChunk(retries.slice(i, i + cfg.upstreamBatchMax));
    }, LAG_RETRY_MS).unref?.();
  }

  async function sendChunk(chunk) {
    const retries = [];
    try {
      if (chunk.length === 1) {
        const m = chunk[0];
        const answer = await pool.send({ jsonrpc: "2.0", id: 1, method: m.item.method, params: m.item.params });
        if (!answer || typeof answer !== "object" || Array.isArray(answer)) throw new UpstreamError("bad upstream answer");
        deliver(m, answer, retries);
        retryLater(retries);
        return;
      }
      const answer = await pool.send(chunk.map((m, i) => ({ jsonrpc: "2.0", id: i, method: m.item.method, params: m.item.params })));
      if (!Array.isArray(answer)) {
        // Rate limited as a whole: do not multiply the calls by sending the items one by one.
        if (answer && typeof answer === "object" && transientError(answer.error)) throw new UpstreamError("upstream busy", -32005);
        // The upstream refused the batch as a whole (e.g. a batch size limit): send items singly.
        await Promise.all(chunk.map((m) => sendChunk([m])));
        return;
      }
      const byId = new Map();
      for (const a of answer) if (a && typeof a === "object") byId.set(a.id, a);
      for (let i = 0; i < chunk.length; i++) {
        const a = byId.get(i);
        if (a) deliver(chunk[i], a, retries);
        else chunk[i].resolve({ error: errorObj(-32603, "upstream dropped a batch item") });
      }
      retryLater(retries);
    } catch (err) {
      for (const m of chunk) m.resolve(fail(m, err));
    }
  }

  /**
   * Answers for `items` ({ method, params, key }): cache hits, joins identical requests in
   * flight, and sends the rest upstream as batches.
   */
  function resolveItems(items) {
    const t = now();
    const outcomes = new Array(items.length);
    const misses = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const e = cache.get(item.key, t);
      if (e && e.freshUntil >= t) {
        stats.inc("hits");
        outcomes[i] = e.value[0] === "R" ? { raw: e.value.slice(1) } : { errRaw: e.value.slice(1) };
        continue;
      }
      const stale = e && e.value[0] === "R" ? e.value.slice(1) : null;
      // Just expired: answer from cache now and refresh in the background (once).
      const revalidate = stale !== null && t <= e.swrUntil;
      if (revalidate) {
        stats.inc("swr");
        outcomes[i] = { raw: stale };
      }
      const pending = inflight.get(item.key);
      if (pending) {
        if (!revalidate) {
          stats.inc("coalesced");
          outcomes[i] = pending;
        }
        continue;
      }
      stats.inc("misses");
      let resolve;
      const promise = new Promise((r) => (resolve = r));
      inflight.set(item.key, promise);
      let done = false;
      misses.push({
        item,
        stale,
        resolve: (outcome) => {
          if (done) return; // never twice: a second call could delete a newer in-flight entry
          done = true;
          if (inflight.get(item.key) === promise) inflight.delete(item.key);
          resolve(outcome);
        },
      });
      if (!revalidate) outcomes[i] = promise;
    }
    // Potentially slow items (log scans, calls with state overrides) go upstream on their own, so
    // cheap reads other clients are waiting on never wait for them (or fail with them).
    const cheap = [];
    for (const m of misses) if (heavy(m.item)) void sendChunk([m]);
    else cheap.push(m);
    for (let i = 0; i < cheap.length; i += cfg.upstreamBatchMax) void sendChunk(cheap.slice(i, i + cfg.upstreamBatchMax));
    return Promise.all(outcomes);
  }

  function heavy(item) {
    return item.method === "eth_getLogs" || ((item.method === "eth_call" || item.method === "eth_estimateGas") && item.params.length > 2);
  }

  /** Keeps the head fresh so getLogs ranges can be recognised as final. */
  function refreshHead() {
    if (head !== null && now() - headAt < 5000) return;
    void resolveItems([{ method: "eth_blockNumber", params: [], key: "eth_blockNumber[]" }]);
  }

  /** Validates one request object; returns { item } to resolve or { outcome } to answer directly. */
  function prepare(req) {
    if (!req || typeof req !== "object" || Array.isArray(req)) return { id: null, outcome: { error: errorObj(-32600, "invalid request") } };
    const id = req.id ?? null;
    if (req.jsonrpc !== "2.0" || typeof req.method !== "string" || (req.params !== undefined && !Array.isArray(req.params)))
      return { id, outcome: { error: errorObj(-32600, "invalid request") } };
    if (!ALLOWED_METHODS.has(req.method)) {
      stats.inc("rejected");
      return { id, outcome: { error: errorObj(-32601, `method ${req.method.slice(0, 64)} is not available on this read-only gateway`) } };
    }
    const params = req.params ?? [];
    if (req.method === "eth_getLogs") {
      const f = params[0];
      if (!f || typeof f !== "object") return { id, outcome: { error: errorObj(-32602, "eth_getLogs needs a filter object") } };
      if (cfg.requireLogsAddress && f.blockHash === undefined && (!f.address || (Array.isArray(f.address) && !f.address.length)))
        return { id, outcome: { error: errorObj(-32602, "eth_getLogs needs an address on this gateway") } };
      refreshHead();
    }
    // Upstream gets the canonical params, the very ones the cache key is made of: two requests
    // that share a key always send the same thing, so one cannot spoil the other's answer.
    let canon;
    try {
      canon = canonicalize(normalizeParams(req.method, params));
    } catch {
      return { id, outcome: { error: errorObj(-32602, "invalid params") } };
    }
    return { id, item: { method: req.method, params: canon, key: req.method + JSON.stringify(canon) } };
  }

  async function answer(body) {
    const batch = Array.isArray(body);
    const reqs = batch ? body : [body];
    const prepared = reqs.map(prepare);
    const items = prepared.filter((p) => p.item).map((p) => p.item);
    stats.inc("items", reqs.length);
    const outcomes = await resolveItems(items);
    let k = 0;
    let size = 0;
    const lines = prepared.map((p) => {
      let line = rpcLine(p.id, p.item ? outcomes[k++] : p.outcome);
      size += line.length;
      if (size > cfg.responseMaxBytes) {
        // Bounded answers: 50 large cached getLogs results must not build a huge string.
        line = rpcLine(p.id, { error: errorObj(-32005, "response too large; split the batch") });
        size += line.length;
      }
      return line;
    });
    return batch ? `[${lines.join(",")}]` : lines[0];
  }

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { ...JSON_HEADERS, "content-length": Buffer.byteLength(body), ...headers });
    res.end(body);
  }

  function readBody(req, limit) {
    return new Promise((resolve, reject) => {
      const declared = Number(req.headers["content-length"]);
      if (declared > limit) return reject(Object.assign(new Error("too large"), { status: 413 }));
      const chunks = [];
      let size = 0;
      req.on("data", (c) => {
        size += c.length;
        if (size > limit) {
          reject(Object.assign(new Error("too large"), { status: 413 }));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  }

  function health() {
    const up = pool.status();
    return {
      ok: up.upstreams.some((u) => u.healthy),
      uptimeSec: Math.round((now() - started) / 1000),
      head: head === null ? null : Number(head),
      headAgeMs: head === null ? null : now() - headAt,
      ...up,
      cache: { entries: cache.size, bytes: cache.bytes, maxEntries: cfg.cacheMaxEntries, maxBytes: cfg.cacheMaxBytes, evictions: cache.evictions },
      coalescingNow: inflight.size,
      totals: stats.total,
      ...(pebbles ? { pebbles: pebbles.health() } : {}),
      memory: { rssMB: Math.round(process.memoryUsage().rss / 1048576), heapUsedMB: Math.round(process.memoryUsage().heapUsed / 1048576) },
    };
  }

  async function handler(req, res) {
    const t0 = performance.now();
    const path = (req.url ?? "/").split("?")[0];
    const origin = req.headers.origin;
    const cors = { vary: "Origin" };
    if (origin !== undefined) {
      if (!originAllowed(origin, cfg.allowedOrigins)) {
        stats.inc("rejected");
        return send(res, 403, '{"error":"origin not allowed"}', cors);
      }
      cors["access-control-allow-origin"] = origin;
    }
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          ...cors,
          "access-control-allow-methods": "POST, GET, OPTIONS",
          "access-control-allow-headers": path.startsWith("/pebbles/") ? "content-type, authorization" : "content-type",
          "access-control-max-age": "7200",
        });
        return res.end();
      }
      if (req.method === "GET" && path === "/health") return send(res, 200, JSON.stringify(health()), cors);
      if (req.method === "GET" && path === "/") return send(res, 200, '{"service":"qwaddle-rpc","usage":"POST JSON-RPC 2.0 to /"}', cors);
      if (path.startsWith("/pebbles/")) {
        // Pebbles XP API (src/pebbles): same CORS and per-IP rate limit as the RPC, 1 token a request.
        stats.inc("pebbles");
        const ip = clientIp(req, cfg.clientIpSource);
        const verdict = limiter.take(ip, 1, now());
        if (!verdict.ok) {
          stats.inc("rateLimited");
          return send(res, 429, '{"error":"rate limited"}', { ...cors, "retry-after": String(verdict.retryAfter), "access-control-expose-headers": "Retry-After" });
        }
        if (!pebbles) return send(res, 503, '{"error":"Pebbles is not configured on this server"}', cors);
        // ip: used (hashed, never stored raw) by the WL apply limiter and for sybil review.
        return await pebbles.handle(req, res, { path, url: req.url, cors, ip });
      }
      if (path !== "/") return send(res, 404, '{"error":"not found"}', cors);
      if (req.method !== "POST") return send(res, 405, '{"error":"method not allowed"}', { ...cors, allow: "GET, POST, OPTIONS" });

      stats.inc("requests");
      let text;
      try {
        text = await readBody(req, cfg.bodyLimit);
      } catch (err) {
        return send(res, err.status ?? 400, JSON.stringify({ jsonrpc: "2.0", id: null, error: errorObj(-32600, "request body too large or unreadable") }), {
          ...cors,
          connection: "close",
        });
      }
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        if (!limiter.take(clientIp(req, cfg.clientIpSource), 1, now()).ok) {
          stats.inc("rateLimited");
          return send(res, 429, '{"jsonrpc":"2.0","id":null,"error":{"code":-32005,"message":"rate limited"}}', { ...cors, "retry-after": "1", "access-control-expose-headers": "Retry-After" });
        }
        return send(res, 200, JSON.stringify({ jsonrpc: "2.0", id: null, error: errorObj(-32700, "parse error") }), cors);
      }
      if (Array.isArray(body) && (body.length === 0 || body.length > cfg.batchMax)) {
        limiter.take(clientIp(req, cfg.clientIpSource), Math.min(body.length || 1, cfg.batchMax), now());
        return send(res, 200, JSON.stringify({ jsonrpc: "2.0", id: null, error: errorObj(-32600, `batch must hold 1 to ${cfg.batchMax} requests`) }), cors);
      }

      const cost = Array.isArray(body) ? body.length : 1;
      const verdict = limiter.take(clientIp(req, cfg.clientIpSource), cost, now());
      if (!verdict.ok) {
        stats.inc("rateLimited");
        return send(res, 429, JSON.stringify({ jsonrpc: "2.0", id: null, error: errorObj(-32005, "rate limited") }), {
          ...cors,
          "retry-after": String(verdict.retryAfter),
          "access-control-expose-headers": "Retry-After",
        });
      }
      const out = await answer(body);
      send(res, 200, out, cors);
    } catch (err) {
      if (!res.headersSent) send(res, 500, '{"error":"internal error"}', cors);
      else res.destroy();
      log(JSON.stringify({ t: "error", msg: String(err?.message ?? err).slice(0, 200) }));
    } finally {
      if (path === "/" && req.method === "POST") stats.latency(performance.now() - t0);
    }
  }

  return {
    handler,
    stats,
    cache,
    pool,
    health,
    resolveItems,
    sweep: () => limiter.sweep(now()),
    get head() {
      return head;
    },
  };
}
