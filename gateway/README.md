# qwaddle-rpc: read-only JSON-RPC gateway

A small Node 22 server with no runtime dependencies (`node:http`, global `fetch`). It sits
between the Qwaddle site and the Robinhood Chain RPC (chain 4663). It answers reads from a
short cache. When many users send the same request at the same time, it makes one upstream
call and shares the answer, so the number of upstream calls stays about the same as the
number of users grows.

```
npm test               # unit tests (node:test)
node server.js         # PORT=8080 by default; listens on 0.0.0.0
```

## Endpoints

- `POST /`: JSON-RPC 2.0, single requests or batches (1 to 50 items). Body limit 256 KB. Answers keep the request ids and order.
- `GET /health`: always 200. Returns upstream status (host only), chain head, cache size, totals and memory.
- `OPTIONS`: CORS preflight.

Only these read methods are allowed: `eth_chainId net_version eth_blockNumber eth_call eth_getLogs
eth_getBalance eth_getCode eth_getStorageAt eth_getTransactionCount eth_getTransactionByHash
eth_getTransactionReceipt eth_getBlockByNumber eth_getBlockByHash eth_gasPrice
eth_maxPriorityFeePerGas eth_feeHistory eth_estimateGas`. Any other method (sends, signing,
`debug_*`, `admin_*`, filters, subscriptions) gets error -32601 and is never forwarded.
Wallets must keep sending transactions to the chain RPC directly. `eth_getLogs` must name an
`address`; set `REQUIRE_LOGS_ADDRESS=0` to turn that check off.

## Caching

The cache key is the method plus the params as canonical JSON: keys sorted, hex in lower
case, block numbers without leading zeros, and an omitted block tag stored as `latest`.

| Method | Lifetime |
|---|---|
| eth_chainId, net_version | 1 h |
| eth_getCode | 60 s |
| eth_blockNumber | 1 s |
| eth_call / getBalance / getTransactionCount / getStorageAt | 2 s at latest/pending; 1 h at an explicit block number or hash |
| eth_getLogs | 1 h if `toBlock` is a number at least 64 blocks below the head; otherwise 2 s |
| eth_getTransactionReceipt / ByHash | 1 h once mined; 1 s while null or pending |
| eth_getBlockByNumber | 1 h for a number; 1 s for latest |
| gas price / fee methods | 3 s |
| eth_estimateGas | not cached (identical calls in flight are still shared) |

- **Coalescing:** N identical requests in flight cause 1 upstream call.
- **Stale-while-revalidate (`SWR_MS`, 2 s):** a "latest"-type answer that expired less than 2 s ago is served at once while one background refresh runs. Receipts and transactions never use this, so a wallet waiting for a receipt sees it as soon as the node has it.
- **Stale-if-error (`STALE_IF_ERROR_MS`, 30 s):** if the upstream fails (transport error, or a JSON-RPC rate-limit/overload/internal error), a result that expired less than 30 s ago is served instead of an error.
- **Errors:** reverts are cached for 1 s. Other JSON-RPC errors and transport errors are not cached. "Beyond current head" or "unsupported block number" errors, which come from a node a block behind, get one retry after 600 ms.
- **Memory:** an LRU cache with at most `CACHE_MAX_ENTRIES` entries (20000) and `CACHE_MAX_BYTES` bytes (100 MB). A single answer larger than 1/8 of the byte limit is not cached.

## Upstreams

`UPSTREAM_URLS` is a comma-separated list. The default is `https://rpc.mainnet.chain.robinhood.com`.
URLs are tried in order. The gateway moves to the next one on a network error, an 8 s timeout,
HTTP 429 or a 5xx answer. After 3 failures in a row, a URL's circuit breaker opens for 15 s.
When every URL fails, the whole pass is retried up to `UPSTREAM_RETRIES` (2) times, with a short
back-off, as long as less than half the timeout has passed. Cheap cache misses of one client request go
upstream as a single batch; `eth_getLogs` and calls with state overrides go on their own, so
cheap reads that other clients wait on never wait for a slow scan. If the upstream refuses a batch,
its items are sent one at a time (unless it refused with a rate-limit error). HTTP 401/403/404
also move on to the next URL (a bad or exhausted key). `https://user:pass@host` URLs are sent
with an Authorization header. Upstream params are the canonical ones the cache key is built
from, so two requests that share a cache entry always send the same thing upstream.
At most `UPSTREAM_CONCURRENCY` (64) upstream requests run at once. Up to `UPSTREAM_QUEUE_MAX`
(5000) more wait in a queue, each for at most 10 s, then get error -32005. URLs can hold API
keys, so logs and `/health` show only the host.

## Limits

- **Rate limit:** a token bucket per client IP, `RATE_LIMIT_RPS` (40/s) with `RATE_LIMIT_BURST` (120). Each batch item counts as one. Over the limit, the client gets HTTP 429 with `Retry-After`. `RATE_LIMIT_RPS=0` turns the limit off.
- **Client IP (`CLIENT_IP_SOURCE`):** `auto` (default) uses `CF-Connecting-IP` when present (set by Cloudflare at Render's edge, which a client cannot forge), otherwise the first `X-Forwarded-For` hop. The first XFF hop can be forged by a client, so if `CF-Connecting-IP` turns out to be absent on Render, a script could use a fake IP per request to get around the per-IP limit; the global concurrency cap and the cache still protect the upstream. Other options: `xff-first`, `xff-last`, `socket`, or `header:<name>`. Check which headers arrive after deploying.
- **Sizes:** an upstream answer larger than `UPSTREAM_MAX_BYTES` (10 MB) and a client answer larger than `RESPONSE_MAX_BYTES` (10 MB) are replaced with error -32005, so a huge log scan cannot exhaust the 512 MB instance.
- **Slow clients:** request headers must arrive within 10 s and the whole request within 20 s; idle keep-alive connections close after 65 s.
- **Malformed bodies** (parse errors, empty or oversized batches) also use the client's rate-limit tokens.
- **CORS:** `ALLOWED_ORIGINS` is a comma-separated list. Default: `https://qwaddle.app,https://www.qwaddle.app,http://localhost:*,http://127.0.0.1:*`. `:*` matches any port. Allowed origins are reflected back with `Vary: Origin`. Any other browser origin gets 403. Requests without an `Origin` header, such as tools and curl, are allowed but still rate-limited.

## Logs

Once a minute (`LOG_INTERVAL_MS`) the gateway writes one JSON line with: requests, items, hits, misses
(upstream fetches started), coalesced, swr, stale, upstreamCalls, upstreamErrors, lagRetries,
rateLimited, rejected, p50/p95/p99 latency in ms, cache size and RSS. Request bodies and IPs are never
logged. On SIGTERM the gateway stops accepting connections, finishes the requests in flight
and exits within 10 s.

## Deploy on Render

Create a web service with runtime Node, root directory `gateway`, build command `npm ci || true` and
start command `node server.js`. Set the health check path to `/health`. Render sets `PORT` itself.
See `render-snippet.yaml` for the blueprint entry. Set `UPSTREAM_URLS` in the dashboard, since it
may hold a key. If it is left empty, the gateway uses the public Robinhood Chain RPC.

## Load test

```
NODE_PATH=$(npm root -g) node loadtest/capture.mjs https://qwaddle.app 50 > loadtest/captured.json  # needs Playwright
node loadtest/run.mjs http://127.0.0.1:8080 500 20 120 5   # users, poll s, duration s, ramp s
```

`UPSTREAM_ORIGIN` (default `https://qwaddle.app`, empty to disable): sent as the `Origin` header on upstream requests, so a provider key restricted to the site's domain (Alchemy domain allowlist) accepts the gateway's server-side calls.
