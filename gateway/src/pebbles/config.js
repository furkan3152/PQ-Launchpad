/**
 * Pebbles configuration from the environment (see README.md). No dependencies, so the RPC
 * gateway can read it without loading the Pebbles code. A bad value disables the part it
 * belongs to and is reported in `errors`; it never stops the RPC proxy from starting.
 */
export const DEFAULT_TESTNET_CUTOFF = 1797537600; // 2026-12-17 20:00 UTC
const ADDR = /^0x[0-9a-fA-F]{40}$/;
/** Genesis WL campaign defaults: applications close with the testnet season. */
export const DEFAULT_WL_CLOSE = 1797537600; // 2026-12-17 20:00 UTC
export const DEFAULT_WL_ACCOUNT = "QwaddlePad";
export const DEFAULT_WL_TWEET_ID = "2131776913291063634";
export const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;

function num(v, fallback, min = 0) {
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= min ? n : fallback;
}

function httpUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** One PEBBLES_CHAINS entry: { chainId, name, rpc, deployment? , vault?, factory?, deployBlock?, startBlock? } */
function parseChain(c, i) {
  const where = `PEBBLES_CHAINS[${i}]`;
  if (!c || typeof c !== "object") throw new Error(`${where} is not an object`);
  const chainId = Number(c.chainId);
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error(`${where}.chainId is invalid`);
  if (!httpUrl(c.rpc)) throw new Error(`${where}.rpc is not an http(s) URL`); // value not echoed: may hold a key
  if (c.deployment !== undefined && !httpUrl(c.deployment)) throw new Error(`${where}.deployment is not an http(s) URL`);
  for (const k of ["vault", "factory"]) if (c[k] !== undefined && !ADDR.test(c[k])) throw new Error(`${where}.${k} is not an address`);
  for (const k of ["deployBlock", "startBlock"])
    if (c[k] !== undefined && !(Number.isSafeInteger(Number(c[k])) && Number(c[k]) >= 0)) throw new Error(`${where}.${k} is invalid`);
  const inline = c.vault && c.factory && c.deployBlock !== undefined;
  if (!inline && !c.deployment) throw new Error(`${where} needs vault, factory and deployBlock, or a deployment URL`);
  return {
    chainId,
    name: typeof c.name === "string" && c.name ? c.name.slice(0, 32) : String(chainId),
    rpc: c.rpc,
    deployment: c.deployment,
    vault: c.vault?.toLowerCase(),
    factory: c.factory?.toLowerCase(),
    deployBlock: c.deployBlock === undefined ? undefined : Number(c.deployBlock),
    startBlock: c.startBlock === undefined ? undefined : Number(c.startBlock),
  };
}

/**
 * WL_OPEN_TS (unset: open now), WL_CLOSE_TS, WL_X_ACCOUNT, WL_TWEET_ID. A bad value is reported
 * in `errors` and sets `disabled`: applications are then refused (never opened by accident).
 */
function parseWl(env, errors) {
  const problems = [];
  const ts = (name, fallback) => {
    const v = env[name];
    if (v === undefined || v === "") return fallback;
    const n = Number(v);
    if (!/^\d{1,12}$/.test(String(v).trim()) || !Number.isSafeInteger(n) || n <= 0) {
      problems.push(`${name} is not a unix time in seconds`);
      return fallback;
    }
    return n;
  };
  const opensAt = ts("WL_OPEN_TS", null);
  const closesAt = ts("WL_CLOSE_TS", DEFAULT_WL_CLOSE);
  if (opensAt !== null && closesAt <= opensAt) problems.push("WL_CLOSE_TS must be after WL_OPEN_TS");
  let account = env.WL_X_ACCOUNT ? String(env.WL_X_ACCOUNT).trim().replace(/^@/, "") : DEFAULT_WL_ACCOUNT;
  if (!HANDLE_RE.test(account)) {
    problems.push("WL_X_ACCOUNT is not an X handle");
    account = DEFAULT_WL_ACCOUNT;
  }
  let tweetId = env.WL_TWEET_ID ? String(env.WL_TWEET_ID).trim() : DEFAULT_WL_TWEET_ID;
  if (!/^\d{1,25}$/.test(tweetId)) {
    problems.push("WL_TWEET_ID is not a post id");
    tweetId = DEFAULT_WL_TWEET_ID;
  }
  errors.push(...problems);
  return { opensAt, closesAt, account, tweetId, disabled: problems.length ? problems[0] : null };
}

export function loadPebblesConfig(env = process.env) {
  const errors = [];
  let chains = [];
  if (env.PEBBLES_CHAINS) {
    try {
      const raw = JSON.parse(env.PEBBLES_CHAINS);
      if (!Array.isArray(raw)) throw new Error("PEBBLES_CHAINS must be a JSON array");
      chains = raw.map(parseChain);
      if (new Set(chains.map((c) => c.chainId)).size !== chains.length) throw new Error("PEBBLES_CHAINS has a chain twice");
    } catch (err) {
      errors.push(err instanceof SyntaxError ? "PEBBLES_CHAINS is not valid JSON" : err.message);
      chains = [];
    }
  }
  const adminWallets = new Set();
  for (const w of String(env.ADMIN_WALLETS ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    if (ADDR.test(w)) adminWallets.add(w.toLowerCase());
    else errors.push("ADMIN_WALLETS holds an entry that is not an address");
  }
  const secret = env.ADMIN_TOKEN_SECRET ?? "";
  let adminDisabled = null;
  if (!secret) adminDisabled = "ADMIN_TOKEN_SECRET is not set";
  else if (secret.length < 32) adminDisabled = "ADMIN_TOKEN_SECRET is shorter than 32 characters";
  else if (!adminWallets.size) adminDisabled = "ADMIN_WALLETS is empty";
  const testnet = chains.find((c) => c.name === "testnet");
  const cutoff = num(env.PEBBLES_TESTNET_CUTOFF, DEFAULT_TESTNET_CUTOFF, 1);
  return {
    databaseUrl: env.DATABASE_URL || "",
    chains,
    seasons: { testnet1: { chainId: num(env.PEBBLES_SEASON_CHAIN, testnet?.chainId ?? 46630, 1), endTs: cutoff } },
    adminWallets,
    adminSecret: adminDisabled ? "" : secret,
    adminDisabled,
    adminTokenTtlSec: 30 * 60,
    chunkBlocks: Math.max(10, num(env.PEBBLES_CHUNK_BLOCKS, 2000)),
    confirmations: num(env.PEBBLES_CONFIRMATIONS, 20),
    pollMs: Math.max(1000, num(env.PEBBLES_POLL_MS, 15_000)),
    chunkPauseMs: num(env.PEBBLES_CHUNK_PAUSE_MS, 300),
    cursorFlushMs: num(env.PEBBLES_CURSOR_FLUSH_MS, 10 * 60_000),
    deploymentRecheckMs: num(env.PEBBLES_DEPLOYMENT_RECHECK_MS, 10 * 60_000),
    rpcTimeoutMs: Math.max(1000, num(env.PEBBLES_RPC_TIMEOUT_MS, 15_000)),
    cacheMs: num(env.PEBBLES_CACHE_MS, 10_000),
    dbPoolMax: Math.max(1, num(env.PEBBLES_DB_POOL_MAX, 4)),
    wl: parseWl(env, errors),
    errors,
  };
}
