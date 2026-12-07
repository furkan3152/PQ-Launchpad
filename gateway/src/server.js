import http from "node:http";
import { createGateway } from "./gateway.js";

/** Starts the HTTP server; resolves to { server, gateway, port, close }. */
export function startServer(cfg, opts = {}) {
  const log = opts.log ?? ((line) => console.log(line));
  const gateway = createGateway(cfg, { ...opts, log });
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
      const close = () =>
        new Promise((done) => {
          for (const t of timers) clearInterval(t);
          server.close(() => done());
          server.closeIdleConnections();
        });
      resolve({ server, gateway, port: server.address().port, close });
    });
  });
}
