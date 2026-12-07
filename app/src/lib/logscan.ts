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

const CHUNK = 20_000n;
/** A full re-read for missing history runs at most this often per store. */
const REFILL_COOLDOWN_MS = 60_000;
const lastRefill = new Map<string, number>();

async function scanRange(client: PublicClient, address: Address, store: EventStore, from: bigint, head: bigint) {
  for (let f = from; f <= head; f += CHUNK) {
    const to = f + CHUNK - 1n > head ? head : f + CHUNK - 1n;
    // A range the provider refuses as too large is halved until it fits.
    const logs = await getLogsSplit(client, address, f, to);
    store.logs = replaceRange(store.logs, f, to, logs);
    if (to > store.to) store.to = to;
  }
}

/** Counters that say the logs (up to `head`) are short; [] when consistent or unreadable. */
async function shortfalls(client: PublicClient, logs: Log[], head: bigint, counters: Counter[]): Promise<Counter[]> {
  const out: Counter[] = [];
  await Promise.all(
    counters.map(async (c) => {
      const value = await c.read(client, head).catch(() => null);
      if (historyShort(countTopic(logs, c.topic, head), value)) out.push(c);
    }),
  );
  return out;
}

export async function scanLogs(r: Reader, key: string, address: Address, stores: Map<string, EventStore>, counters: Counter[]): Promise<Log[]> {
  const deployBlock = BigInt(r.deployment.deployBlock);
  const store = stores.get(key) ?? { to: deployBlock - 1n, logs: [] };
  const head = await r.publicClient.getBlockNumber({ cacheTime: 0 });
  await scanRange(r.publicClient, address, store, scanStart(store.to, deployBlock), head);
  stores.set(key, store);

  if (counters.length && (await shortfalls(r.publicClient, store.logs, head, counters)).length) {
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
        if ((await shortfalls(alt, store.logs, head, counters)).length) console.warn(`Qwaddle: event history for ${address} still looks incomplete; will check again.`);
      } catch (e) {
        console.warn("Qwaddle: re-reading event history failed", e);
      }
    }
  }
  return store.logs;
}
