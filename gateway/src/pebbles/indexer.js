/**
 * Pebbles indexer: one background loop per chain. It reads the vault and factory logs in
 * chunks from the deployment block up to head - confirmations (so a reorg of the last few
 * blocks never reaches the database), adds block timestamps, and hands each chunk with
 * events to the store as one transaction together with the new cursor.
 *
 * It talks to the chain RPC directly (not through this gateway's cache), one request at a
 * time except for block timestamps (4 at a time), with a pause between chunks and an
 * exponential back-off on errors, so it never competes much with the RPC proxy.
 */
import { decodeEventLog } from "viem";
import { VAULT_ABI, FACTORY_ABI, COLLECTION_ABI, VAULT_TOPICS, FACTORY_TOPICS, RESERVE_TOPICS, NFT_MINTED_TOPIC } from "./abi.js";
import { applyEvent } from "./engine.js";

const MIN_CHUNK = 50;
const hex = (n) => "0x" + n.toString(16);

export class RpcError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** True for errors that mean "ask for a smaller block range". */
export function rangeTooLarge(err) {
  const m = String(err?.message ?? "").toLowerCase();
  return err?.code === -32005 || /too many|range|limit|exceed|response size|query returned more/.test(m);
}

export function createIndexer({ store, chain, cfg, fetchImpl = fetch, log = () => {}, now = Date.now }) {
  const host = (() => {
    try {
      return new URL(chain.rpc).host;
    } catch {
      return "rpc";
    }
  })();
  const st = {
    chainId: chain.chainId,
    name: chain.name,
    vault: chain.vault ?? null,
    factory: chain.factory ?? null,
    deployBlock: chain.deployBlock ?? null,
    cursor: null,
    flushed: null,
    flushedAt: 0,
    head: null,
    chunk: cfg.chunkBlocks,
    lastProgressAt: null,
    lastError: null,
    errors: 0,
    events: 0,
  };
  let ready = false;
  let stopped = false;
  let wake = null;
  let loop = null;
  let id = 0;

  async function rpc(method, params) {
    const res = await fetchImpl(chain.rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      signal: AbortSignal.timeout(cfg.rpcTimeoutMs),
    });
    if (!res.ok) throw new RpcError(`${method}: HTTP ${res.status}`, res.status === 429 ? -32005 : undefined);
    const body = await res.json();
    if (body?.error) throw new RpcError(`${method}: ${String(body.error.message ?? "error").slice(0, 120)}`, body.error.code);
    return body?.result;
  }

  const inline = Boolean(chain.vault && chain.factory && chain.deployBlock !== undefined && chain.deployBlock !== null);
  let resolvedAt = 0;
  const depKey = () => `${st.vault}|${st.factory}`;

  /** Addresses and deployBlock from the deployment file (only when not all given in the env). */
  async function readDeploymentFile() {
    const res = await fetchImpl(chain.deployment, { signal: AbortSignal.timeout(cfg.rpcTimeoutMs) });
    if (!res.ok) throw new Error(`deployment file: HTTP ${res.status}`);
    const d = await res.json();
    if (Number(d.chainId) !== chain.chainId) throw new Error("deployment file is for another chain");
    const addr = (v) => (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v) ? v.toLowerCase() : null);
    const out = {
      vault: chain.vault ?? addr(d.vault),
      factory: chain.factory ?? addr(d.factory),
      deployBlock: chain.deployBlock ?? (Number.isSafeInteger(Number(d.deployBlock)) && d.deployBlock !== null && d.deployBlock !== "" ? Number(d.deployBlock) : null),
    };
    if (!out.vault || !out.factory || out.deployBlock === null) throw new Error("deployment file lacks vault, factory or deployBlock");
    return out;
  }

  async function resolveDeployment() {
    if (!inline) Object.assign(st, await readDeploymentFile());
    resolvedAt = now();
    const id = Number(await rpc("eth_chainId", []));
    if (id !== chain.chainId) throw new Error(`rpc ${host} serves chain ${id}, not ${chain.chainId}`);
    // One cursor per deployment: a redeployed testnet (new vault or factory) is scanned from
    // its own deployBlock. Events already applied stay deduplicated by pebbles_seen.
    const stored = await store.getCursor(chain.chainId, depKey());
    const floor = Math.max(st.deployBlock, chain.startBlock ?? 0) - 1;
    st.cursor = Math.max(stored ?? -1, floor);
    st.flushed = stored;
    st.flushedAt = now();
    st.chunk = cfg.chunkBlocks;
    ready = true;
  }

  /** Re-reads the deployment file now and then; a new vault or factory restarts the scan. */
  async function checkRedeploy() {
    if (inline || now() - resolvedAt < cfg.deploymentRecheckMs) return;
    resolvedAt = now();
    let d;
    try {
      d = await readDeploymentFile();
    } catch {
      return; // keep indexing the known deployment; the file may be briefly unavailable
    }
    if (d.vault === st.vault && d.factory === st.factory) return;
    await maybeFlush(true);
    log(JSON.stringify({ t: "pebbles", chain: chain.chainId, redeploy: { vault: d.vault, factory: d.factory, deployBlock: d.deployBlock } }));
    Object.assign(st, d);
    ready = false;
  }

  async function getLogs(from, to, address, topics) {
    const out = await rpc("eth_getLogs", [{ fromBlock: hex(from), toBlock: hex(to), address, topics }]);
    if (!Array.isArray(out)) throw new RpcError("eth_getLogs: not an array");
    return out.filter((l) => l && !l.removed);
  }

  /** Timestamps of `blocks`, 4 requests at a time. */
  async function timestamps(blocks) {
    const out = new Map();
    const list = [...blocks];
    for (let i = 0; i < list.length; i += 4) {
      const part = list.slice(i, i + 4);
      const got = await Promise.all(part.map((b) => rpc("eth_getBlockByNumber", [hex(b), false])));
      got.forEach((blk, j) => {
        if (!blk || blk.timestamp === undefined) throw new RpcError(`block ${part[j]} not available yet`);
        out.set(part[j], Number(blk.timestamp));
      });
    }
    return out;
  }

  function decode(abi, l) {
    const { eventName, args } = decodeEventLog({ abi, data: l.data, topics: l.topics, strict: true });
    return { name: eventName, args, txHash: l.transactionHash.toLowerCase(), logIndex: Number(l.logIndex), block: Number(l.blockNumber), address: l.address.toLowerCase() };
  }

  async function maybeFlush(force = false) {
    if (st.cursor === null || st.cursor === st.flushed) return;
    if (!force && now() - st.flushedAt < cfg.cursorFlushMs) return;
    await store.flushCursor(chain.chainId, st.cursor, depKey());
    st.flushed = st.cursor;
    st.flushedAt = now();
  }

  /** One unit of work. Returns "idle" when caught up, "progress" otherwise. */
  async function step() {
    if (ready) await checkRedeploy();
    if (!ready) await resolveDeployment();
    st.head = Number(await rpc("eth_blockNumber", []));
    const safe = st.head - cfg.confirmations;
    if (st.cursor >= safe) {
      await maybeFlush();
      return "idle";
    }
    const from = st.cursor + 1;
    const to = Math.min(safe, from + st.chunk - 1);
    let raw;
    try {
      raw = await getLogs(from, to, [st.vault, st.factory], [[...VAULT_TOPICS, ...FACTORY_TOPICS]]);
    } catch (err) {
      if (st.chunk > MIN_CHUNK && rangeTooLarge(err)) {
        st.chunk = Math.max(MIN_CHUNK, Math.floor(st.chunk / 2));
        return "progress";
      }
      throw err;
    }
    try {
      return await applyRange(from, to, raw);
    } catch (err) {
      // The collections' reserve logs of a busy range can be refused too; database errors never shrink the range.
      if (err instanceof RpcError && st.chunk > MIN_CHUNK && rangeTooLarge(err)) {
        st.chunk = Math.max(MIN_CHUNK, Math.floor(st.chunk / 2));
        return "progress";
      }
      throw err;
    }
  }

  async function applyRange(from, to, raw) {
    const events = [];
    for (const l of raw) {
      const addr = String(l.address).toLowerCase();
      const abi = addr === st.vault ? VAULT_ABI : addr === st.factory ? FACTORY_ABI : null;
      if (!abi || !l.topics?.length) continue;
      try {
        events.push(decode(abi, l));
      } catch {
        log(JSON.stringify({ t: "pebbles", chain: chain.chainId, warn: "undecodable log", tx: l.transactionHash }));
      }
    }
    if (events.length) {
      // Reserve mints (team mints and claims) of the collections minted in this range.
      const reserveKeys = new Set();
      const minted = [...new Set(raw.filter((l) => l.topics?.[0] === NFT_MINTED_TOPIC).map((l) => "0x" + l.topics[2].slice(26).toLowerCase()))];
      for (let i = 0; i < minted.length; i += 50) {
        for (const l of await getLogs(from, to, minted.slice(i, i + 50), [RESERVE_TOPICS])) {
          try {
            const e = decode(COLLECTION_ABI, l);
            reserveKeys.add(`${e.txHash}|${e.address}|${e.name === "ReserveClaimed" ? e.args.tokenId : e.args.firstId}`);
          } catch {
            /* not ours */
          }
        }
      }
      const ts = await timestamps(new Set(events.map((e) => e.block)));
      for (const e of events) e.ts = ts.get(e.block);
      events.sort((a, b) => a.block - b.block || a.logIndex - b.logIndex);
      const res = await store.indexChunk(
        chain.chainId,
        to,
        async (tx) => {
          for (const e of events) await applyEvent(tx, e, { reserveKeys });
        },
        depKey(),
      );
      st.cursor = Math.max(res.cursor, to);
      st.flushed = st.cursor;
      st.flushedAt = now();
      st.events += events.length;
    } else {
      st.cursor = to;
      await maybeFlush();
    }
    st.lastProgressAt = now();
    if (st.chunk < cfg.chunkBlocks) st.chunk = Math.min(cfg.chunkBlocks, st.chunk * 2);
    return "progress";
  }

  function sleep(ms) {
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      t.unref?.();
      wake = () => {
        clearTimeout(t);
        resolve();
      };
    });
  }

  async function run() {
    while (!stopped) {
      let delay;
      try {
        delay = (await step()) === "progress" ? cfg.chunkPauseMs : cfg.pollMs;
        st.errors = 0;
        st.lastError = null;
      } catch (err) {
        st.errors++;
        st.lastError = String(err?.message ?? err).split(chain.rpc).join(host).slice(0, 160);
        delay = Math.min(300_000, 5000 * 2 ** Math.min(st.errors - 1, 6));
        log(JSON.stringify({ t: "pebbles", chain: chain.chainId, error: st.lastError, retryInMs: delay }));
      }
      if (!stopped) await sleep(delay);
    }
  }

  return {
    chainId: chain.chainId,
    step,
    start() {
      if (!loop) loop = run();
      return loop;
    },
    async stop() {
      stopped = true;
      wake?.();
      await loop;
      await maybeFlush(true).catch(() => {});
    },
    status() {
      const lag = st.head !== null && st.cursor !== null ? Math.max(0, st.head - st.cursor) : null;
      return {
        chainId: st.chainId,
        name: st.name,
        vault: st.vault,
        factory: st.factory,
        cursor: st.cursor,
        head: st.head,
        lagBlocks: lag,
        lastProgressAt: st.lastProgressAt,
        lastError: st.lastError,
        eventsIndexed: st.events,
      };
    },
  };
}
