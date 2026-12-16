# qwaddle-rpc: read-only JSON-RPC gateway

A small Node 22 server (`node:http`, global `fetch`). It sits
between the Qwaddle site and the Robinhood Chain RPC (chain 4663). It answers reads from a
short cache. When many users send the same request at the same time, it makes one upstream
call and shares the answer, so the number of upstream calls stays about the same as the
number of users grows.

The same server also hosts the **Pebbles** XP API under `/pebbles/*` (see [Pebbles](#pebbles-xp) below).
The RPC proxy itself needs no dependencies; `pg`, `viem` and `@openzeppelin/merkle-tree` are
loaded only when `DATABASE_URL` is set.

```
npm ci
npm test               # unit tests (node:test), no database needed
node server.js         # PORT=8080 by default; listens on 0.0.0.0
```

## Endpoints

- `POST /`: JSON-RPC 2.0, single requests or batches (1 to 50 items). Body limit 256 KB. Answers keep the request ids and order.
- `GET /health`: always 200. Returns upstream status (host only), chain head, cache size, totals and memory.
- `OPTIONS`: CORS preflight.
- `/pebbles/*`: the Pebbles XP API (below).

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
- **CORS:** `ALLOWED_ORIGINS` is a comma-separated list. Default: `https://qwaddle.app,https://www.qwaddle.app,https://qwaddle-testnet.onrender.com,http://localhost:*,http://127.0.0.1:*`. `:*` matches any port. Allowed origins are reflected back with `Vary: Origin`. Any other browser origin gets 403. Requests without an `Origin` header, such as tools and curl, are allowed but still rate-limited.

## Logs

Once a minute (`LOG_INTERVAL_MS`) the gateway writes one JSON line with: requests, items, hits, misses
(upstream fetches started), coalesced, swr, stale, upstreamCalls, upstreamErrors, lagRetries,
rateLimited, rejected, p50/p95/p99 latency in ms, cache size and RSS. Request bodies and IPs are never
logged. On SIGTERM the gateway stops accepting connections, finishes the requests in flight
and exits within 10 s.

## Deploy on Render

Create a web service with runtime Node, root directory `gateway`, build command `npm ci` and
start command `node server.js`. (`npm ci` now installs the Pebbles dependencies; the old
`npm ci || true` would hide a failed install, so change it in `/render.yaml` too.) Set the health check path to `/health`. Render sets `PORT` itself.
See `render-snippet.yaml` for the blueprint entry. Set `UPSTREAM_URLS` in the dashboard, since it
may hold a key. If it is left empty, the gateway uses the public Robinhood Chain RPC.

## Load test

```
NODE_PATH=$(npm root -g) node loadtest/capture.mjs https://qwaddle.app 50 > loadtest/captured.json  # needs Playwright
node loadtest/run.mjs http://127.0.0.1:8080 500 20 120 5   # users, poll s, duration s, ramp s
```

`UPSTREAM_ORIGIN` (default `https://qwaddle.app`, empty to disable): sent as the `Origin` header on upstream requests, so a provider key restricted to the site's domain (Alchemy domain allowlist) accepts the gateway's server-side calls.

## Pebbles XP

Pebbles (penguins gift pebbles to each other) are Qwaddle's points. The gateway indexes the vault and
factory events of each configured chain into Postgres and awards Pebbles per wallet. A wallet
is the **cosigner** of a PQ account (the ordinary ECDSA wallet that sends its transactions),
lowercased; Pebbles are kept per `(chainId, wallet)`. Every award is one row in `pebbles_ledger`
(wallet, chain, kind, points, ref = `txHash:logIndex` / `referral:<wallet>` / `admin:<uuid>`,
event time, block), so every total is an auditable `SUM`. The admin panel stores and manages
these wallets (bans, adjustments, claim lists for the mainnet allowlist).

### Environment

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | Postgres connection string (Neon). Unset: `/pebbles/*` answers 503, the RPC proxy works as before. TLS with a verified certificate is used unless the host is `localhost` (`PEBBLES_DB_SSL=0/1` forces it off/on); a `sslmode` in the URL is ignored. |
| `PEBBLES_CHAINS` | JSON list of chains to index (exact production value below). Each entry needs `vault`, `factory` and `deployBlock`, or a `deployment` URL of the site's `deployments/<chainId>.json` (inline values win, and an entry with all three inline is never re-checked). Optional `startBlock`. The `rpc` may hold a key: logs show its host only. Unset: no indexing (the API still serves what is stored). The chain named `testnet` is the season chain; the first entry is the default `chain` of the API. |
| `PEBBLES_TESTNET_CUTOFF` | End of season `testnet1`, unix seconds. Default `1797537600` (2026-12-17 20:00 UTC). |
| `ADMIN_WALLETS` | Comma list of admin wallet addresses. |
| `ADMIN_TOKEN_SECRET` | HMAC key for admin tokens, at least 32 characters. Unset, short, or no `ADMIN_WALLETS`: every `/pebbles/admin/*` route answers 503. |
| `WL_OPEN_TS`, `WL_CLOSE_TS` | Genesis WL application window, unix seconds. `WL_OPEN_TS` unset: open now; `WL_CLOSE_TS` default `1797537600` (2026-12-17 20:00 UTC). |
| `WL_X_ACCOUNT` (`QwaddlePad`), `WL_TWEET_ID` (`2131776913291063634`) | X account to follow and the Genesis WL post to like, repost and reply to, shown by `GET /pebbles/wl/config`. A bad value of any `WL_*` variable is reported in admin `status` errors and keeps applications closed. |
| `PEBBLES_CHUNK_BLOCKS` (2000), `PEBBLES_CONFIRMATIONS` (20), `PEBBLES_POLL_MS` (15000), `PEBBLES_CHUNK_PAUSE_MS` (300), `PEBBLES_CURSOR_FLUSH_MS` (600000), `PEBBLES_DEPLOYMENT_RECHECK_MS` (600000), `PEBBLES_RPC_TIMEOUT_MS` (15000), `PEBBLES_CACHE_MS` (10000), `PEBBLES_DB_POOL_MAX` (4), `PEBBLES_SEASON_CHAIN` | Tuning. |

**`PEBBLES_CHAINS` to use in production** (one line; both chains read their addresses from the
site's deployment file and re-read it every `PEBBLES_DEPLOYMENT_RECHECK_MS`, so a redeploy is
followed without changing the env):

```
[{"chainId":46630,"name":"testnet","rpc":"https://rpc.testnet.chain.robinhood.com","deployment":"https://qwaddle-testnet.onrender.com/deployments/46630.json"},{"chainId":4663,"name":"mainnet","rpc":"https://rpc.mainnet.chain.robinhood.com","deployment":"https://qwaddle.app/deployments/4663.json"}]
```

### Rules (`src/pebbles/rules.js`, one place to tune)

| Action (event) | Pebbles | Limits |
|---|---|---|
| Open a PQ account (`AccountOpened`) | +50 | once per wallet per chain |
| Mint (`NftMinted`, any collection, any price) | +10 per item | 30 items per wallet per UTC day; free reserve mints (team `reserveMint`, and the legacy Merkle `claimReserve` of older deployments, seen by their `ReserveMinted` / `ReserveClaimed` log in the same tx) never count. Paid GTD mints (`claimMint`, logged as `ClaimMinted`) count like any paid mint |
| List (`Listed`) | +2 | 10 listings per wallet per UTC day |
| Buy / sell (`Sold`) | +15 buyer, +15 seller | nothing if both sides are the same account or the same wallet, or the seller's wallet paid; price ≥ 0.0001 ETH; 3 earning trades per wallet pair per UTC day; 300 trade Pebbles per wallet per UTC day |
| Launch a collection (`CollectionCreated`) | +200 | first 3 launches per wallet per chain |
| Your collection minted by another wallet | +2 per item | 500 Pebbles per collection |
| Burn a launch pass for a credit (`LaunchCreditEarned`) | +20 | |
| Referral | referrer +100, referred +25 | once per referred wallet, when it has an open PQ account **and** a mint or an earning trade; a referrer is paid for its first 25 qualifying referred wallets per chain only (`referralsPaidPerReferrer`), later ones still get their own +25 |

Days are UTC days of the block time. The wallet of an account is its cosigner at the time of
the event (`AccountOpened`, then `CosignerChanged`). A mint earns for the cosigner of the
account the items were minted into. Banned wallets keep their rows but are left out of the
leaderboard, the CSV export and claim lists.

**Referrals.** Every wallet has an 8-character code (Crockford base32 of `keccak256("qwaddle-referral:" + wallet)`);
a code works once its wallet has opened a PQ account on that chain. A wallet binds one referrer,
once, before opening its account or within 24 h after, by signing (EIP-191 `personal_sign`):

```
Qwaddle referral
Chain: 46630
Wallet: 0x…            (the signing wallet)
Referrer: ABCD1234
Issued: 2026-12-08T12:00:00.000Z   (at most 10 min old, 2 min in the future)
```

Self-referrals and cycles are refused. A replay of the same signed message is harmless (the
bind is already set). The window is checked again at payout: a bind accepted while the indexer
had not yet seen the account, but made more than 24 h after the account opened, never pays.

### Indexer

One loop per chain: `eth_getLogs` over the vault and factory (all needed event topics in one call)
in chunks of `PEBBLES_CHUNK_BLOCKS`, only up to `head - PEBBLES_CONFIRMATIONS`, so a reorg of the
last blocks never reaches the database. For mints it also reads `ReserveMinted` and (legacy) `ReserveClaimed` of the minted
collections; `ClaimMinted` is not read, so a GTD mint earns like a public mint. Blocks with events get their timestamp (`eth_getBlockByNumber`, 4 at a time). A
chunk with events is one database transaction together with the cursor, and every event is
applied at most once (`pebbles_seen` on `chainId, txHash, logIndex`), so a crash or two instances
running at once during a deploy never double count. Empty chunks only move the cursor in memory;
it is written every `PEBBLES_CURSOR_FLUSH_MS` and at shutdown. A refused range is halved (down to
50 blocks); errors back off from 5 s to 5 min. It talks to the chain RPC directly, one request
at a time, so it does not load the gateway's own upstream. The chain id is checked at start.

There is one cursor per deployment (`vault|factory`) of a chain. With a `deployment` URL the file
is re-read every `PEBBLES_DEPLOYMENT_RECHECK_MS`; when the testnet is redeployed (new vault or
factory) the indexer switches to it and scans it from its own `deployBlock`, even if that is below
the old deployment's cursor. Awards from the old deployment stay in the ledger (Pebbles are per
wallet and chain, so a wallet that already opened an account or used its 3 counted launches
there does not earn them again).

To re-index from scratch, stop the service and drop the indexer's `pebbles_*` tables (they are
recreated at boot); bans, lists and snapshots are lost with them, so export first. **Never drop
`pebbles_wl` or `pebbles_wl_history`** (Genesis WL applications): database triggers refuse any
`DELETE` or `TRUNCATE` on them, but not a `DROP`.

### Public API

All JSON, same CORS and per-IP rate limit as the RPC (1 token per request); no IPs are logged.
`chain` defaults to the first chain in `PEBBLES_CHAINS`; `season=testnet1` counts only events before
`PEBBLES_TESTNET_CUTOFF` (later events still earn Pebbles, all-time totals include them).

- `GET /pebbles/config`: rules, chains, seasons (with the cutoff), message templates.
- `GET /pebbles/status`: indexer cursor, head and lag per chain.
- `GET /pebbles/leaderboard?chain=46630&season=testnet1&limit=100&offset=0` → `[{rank, wallet, pebbles}]` (limit ≤ 500; total in `X-Total-Count`). Order: Pebbles, then whoever got there first (older last award), then address.
- `GET /pebbles/wallet/:address?chain=&season=` → `{pebbles, rank, breakdown, referralCode, referredBy, referralPaid, openedAt, canBindReferral, bindDeadline, banned, recent}`.
- `POST /pebbles/referral` `{message, signature}` → binds (see above). 400 bad/stale/self/cycle, 401 wrong signer, 404 unknown code, 409 already bound or window passed.
- `GET /pebbles/claim/:snapshotId/:address` → `{root, eligible, proof}` for a **finalized** snapshot.

**Genesis WL.** Applicants follow `WL_X_ACCOUNT`, like and reply to the post `WL_TWEET_ID`, post
their WL card on X, then send the wallet they will mint with (typed in: no wallet connection and
no signature), their X handle and the two post links. Older clients may still send a signed body
(EIP-191 `personal_sign`, at most 10 min old, 2 min in the future) instead of `wallet`:

```
Qwaddle Genesis WL
Wallet: 0x…            (the signing wallet, lowercase)
X: @handle
Issued: 2026-12-12T12:00:00.000Z
```

The team reviews every application by hand; approved wallets are written to the claims list `wl`
(admin `wl/sync-list`) and, with the same wallet, mint up to 2 Genesis (paid, the 0.00048 ETH
platform fee per item, i.e. the mint price) with `claimMint` in the GTD window, 13:30–14:30 UTC.

- `GET /pebbles/wl/config` → `{open, opensAt|null, closesAt, account, tweetId, message}` (`message`: the legacy signed template above).
- `POST /pebbles/wl/apply` `{wallet, xHandle, shareUrl, replyUrl}` (body ≤ 8 KiB). `wallet`: `0x` + 40 hex (any case, stored lowercase; not the zero address). `xHandle`: 1-15 of `A-Za-z0-9_`, a leading `@` is dropped; `shareUrl` (the card quote) and `replyUrl` (the reply to the WL post) must be two different posts of that handle on `https://(www.|mobile.)?(x|twitter).com/<handle>/status/<id>`, stored as `https://x.com/<handle>/status/<id>`. Legacy body: `{message, signature, xHandle, shareUrl, replyUrl}` (`wallet` optional and must equal the message's), where `xHandle` must equal the handle in the message (any case) and the signer must be the message's wallet; `message`/`signature` are stored as empty strings for unsigned applications. → `{ok, application: {wallet, xHandle, status, createdAt, updatedAt}}` (unix seconds). Re-applying while `pending` updates the links; without a signature only with the same X handle as stored (any case), so nobody can take over another wallet's application (a signed re-apply may change the handle). 400 bad wallet/message/handle/links, stale or future time; 401 signer ≠ wallet (legacy body); 403 `WL applications are closed` (outside `opensAt ≤ now < closesAt`); 409 `already reviewed` (approved or rejected), `this wallet already applied with another X account` (unsigned re-apply with another handle) or `this X account already applied with another wallet` (one X account per live wallet application, enforced by a partial unique index on non-rejected rows: rejecting a squatter frees the handle); 413 body too large; 429 more than 30 apply calls from one IP in an hour (on top of the global limiter); 503 a bad `WL_*` setting.
- `GET /pebbles/wl/application/:wallet` → `{wallet, xHandle, status, createdAt, updatedAt}`, 404 `no application`.

Applications live in `pebbles_wl` (one row per wallet) and every apply, update and review is also
appended to `pebbles_wl_history`; there is no delete route and triggers refuse `DELETE`/`TRUNCATE`
on both (and any `UPDATE` of the history). The raw IP is never stored: `ip_hash` is the first 12 hex
chars of HMAC-SHA256(`ADMIN_TOKEN_SECRET`, IP), so admins can see applications from one network.

### Admin API (`/pebbles/admin/*`)

Log in by signing `Qwaddle admin\nIssued: <ISO time>\nNonce: <16-128 random chars [A-Za-z0-9_-]>`
with a wallet in `ADMIN_WALLETS` and `POST /pebbles/admin/login {message, signature}`. The answer
holds a token valid for 30 min (`Authorization: Bearer <token>`); nonces are single-use, messages
at most 10 min old. A token stops working when its wallet leaves `ADMIN_WALLETS`. Every change
is written to `pebbles_audit`.

- `GET me`, `GET status`, `GET audit?limit=`
- `GET wallets?chain=&season=&q=<part of address>&banned=include|exclude|only&limit=&offset=` → totals and breakdowns
- `GET wallet/:address`, `GET export.csv?chain=&season=` (banned left out)
- `GET bans`, `POST ban {wallet, reason}`, `POST unban {wallet}` (bans apply on every chain)
- `POST adjust {chain, wallet, points (±), reason, inSeason?}`: a ledger row of kind `admin`; `inSeason: true` dates it inside season testnet1 even after the cutoff
- `GET lists?chain=`, `POST lists {chain, label, addresses}`: set or replace an event winners list (empty list deletes it)
- `POST claimlist {chain?, season = "testnet1", top = 111, labels? (default none), excludeLabels? (default none; a list cannot be in both), name?}`: every unbanned address of the `labels` lists (taken first), plus the best `top` unbanned leaderboard wallets with Pebbles > 0 that are not already in, skipping every wallet on an `excludeLabels` list; deduplicated. The Genesis plan is the GTD list = the top 111 by testnet Pebbles plus every approved WL wallet (any number): `wl/sync-list`, then `POST claimlist {labels: ["wl"]}` and check that `count` == 111 + the number of approved WL wallets (the top 111 are taken among wallets not already on `wl`, so a WL wallet that is also in the testnet top 111 lets the next leaderboard wallet in). Every listed wallet may mint up to 2, paid, with `claimMint` in the GTD window; the team's 111 reserve is minted with `reserveMint` at 13:00 UTC and is not in the list. Returns the addresses, the Merkle root and every proof, computed exactly like OpenZeppelin `StandardMerkleTree.of(addresses.map(a => [a]), ["address"])` (on-chain: `MerkleProof.verify(proof, root, keccak256(bytes.concat(keccak256(abi.encode(account)))))`), and stores it as a draft snapshot.
- `GET wl?status=pending|approved|rejected&q=<part of wallet or handle>&limit=100&offset=0` → `{total, counts: {pending, approved, rejected}, rows: [{wallet, xHandle, status, createdAt, updatedAt, shareUrl, replyUrl, note, reviewedBy, reviewedAt, ipHash, sameIp, pebbles, banned}]}`, oldest first (limit ≤ 1000). `total` counts the filtered rows, `counts` all applications; `sameIp` = applications sharing the `ipHash`; `pebbles` = testnet season total (null if none); `banned` from bans.
- `POST wl/review {wallets: [≤ 500], status: pending|approved|rejected, note? (≤ 200; omitted keeps the note, "" clears it)}` → `{ok, updated}`; 409 (nothing changed) when un-rejecting would put two live applications on one X handle
- `GET wl/export.csv`: every application, every column above (`wl-applications.csv`; text cells starting with `= + - @` are prefixed with `'`)
- `POST wl/sync-list {}`: writes every approved wallet to the claims list `wl` of the testnet season chain (replacing it; no approved wallets deletes the list) → `{ok, label: "wl", chainId, count}`. Include it in a claim list with `POST claimlist {labels: ["wl"], …}`.
- `GET snapshots?chain=`, `GET snapshots/:id?proofs=1`, `POST snapshots/:id/finalize` (immutable afterwards; a database trigger refuses any change), `POST snapshots/:id/delete` (drafts only)

### Tests against Postgres

`npm test` runs every Pebbles test against an in-memory store. To run them against a real Postgres
too (the same tests, the same assertions), point `PEBBLES_TEST_DATABASE_URL` at a **throwaway**
database (its `pebbles_*` tables are dropped) and run them one file at a time:

```
PEBBLES_TEST_DATABASE_URL=postgres://user@127.0.0.1:5432/pebblestest npm run test:pg
```
