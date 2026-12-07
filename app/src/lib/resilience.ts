/**
 * Small pure helpers for living with a flaky RPC: re-reading the newest blocks of a
 * log scan, retry backoff, and telling network faults apart from contract reverts.
 */
import {
  BaseError,
  ContractFunctionRevertedError,
  HttpRequestError,
  InternalRpcError,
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
 * Drops the stored logs at or after `from` so the range can be read again without
 * duplicates. Logs are stored in block order, so only the end of the array is touched.
 */
export function trimFrom<T extends { blockNumber: bigint | null }>(logs: T[], from: bigint): T[] {
  let n = logs.length;
  while (n > 0) {
    const b = logs[n - 1]!.blockNumber;
    if (b !== null && b < from) break;
    n--;
  }
  logs.length = n;
  return logs;
}

/** Backoff for a failed read: 5 s, 10 s, 20 s, 40 s, then every 60 s. */
export function retryDelayMs(attempt: number): number {
  return Math.min(60_000, 5_000 * 2 ** Math.max(0, attempt));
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
 * Plain message for a transport failure, or null when `err` is something else (a revert,
 * a declined prompt, a bad input). Wallet-side failures (-32603) get their own text,
 * because the transaction may still have gone out.
 */
export function networkFault(err: unknown): string | null {
  if (!(err instanceof BaseError)) {
    return err instanceof TypeError && /fetch|network/i.test(err.message) ? NETWORK_TEXT : null;
  }
  if (isRealRevert(err)) return null;
  if (err.walk((e) => e instanceof InternalRpcError)) {
    return err.walk((e) => e instanceof TransactionExecutionError) ? WALLET_NETWORK_TEXT : NETWORK_TEXT;
  }
  if (err.walk((e) => e instanceof HttpRequestError || e instanceof TimeoutError || e instanceof LimitExceededRpcError)) return NETWORK_TEXT;
  return null;
}
