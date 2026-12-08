/** Configuration from environment variables. See README.md for the meaning of each. */
import { loadPebblesConfig } from "./pebbles/config.js";

export const DEFAULT_UPSTREAM = "https://rpc.mainnet.chain.robinhood.com";
export const DEFAULT_ORIGINS = "https://qwaddle.app,https://www.qwaddle.app,https://qwaddle-testnet.onrender.com,http://localhost:*,http://127.0.0.1:*";

function list(value, fallback) {
  return String(value ?? fallback)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function num(value, fallback) {
  if (value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function loadConfig(env = process.env) {
  const upstreams = list(env.UPSTREAM_URLS, DEFAULT_UPSTREAM);
  upstreams.forEach((u, i) => {
    let url;
    try {
      url = new URL(u); // fail at boot rather than at runtime
    } catch {
      // Never echo the value: it may hold an API key (Node's own error would print it).
      throw new Error(`UPSTREAM_URLS entry ${i + 1} is not a valid URL`);
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`UPSTREAM_URLS entry ${i + 1}: unsupported protocol`);
  });
  return {
    port: num(env.PORT, 8080),
    host: env.HOST || "0.0.0.0",
    allowedOrigins: list(env.ALLOWED_ORIGINS, DEFAULT_ORIGINS),
    upstreams,
    upstreamOrigin: env.UPSTREAM_ORIGIN === "" ? "" : env.UPSTREAM_ORIGIN || "https://qwaddle.app",
    upstreamTimeoutMs: num(env.UPSTREAM_TIMEOUT_MS, 8000),
    upstreamConcurrency: Math.max(1, num(env.UPSTREAM_CONCURRENCY, 64)),
    upstreamQueueMax: num(env.UPSTREAM_QUEUE_MAX, 5000),
    upstreamQueueTimeoutMs: num(env.UPSTREAM_QUEUE_TIMEOUT_MS, 10000),
    upstreamBatchMax: Math.max(1, num(env.UPSTREAM_BATCH_MAX, 50)),
    upstreamRetries: num(env.UPSTREAM_RETRIES, 2),
    breakerThreshold: Math.max(1, num(env.BREAKER_THRESHOLD, 3)),
    breakerCooldownMs: num(env.BREAKER_COOLDOWN_MS, 15000),
    cacheMaxEntries: Math.max(1, num(env.CACHE_MAX_ENTRIES, 20000)),
    cacheMaxBytes: Math.max(1024, num(env.CACHE_MAX_BYTES, 100 * 1024 * 1024)),
    staleIfErrorMs: num(env.STALE_IF_ERROR_MS, 30000),
    swrMs: num(env.SWR_MS, 2000),
    rateRps: num(env.RATE_LIMIT_RPS, 40),
    rateBurst: Math.max(1, num(env.RATE_LIMIT_BURST, 120)),
    upstreamMaxBytes: Math.max(1024, num(env.UPSTREAM_MAX_BYTES, 10 * 1024 * 1024)),
    responseMaxBytes: Math.max(1024, num(env.RESPONSE_MAX_BYTES, 10 * 1024 * 1024)),
    clientIpSource: (env.CLIENT_IP_SOURCE || "auto").toLowerCase(),
    requireLogsAddress: env.REQUIRE_LOGS_ADDRESS !== "0",
    batchMax: 50,
    bodyLimit: 256 * 1024,
    logIntervalMs: num(env.LOG_INTERVAL_MS, 60000),
    pebbles: loadPebblesConfig(env),
  };
}
