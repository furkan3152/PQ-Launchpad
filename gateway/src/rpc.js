/**
 * JSON-RPC knowledge: the read-only method allowlist, cache keys and cache lifetimes.
 */

export const ALLOWED_METHODS = new Set([
  "eth_chainId",
  "net_version",
  "eth_blockNumber",
  "eth_call",
  "eth_getLogs",
  "eth_getBalance",
  "eth_getCode",
  "eth_getStorageAt",
  "eth_getTransactionCount",
  "eth_getTransactionByHash",
  "eth_getTransactionReceipt",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
  "eth_estimateGas",
]);

/** Position of the block parameter, for methods that default it to "latest" when omitted. */
const BLOCK_PARAM = {
  eth_call: 1,
  eth_estimateGas: 1,
  eth_getBalance: 1,
  eth_getCode: 1,
  eth_getTransactionCount: 1,
  eth_getStorageAt: 2,
};

const HEX = /^0x[0-9a-fA-F]*$/;
const QUANTITY = /^0x[0-9a-fA-F]+$/;

/** Sorted object keys, lower-cased hex strings, undefined dropped: equal requests, equal JSON. */
export function canonicalize(v) {
  if (Array.isArray(v)) return v.map(canonicalize);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) if (v[k] !== undefined) out[k] = canonicalize(v[k]);
    return out;
  }
  if (typeof v === "string" && HEX.test(v)) return v.toLowerCase();
  return v;
}

/** "0x00ff" and "0xFF" are the same block number; tags and objects pass through. */
function canonBlock(tag) {
  if (typeof tag === "string" && QUANTITY.test(tag)) return "0x" + BigInt(tag).toString(16);
  return tag;
}

/** Params with the block argument filled in ("latest" when omitted) and block numbers canonical. */
export function normalizeParams(method, params) {
  const p = Array.isArray(params) ? params.slice() : [];
  const at = BLOCK_PARAM[method];
  if (at !== undefined) {
    while (p.length < at) p.push(null);
    p[at] = canonBlock(p[at] ?? "latest");
  } else if (method === "eth_getBlockByNumber" && p.length > 0) {
    p[0] = canonBlock(p[0]);
  } else if (method === "eth_getLogs" && p[0] && typeof p[0] === "object") {
    const f = { ...p[0] };
    if (f.fromBlock !== undefined) f.fromBlock = canonBlock(f.fromBlock);
    if (f.toBlock !== undefined) f.toBlock = canonBlock(f.toBlock);
    p[0] = f;
  }
  return p;
}

export function cacheKey(method, params) {
  return method + JSON.stringify(canonicalize(normalizeParams(method, params)));
}

/**
 * What a block argument pins: a fixed number, a block hash, or a moving tag (latest, pending,
 * safe, finalized). Accepts quantities, tags and EIP-1898 objects.
 */
export function blockRef(tag) {
  if (tag === undefined || tag === null) return { kind: "moving" };
  if (typeof tag === "string") {
    if (QUANTITY.test(tag)) return { kind: "number", n: BigInt(tag) };
    if (tag === "earliest") return { kind: "number", n: 0n };
    return { kind: "moving" };
  }
  if (typeof tag === "object") {
    if (typeof tag.blockHash === "string") return { kind: "hash" };
    if (typeof tag.blockNumber === "string") return blockRef(tag.blockNumber);
  }
  return { kind: "moving" };
}

const S = 1000;
const HOUR = 3600 * S;
/** getLogs answers this many blocks below the head are treated as final. */
export const LOGS_FINAL_DEPTH = 64n;

/**
 * Errors worth a 1 s cache: answers the node would give again (reverts, bad params).
 * Anything that may be transient (rate limits, timeouts, internal errors) is not cached.
 */
function cacheableError(error) {
  if (!error || typeof error !== "object") return false;
  const msg = String(error.message ?? "");
  if (error.code === 3 || error.code === -32601) return true;
  return error.code === -32000 && /revert/i.test(msg);
}

/**
 * Errors that say "try again later" (rate limits, overload, timeouts, internal errors) rather
 * than anything about the request: never cached, and a recent stale answer is served instead.
 */
export function transientError(error) {
  if (!error || typeof error !== "object") return false;
  if (cacheableError(error)) return false;
  if (error.code === 429 || error.code === -32005 || error.code === -32603) return true;
  return /rate.?limit|too many requests|capacity|exceeded|timeout|timed out|busy|unavailable|try again/i.test(String(error.message ?? ""));
}

/**
 * Errors a load-balanced node gives when it is a block or two behind the one that told us
 * the head ("beyond current head", "unsupported block number"). Worth one quick retry.
 */
export function laggingNodeError(error) {
  return /beyond current head|unsupported block number|header not found|unknown block|block not found/i.test(String(error?.message ?? ""));
}

/**
 * Cache lifetime in ms for one answer (0 = do not cache). `outcome` is { result } or
 * { error }; `head` is the latest known block number (bigint) or null.
 */
export function ttlFor(method, params, outcome, head) {
  if (outcome.error !== undefined) return cacheableError(outcome.error) ? S : 0;
  const result = outcome.result;
  const p = normalizeParams(method, params);
  const fixed = (ref) => {
    if (ref.kind === "hash") return HOUR;
    if (ref.kind === "number") return head !== null && ref.n > head ? S : HOUR; // ahead of our head: may not exist yet
    return 0;
  };
  switch (method) {
    case "eth_chainId":
    case "net_version":
      return HOUR;
    case "eth_getCode":
      return 60 * S;
    case "eth_blockNumber":
      return S;
    case "eth_call":
    case "eth_getBalance":
    case "eth_getTransactionCount":
    case "eth_getStorageAt":
      return fixed(blockRef(p[BLOCK_PARAM[method]])) || 2 * S;
    case "eth_getLogs": {
      const f = p[0] ?? {};
      if (typeof f.blockHash === "string") return HOUR;
      const to = blockRef(f.toBlock ?? "latest");
      if (to.kind === "number" && head !== null && to.n <= head - LOGS_FINAL_DEPTH) return HOUR;
      return 2 * S;
    }
    case "eth_getTransactionReceipt":
      return result === null || result === undefined ? S : HOUR;
    case "eth_getTransactionByHash":
      // A pending transaction has no block yet and will change: keep it only briefly.
      return result && result.blockNumber ? HOUR : S;
    case "eth_getBlockByNumber": {
      if (result === null || result === undefined) return S;
      const ref = blockRef(p[0]);
      return ref.kind === "number" ? fixed(ref) : S;
    }
    case "eth_getBlockByHash":
      return result === null || result === undefined ? S : HOUR;
    case "eth_gasPrice":
    case "eth_maxPriorityFeePerGas":
    case "eth_feeHistory":
      return 3 * S;
    case "eth_estimateGas":
      return 0;
    default:
      return 0;
  }
}

/**
 * Methods whose cached answers may be served a little past their TTL while a background
 * refresh runs (stale-while-revalidate). Not receipts or transactions: a wallet waiting for
 * one should see it as soon as the node has it.
 */
export const SWR_METHODS = new Set([
  "eth_blockNumber",
  "eth_call",
  "eth_getBalance",
  "eth_getTransactionCount",
  "eth_getStorageAt",
  "eth_getLogs",
  "eth_getBlockByNumber",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
  "eth_getCode",
]);

/** Highest block number an answer reveals, for tracking the chain head. */
export function headFrom(method, result) {
  try {
    if (method === "eth_blockNumber" && typeof result === "string") return BigInt(result);
    if (method === "eth_getBlockByNumber" && result && typeof result.number === "string") return BigInt(result.number);
  } catch {
    /* not a quantity */
  }
  return null;
}
