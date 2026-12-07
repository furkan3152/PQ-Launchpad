/**
 * Incremental log scan shared by the vault and factory event stores. Every pass re-reads
 * the newest blocks (a node may have a block before its logs), never drops logs above the
 * head it was given (a lagging node), and checks the result against contract counters:
 * when a counter says events are missing (a node answered [] for history), the whole
 * range is read again through another transport.
 */
import type { Address, Hex, Log, PublicClient } from "viem";
import { getLogsSplit, historyClient, type Reader } from "./chain";
import { countTopic, historyShort, replaceRange, scanStart } from "./resilience";

export interface EventStore {
  to: bigint;
  logs: Log[];
}

/** An event whose count must equal a contract counter (one event per increment). */
export interface Counter {
  topic: Hex;
  /** Counter value at `blockNumber`. */
  read: (client: PublicClient, blockNumber: bigint) => Promise<bigint>;
}

/**
 * Blocks per getLogs request. Robinhood Chain makes about ten blocks a second (~860k a
 * day), so small chunks turned the first scan into dozens of round trips one after another.
 * Its RPC accepts ranges of up to 10M blocks for one address; a range a provider refuses
 * as too large is halved until it fits (getLogsSplit).
 */
const CHUNK = 500_000n;
/** Chunk requests in flight at once (they share JSON-RPC batches). */
const PARALLEL = 4;
/** A full re-read for missing history runs at most this often per store. */
const REFILL_COOLDOWN_MS = 60_000;
const lastRefill = new Map<string, number>();

/**
 * Reads [from, head] in chunks, several at a time, and applies them to the store in block
 * order. When a chunk fails, the chunks before it are still kept (the store cursor only
 * moves over a gap-free prefix) and the error is thrown.
 */
async function scanRange(client: PublicClient, address: Address, store: EventStore, from: bigint, head: bigint) {
  const ranges: [bigint, bigint][] = [];
  for (let f = from; f <= head; f += CHUNK) ranges.push([f, f + CHUNK - 1n > head ? head : f + CHUNK - 1n]);
  const results: ({ ok: true; logs: Log[] } | { ok: false; error: unknown })[] = new Array(ranges.length);
  let next = 0;
  const worker = async () => {
    while (next < ranges.length) {
      const i = next++;
      const [f, t] = ranges[i]!;
      // A range the provider refuses as too large is halved until it fits.
      results[i] = await getLogsSplit(client, address, f, t).then(
        (logs) => ({ ok: true as const, logs }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      // Stop handing out new chunks once one failed: the rest could not be applied anyway.
      if (!results[i]!.ok) next = ranges.length;
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, ranges.length) }, worker));
  for (let i = 0; i < ranges.length; i++) {
    const res = results[i];
    if (!res) break; // never fetched (an earlier chunk failed)
    if (!res.ok) throw res.error;
    const [f, t] = ranges[i]!;
    store.logs = replaceRange(store.logs, f, t, res.logs);
    if (t > store.to) store.to = t;
  }
}

/** Counter values at `head` (null where unreadable). */
function readCounters(client: PublicClient, head: bigint, counters: Counter[]): Promise<(bigint | null)[]> {
  return Promise.all(counters.map((c) => c.read(client, head).catch(() => null)));
}

/** Counters that say the logs (up to `head`) are short; [] when consistent or unreadable. */
function shortfalls(logs: Log[], head: bigint, counters: Counter[], values: (bigint | null)[]): Counter[] {
  return counters.filter((c, i) => historyShort(countTopic(logs, c.topic, head), values[i] ?? null));
}

export async function scanLogs(r: Reader, key: string, address: Address, stores: Map<string, EventStore>, counters: Counter[]): Promise<Log[]> {
  const deployBlock = BigInt(r.deployment.deployBlock);
  const store = stores.get(key) ?? { to: deployBlock - 1n, logs: [] };
  const head = await r.publicClient.getBlockNumber({ cacheTime: 0 });
  // The counters only need the head, so they are read alongside the logs, not after them.
  const values = readCounters(r.publicClient, head, counters);
  await scanRange(r.publicClient, address, store, scanStart(store.to, deployBlock), head);
  stores.set(key, store);

  if (counters.length && shortfalls(store.logs, head, counters, await values).length) {
    const last = lastRefill.get(key) ?? 0;
    if (Date.now() - last >= REFILL_COOLDOWN_MS) {
      lastRefill.set(key, Date.now());
      // Read the whole history again through another transport, then keep whichever
      // copy the counters agree with (logs above `head` from a fresher node stay).
      const alt = historyClient(r);
      const fresh: EventStore = { to: deployBlock - 1n, logs: [] };
      try {
        await scanRange(alt, address, fresh, deployBlock, head);
        const before = counters.reduce((n, c) => n + countTopic(store.logs, c.topic, head), 0);
        const after = counters.reduce((n, c) => n + countTopic(fresh.logs, c.topic, head), 0);
        if (after > before) {
          store.logs = replaceRange(store.logs, deployBlock, head, fresh.logs);
          if (fresh.to > store.to) store.to = fresh.to;
        }
        if (shortfalls(store.logs, head, counters, await readCounters(alt, head, counters)).length) console.warn(`Qwaddle: event history for ${address} still looks incomplete; will check again.`);
      } catch (e) {
        console.warn("Qwaddle: re-reading event history failed", e);
      }
    }
  }
  return store.logs;
}
