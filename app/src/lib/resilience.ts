/**
 * Small pure helpers for living with a flaky RPC: re-reading the newest blocks of a
 * log scan, checking a scan against a contract counter, retry backoff, and telling network faults apart from contract reverts.
 */
import {
  BaseError,
  ContractFunctionRevertedError,
  HttpRequestError,
  LimitExceededRpcError,
  TimeoutError,
  TransactionExecutionError,
} from "viem";

/**
 * Blocks behind the scan cursor that are read again on every pass. A node can have a
 * block but not its logs yet and answer [] for it; re-reading the tail picks those up.
 */
export const LOG_TAIL = 64n;

/** First block of the next log scan pass: a little behind the cursor, never before the deploy block. */
export function scanStart(cursor: bigint, deployBlock: bigint, tail: bigint = LOG_TAIL): bigint {
  const from = cursor + 1n - tail;
  return from < deployBlock ? deployBlock : from;
}

/**
 * Puts `fresh` (the logs a node returned for blocks `from`..`to`) in place of the stored
 * logs of that range and returns the new array. Stored logs above `to` stay: a pass whose
 * head came from a lagging node must never drop logs an earlier, fresher node returned.
 * Logs without a block number (pending) inside or after the range are dropped.
 */
export function replaceRange<T extends { blockNumber: bigint | null }>(logs: T[], from: bigint, to: bigint, fresh: T[]): T[] {
  let start = logs.length;
  while (start > 0) {
    const b = logs[start - 1]!.blockNumber;
    if (b !== null && b < from) break;
    start--;
  }
  const kept: T[] = [];
  for (let i = start; i < logs.length; i++) {
    const b = logs[i]!.blockNumber;
    if (b !== null && b > to) kept.push(logs[i]!);
  }
  return logs.slice(0, start).concat(fresh, kept);
}

/** Stored logs with topic0 `topic` in blocks up to `upTo`. */
export function countTopic(logs: readonly { blockNumber: bigint | null; topics: readonly (string | null)[] }[], topic: string, upTo: bigint): number {
  const t = topic.toLowerCase();
  let n = 0;
  for (const l of logs) if (l.blockNumber !== null && l.blockNumber <= upTo && l.topics[0]?.toLowerCase() === t) n++;
  return n;
}

/**
 * True when a contract counter (read at block `upTo`) says more events exist than the
 * scan holds: a node answered [] for part of the history. `null` (counter unreadable) is
 * never a shortfall.
 */
export function historyShort(held: number, counter: bigint | null): boolean {
  return counter !== null && BigInt(held) < counter;
}

/** Backoff for a failed read: 5 s, 10 s, 20 s, 40 s, then every 60 s. */
export function retryDelayMs(attempt: number): number {
  return Math.min(60_000, 5_000 * 2 ** Math.max(0, attempt));
}

/** Automatic retries stop after this many in a row (about 25 minutes); a manual retry, the tab coming back or the network coming back starts them again. */
export const MAX_AUTO_RETRIES = 30;

/** Whether an automatic retry may run now: page visible, browser online, under the cap. */
export function shouldAutoRetry(attempt: number, visible: boolean, online: boolean): boolean {
  return visible && online && attempt < MAX_AUTO_RETRIES;
}

/** How long an ownerOf answer for a token outside the vault is reused before it is read again. */
export const OWNER_TTL_MS = 180_000;

/**
 * Whether a cached owner can be reused: read less than `ttl` ago, and the token's latest
 * vault event (`sig`) is the same as when it was read (a new unvault means a new owner).
 */
export function ownerCacheFresh(entry: { at: number; sig: string } | undefined, sig: string, now: number, ttl: number = OWNER_TTL_MS): boolean {
  return !!entry && entry.sig === sig && now - entry.at < ttl;
}

export const NETWORK_TEXT = "Can't reach the network right now. Check your connection and try again.";
export const WALLET_NETWORK_TEXT =
  "Your wallet could not reach the network. Check your wallet's network connection, then look at Activity before you try again.";

/** A real revert carries decoded data or says "revert"; a wallet's -32603 "Failed to fetch" does neither. */
function isRealRevert(err: BaseError): boolean {
  const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
  if (!(revert instanceof ContractFunctionRevertedError)) return false;
  return !!revert.data || /revert/i.test(revert.reason ?? "");
}

/**
 * Wording that only a broken connection produces (browser fetch failures, Node socket
 * errors, timeouts). Deliberately narrow: "wrong network" or "insufficient funds for
 * network fee" must not match.
 */
const TRANSPORT_RE =
  /failed to fetch|fetch failed|load failed|networkerror|network ?error|network request failed|network is (?:down|unreachable)|network connection was lost|internet connection appears to be offline|timed? ?out|timeout|ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|ENOTFOUND|ENETUNREACH|EHOSTUNREACH|EAI_AGAIN|EPIPE|socket hang up|connection (?:refused|reset|closed|lost)|could not connect|bad gateway|service unavailable|gateway time-?out/i;

/** Every message, detail and code along the cause chain, so wallet wrappers cannot hide the transport text. */
function chainText(err: unknown): string {
  const parts: string[] = [];
  let e: unknown = err;
  for (let i = 0; e && i < 12; i++) {
    const o = e as { message?: unknown; details?: unknown; shortMessage?: unknown; code?: unknown; cause?: unknown; data?: unknown };
    // viem's full `message` repeats the call arguments; its shortMessage and details do not.
    const own = typeof o.shortMessage === "string" ? [o.shortMessage, o.details] : [o.message, o.details];
    // Wallets put the underlying failure in `data` (MetaMask: data.message / data.originalError).
    const data = (o.data && typeof o.data === "object" ? o.data : {}) as { message?: unknown; originalError?: { message?: unknown; code?: unknown } };
    for (const v of [...own, o.code, data.message, data.originalError?.message, data.originalError?.code]) if (typeof v === "string") parts.push(v);
    e = o.cause;
  }
  return parts.join(" | ");
}

/** True when `err` is a broken connection (and not a revert, a declined prompt or a node-side error). */
export function isTransportFault(err: unknown): boolean {
  if (err instanceof BaseError) {
    if (isRealRevert(err)) return false;
    if (err.walk((e) => e instanceof HttpRequestError || e instanceof TimeoutError)) return true;
  }
  return TRANSPORT_RE.test(chainText(err));
}

/**
 * Plain message for a transport failure, or null when `err` is something else (a revert,
 * a declined prompt, an internal wallet or node error, a bad input): explain() then gives
 * its own text. A transport failure inside a wallet transaction gets its own wording,
 * because the transaction may still have gone out.
 */
export function networkFault(err: unknown): string | null {
  if (err instanceof BaseError) {
    if (isRealRevert(err)) return null;
    if (isTransportFault(err)) return err.walk((e) => e instanceof TransactionExecutionError) ? WALLET_NETWORK_TEXT : NETWORK_TEXT;
    // Rate limiting on a read: the public RPC is busy, retrying later helps.
    if (!err.walk((e) => e instanceof TransactionExecutionError) && err.walk((e) => e instanceof LimitExceededRpcError)) return NETWORK_TEXT;
    return null;
  }
  return err instanceof Error && isTransportFault(err) ? NETWORK_TEXT : null;
}
