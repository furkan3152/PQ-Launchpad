import http from "node:http";
import { createGateway } from "./gateway.js";

/**
 * Pebbles service when DATABASE_URL is set (or opts.pebbles for tests). Loaded lazily, so a
 * gateway without a database never loads pg or viem.
 */
async function pebblesService(cfg, opts, log) {
  if (opts.pebbles !== undefined) return opts.pebbles;
  const k = cfg.pebbles;
  if (!k) return null;
  for (const e of k.errors) log(JSON.stringify({ t: "pebbles", configError: e }));
  if (!k.databaseUrl) {
    log(JSON.stringify({ t: "pebbles", off: "DATABASE_URL is not set; /pebbles/* answers 503" }));
    return null;
  }
  try {
    // A missing dependency (a failed npm ci) disables Pebbles, never the RPC proxy.
    const { createPebbles } = await import("./pebbles/service.js");
    const { createPgStore } = await import("./pebbles/store-pg.js");
    const store = createPgStore({ databaseUrl: k.databaseUrl, poolMax: k.dbPoolMax, log });
    return createPebbles({ cfg: k, store, log });
  } catch (err) {
    log(JSON.stringify({ t: "pebbles", off: String(err?.message ?? err).slice(0, 160) }));
    return null;
  }
}

/** Starts the HTTP server; resolves to { server, gateway, pebbles, port, close }. */
export async function startServer(cfg, opts = {}) {
  const log = opts.log ?? ((line) => console.log(line));
  const pebbles = await pebblesService(cfg, opts, log);
  const gateway = createGateway(cfg, { ...opts, log, pebbles });
  // connectionsCheckingInterval: how often Node enforces the two timeouts below (default 30 s).
  const server = http.createServer({ connectionsCheckingInterval: 2_000, headersTimeout: 10_000, requestTimeout: 20_000 }, gateway.handler);
  // Render's proxy keeps connections open; outlive its idle timeout so it never sends on a closed socket.
  server.keepAliveTimeout = 65_000;
  // Slow clients (slowloris): headers must arrive within 10 s and the whole body within 20 s of
  // the request starting. Idle keep-alive connections are governed by keepAliveTimeout only.
  server.headersTimeout = 10_000;
  server.requestTimeout = 20_000;

  const timers = [];
  if (cfg.logIntervalMs > 0) {
    const t = setInterval(() => {
      const s = gateway.stats.flush();
      const h = gateway.health();
      log(JSON.stringify({ t: "stats", ...s, cacheEntries: h.cache.entries, cacheMB: Math.round(h.cache.bytes / 1048576), rssMB: h.memory.rssMB, head: h.head }));
    }, cfg.logIntervalMs);
    t.unref();
    timers.push(t);
  }
  const sweeper = setInterval(() => gateway.sweep(), 60_000);
  sweeper.unref();
  timers.push(sweeper);

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(cfg.port, cfg.host, () => {
      // The database and indexers start after the server listens; until then /pebbles/* is 503.
      if (pebbles) void pebbles.start();
      const close = () =>
        new Promise((done) => {
          for (const t of timers) clearInterval(t);
          let left = 2;
          const one = () => --left === 0 && done();
          server.close(one);
          server.closeIdleConnections();
          if (pebbles) pebbles.stop().then(one, one);
          else one();
        });
      resolve({ server, gateway, pebbles, port: server.address().port, close });
    });
  });
}
