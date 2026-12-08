/**
 * Upstream RPC pool: tries the configured URLs in order, fails over on network errors,
 * timeouts, 429 and 5xx, and keeps a circuit breaker per URL. A global semaphore caps the
 * number of upstream requests in flight; callers past the cap wait in a bounded queue.
 *
 * Upstream URLs may hold API keys in their path or query: only the host is ever exposed.
 */

export class UpstreamError extends Error {
  constructor(message, code = -32603) {
    super(message);
    this.code = code;
  }
}

class Semaphore {
  constructor(limit, queueMax, queueTimeoutMs) {
    this.limit = limit;
    this.queueMax = queueMax;
    this.queueTimeoutMs = queueTimeoutMs;
    this.active = 0;
    this.queue = [];
  }

  acquire() {
    if (this.active < this.limit) {
      this.active++;
      return Promise.resolve();
    }
    if (this.queue.length >= this.queueMax) return Promise.reject(new UpstreamError("gateway busy", -32005));
    return new Promise((resolve, reject) => {
      const waiter = { resolve, timer: null };
      waiter.timer = setTimeout(() => {
        const i = this.queue.indexOf(waiter);
        if (i >= 0) this.queue.splice(i, 1);
        reject(new UpstreamError("gateway busy", -32005));
      }, this.queueTimeoutMs);
      this.queue.push(waiter);
    });
  }

  release() {
    const next = this.queue.shift();
    if (next) {
      clearTimeout(next.timer);
      next.resolve(); // the slot passes straight to the next waiter
    } else {
      this.active--;
    }
  }
}

/** Error description safe to show: never the URL or anything that could echo it. */
function describe(err) {
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return "timeout";
  const code = err?.cause?.code ?? err?.code;
  return typeof code === "string" ? code : "network error";
}

/** Body text, or a "too large" error past `max` bytes (a huge getLogs answer must not exhaust memory). */
async function readCapped(res, max) {
  const declared = Number(res.headers.get("content-length"));
  if (declared > max) {
    void res.body?.cancel().catch(() => {});
    throw Object.assign(new Error(), { code: "response too large", tooLarge: true });
  }
  if (!res.body) return "";
  const chunks = [];
  let size = 0;
  for await (const c of res.body) {
    size += c.length;
    if (size > max) {
      throw Object.assign(new Error(), { code: "response too large", tooLarge: true });
    }
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export class UpstreamPool {
  constructor(cfg, { fetchImpl = globalThis.fetch, now = Date.now, onCall = () => {}, onError = () => {} } = {}) {
    this.cfg = cfg;
    this.fetch = fetchImpl;
    this.now = now;
    this.onCall = onCall;
    this.onError = onError;
    this.sem = new Semaphore(cfg.upstreamConcurrency, cfg.upstreamQueueMax, cfg.upstreamQueueTimeoutMs);
    this.upstreams = cfg.upstreams.map((raw) => {
      // fetch() refuses URLs with user:pass@; move them into an Authorization header.
      const u = new URL(raw);
      const headers = { "content-type": "application/json", accept: "application/json" };
      // Providers with a domain allowlist (e.g. Alchemy) check Origin; send the site's origin.
      if (cfg.upstreamOrigin) headers.origin = cfg.upstreamOrigin;
      if (u.username || u.password) {
        headers.authorization = "Basic " + Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString("base64");
        u.username = "";
        u.password = "";
      }
      return { url: u.toString(), headers, host: u.host, failures: 0, openUntil: 0, calls: 0, errors: 0, lastError: null, lastErrorAt: 0 };
    });
  }

  /** Healthy upstreams in order; if every breaker is open, all of them, soonest-to-close first. */
  candidates() {
    const t = this.now();
    const closed = this.upstreams.filter((u) => u.openUntil <= t);
    if (closed.length) return closed;
    return [...this.upstreams].sort((a, b) => a.openUntil - b.openUntil);
  }

  /** POSTs `payload` (a request object or array) and returns the parsed JSON answer. */
  async send(payload) {
    await this.sem.acquire();
    try {
      const body = JSON.stringify(payload);
      let lastReason = "no upstream";
      const started = this.now();
      for (let round = 0; round <= this.cfg.upstreamRetries; round++) {
        // A retry only when there is time left: browsers give up after about 10 s.
        if (round > 0 && this.now() - started > this.cfg.upstreamTimeoutMs / 2) break;
        if (round > 0) await new Promise((r) => setTimeout(r, 200 * round + Math.random() * 300)); // back off, with jitter
        const json = await this.tryAll(body, (reason) => (lastReason = reason));
        if (json !== undefined) return json;
      }
      throw new UpstreamError(`upstream unavailable (${lastReason})`);
    } finally {
      this.sem.release();
    }
  }

  /** One pass over the candidates; the parsed answer, or undefined if every one failed. */
  async tryAll(body, onFail) {
    for (const u of this.candidates()) {
      u.calls++;
      this.onCall();
      try {
        const res = await this.fetch(u.url, {
          method: "POST",
          headers: u.headers,
          body,
          signal: AbortSignal.timeout(this.cfg.upstreamTimeoutMs),
        });
        // 401/403/404: a bad or exhausted key or a wrong URL; another upstream may still work.
        if (res.status === 429 || res.status >= 500 || res.status === 401 || res.status === 403 || res.status === 404) {
          void res.body?.cancel().catch(() => {});
          throw Object.assign(new Error(), { code: `HTTP ${res.status}` });
        }
        const text = await readCapped(res, this.cfg.upstreamMaxBytes ?? 10 * 1024 * 1024);
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          throw Object.assign(new Error(), { code: `bad JSON (HTTP ${res.status})` });
        }
        u.failures = 0;
        u.openUntil = 0;
        return json;
      } catch (err) {
        // Too large is the request's fault, not the upstream's: no breaker, no failover, no retry.
        if (err?.tooLarge) throw new UpstreamError("upstream answer too large; ask for a smaller range", -32005);
        const lastReason = describe(err);
        u.errors++;
        u.failures++;
        u.lastError = lastReason;
        u.lastErrorAt = this.now();
        if (u.failures >= this.cfg.breakerThreshold) u.openUntil = this.now() + this.cfg.breakerCooldownMs;
        this.onError(u.host, lastReason);
        onFail(lastReason);
      }
    }
    return undefined;
  }

  status() {
    const t = this.now();
    return {
      upstreams: this.upstreams.map((u) => ({
        host: u.host,
        healthy: u.openUntil <= t,
        consecutiveFailures: u.failures,
        calls: u.calls,
        errors: u.errors,
        lastError: u.lastError,
        lastErrorAgoSec: u.lastErrorAt ? Math.round((t - u.lastErrorAt) / 1000) : null,
      })),
      inFlight: this.sem.active,
      queued: this.sem.queue.length,
    };
  }
}
